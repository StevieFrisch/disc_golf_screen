/*
 * Runs the browser's Game of Life (js/life.js) for test_life.py: for each seed, one line per
 * tick (seed, generation, fade step, live cells) and the pixels at chosen ticks, plus clock texts.
 * Run from the repo root:  node board/tests/js_life.js
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const root = path.join(__dirname, "..", "..");
const ctx = { console };
ctx.globalThis = ctx;
vm.createContext(ctx);
for (const f of ["font.js", "display.js", "life.js"]) vm.runInContext(fs.readFileSync(path.join(root, "js", f), "utf8"), ctx);
const { Framebuffer, FONT_3X5, Life } = vm.runInContext("({ Framebuffer, FONT_3X5, Life })", ctx);

const TICKS = 3100;
const runs = [];
/* Two of the board's seeds (the last one, so the fresh start wraps to the first) and two others. */
for (const [seed, brightness, color] of [[12345, 1, null], [Life.SEEDS[14], 0.7, [0, 255, 128]], [Life.SEEDS[3], 0.1, [7, 3, 250]], [4294967295, 1, "junk"]]) {
  const st = Life.start(seed);
  const ticks = [];
  const frames = {};
  /* Pixels at the start, early on, every 250 ticks, and around every fresh start (fade steps included). */
  const want = (t, s) => t < 4 || t % 250 === 0 || s.fade >= 0 || s.tick < 3;
  for (let t = 0; t <= TICKS; t++) {
    if (t > 0) Life.tick(st);
    let live = 0;
    for (const c of st.cells) if (c) live++;
    ticks.push([st.seed, st.tick, st.gen, st.fade, live]);
    if (want(t, st)) {
      const fb = new Framebuffer(128, 64, FONT_3X5);
      fb.brightness = brightness;
      const clock = Life.clockText(1765843200000 + t * 60000 * 7, -300);
      Life.draw(fb, st, clock, color);
      frames[t] = { clock, pixels: Buffer.from(fb.pixels).toString("hex") };
    }
  }
  runs.push({ seed, brightness, color, ticks, frames });
}
const clocks = [];
for (const [ms, off] of [[0, 0], [43200000, 0], [1765843200000, -300], [1765843200000 + 59999, -300], [1765880000000, 330], [-60000, 0], [1765843200000, -720], [1765843200000, 840]]) {
  clocks.push([ms, off, Life.clockText(ms, off)]);
}
process.stdout.write(JSON.stringify({ runs, clocks, nextSeeds: [1, 2, 12345, 0x9E3779B9].concat(Life.SEEDS).map((s) => [s, Life.nextSeed(s)]),
  seeds: Life.SEEDS, seedFor: [0, 1, 14, 15, 29, 1234567, 9876543210].map((n) => [n, Life.seedFor(n)]) }));
