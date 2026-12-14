/*
 * Draws every test pattern screen with the browser code (js/test-pattern.js) for
 * test_patterns.py. Prints JSON: cases with their inputs and RGB pixels (hex).
 * Run from the repo root:  node board/tests/js_patterns.js
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const root = path.join(__dirname, "..", "..");
const ctx = { console };
vm.createContext(ctx);
for (const f of ["font.js", "display.js", "test-pattern.js"]) vm.runInContext(fs.readFileSync(path.join(root, "js", f), "utf8"), ctx);
const TP = vm.runInContext("TestPattern", ctx);
const Framebuffer = vm.runInContext("Framebuffer", ctx);
const FONT = vm.runInContext("FONT_3X5", ctx);

const extra = {
  speed: [[["EVENT PAGE", "2450 MS", null], ["IDLE FRAME", "180 MS", false], ["SHOW FRAME", "9 MS", null], ["FREE MEMORY", "-", null]]],
  network: [
    [["WI-FI", "FAILED", false], ["PROBLEM", "No network with that name, check CIRCUITPY_WIFI_SSID please", false]],
    [["WI-FI", "CONNECTED", true], ["SIGNAL", "-81 DBM", false], ["SERVER", "FAILED", false], ["PROBLEM", "The server did not accept the board token", false], ["A", "1", null], ["B", "2", null], ["C", "never shown", null]]
  ]
};
const cases = [];
for (const s of TP.screens) {
  const inputs = [null].concat(extra[s.id] || []);
  for (const results of inputs) {
    for (const start of [1, 0.7]) {
      const fb = new Framebuffer(128, 64, FONT);
      fb.brightness = start;
      s.draw(fb, results || undefined);
      cases.push({ id: s.id, results: results || (TP.examples[s.id] || null), start, after: fb.brightness, pixels: Buffer.from(fb.pixels).toString("hex") });
    }
  }
}
process.stdout.write(JSON.stringify(cases));
