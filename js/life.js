/*
 * Conway's Game of Life idle screen (owner's choices 2026-12-15, PHONE-FEATURES.md, feature 2 step 3):
 * 1-pixel cells on a 128 x 56 field that wraps at the edges, a clock in a band at the bottom, and a
 * fresh start when it gets stuck. One color, chosen on the phone (default red, owner 2026-12-15):
 * live cells bright, cells that once lived dim (a trail of where life has been), never-lived black.
 *
 * Deterministic: a seed and a number of ticks give the same screen everywhere, so the phone's
 * mirror rebuilds the board's cells from the "life:<seed>:<tick>" the board reports.
 * board/lib/life.py must match this pixel for pixel (it keeps whole rows as bit masks for speed
 * on the S3); board/tests/test_life.py checks it.
 *
 *   tick       every TICK_MS: one generation, or one fade step
 *   stuck      the field repeats itself (period 1 to 4, which covers still lifes, blinkers and
 *              most oscillators) or is empty, STUCK_TICKS generations in a row; or MAX_GENS reached
 *   fade       FADE_TICKS steps darker, then a fresh start with the next seed
 *   cells      0 never alive, 1 once alive (dim), 2 alive (bright)
 *
 * Pixel map: cells y 0-55, line y 56, clock centered at y 58.
 * Plain script (no modules), like the other board files.
 */
var Life = (function () {
  var W = 128, H = 56;
  var TICK_MS = 200;
  var STUCK_TICKS = 15;
  var MAX_GENS = 3000;
  var FADE_TICKS = 5;
  var DIM = 0.2;                  /* once-lived cells, as a share of the color */
  var DEFAULT_COLOR = [255, 0, 0];
  var LINE = [45, 45, 45];
  var CLOCK = [150, 150, 150];

  function xorshift(x) {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    return x >>> 0;
  }

  function nextSeed(seed) {
    return xorshift(((seed ^ 0x9E3779B9) >>> 0) || 1);
  }

  /* A fresh field: each row from 4 random 32-bit words, each the AND of two draws (about 1 in 4 cells alive). */
  function start(seed) {
    var s = (seed >>> 0) || 1, r = s;
    var cells = new Uint8Array(W * H);
    for (var y = 0; y < H; y++) {
      for (var k = 0; k < 4; k++) {
        r = xorshift(r);
        var a = r;
        r = xorshift(r);
        var w = (a & r) >>> 0;
        for (var i = 0; i < 32; i++) if ((w >>> i) & 1) cells[y * W + k * 32 + i] = 2;
      }
    }
    return { seed: s, tick: 0, gen: 0, cells: cells, history: [key(cells)], stuck: 0, fade: -1 };
  }

  function key(cells) {
    var out = "";
    for (var i = 0; i < cells.length; i++) out += cells[i] === 2 ? "1" : "0";
    return out;
  }

  /* One tick: a generation, or a fade step, or a fresh start. Changes st in place. */
  function tick(st) {
    st.tick++;
    if (st.fade >= 0) {
      st.fade++;
      if (st.fade >= FADE_TICKS) {
        var fresh = start(nextSeed(st.seed));
        for (var f in fresh) st[f] = fresh[f];
      }
      return;
    }
    var old = st.cells, next = new Uint8Array(W * H);
    for (var y = 0; y < H; y++) {
      var up = ((y + H - 1) % H) * W, mid = y * W, dn = ((y + 1) % H) * W;
      for (var x = 0; x < W; x++) {
        var l = (x + W - 1) % W, r = (x + 1) % W;
        var n = (old[up + l] >> 1) + (old[up + x] >> 1) + (old[up + r] >> 1) +
                (old[mid + l] >> 1) + (old[mid + r] >> 1) +
                (old[dn + l] >> 1) + (old[dn + x] >> 1) + (old[dn + r] >> 1);
        var was = old[mid + x];
        next[mid + x] = (n === 3 || (n === 2 && was === 2)) ? 2 : (was ? 1 : 0);
      }
    }
    st.cells = next;
    st.gen++;
    var k = key(next);
    st.stuck = st.history.indexOf(k) !== -1 ? st.stuck + 1 : 0;
    st.history.push(k);
    if (st.history.length > 4) st.history.shift();
    if (st.stuck >= STUCK_TICKS || st.gen >= MAX_GENS) st.fade = 0;
  }

  function advance(st, n) {
    for (var i = 0; i < n; i++) tick(st);
    return st;
  }

  /* "3:42 PM" from a time in ms (any day) and the offset from UTC in minutes. */
  function clockText(ms, offsetMinutes) {
    var minutes = Math.floor(ms / 60000) + (offsetMinutes || 0);
    minutes = ((minutes % 1440) + 1440) % 1440;
    var h = Math.floor(minutes / 60), m = minutes % 60;
    return (h % 12 || 12) + ":" + (m < 10 ? "0" : "") + m + (h < 12 ? " AM" : " PM");
  }

  /* [r, g, b] with each part 0 to 255, or the default red. */
  function cleanColor(c) {
    if (!Array.isArray(c) || c.length !== 3) return DEFAULT_COLOR;
    for (var i = 0; i < 3; i++) if (typeof c[i] !== "number" || !(c[i] >= 0 && c[i] <= 255) || Math.floor(c[i]) !== c[i]) return DEFAULT_COLOR;
    return c;
  }

  /* The two colors in use: [dim, bright], darker while fading. */
  function cellColors(st, color) {
    var f = st.fade > 0 ? 1 - st.fade / FADE_TICKS : 1;
    var c = cleanColor(color);
    var dim = [Math.round(c[0] * DIM), Math.round(c[1] * DIM), Math.round(c[2] * DIM)];
    return [dim, c].map(function (k) {
      return f === 1 ? k : [Math.round(k[0] * f), Math.round(k[1] * f), Math.round(k[2] * f)];
    });
  }

  function draw(fb, st, clock, color) {
    var colors = cellColors(st, color);
    for (var y = 0; y < H; y++) {
      for (var x = 0; x < W; x++) {
        var v = st.cells[y * W + x];
        if (v) fb.setPixel(x, y, colors[v - 1]);
      }
    }
    fb.fillRect(0, H, W, 1, LINE);
    if (clock) fb.drawTextCenter(clock, H + 2, CLOCK);
  }

  return {
    TICK_MS: TICK_MS, W: W, H: H, FADE_TICKS: FADE_TICKS, MAX_GENS: MAX_GENS, DEFAULT_COLOR: DEFAULT_COLOR, cleanColor: cleanColor,
    start: start, tick: tick, advance: advance, draw: draw, clockText: clockText, nextSeed: nextSeed
  };
})();
if (typeof globalThis !== "undefined") globalThis.Life = Life;
