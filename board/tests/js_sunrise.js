/*
 * Draws the browser's boot animation (js/sunrise.js) for test_sunrise.py: for each seed and brightness,
 * every step 0 to Sunrise.TICKS, as hex pixels.
 * Run from the repo root:  node board/tests/js_sunrise.js
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const root = path.join(__dirname, "..", "..");
const ctx = { console };
ctx.globalThis = ctx;
vm.createContext(ctx);
for (const f of ["font.js", "display.js", "sunrise.js"]) vm.runInContext(fs.readFileSync(path.join(root, "js", f), "utf8"), ctx);
const { Framebuffer, FONT_3X5, Sunrise } = vm.runInContext("({ Framebuffer, FONT_3X5, Sunrise })", ctx);

const SEEDS = [0, 1, 7, 12345, 2024, 99999, 3141592653, 4294967295, 2718281828, 1103515245];
const runs = [];
for (const seed of SEEDS) for (const brightness of [1, 0.35]) {
  const s = Sunrise.make(seed), frames = [];
  for (let t = 0; t <= Sunrise.TICKS; t++) {
    const fb = new Framebuffer(128, 64, FONT_3X5);
    fb.brightness = brightness;
    Sunrise.draw(fb, s, t);
    frames.push(Buffer.from(fb.pixels).toString("hex"));
  }
  runs.push({ seed, brightness, sun: [s.sun.x, s.sun.from, s.sun.to], frames });
}
process.stdout.write(JSON.stringify({ ticks: Sunrise.TICKS, tickMs: Sunrise.TICK_MS, blackMs: Sunrise.BLACK_MS, runs }));
