/*
 * Runs the browser's idle animations (js/idles.js) for test_idles.py: for each animation and seed,
 * the seed and tick after every step and the pixels every few ticks, drawn with the clock text the
 * test gives for that tick. Also checks that advance(n) (the mirror's fast-forward) lands on the
 * same pixels as stepping one tick at a time.
 * Run from the repo root:  node board/tests/js_idles.js
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const root = path.join(__dirname, "..", "..");
const ctx = { console };
ctx.globalThis = ctx;
vm.createContext(ctx);
for (const f of ["font.js", "display.js", "idles.js"]) vm.runInContext(fs.readFileSync(path.join(root, "js", f), "utf8"), ctx);
const { Framebuffer, FONT_3X5, Idles } = vm.runInContext("({ Framebuffer, FONT_3X5, Idles })", ctx);

const TICKS = 700;
const CLOCKS = ["3:42 PM", "12:58 AM", "10:05 AM", "1:00 PM", "", "11:59 PM", "9:09 AM"];
const clockAt = (t) => CLOCKS[Math.floor(t / 100) % CLOCKS.length];
const hex = (fb) => Buffer.from(fb.pixels).toString("hex");
function picture(a, t, brightness) {
  const fb = new Framebuffer(128, 64, FONT_3X5);
  fb.brightness = brightness;
  Idles.draw(fb, a, clockAt(t));
  return hex(fb);
}

const runs = [];
const ffw = [];
for (const name of Idles.NAMES) {
  for (const [seed, brightness] of name === "snake" ? [[2, 1], [12345, 0.35]] : [[12345, 1], [4294967295, 0.35]]) {   // snake seed 2 gets stuck at tick 1,552
    const a = Idles.make(name, seed);
    const ticks = [], frames = {};
    const last = name === "snake" ? 3100 : TICKS;   // the snake runs into itself and restarts only later
    for (let t = 0; t <= last; t++) {
      if (t > 0) a.step();
      ticks.push([a.seed, a.tick]);
      if (t % 7 === 0 || t < 3) frames[t] = picture(a, t, brightness);
    }
    runs.push({ name, seed, brightness, ticks, frames, clocks: CLOCKS });
  }
  for (const n of [0, 5, 37, 38, 39, 120, 655]) {
    const stepped = Idles.make(name, 99);
    for (let i = 0; i < n; i++) stepped.step();
    const jumped = Idles.make(name, 99).advance(n);
    ffw.push([name, n, picture(stepped, 0, 1) === picture(jumped, 0, 1) && stepped.tick === jumped.tick && stepped.seed === jumped.seed]);
  }
}
process.stdout.write(JSON.stringify({ runs, ffw, ticks: TICKS }));
