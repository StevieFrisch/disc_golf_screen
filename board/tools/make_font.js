/*
 * Generates board/lib/font3x5.py and font5x7.py from js/font.js, the single source of truth for the fonts,
 * so the board draws exactly the simulator's pixels. Run from the repo root after changing
 * the font:  node board/tools/make_font.js
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..", "..");
const ctx = {};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(root, "js", "font.js"), "utf8"), ctx);
/* One Python module per font: board/lib/font3x5.py (the small font) and font5x7.py (the medium one). */
function write(varName, file) {
  const font = vm.runInContext(varName, ctx);
  const lines = [];
  lines.push('"""');
  lines.push(font.width + "x" + font.height + " scoreboard font for the board. GENERATED from js/font.js by board/tools/make_font.js;");
  lines.push("do not edit by hand. Each glyph is " + font.height + " rows; each row is a number whose");
  lines.push("bits are the pixels, left pixel = highest bit (" + font.width + " bits wide).");
  lines.push('"""');
  lines.push("");
  lines.push("NAME = " + JSON.stringify(font.name));
  lines.push("WIDTH = " + font.width);
  lines.push("HEIGHT = " + font.height);
  lines.push("ADVANCE = " + font.advance);
  lines.push("");
  lines.push("GLYPHS = {");
  Object.keys(font.glyphs).forEach((ch) => {
    const rows = font.glyphs[ch].map((r) => parseInt(r.replace(/#/g, "1").replace(/\./g, "0"), 2));
    /* Non-ASCII characters (the degree sign) as \u escapes, so the file stays plain ASCII. */
    const key = JSON.stringify(ch).replace(/[\u007f-\uffff]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
    lines.push("    " + key + ": (" + rows.join(", ") + "),");
  });
  lines.push("}");
  lines.push("");
  fs.writeFileSync(path.join(root, "board", "lib", file), lines.join("\n"));
  console.log("Wrote board/lib/" + file + " with " + Object.keys(font.glyphs).length + " glyphs");
}
write("FONT_3X5", "font3x5.py");
write("FONT_5X7", "font5x7.py");
