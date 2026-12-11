/*
 * Draws board/tests/scenes.json with the browser's own drawing code (js/font.js and
 * js/display.js) and prints the result as JSON: per scene the RGB pixels (hex) and fit() results.
 * Used by test_pixels.py. Run from the repo root:  node board/tests/js_render.js
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const root = path.join(__dirname, "..", "..");
const ctx = {};
vm.createContext(ctx);
for (const f of ["font.js", "display.js"]) vm.runInContext(fs.readFileSync(path.join(root, "js", f), "utf8"), ctx);
const scenes = JSON.parse(fs.readFileSync(path.join(__dirname, "scenes.json"), "utf8"));
const out = {};
for (const [name, ops] of Object.entries(scenes)) {
  ctx.__ops = ops;
  out[name] = vm.runInContext(`(function () {
    var fb = new Framebuffer(128, 64, FONT_3X5), fits = [];
    __ops.forEach(function (op) {
      var a = op.slice(1);
      if (op[0] === "brightness") fb.brightness = a[0];
      else if (op[0] === "fit") fits.push(fb.fit(a[0], a[1]));
      else fb[op[0]].apply(fb, a);
    });
    return { pixels: Buffer.from(fb.pixels).toString("hex"), fits: fits };
  })()`, Object.assign(ctx, { Buffer }));
}
process.stdout.write(JSON.stringify(out));
