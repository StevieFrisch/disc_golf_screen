/*
 * Idle animations (owner's picks 2026-12-16 from idle-ideas.html, ideas 2 to 9), each with a clock
 * worked into the scene. The Game of Life stays in js/life.js.
 *
 *   night  twinkling stars, a moon, a skyline (its outline only) with windows
 *   rain   amber streaks falling
 *   warp   stars streaming out of the middle
 *   fish   an aquarium: fish, bubbles, weed, a row of sand grains
 *   fire   a campfire over two logs
 *   snake  a snake steering itself to food
 *   maze   a maze carving itself, then solved
 *   ants   three of Langton's ants
 *
 * The clock (owner, 2026-12-16): small, in a corner the scene leaves quiet, in a dim color from the
 * scene's own colors, never the main part of the screen. Snake and maze keep out of their clock's
 * corner; ants have a band at the bottom like the Game of Life.
 *
 * Deterministic: a seed and a number of ticks give the same screen everywhere, so the mirror rebuilds
 * the board's screen from the "anim:<name>:<seed>:<tick>" the board reports. All math is in whole
 * numbers (a sine table, a 32-bit hash), so board/lib/idles.py gives the same pixels;
 * board/tests/test_idles.py checks every screen.
 *
 * Each animation keeps three layers of pixels (index y * 128 + x to [r, g, b]):
 *   bg     kept between ticks; changed only through put(), which notes what changed (the board
 *          redraws only those pixels)
 *   fg     drawn fresh each tick by render(): the moving things
 *   clock  clockPx(text): drawn last, on top
 * A pixel shows the clock's color, else fg's, else bg's, else black.
 * Plain script (no modules), like the other board files.
 */
var Idles = (function () {
  var W = 128, H = 64, TICK_MS = 100;
  var NAMES = ["night", "rain", "warp", "fish", "fire", "snake", "maze", "ants"];
  var SIN = [0, 98, 195, 290, 383, 471, 556, 634, 707, 773, 831, 882, 924, 957, 981, 995, 1000, 995, 981, 957, 924, 882, 831, 773, 707, 634, 556, 471, 383, 290, 195, 98,
    0, -98, -195, -290, -383, -471, -556, -634, -707, -773, -831, -882, -924, -957, -981, -995, -1000, -995, -981, -957, -924, -882, -831, -773, -707, -634, -556, -471, -383, -290, -195, -98];
  var BLACK = [0, 0, 0];

  /* ---------- whole-number helpers (the same in idles.py) ---------- */
  function h32(x) {
    x = x >>> 0;
    x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0;
    x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0;
    return (x ^ (x >>> 16)) >>> 0;
  }
  function hash(a, b, c) { return h32((h32((h32(a) + b) >>> 0) + c) >>> 0); }
  function xorshift(x) { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; return x >>> 0; }
  function nextSeed(seed) { return xorshift(((seed ^ 0x9E3779B9) >>> 0) || 1); }
  function fl(a, b) { return Math.floor(a / b); }
  function scale(c, k) { return [fl(c[0] * k, 1000), fl(c[1] * k, 1000), fl(c[2] * k, 1000)]; }

  function px(map, x, y, c) { if (x >= 0 && y >= 0 && x < W && y < H) map.set(y * W + x, c); }
  function rect(map, x, y, w, h, c) { for (var yy = y; yy < y + h; yy++) for (var xx = x; xx < x + w; xx++) px(map, xx, yy, c); }
  function frame(map, x, y, w, h, c) { rect(map, x, y, w, 1, c); rect(map, x, y + h - 1, w, 1, c); rect(map, x, y, 1, h, c); rect(map, x + w - 1, y, 1, h, c); }
  function line(map, x0, y0, x1, y1, c) {
    var dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1, e = dx + dy;
    for (;;) {
      px(map, x0, y0, c);
      if (x0 === x1 && y0 === y1) return;
      var e2 = 2 * e;
      if (e2 >= dy) { e += dy; x0 += sx; }
      if (e2 <= dx) { e += dx; y0 += sy; }
    }
  }
  function disc(map, cx, cy, r, c) {
    for (var y = -r; y <= r; y++) for (var x = -r; x <= r; x++) if (x * x + y * y <= r * r + r) px(map, cx + x, cy + y, c);
  }
  function textWidth(t, s) { return t.length ? (t.length * 4 - 1) * (s || 1) : 0; }
  /* Text into a layer, s times bigger; each(n) may give character n its own color. */
  function text(map, t, x, y, c, s, each) {
    t = String(t).toUpperCase();
    s = s || 1;
    for (var n = 0; n < t.length; n++) {
      var rows = FONT_3X5.glyphs[t[n]] || FONT_3X5.glyphs["?"], cc = each ? each(n) : c;
      for (var r = 0; r < 5; r++) for (var col = 0; col < 3; col++) {
        if (rows[r][col] === "#") rect(map, x + (n * 4 + col) * s, y + r * s, s, s, cc);
      }
    }
  }
  /* "3:42 PM" -> ["3:42", "PM"] */
  /* The small clock in a corner ("tl", "tr", "bl", "br") on a dark patch, so the scene never runs through the digits. */
  function corner(clock, where, c) {
    var m = new Map();
    if (!clock) return m;
    var tw = textWidth(clock), x = where[1] === "l" ? 1 : W - 1 - tw, y = where[0] === "t" ? 1 : H - 6;
    rect(m, x - 1, y - 1, tw + 2, 7, BLACK);
    text(m, clock, x, y, c);
    return m;
  }

  /* ---------- the shared part of every animation ---------- */
  function Base() {}
  Base.prototype.setup = function (seed) {
    this.seed = (seed >>> 0) || 1;
    this.tick = 0;
    this.bg = new Map();
    this.dirty = new Set();
  };
  Base.prototype.put = function (i, c) {
    if (c) this.bg.set(i, c); else this.bg.delete(i);
    this.dirty.add(i);
  };
  Base.prototype.clearBg = function () {
    var me = this;
    this.bg.forEach(function (v, i) { me.dirty.add(i); });
    this.bg = new Map();
  };
  Base.prototype.advance = function (n) { for (var i = 0; i < n; i++) this.step(); return this; };
  Base.prototype.step = function () { this.tick++; };
  Base.prototype.render = function () { return new Map(); };
  Base.prototype.clockPx = function () { return new Map(); };
  function kind(proto) {
    function A(seed) { this.setup(seed); this.start(); }
    A.prototype = Object.create(Base.prototype);
    for (var k in proto) A.prototype[k] = proto[k];
    return A;
  }

  var kinds = {};

  /* ---------- night ---------- */
  /* The skyline is drawn as its outline (owner, 2026-12-16: nothing lit behind the windows). */
  var BLD = [36, 36, 70], MOON = [255, 240, 190], SHOOT_TICKS = 64;
  kinds.night = kind({
    start: function () {
      var seed = this.seed, x = 0, k = 0, b = [], me = this, m = new Map();
      while (x < W) {
        var hb = hash(seed, 1, k);
        var bd = { x: x, w: 7 + hb % 10, h: 8 + (hb >>> 8) % 17, s: hash(seed, 2, k) };
        b.push(bd);
        x += bd.w + (hb >>> 16) % 3;
        k++;
      }
      this.b = b;
      var top = [], c, y;
      for (c = 0; c < W; c++) top.push(H);
      b.forEach(function (bd) { for (var cc = bd.x; cc < bd.x + bd.w && cc < W; cc++) top[cc] = H - bd.h; });
      this.top = top;
      for (c = 0; c < W; c++) {
        if (top[c] < H) px(m, c, top[c], BLD);
        if (c + 1 < W && top[c] !== top[c + 1]) {
          var at = top[c] < top[c + 1] ? c : c + 1;
          for (y = Math.min(top[c], top[c + 1]); y < Math.max(top[c], top[c + 1]); y++) px(m, at, y, BLD);
        }
      }
      disc(m, 100, 13, 6, MOON);
      var cut = new Map();
      disc(cut, 103, 11, 6, MOON);
      cut.forEach(function (v, i) { m.delete(i); });
      m.forEach(function (c, i) { me.put(i, c); });
      this.stars = [];
      for (var i = 0; i < 70; i++) {
        var hs = hash(seed, 3, i);
        this.stars.push([hs % 128, (hs >>> 7) % 41, (hs >>> 13) & 63, 1 + (hs >>> 19) % 3]);
      }
    },
    render: function () {
      var fg = new Map(), t = this.tick, bg = this.bg;
      this.stars.forEach(function (st) {
        if (bg.has(st[1] * W + st[0])) return;
        var k = 250 + fl(750 * (1000 + SIN[(t * st[3] + st[2]) & 63]), 2000);
        px(fg, st[0], st[1], scale([200, 210, 255], k));
      });
      var epoch = fl(t, 60);
      this.b.forEach(function (bd) {
        var wi = 0;
        for (var y = H - bd.h + 2; y < H - 2; y += 3) {
          for (var x = bd.x + 2; x < bd.x + bd.w - 2; x += 3) {
            if (hash(bd.s, epoch, wi) % 10 < 3) px(fg, x, y, [255, 180, 60]);
            wi++;
          }
        }
      });
      /* A shooting star (owner, 2026-12-17: they stopped halfway): one in three 6.4 s slots, 2 px right and
         1 down a tick, aimed at a rooftop between x 60 and 123 (a gap: the roof to its left). It flies until it
         reaches that roof and passes behind the buildings: no dot at or below the skyline, none past the roof. */
      var top = this.top, hb = hash(this.seed, 4, fl(t, SHOOT_TICKS)), n = t % SHOOT_TICKS;
      if (hb % 3 === 0) {
        var lx = 60 + (hb >>> 8) % 64;
        while (lx > 0 && top[lx] >= H) lx--;
        var sy = 2 + (hb >>> 16) % 11, land = top[lx] - sy, sx = lx - 2 * land;
        for (var i = 0; i < 7; i++) {
          var s = n - i, x = sx + 2 * s, y = sy + s;
          if (s <= land && x >= 0 && x < W && y >= 0 && y < top[x]) px(fg, x, y, scale([255, 255, 255], fl(1000 * (7 - i), 7)));
        }
      }
      return fg;
    },
    clockPx: function (clock) { return corner(clock, "tl", [130, 140, 180]); }
  });

  /* ---------- rain ---------- */
  kinds.rain = kind({
    start: function () {
      this.drops = [];
      for (var i = 0; i < 46; i++) {
        var hd = hash(this.seed, 1, i), L = 6 + (hd >>> 8) % 13, C = H + L + (hd >>> 16) % 40;
        this.drops.push({ v: 10 + hd % 22, L: L, C: C, off: hash(this.seed, 2, i) % (C * 16), key: hash(this.seed, 3, i) });
      }
    },
    render: function () {
      var fg = new Map(), t = this.tick;
      this.drops.forEach(function (d) {
        var pos = fl(d.off + t * d.v, 16), y = pos % d.C, x = 2 * (hash(d.key, fl(pos, d.C), 0) % 64);
        for (var j = 0; j < d.L; j++) {
          if (y - j < 0 || y - j >= H) continue;
          px(fg, x, y - j, j === 0 ? [255, 230, 170] : scale([255, 150, 20], fl(850 * (d.L - j), d.L)));
        }
      });
      return fg;
    },
    clockPx: function (clock) { return corner(clock, "br", [150, 90, 15]); }
  });

  /* ---------- warp ---------- */
  kinds.warp = kind({
    start: function () {
      this.st = [];
      for (var i = 0; i < 140; i++) {
        var hs = hash(this.seed, 1, i), P = 40 + hs % 40;
        this.st.push({ P: P, off: (hs >>> 8) % P, key: hash(this.seed, 2, i) });
      }
    },
    render: function () {
      var fg = new Map(), t = this.tick;
      this.st.forEach(function (s) {
        var u = t + s.off, k = u % s.P;
        if (k === 0) return;
        var hd = hash(s.key, fl(u, s.P), 0), dx = hd % 2001 - 1000, dy = (hd >>> 11) % 2001 - 1000;
        var z = 1000 - fl(k * 1000, s.P), z0 = 1000 - fl((k - 1) * 1000, s.P);
        var x = 64 + fl(dx * 20, z), y = 32 + fl(dy * 20, z);
        if (x < 0 || y < 0 || x >= W || y >= H) return;
        line(fg, 64 + fl(dx * 20, z0), 32 + fl(dy * 20, z0), x, y, scale([200, 220, 255], Math.min(1000, 1100 - z)));
      });
      return fg;
    },
    clockPx: function (clock) { return corner(clock, "br", [110, 125, 150]); }
  });

  /* ---------- fish ---------- */
  var FISH = ["..##...", ".####.#", "#######", ".####.#", "..##..."];
  var FISH_COLORS = [[255, 130, 20], [60, 200, 255], [255, 220, 0], [255, 80, 160]];
  var WEED = [12, 40, 77, 104, 118];
  kinds.fish = kind({
    start: function () {
      for (var x = 0; x < W; x++) if ((x * 7) % 5 < 3) this.put(62 * W + x, [90, 75, 35]);
      this.fish = [];
      for (var i = 0; i < 4; i++) {
        var hf = hash(this.seed, 6, i);
        this.fish.push({ v: 3 + hf % 5, off: (hf >>> 8) % 4000, p: (hf >>> 16) & 63, c: FISH_COLORS[i], y: 8 + i * 11 });
      }
    },
    render: function () {
      var fg = new Map(), t = this.tick, seed = this.seed;
      WEED.forEach(function (bx, i) {
        var h = 14 + (i * 5) % 12;
        for (var y = 0; y < h; y++) px(fg, bx + fl(SIN[(y * 7 + t * 2 + i * 10) & 63] * y, 8000), 60 - y, [20, 150 - 3 * y, 40]);
      });
      for (var k = Math.max(0, fl(t - 82, 9)); k * 9 <= t; k++) {
        var age = t - k * 9;
        if (age > 82) continue;
        var y = 58 - fl(age * 7, 10), s = SIN[(y * 5) & 63];
        px(fg, 40 + hash(seed, 5, k) % 3 - 1 + (s > 500 ? 1 : s < -500 ? -1 : 0), y, [120, 180, 255]);
      }
      var S = W + 11;
      this.fish.forEach(function (f) {
        var d = fl(f.off + t * f.v, 8) % (2 * S), right = d < S, x = right ? -9 + d : W + 2 - (d - S);
        var y0 = f.y + fl(SIN[(t * 2 + f.p) & 63] * 2, 1000);
        for (var yy = 0; yy < 5; yy++) for (var xx = 0; xx < 7; xx++) {
          if (FISH[yy][xx] === "#") px(fg, x + (right ? 6 - xx : xx), y0 + yy, f.c);
        }
        px(fg, x + (right ? 5 : 1), y0 + 1, BLACK);
      });
      return fg;
    },
    clockPx: function (clock) { return corner(clock, "tr", [70, 120, 180]); }
  });

  /* ---------- fire ---------- */
  var FW = 48, FH = 36, FX = 40, FY = 22;
  var FIRE = [];
  for (var fi = 0; fi <= 36; fi++) {
    FIRE.push(fi <= 12 ? [fl(fi * 255, 12), 0, 0] : fi <= 27 ? [255, fl((fi - 12) * 200, 15), 0] : [255, 200 + fl((fi - 27) * 55, 9), fl((fi - 27) * 200, 9)]);
  }
  var SHIFT = [-1, 0, 0, 1], COOL = [0, 1, 1, 2];
  kinds.fire = kind({
    start: function () {
      var m = new Map(), me = this;
      line(m, 36, 61, 92, 56, [110, 60, 25]); line(m, 36, 62, 92, 57, [80, 45, 20]);
      line(m, 36, 56, 92, 61, [110, 60, 25]); line(m, 36, 57, 92, 62, [80, 45, 20]);
      m.forEach(function (c, i) { me.put(i, c); });
      this.heat = new Uint8Array(FW * FH);
    },
    /* Each cell takes the heat from the cell below (shifted a little), a little cooler. All the random
       numbers come from the seed, tick and place, so after FH ticks the fire no longer depends on
       where it started: the mirror rebuilds it from the last few ticks. */
    step: function () {
      this.tick++;
      var old = this.heat, nb = new Uint8Array(FW * FH), seed = this.seed, t = this.tick;
      for (var x = 0; x < FW; x++) {
        var bits = (hash(seed, t, 4096 + (x >> 3)) >>> ((x & 7) * 4)) & 15, e = Math.abs(2 * x - (FW - 1));
        var base = e < 40 ? 36 - fl(e * e, 56) : 0;
        if ((bits & 3) === 0) base -= 6;
        nb[(FH - 1) * FW + x] = Math.max(0, base);
      }
      for (var y = 0; y < FH - 1; y++) {
        for (x = 0; x < FW; x++) {
          var b = (hash(seed, t, y * 8 + (x >> 3)) >>> ((x & 7) * 4)) & 15, sx = x + SHIFT[b & 3];
          var v = sx < 0 || sx >= FW ? 0 : old[(y + 1) * FW + sx];
          nb[y * FW + x] = Math.max(0, v - COOL[(b >> 2) & 3]);
        }
      }
      this.heat = nb;
    },
    advance: function (n) {
      if (n > FH + 2) { this.tick += n - (FH + 2); this.heat = new Uint8Array(FW * FH); n = FH + 2; }
      for (var i = 0; i < n; i++) this.step();
      return this;
    },
    render: function () {
      var fg = new Map(), h = this.heat;
      for (var y = 0; y < FH; y++) for (var x = 0; x < FW; x++) { var t = h[y * FW + x]; if (t) px(fg, FX + x, FY + y, FIRE[t]); }
      return fg;
    },
    clockPx: function (clock) { return corner(clock, "tr", [170, 80, 10]); }
  });

  /* ---------- snake ---------- */
  var DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  /* The bottom right corner holds the clock, so the snake keeps out of it. */
  function blocked(x, y) { return x < 0 || y < 0 || x >= 32 || y >= 16 || (x >= 23 && y >= 14); }
  function onBody(body, x, y, n) { for (var i = 0; i < n; i++) if (body[i][0] === x && body[i][1] === y) return true; return false; }
  kinds.snake = kind({
    start: function () {
      this.body = [[4, 2], [3, 2], [2, 2]];
      this.dir = [1, 0];
      this.dead = 0;
      this.eaten = 0;
      this.place();
    },
    place: function () {
      for (var k = 0; k < 64; k++) {
        var hf = hash(this.seed, 7, this.eaten * 64 + k), fx = hf % 32, fy = (hf >>> 8) % 16;
        if (!blocked(fx, fy) && !onBody(this.body, fx, fy, this.body.length)) { this.food = [fx, fy]; return; }
      }
      for (var y = 0; y < 16; y++) for (var x = 0; x < 32; x++) {
        if (!blocked(x, y) && !onBody(this.body, x, y, this.body.length)) { this.food = [x, y]; return; }
      }
      this.food = [0, 0];
    },
    restart: function () { this.setup(nextSeed(this.seed)); this.start(); },
    step: function () {
      this.tick++;
      if (this.dead) { if (--this.dead === 0) this.restart(); return; }
      if (this.tick >= 3000) { this.restart(); return; }
      if (this.tick % 2) return;
      var body = this.body, head = body[0], best = null, bestD = 1e9, food = this.food, dir = this.dir;
      DIRS.forEach(function (d) {
        if (d[0] === -dir[0] && d[1] === -dir[1]) return;
        var nx = head[0] + d[0], ny = head[1] + d[1];
        if (blocked(nx, ny) || onBody(body, nx, ny, body.length - 1)) return;
        var free = 0;
        DIRS.forEach(function (e) { if (!blocked(nx + e[0], ny + e[1]) && !onBody(body, nx + e[0], ny + e[1], body.length)) free++; });
        var dist = Math.abs(nx - food[0]) + Math.abs(ny - food[1]) + (free < 2 ? 40 : 0);
        if (dist < bestD) { bestD = dist; best = d; }
      });
      if (!best) { this.dead = 20; return; }
      this.dir = best;
      var n = [head[0] + best[0], head[1] + best[1]];
      body.unshift(n);
      if (n[0] === food[0] && n[1] === food[1]) { this.eaten++; this.place(); } else body.pop();
    },
    render: function () {
      var fg = new Map(), flash = this.dead && this.dead % 4 < 2, n = this.body.length;
      this.body.forEach(function (b, i) {
        rect(fg, b[0] * 4, b[1] * 4, 3, 3, flash ? [255, 40, 40] : i === 0 ? [180, 255, 120] : scale([40, 220, 80], 1000 - fl(600 * i, n)));
      });
      rect(fg, this.food[0] * 4, this.food[1] * 4, 3, 3, [255, 60, 60]);
      return fg;
    },
    clockPx: function (clock) { return corner(clock, "br", [40, 150, 60]); }
  });

  /* ---------- maze ---------- */
  var MW = 63, MH = 31, PATH = [25, 35, 90], SOLVED = [255, 170, 0];
  /* The bottom left corner holds the clock, so the maze grows around it. */
  function plaque(cx, cy) { return cx <= 15 && cy >= 28; }
  kinds.maze = kind({
    start: function () {
      this.seen = new Uint8Array(MW * MH);
      for (var cy = 0; cy < MH; cy++) for (var cx = 0; cx < MW; cx++) if (plaque(cx, cy)) this.seen[cy * MW + cx] = 1;
      this.seen[0] = 1;
      this.stack = [[0, 0]];
      this.put(1 * W + 1, PATH);
      this.carves = 0;
      this.path = null;
      this.shown = 0;
      this.hold = 0;
    },
    step: function () {
      this.tick++;
      for (var k = 0; k < 14 && this.stack.length; k++) {
        var c = this.stack[this.stack.length - 1], nb = [], seen = this.seen;
        DIRS.forEach(function (d) {
          var nx = c[0] + d[0], ny = c[1] + d[1];
          if (nx >= 0 && ny >= 0 && nx < MW && ny < MH && !seen[ny * MW + nx]) nb.push([nx, ny, d]);
        });
        if (!nb.length) { this.stack.pop(); continue; }
        var n = nb[hash(this.seed, 8, this.carves) % nb.length];
        this.carves++;
        seen[n[1] * MW + n[0]] = 1;
        this.put((c[1] * 2 + 1 + n[2][1]) * W + c[0] * 2 + 1 + n[2][0], PATH);
        this.put((n[1] * 2 + 1) * W + n[0] * 2 + 1, PATH);
        this.stack.push([n[0], n[1]]);
      }
      if (!this.stack.length && !this.path) this.solve();
      if (this.path) {
        var upto = Math.min(this.path.length, this.shown + 6);
        for (var i = this.shown; i < upto; i++) this.put(this.path[i], SOLVED);
        this.shown = upto;
        if (this.shown === this.path.length && ++this.hold > 40) { this.clearBg(); var dirty = this.dirty; this.setup(nextSeed(this.seed)); this.dirty = dirty; this.start(); }
      }
    },
    /* Breadth-first from the top left corridor to the bottom right one. */
    solve: function () {
      var bg = this.bg, prev = new Int32Array(W * H).fill(-1), start = 1 * W + 1, goal = (2 * MH - 1) * W + 2 * MW - 1, q = [start], head = 0;
      prev[start] = start;
      while (head < q.length) {
        var p = q[head++];
        if (p === goal) break;
        [1, -1, W, -W].forEach(function (d) { var t = p + d; if (t >= 0 && t < W * H && bg.has(t) && prev[t] < 0) { prev[t] = p; q.push(t); } });
      }
      var path = [];
      for (var at = goal; at !== start; at = prev[at]) path.push(at);
      path.push(start);
      this.path = path.reverse();
    },
    render: function () {
      var fg = new Map();
      if (this.stack.length) { var c = this.stack[this.stack.length - 1]; px(fg, c[0] * 2 + 1, c[1] * 2 + 1, [255, 255, 255]); }
      return fg;
    },
    clockPx: function (clock) { return corner(clock, "bl", [60, 80, 170]); }
  });

  /* ---------- ants ---------- */
  var AH = 56, DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
  var ANT_COLORS = [null, [255, 90, 40], [40, 180, 255], [160, 255, 60]];
  var ANT_TRAIL = ANT_COLORS.map(function (c) { return c && scale(c, 600); });
  kinds.ants = kind({
    start: function () {
      this.grid = new Uint8Array(W * AH);
      this.ants = [];
      for (var a = 0; a < 3; a++) {
        var ha = hash(this.seed, 9, a);
        this.ants.push({ x: 20 + ha % 88, y: 8 + (ha >>> 8) % 40, d: (ha >>> 16) & 3, c: a + 1 });
      }
    },
    step: function () {
      this.tick++;
      if (this.tick >= 600) { this.clearBg(); var dirty = this.dirty; this.setup(nextSeed(this.seed)); this.dirty = dirty; this.start(); return; }
      for (var k = 0; k < 25; k++) {
        for (var j = 0; j < 3; j++) {
          var a = this.ants[j], i = a.y * W + a.x;
          if (!this.grid[i]) { a.d = (a.d + 1) % 4; this.grid[i] = a.c; this.put(i, ANT_TRAIL[a.c]); }
          else { a.d = (a.d + 3) % 4; this.grid[i] = 0; this.put(i, null); }
          a.x = (a.x + DX[a.d] + W) % W;
          a.y = (a.y + DY[a.d] + AH) % AH;
        }
      }
    },
    render: function () {
      var fg = new Map();
      this.ants.forEach(function (a) { px(fg, a.x, a.y, [255, 255, 255]); });
      return fg;
    },
    /* A band at the bottom, like the Game of Life. */
    clockPx: function (clock) {
      var m = new Map();
      rect(m, 0, AH, W, 1, [45, 45, 45]);
      text(m, clock, fl(W - textWidth(clock), 2), AH + 2, [150, 150, 150]);
      return m;
    }
  });

  function make(name, seed) { return new (kinds[name] || kinds.night)(seed); }

  /* The whole screen (the board draws only what changed; see idles.py). */
  function draw(fb, a, clock) {
    var fg = a.render(), ck = a.clockPx(clock || "", fg);
    [a.bg, fg, ck].forEach(function (m) { m.forEach(function (c, i) { fb.setPixel(i % W, fl(i, W), c); }); });
    a.dirty = new Set();
  }

  return { NAMES: NAMES, TICK_MS: TICK_MS, make: make, draw: draw, nextSeed: nextSeed, hash: hash };
})();
if (typeof globalThis !== "undefined") globalThis.Idles = Idles;
