/*
 * Writes board/lib/wxicons.py from js/wxicons.js (the weather icons' single source).
 * Run from the repo root after changing the icons:  node board/tools/make_icons.js
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const root = path.join(__dirname, "..", "..");
const ctx = {};
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(root, "js", "wxicons.js"), "utf8"), ctx);
const { WX_ICONS, WX_PALETTE } = vm.runInContext("({ WX_ICONS, WX_PALETTE })", ctx);
const lines = [
  "# GENERATED from js/wxicons.js by board/tools/make_icons.js. Do not edit by hand.",
  "# Weather icons: nine kinds at three sizes (L 24, M 14, S 10); a letter is a color in PALETTE, \".\" is off.",
  "",
  "PALETTE = {"
];
Object.keys(WX_PALETTE).forEach((k) => lines.push("    " + JSON.stringify(k) + ": (" + WX_PALETTE[k].join(", ") + "),"));
lines.push("}", "", "ICONS = {");
Object.keys(WX_ICONS).forEach((size) => {
  lines.push("    " + JSON.stringify(size) + ": {");
  Object.keys(WX_ICONS[size]).forEach((kind) => {
    lines.push("        " + JSON.stringify(kind) + ": (");
    WX_ICONS[size][kind].forEach((row) => lines.push("            " + JSON.stringify(row) + ","));
    lines.push("        ),");
  });
  lines.push("    },");
});
lines.push("}", "");
fs.writeFileSync(path.join(root, "board", "lib", "wxicons.py"), lines.join("\n"));
console.log("Wrote board/lib/wxicons.py with " + Object.keys(WX_ICONS).length + " sizes");
