/*
 * Sunrise: the boot animation (owner, 2026-12-17: idea 10 of boot-ideas.html; it replaced HELLO WORLD).
 * The board plays it once its first check-in brings something to show, then the screen goes black for
 * BLACK_MS and the board state shows (no transition, owner's choice).
 *
 * Three hill ridges draw in under the stars, the stars fade as the sun comes up behind the far ridge
 * (red, then orange, then yellow, then its rays), small pines stand on the near ridge, birds fly
 * across. A seed gives the same sunrise everywhere and the board picks a new one each start.
 *
 * Every step (TICK_MS) is drawn whole from (seed, step), in whole numbers only (a 64-step sine table
 * in thousandths, a 32-bit generator), so board/lib/sunrise.py draws the same pixels;
 * board/tests/test_sunrise.py checks every step. Plain script (no modules), like the other board files.
 */
var Sunrise = (function () {
  var W = 128, H = 64, TICKS = 60, TICK_MS = 100, BLACK_MS = 250;
  var SIN = [0, 98, 195, 290, 383, 471, 556, 634, 707, 773, 831, 882, 924, 957, 981, 995, 1000, 995, 981, 957, 924, 882, 831, 773, 707, 634, 556, 471, 383, 290, 195, 98,
    0, -98, -195, -290, -383, -471, -556, -634, -707, -773, -831, -882, -924, -957, -981, -995, -1000, -995, -981, -957, -924, -882, -831, -773, -707, -634, -556, -471, -383, -290, -195, -98];
  var WHITE = [235, 235, 235], BIRD = [170, 170, 190], PINE = [0, 160, 40];
  var RED = [255, 0, 0], ORANGE = [255, 100, 0], YELLOW = [230, 160, 0];
  var RIDGE_COLORS = [[120, 60, 220], [0, 160, 120], [40, 200, 0]];
  var BASES = [33, 44, 55], AMPS = [7, 5, 3], RIDGE_AT = [2, 7, 12], PINES_AT = 23;
  /* The 8 rays: x, y of the inner and the outer pixel. */
  var RAYS = [[7, 0, 8, 0], [5, 5, 6, 6], [0, 7, 0, 8], [-5, 5, -6, 6], [-7, 0, -8, 0], [-5, -5, -6, -6], [0, -7, 0, -8], [5, -5, 6, -6]];
  var DISC = [];
  for (var dy = -5; dy <= 5; dy++) for (var dx = -5; dx <= 5; dx++) if (dx * dx + dy * dy <= 26) DISC.push([dx, dy]);

  function fl(a, b) { return Math.floor(a / b); }
  function h32(x) {
    x = x >>> 0;
    x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0;
    x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0;
    return (x ^ (x >>> 16)) >>> 0;
  }
  /* Whole numbers lo..hi from a 32-bit xorshift. */
  function generator(seed) {
    var x = h32(seed) || 1;
    return function (lo, hi) {
      x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
      return lo + x % (hi - lo + 1);
    };
  }
  function mix(a, b, k) { return [a[0] + fl((b[0] - a[0]) * k, 1000), a[1] + fl((b[1] - a[1]) * k, 1000), a[2] + fl((b[2] - a[2]) * k, 1000)]; }

  function make(seed) {
    var ir = generator(seed), ridges = [], k, x;
    for (k = 0; k < 3; k++) {
      var waves = [[ir(6, 14), ir(0, 1023)], [ir(16, 30), ir(0, 1023)], [ir(40, 70), ir(0, 1023)]], ys = [];
      for (x = 0; x < W; x++) {
        var sum = 600 * SIN[((waves[0][1] + x * waves[0][0]) >> 4) & 63] + 300 * SIN[((waves[1][1] + x * waves[1][0]) >> 4) & 63] +
          100 * SIN[((waves[2][1] + x * waves[2][0]) >> 4) & 63];
        var y = BASES[k] + fl(AMPS[k] * sum + 500000, 1000000);
        if (k) y = Math.max(y, ridges[k - 1].ys[x] + 3);
        ys.push(Math.min(y, H - 1));
      }
      /* Its pixels from left to right: the line, and a vertical run where it climbs or drops more than one. */
      var px = [];
      for (x = 0; x < W; x++) {
        if (x && Math.abs(ys[x] - ys[x - 1]) > 1) {
          var lo = Math.min(ys[x], ys[x - 1]) + 1, hi = Math.max(ys[x], ys[x - 1]) - 1;
          for (var yy = lo; yy <= hi; yy++) px.push([x, yy]);
        }
        px.push([x, ys[x]]);
      }
      ridges.push({ ys: ys, px: px, c: RIDGE_COLORS[k], at: RIDGE_AT[k] });
    }
    var pines = [], n = ir(5, 10), i;
    for (i = 0; i < n; i++) { x = ir(2, W - 3); pines.push({ x: x, y: ridges[2].ys[x], h: ir(3, 6) }); }
    var far = ridges[0].ys, stars = [];
    for (i = 0; i < 28; i++) { x = ir(0, W - 1); stars.push({ x: x, y: ir(0, Math.max(0, far[x] - 4)), gone: 22 + ir(0, 14), tw: ir(0, 9) }); }
    var sx = ir(24, 104), birds = [];
    n = ir(2, 4);
    for (i = 0; i < n; i++) birds.push({ at: 32 + ir(0, 10), y: ir(5, 18), dir: ir(0, 1) ? 1 : -1, sp: ir(2, 3) });
    return { seed: seed >>> 0, ridges: ridges, pines: pines, stars: stars, sun: { x: sx, from: far[sx] + 6, to: far[sx] - 12 }, birds: birds };
  }

  /* Step t (0 to TICKS) of sunrise s, on a cleared framebuffer. */
  function draw(fb, s, t) {
    var far = s.ridges[0].ys, i;
    s.stars.forEach(function (st) { if (t < st.gone && (t + st.tw) % 7 !== 0) fb.setPixel(st.x, st.y, WHITE); });
    if (t >= 12) {
      var p = Math.max(0, Math.min(1000, fl((t - 14) * 1000, 26)));
      var e = p < 500 ? fl(2 * p * p, 1000) : 1000 - fl(2 * (1000 - p) * (1000 - p), 1000);
      var sx = s.sun.x, sy = s.sun.from + fl((s.sun.to - s.sun.from) * e + 500, 1000);
      var c = p < 500 ? mix(RED, ORANGE, 2 * p) : mix(ORANGE, YELLOW, 2 * p - 1000);
      /* Only above the far ridge: the sun comes up from behind it. */
      var behind = function (x, y) { return x < 0 || x >= W || y >= far[x]; };
      for (i = 0; i < DISC.length; i++) if (!behind(sx + DISC[i][0], sy + DISC[i][1])) fb.setPixel(sx + DISC[i][0], sy + DISC[i][1], c);
      if (p >= 1000) for (i = 0; i < 8; i++) {
        var r = RAYS[i], len = (t + i) % 4 < 2 ? 2 : 1;
        for (var j = 0; j < len; j++) if (!behind(sx + r[2 * j], sy + r[2 * j + 1])) fb.setPixel(sx + r[2 * j], sy + r[2 * j + 1], c);
      }
    }
    s.ridges.forEach(function (rg) {
      if (t < rg.at) return;
      var upto = Math.min(W - 1, (t - rg.at) * 12);
      for (var n = 0; n < rg.px.length && rg.px[n][0] <= upto; n++) fb.setPixel(rg.px[n][0], rg.px[n][1], rg.c);
    });
    if (t >= PINES_AT) s.pines.forEach(function (pn) {
      for (var j = 1; j <= pn.h; j++) { var half = (pn.h - j) >> 1; fb.fillRect(pn.x - half, pn.y - j, 2 * half + 1, 1, PINE); }
    });
    s.birds.forEach(function (b) {
      var k = t - b.at;
      if (k < 0) return;
      var bx = b.dir > 0 ? -3 + k * b.sp : W + 2 - k * b.sp, up = k % 3 === 0 ? 1 : 0;
      fb.setPixel(bx, b.y, BIRD);
      fb.setPixel(bx - 1, b.y - up, BIRD); fb.setPixel(bx + 1, b.y - up, BIRD);
      fb.setPixel(bx - 2, b.y - 2 * up, BIRD); fb.setPixel(bx + 2, b.y - 2 * up, BIRD);
    });
  }

  return { make: make, draw: draw, TICKS: TICKS, TICK_MS: TICK_MS, BLACK_MS: BLACK_MS, h32: h32 };
})();

if (typeof globalThis !== "undefined") globalThis.Sunrise = Sunrise;
