/*
 * Conway's Game of Life idle screen (owner's choices 2026-12-15, PHONE-FEATURES.md, feature 2 step 3):
 * 1-pixel cells on a 128 x 56 field that wraps at the edges, colored by age (new cells bright,
 * old ones warm and dim), a clock in a band at the bottom, and a fresh start when it gets stuck.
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
  var MAX_AGE = 7;
  /* By age in generations: 1 new ... 7 and older. */
  var AGE_COLORS = [null, [200, 255, 255], [90, 200, 255], [70, 230, 90], [200, 210, 40], [255, 140, 26], [220, 60, 40], [120, 30, 60]];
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
        for (var i = 0; i < 32; i++) if ((w >>> i) & 1) cells[y * W + k * 32 + i] = 1;
      }
    }
    return { seed: s, tick: 0, gen: 0, cells: cells, history: [key(cells)], stuck: 0, fade: -1 };
  }

  function key(cells) {
    var out = "";
    for (var i = 0; i < cells.length; i++) out += cells[i] ? "1" : "0";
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
        var n = (old[up + l] ? 1 : 0) + (old[up + x] ? 1 : 0) + (old[up + r] ? 1 : 0) +
                (old[mid + l] ? 1 : 0) + (old[mid + r] ? 1 : 0) +
                (old[dn + l] ? 1 : 0) + (old[dn + x] ? 1 : 0) + (old[dn + r] ? 1 : 0);
        var age = old[mid + x];
        if (n === 3 || (n === 2 && age)) next[mid + x] = age ? Math.min(age + 1, MAX_AGE) : 1;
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

  function draw(fb, st, clock) {
    var f = st.fade > 0 ? 1 - st.fade / FADE_TICKS : 1;
    var colors = AGE_COLORS.map(function (c) {
      return !c || f === 1 ? c : [Math.round(c[0] * f), Math.round(c[1] * f), Math.round(c[2] * f)];
    });
    for (var y = 0; y < H; y++) {
      for (var x = 0; x < W; x++) {
        var age = st.cells[y * W + x];
        if (age) fb.setPixel(x, y, colors[age]);
      }
    }
    fb.fillRect(0, H, W, 1, LINE);
    if (clock) fb.drawTextCenter(clock, H + 2, CLOCK);
  }

  return {
    TICK_MS: TICK_MS, W: W, H: H, FADE_TICKS: FADE_TICKS, MAX_GENS: MAX_GENS,
    start: start, tick: tick, advance: advance, draw: draw, clockText: clockText, nextSeed: nextSeed
  };
})();
if (typeof globalThis !== "undefined") globalThis.Life = Life;
