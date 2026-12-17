/*
 * Boot animation ideas (boot-ideas.html, owner 2026-12-17): mockups for the screen that replaces
 * HELLO WORLD. Each idea is built from a random seed (a different version every start), runs at
 * 10 steps a second like the board, then hands off to the board's first real screen (drawn by
 * thumbs.js with the board's own screens.js).
 *
 * Every idea works out all its random choices when it starts, so drawing step f is a pure function
 * of (seed, f): the same seed always plays the same way, and a picked idea ports to CircuitPython
 * like idles.js / idles.py. Only Framebuffer primitives are used.
 */
(function () {
  "use strict";
  var W = 128, H = 64;
  var PAL = [[255, 0, 0], [255, 140, 0], [230, 160, 0], [40, 200, 0], [0, 255, 0], [0, 110, 255], [180, 0, 200], [255, 40, 90], [0, 190, 220]];
  var WHITE = [235, 235, 235];
  var NAME = "LE_MATRIX";

  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function irand(r, lo, hi) { return lo + Math.floor(r() * (hi - lo + 1)); }
  function pick(r, a) { return a[Math.floor(r() * a.length)]; }
  function shuffle(r, a) {
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(r() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  /* Pairs that blend cleanly (opposites like blue and gold turn gray in the middle). */
  var PAIRS = [[0, 1], [1, 2], [2, 3], [3, 8], [4, 8], [8, 5], [5, 6], [6, 7], [7, 1], [0, 7]];
  function twoColors(r) { var p = pick(r, PAIRS); return r() < 0.5 ? [PAL[p[0]], PAL[p[1]]] : [PAL[p[1]], PAL[p[0]]]; }
  function mix(a, b, t) { return [Math.round(a[0] + (b[0] - a[0]) * t), Math.round(a[1] + (b[1] - a[1]) * t), Math.round(a[2] + (b[2] - a[2]) * t)]; }
  function ease(t) { t = Math.max(0, Math.min(1, t)); return t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t); }
  function linePoints(x0, y0, x1, y1) {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    var out = [], dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1, e = dx + dy;
    for (;;) {
      out.push([x0, y0]);
      if (x0 === x1 && y0 === y1) return out;
      var e2 = 2 * e;
      if (e2 >= dy) { e += dy; x0 += sx; }
      if (e2 <= dx) { e += dx; y0 += sy; }
    }
  }
  /* The lit cells of text in the board font: [x, y] of each s x s block, left to right. */
  function cells(text, x, y, s) {
    var out = [];
    for (var i = 0; i < text.length; i++) {
      var g = FONT_3X5.glyphs[text[i].toUpperCase()];
      if (!g) continue;
      for (var row = 0; row < 5; row++) for (var col = 0; col < 3; col++) {
        if (g[row][col] === "#") out.push([x + (i * 4 + col) * s, y + row * s, i]);
      }
    }
    return out;
  }
  function textWidth(text, s) { return (text.length * 4 - 1) * s; }
  function drawBig(fb, text, x, y, c, s) { cells(text, x, y, s).forEach(function (p) { fb.fillRect(p[0], p[1], s, s, c); }); }

  var ideas = {};

  /* ---------- 1. Assemble: scattered dots fly in and become the name ---------- */
  ideas.assemble = {
    reveal: "tiles",
    init: function (seed) {
      var r = rng(seed), s = 3, x0 = Math.floor((W - textWidth(NAME, s)) / 2), y0 = 24;
      var ends = twoColors(r), from = pick(r, ["edges", "everywhere", "center", "below"]);
      var parts = cells(NAME, x0, y0, s).map(function (c) {
        var sx, sy;
        if (from === "edges") { var side = irand(r, 0, 3); sx = side < 2 ? irand(r, 0, W - 3) : (side === 2 ? -4 : W + 1); sy = side >= 2 ? irand(r, 0, H - 3) : (side === 0 ? -4 : H + 1); }
        else if (from === "center") { sx = 62 + irand(r, -3, 3); sy = 30 + irand(r, -2, 2); }
        else if (from === "below") { sx = c[0] + irand(r, -20, 20); sy = H + irand(r, 2, 30); }
        else { sx = irand(r, 0, W - 3); sy = irand(r, 0, H - 3); }
        return { sx: sx, sy: sy, tx: c[0], ty: c[1], delay: irand(r, 0, 12), dur: 8 + irand(r, 0, 8),
          fly: pick(r, PAL), land: mix(ends[0], ends[1], (c[0] - x0) / textWidth(NAME, s)) };
      });
      var last = 0;
      parts.forEach(function (p) { last = Math.max(last, p.delay + p.dur); });
      return { parts: parts, end: last + 12, from: from };
    },
    step: function (fb, s, f) {
      s.parts.forEach(function (p) {
        var t = (f - p.delay) / p.dur, e = ease(t);
        var x = Math.round(p.sx + (p.tx - p.sx) * e), y = Math.round(p.sy + (p.ty - p.sy) * e);
        fb.fillRect(x, y, 3, 3, t >= 1 ? p.land : p.fly);
      });
      return f >= s.end;
    }
  };

  /* ---------- 2. Circuit: traces grow in from the edges to a chip, then the name lights ---------- */
  ideas.circuit = {
    reveal: "wipe",
    init: function (seed) {
      var r = rng(seed), CX0 = 24, CX1 = 103, CY0 = 22, CY1 = 41;
      var pins = [];
      for (var px = 28; px <= 100; px += 8) { pins.push([px, CY0 - 1, "top"]); pins.push([px, CY1 + 1, "bottom"]); }
      [27, 31, 36].forEach(function (py) { pins.push([CX0 - 1, py, "left"]); pins.push([CX1 + 1, py, "right"]); });
      shuffle(r, pins);
      var use = pins.slice(0, irand(r, 12, 18)), colors = twoColors(r), traces = [];
      use.forEach(function (pin) {
        var px = pin[0], py = pin[1], pts = [];
        if (pin[2] === "top" || pin[2] === "bottom") {
          var down = pin[2] === "top", ey = down ? 0 : H - 1, sx = Math.max(1, Math.min(W - 2, px + irand(r, -34, 34)));
          var m = down ? irand(r, 2, 10) : H - 1 - irand(r, 2, 10), dir = down ? 1 : -1, x = sx, y = m;
          pts = pts.concat(linePoints(sx, ey, sx, m));
          while (x !== px && (down ? y < py - 2 : y > py + 2)) { x += px > x ? 1 : -1; y += dir; pts.push([x, y]); }
          if (x !== px) pts = pts.concat(linePoints(x, y, px, y).slice(1));
          pts = pts.concat(linePoints(px, y, px, py).slice(1));
        } else {
          var right = pin[2] === "left", ex = right ? 0 : W - 1, sy = Math.max(1, Math.min(H - 2, py + irand(r, -26, 26)));
          var mx = right ? irand(r, 2, 10) : W - 1 - irand(r, 2, 10), dx = right ? 1 : -1, xx = mx, yy = sy;
          pts = pts.concat(linePoints(ex, sy, mx, sy));
          while (yy !== py && (right ? xx < px - 2 : xx > px + 2)) { yy += py > yy ? 1 : -1; xx += dx; pts.push([xx, yy]); }
          if (yy !== py) pts = pts.concat(linePoints(xx, yy, xx, py).slice(1));
          pts = pts.concat(linePoints(xx, py, px, py).slice(1));
        }
        traces.push({ pts: pts, delay: irand(r, 0, 10), speed: irand(r, 3, 5), c: r() < 0.5 ? colors[0] : colors[1] });
      });
      var arrive = 0;
      traces.forEach(function (t) { t.done = t.delay + Math.ceil(t.pts.length / t.speed); arrive = Math.max(arrive, t.done); });
      return { traces: traces, chip: [CX0, CY0, CX1, CY1], arrive: arrive, name: colors[r() < 0.5 ? 0 : 1], end: arrive + NAME.length + 14 };
    },
    step: function (fb, s, f) {
      s.traces.forEach(function (t) {
        var n = Math.max(0, Math.min(t.pts.length, (f - t.delay) * t.speed));
        for (var i = 0; i < n; i++) fb.setPixel(t.pts[i][0], t.pts[i][1], i >= n - 2 && n < t.pts.length ? WHITE : t.c);
        if (n >= t.pts.length) { var p = t.pts[t.pts.length - 1]; fb.fillRect(p[0] - 1, p[1] - 1, 3, 3, t.c); }
      });
      if (f >= s.arrive) {
        var c = s.chip;
        fb.fillRect(c[0], c[1], c[2] - c[0] + 1, 1, WHITE); fb.fillRect(c[0], c[3], c[2] - c[0] + 1, 1, WHITE);
        fb.fillRect(c[0], c[1], 1, c[3] - c[1] + 1, WHITE); fb.fillRect(c[2], c[1], 1, c[3] - c[1] + 1, WHITE);
        var shown = Math.min(NAME.length, f - s.arrive);
        drawBig(fb, NAME.slice(0, shown), Math.floor((W - textWidth(NAME, 2)) / 2), 27, s.name, 2);
      }
      return f >= s.end;
    }
  };

  /* ---------- 3. Spirograph: two random curves, one per panel ---------- */
  function gcd(a, b) { return b ? gcd(b, a % b) : a; }
  ideas.spiro = {
    reveal: "iris",
    init: function (seed) {
      var r = rng(seed), colors = twoColors(r), figs = [];
      [32, 96].forEach(function (cx, k) {
        var R, rr;
        do { R = irand(r, 5, 11); rr = irand(r, 2, R - 1); } while (gcd(R, rr) !== 1 || R - rr === rr);
        var d = rr * (0.6 + r() * 0.8), size = 29 / (R - rr + d), loops = rr, n = 60 * loops;
        var pts = [];
        for (var i = 0; i <= n; i++) {
          var t = 2 * Math.PI * loops * i / n, q = (R - rr) / rr * t;
          pts.push([cx + size * ((R - rr) * Math.cos(t) + d * Math.cos(q)), 32 + size * ((R - rr) * Math.sin(t) - d * Math.sin(q))]);
        }
        figs.push({ pts: pts, c0: colors[k], c1: colors[1 - k], perFrame: Math.ceil(pts.length / 34) });
      });
      return { figs: figs, end: 34 + 10 };
    },
    step: function (fb, s, f) {
      s.figs.forEach(function (g) {
        var n = Math.min(g.pts.length - 1, f * g.perFrame);
        for (var i = 1; i <= n; i++) {
          var a = g.pts[i - 1], b = g.pts[i], c = mix(g.c0, g.c1, i / g.pts.length);
          linePoints(a[0], a[1], b[0], b[1]).forEach(function (p) { fb.setPixel(p[0], p[1], c); });
        }
        if (n < g.pts.length - 1) fb.fillRect(Math.round(g.pts[n][0]) - 1, Math.round(g.pts[n][1]) - 1, 3, 3, WHITE);
      });
      return f >= s.end;
    }
  };

  /* ---------- 4. Tile wave: squares pop on in a random wave, then flip into the first screen ---------- */
  ideas.tiles = {
    reveal: "own",
    init: function (seed) {
      var r = rng(seed), kind = pick(r, ["diagonal", "ripple", "spiral", "columns", "scatter"]), colors = twoColors(r);
      var ox = irand(r, 0, 15), oy = irand(r, 0, 7), corner = irand(r, 0, 3), tiles = [];
      for (var ty = 0; ty < 8; ty++) for (var tx = 0; tx < 16; tx++) {
        var key;
        if (kind === "diagonal") key = (corner & 1 ? 15 - tx : tx) + (corner & 2 ? 7 - ty : ty) * 1.5;
        else if (kind === "ripple") key = Math.sqrt((tx - ox) * (tx - ox) + (ty - oy) * (ty - oy) * 2.2);
        else if (kind === "spiral") { var ring = Math.min(tx, ty, 15 - tx, 7 - ty); key = ring * 100 + Math.atan2(ty - 3.5, tx - 7.5) * 10; }
        else if (kind === "columns") key = tx * 3 + r() * 6 + ty * 0.3;
        else key = r();
        tiles.push({ x: tx * 8, y: ty * 8, key: key });
      }
      var keys = tiles.map(function (t) { return t.key; }), lo = Math.min.apply(null, keys), hi = Math.max.apply(null, keys);
      tiles.forEach(function (t) { t.k = (t.key - lo) / ((hi - lo) || 1); t.at = Math.round(t.k * 22); t.c = mix(colors[0], colors[1], t.k); });
      return { tiles: tiles, kind: kind, out: 22 + 3 + 8, end: 22 + 3 + 8 + 22 + 4 };
    },
    step: function (fb, s, f, next) {
      s.tiles.forEach(function (t) {
        var age = f - t.at, back = f - s.out - t.at;
        if (back >= 3) { copyRect(fb, next, t.x, t.y, 8, 8); return; }
        var size = back >= 0 ? [4, 2, 0][back] : age < 0 ? 0 : [2, 4, 6][Math.min(age, 2)];
        if (size) fb.fillRect(t.x + 4 - size / 2, t.y + 4 - size / 2, size, size, t.c);
      });
      return f >= s.end;
    }
  };

  /* ---------- 5. Growth: a few random trees grow up from the bottom and blossom ---------- */
  ideas.growth = {
    reveal: "tiles",
    init: function (seed) {
      var r = rng(seed), segs = [], blooms = [], n = irand(r, 2, 3), colors = twoColors(r), bark = [255, 190, 120];
      var xs = n === 2 ? [irand(r, 24, 50), irand(r, 78, 104)] : [irand(r, 14, 34), irand(r, 54, 74), irand(r, 94, 114)];
      var tips = xs.map(function (x, k) { return { x: x, y: H - 1, a: -Math.PI / 2 + (r() - 0.5) * 0.3, left: irand(r, 14, 20), len: 18, depth: 0, f: irand(r, 0, 4), c: colors[k % 2] }; });
      var maxD = irand(r, 4, 5);
      while (tips.length) {
        var t = tips.shift();
        var nx = t.x + Math.cos(t.a) * 1.6, ny = t.y + Math.sin(t.a) * 1.6;
        if (nx < 0 || nx > W - 1 || ny < 1 || ny > H - 1) { t.left = 0; } else {
          segs.push({ x0: t.x, y0: t.y, x1: nx, y1: ny, f: t.f, c: mix(bark, t.c, Math.min(1, t.depth / maxD)) });
          t.x = nx; t.y = ny; t.a += (r() - 0.5) * 0.25; t.left -= 1.6; t.f += 1;
        }
        if (t.left > 0) { tips.push(t); continue; }
        if (t.depth < maxD) {
          var kids = r() < 0.25 ? 3 : 2;
          for (var k = 0; k < kids; k++) {
            var spread = (k - (kids - 1) / 2) * (0.45 + r() * 0.35);
            tips.push({ x: t.x, y: t.y, a: t.a + spread, left: t.len * (0.55 + r() * 0.2), len: t.len * 0.72, depth: t.depth + 1, f: t.f, c: t.c });
          }
        } else blooms.push({ x: Math.round(t.x), y: Math.round(t.y), f: t.f + irand(r, 1, 4), c: r() < 0.5 ? colors[0] : colors[1] });
      }
      var last = 0;
      segs.forEach(function (sg) { last = Math.max(last, sg.f); });
      blooms.forEach(function (b) { last = Math.max(last, b.f); });
      return { segs: segs, blooms: blooms, end: last + 12 };
    },
    step: function (fb, s, f) {
      s.segs.forEach(function (sg) {
        if (sg.f <= f) linePoints(sg.x0, sg.y0, sg.x1, sg.y1).forEach(function (p) { fb.setPixel(p[0], p[1], sg.c); });
      });
      s.blooms.forEach(function (b) {
        if (b.f > f) return;
        fb.setPixel(b.x, b.y, b.c);
        if (f - b.f >= 1) { fb.setPixel(b.x - 1, b.y, b.c); fb.setPixel(b.x + 1, b.y, b.c); fb.setPixel(b.x, b.y - 1, b.c); fb.setPixel(b.x, b.y + 1, b.c); }
        if (f - b.f >= 2) fb.setPixel(b.x, b.y, WHITE);
      });
      return f >= s.end;
    }
  };

  /* ---------- 6. Power on: a dot, a line, static, and the first screen comes out of the static ---------- */
  ideas.poweron = {
    reveal: "own",
    init: function (seed) {
      var r = rng(seed), colors = shuffle(r, PAL.slice()).slice(0, 3), order = [];
      for (var i = 0; i < 32 * 16; i++) order.push(i);
      shuffle(r, order);
      var when = new Array(512);
      order.forEach(function (b, i) { when[b] = 24 + Math.floor(i / 512 * 14); });
      return { colors: colors, when: when, seed: seed, end: 24 + 14 + 3 };
    },
    step: function (fb, s, f, next) {
      if (f < 3) { var k = f + 1; fb.fillRect(64 - k, 31, 2 * k, 2, WHITE); fb.fillRect(63, 32 - k, 2, 2 * k, WHITE); return false; }
      if (f < 8) { var half = Math.round(64 * (f - 2) / 5); fb.fillRect(64 - half, 31, 2 * half, 2, WHITE); return false; }
      var open = f < 14 ? Math.round(32 * (f - 7) / 6) : 32, nr = rng(s.seed * 31 + f);
      for (var b = 0; b < 512; b++) {
        var bx = (b % 32) * 4, by = Math.floor(b / 32) * 4;
        if (Math.abs(by + 2 - 32) > open) continue;
        if (f >= s.when[b]) { copyRect(fb, next, bx, by, 4, 4); continue; }
        if (nr() < 0.55) fb.fillRect(bx, by, 4, 4, s.colors[Math.floor(nr() * 3)]);
      }
      return f >= s.end;
    }
  };

  /* ---------- 7. Drop: the letters fall in and bounce, a shine passes, they fall away ---------- */
  ideas.drop = {
    reveal: "rows",
    init: function (seed) {
      var r = rng(seed), s = 3, x0 = Math.floor((W - textWidth(NAME, s)) / 2), colors = twoColors(r), order = pick(r, ["left", "right", "random", "middle"]);
      var idx = NAME.split("").map(function (_, i) { return i; });
      if (order === "right") idx.reverse();
      if (order === "random") shuffle(r, idx);
      if (order === "middle") idx.sort(function (a, b) { return Math.abs(a - 4) - Math.abs(b - 4); });
      var letters = NAME.split("").map(function (ch, i) {
        return { ch: ch, x: x0 + i * 4 * s, start: idx.indexOf(i) * 2 + irand(r, 0, 2), c: mix(colors[0], colors[1], i / (NAME.length - 1)), out: irand(r, 0, 6) };
      });
      var landed = 0;
      letters.forEach(function (l) { l.path = fall(-16, 24, 6); landed = Math.max(landed, l.start + l.path.length); });
      return { letters: letters, s: s, shine: landed + 2, leave: landed + 2 + 11, end: landed + 2 + 11 + 3 };
    },
    step: function (fb, s, f) {
      s.letters.forEach(function (l) {
        var i = f - l.start, y;
        if (i < 0) return;
        y = i < l.path.length ? l.path[i] : 24;
        var o = f - s.leave - l.out;
        if (o > 0) y = 24 + Math.round(0.9 * o * o);
        if (y > H) return;
        var sx = (f - s.shine) * 10 - 20, inShine = f >= s.shine && l.x + 9 > sx && l.x < sx + 12 && o <= 0;
        drawBig(fb, l.ch, l.x, y, inShine ? WHITE : l.c, s.s);
      });
      return f >= s.end;
    }
  };
  /* A drop with gravity and two small bounces: the y of each step, ending at rest. */
  function fall(y0, rest, startVy) {
    var out = [], y = y0, vy = startVy, bounces = 0;
    while (out.length < 60) {
      vy += 1.6; y += vy;
      if (y >= rest) { y = rest; vy = -vy * 0.38; bounces++; if (bounces > 2 || Math.abs(vy) < 1.2) { out.push(rest); break; } }
      out.push(Math.round(y));
    }
    return out;
  }

  /* ================= Round 2: nature (owner 2026-12-17: "more natural vibes", liked Growth) ================= */
  var GREENS = [[40, 200, 0], [0, 160, 40], [120, 220, 0]];
  var BARK = [255, 190, 120];
  var PINK = [255, 40, 90], SOFT_PINK = [255, 120, 160], CYAN = [0, 190, 220], BLUE = [0, 110, 255];
  function ellipsePoints(cx, cy, rx, ry) {
    var out = [], n = Math.max(12, Math.round(2 * Math.PI * Math.max(rx, ry)));
    for (var i = 0; i < n; i++) { var a = 2 * Math.PI * i / n; out.push([Math.round(cx + rx * Math.cos(a)), Math.round(cy + ry * Math.sin(a)), a]); }
    return out;
  }
  /* Smooth wandering: a sum of three sines with random speeds and phases. */
  function wander(r, amp) {
    var w = [0.03 + r() * 0.05, 0.07 + r() * 0.08, 0.15 + r() * 0.1], p = [r() * 6.28, r() * 6.28, r() * 6.28];
    return function (t) { return amp * (0.6 * Math.sin(w[0] * t + p[0]) + 0.3 * Math.sin(w[1] * t + p[1]) + 0.1 * Math.sin(w[2] * t + p[2])); };
  }
  /* Trees that grow up from the bottom: segments with the step they appear on, and the branch tips. */
  function growTrees(r) {
    var segs = [], ends = [], n = irand(r, 2, 3), maxD = irand(r, 4, 5);
    var xs = n === 2 ? [irand(r, 24, 50), irand(r, 78, 104)] : [irand(r, 14, 34), irand(r, 54, 74), irand(r, 94, 114)];
    var tips = xs.map(function (x) { return { x: x, y: H - 1, a: -Math.PI / 2 + (r() - 0.5) * 0.3, left: irand(r, 14, 20), len: 18, depth: 0, f: irand(r, 0, 4) }; });
    while (tips.length) {
      var t = tips.shift();
      var nx = t.x + Math.cos(t.a) * 1.6, ny = t.y + Math.sin(t.a) * 1.6;
      if (nx < 0 || nx > W - 1 || ny < 1 || ny > H - 1) t.left = 0;
      else { segs.push({ x0: t.x, y0: t.y, x1: nx, y1: ny, f: t.f, depth: t.depth }); t.x = nx; t.y = ny; t.a += (r() - 0.5) * 0.25; t.left -= 1.6; t.f += 1; }
      if (t.left > 0) { tips.push(t); continue; }
      if (t.depth < maxD) {
        var kids = r() < 0.25 ? 3 : 2;
        for (var k = 0; k < kids; k++) {
          var spread = (k - (kids - 1) / 2) * (0.45 + r() * 0.35);
          tips.push({ x: t.x, y: t.y, a: t.a + spread, left: t.len * (0.55 + r() * 0.2), len: t.len * 0.72, depth: t.depth + 1, f: t.f });
        }
      } else ends.push({ x: Math.round(t.x), y: Math.round(t.y), f: t.f });
    }
    var last = 0;
    segs.forEach(function (sg) { last = Math.max(last, sg.f); });
    return { segs: segs, ends: ends, maxD: maxD, last: last };
  }

  /* ---------- 8. Seasons: the trees, dressed for a season (on the board: the real one, by the date) ---------- */
  ideas.seasons = {
    reveal: "tiles",
    init: function (seed) {
      var r = rng(seed), season = pick(r, ["spring", "summer", "autumn", "winter"]), t = growTrees(r);
      var twig = { spring: [120, 220, 0], summer: [0, 160, 40], autumn: [255, 100, 0], winter: [170, 170, 190] }[season];
      var trunk = season === "winter" ? [170, 170, 190] : BARK;
      var lines = t.segs.map(function (sg) { return { pts: linePoints(sg.x0, sg.y0, sg.x1, sg.y1), f: sg.f, c: mix(trunk, twig, Math.min(1, sg.depth / t.maxD)) }; });
      var dots = [], end = t.last;   // dots: { x, y, f, c, fall: { at, path } }
      if (season === "spring") {
        t.ends.forEach(function (e) {
          if (r() < 0.35) return;
          var c = pick(r, [PINK, SOFT_PINK, WHITE]), at = e.f + irand(r, 1, 6);
          dots.push({ x: e.x, y: e.y, f: at, c: WHITE });
          [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(function (d) { dots.push({ x: e.x + d[0], y: e.y + d[1], f: at + 1, c: c }); });
          end = Math.max(end, at + 1);
        });
      } else if (season === "summer" || season === "autumn") {
        var leafs = season === "summer" ? GREENS : [[255, 100, 0], [255, 0, 0], [230, 160, 0]];
        t.ends.forEach(function (e) {
          var k = irand(r, 3, 6);
          for (var i = 0; i < k; i++) {
            var d = { x: e.x + irand(r, -2, 2), y: e.y + irand(r, -2, 1), f: e.f + irand(r, 1, 5), c: pick(r, leafs) };
            end = Math.max(end, d.f);
            dots.push(d);
          }
        });
        if (season === "autumn") {
          dots.forEach(function (d) {
            if (r() > 0.3) return;
            var at = t.last + irand(r, 2, 14), ph = r() * 6.28, path = [], y = d.y, k = 0;
            while (y < H - 1) { k++; y = d.y + Math.floor(k * 0.7); path.push([d.x + Math.round(Math.sin(k * 0.45 + ph) * 1.5), Math.min(H - 1, y)]); }
            d.fall = { at: at, path: path };
            end = Math.max(end, at + path.length);
          });
        }
      } else {
        var occ = {};
        lines.forEach(function (l) { l.pts.forEach(function (p) { occ[p[0] + "," + p[1]] = 1; }); });
        var flakes = [];
        for (var i = 0; i < 90; i++) flakes.push({ at: t.last - 16 + irand(r, 0, 26), x0: irand(r, 0, W - 1), sp: 0.6 + r() * 0.5, ph: r() * 6.28 });
        flakes.sort(function (a, b) { return a.at - b.at; });
        flakes.forEach(function (fl) {
          var path = [];
          for (var k = 0; k < 200; k++) {
            var x = Math.max(0, Math.min(W - 1, fl.x0 + Math.round(Math.sin(k * 0.3 + fl.ph) * 1.2))), y = Math.floor(k * fl.sp) - 1;
            path.push([x, y]);
            if (y >= H - 1 || occ[x + "," + (y + 1)]) { occ[x + "," + y] = 1; break; }
          }
          fl.path = path;
          end = Math.max(end, fl.at + path.length);
        });
        dots = flakes.map(function (fl) { return { flake: fl, c: WHITE }; });
      }
      return { lines: lines, dots: dots, end: Math.min(end, t.last + 30) + 6, label: season };
    },
    step: function (fb, s, f) {
      s.lines.forEach(function (l) { if (l.f <= f) l.pts.forEach(function (p) { fb.setPixel(p[0], p[1], l.c); }); });
      s.dots.forEach(function (d) {
        if (d.flake) {
          var k = f - d.flake.at;
          if (k < 0) return;
          var p = d.flake.path[Math.min(k, d.flake.path.length - 1)];
          if (p[1] >= 0) fb.setPixel(p[0], p[1], d.c);
          return;
        }
        if (d.f > f) return;
        if (d.fall && f >= d.fall.at) { var q = d.fall.path[Math.min(f - d.fall.at, d.fall.path.length - 1)]; fb.setPixel(q[0], q[1], d.c); return; }
        fb.setPixel(d.x, d.y, d.c);
      });
      return f >= s.end;
    }
  };

  /* ---------- 9. Meadow: grass sprouts and sways, flowers bloom, a butterfly crosses ---------- */
  ideas.meadow = {
    reveal: "wipe",
    init: function (seed) {
      var r = rng(seed), blades = [], flowers = [], x;
      for (x = 0; x < W; x += irand(r, 1, 2)) blades.push({ x: x, h: irand(r, 2, 8), d: irand(r, 0, 10), lean: pick(r, [-1, 0, 0, 1]), c: pick(r, GREENS) });
      var colors = shuffle(r, [PINK, [180, 0, 200], [255, 0, 0], WHITE, [230, 160, 0], BLUE, SOFT_PINK]);
      var xs = [], tries = 0;
      while (xs.length < irand(r, 6, 9) && tries++ < 200) { x = irand(r, 4, W - 5); if (xs.every(function (o) { return Math.abs(o - x) >= 10; })) xs.push(x); }
      xs.forEach(function (fx, i) {
        var h = irand(r, 14, 34), d = irand(r, 4, 16);
        flowers.push({ x: fx, h: h, d: d, curve: (r() - 0.5) * 6, c: colors[i % colors.length], mid: pick(r, [[230, 160, 0], [255, 100, 0], WHITE]),
          kind: pick(r, ["daisy", "daisy", "tulip"]), bloom: d + Math.ceil(h / 2) + irand(r, 1, 3) });
      });
      var lastBloom = 0;
      flowers.forEach(function (fl) { lastBloom = Math.max(lastBloom, fl.bloom); });
      var fly = { at: lastBloom + 2, dir: r() < 0.5 ? 1 : -1, y: irand(r, 12, 24), wob: wander(r, 7), c: pick(r, [[255, 100, 0], BLUE, WHITE, PINK]) };
      return { blades: blades, flowers: flowers, fly: fly, end: fly.at + 28 };
    },
    step: function (fb, s, f) {
      s.blades.forEach(function (b) {
        var k = Math.max(0, Math.min(b.h, f - b.d)), sway = f - b.d >= b.h ? Math.round(Math.sin(f * 0.35 + b.x * 0.15)) : 0;
        for (var j = 0; j < k; j++) fb.setPixel(b.x + (j >= b.h - 2 ? b.lean + sway : 0), H - 1 - j, b.c);
      });
      s.flowers.forEach(function (fl) {
        var k = Math.max(0, Math.min(fl.h, (f - fl.d) * 2)), topX = fl.x, topY = H - 1 - fl.h;
        for (var j = 0; j <= k; j++) fb.setPixel(fl.x + Math.round(fl.curve * (j / fl.h) * (j / fl.h)), H - 1 - j, [0, 160, 40]);
        topX = fl.x + Math.round(fl.curve);
        var b = f - fl.bloom;
        if (b < 0) return;
        if (b === 0) { fb.setPixel(topX, topY - 1, [120, 220, 0]); return; }
        if (fl.kind === "tulip") {
          [[-1, -1], [1, -1], [-1, -2], [0, -2], [1, -2], [-2, -3], [0, -3], [2, -3]].slice(0, b === 1 ? 5 : 8).forEach(function (p) { fb.setPixel(topX + p[0], topY + p[1], fl.c); });
          return;
        }
        var petals = b === 1 ? [[-1, 0], [1, 0], [0, -1], [0, 1]] : [[-1, 0], [1, 0], [0, -1], [0, 1], [-2, 0], [2, 0], [0, -2], [0, 2], [-1, -1], [1, -1], [-1, 1], [1, 1]];
        petals.forEach(function (p) { fb.setPixel(topX + p[0], topY - 2 + p[1], fl.c); });
        fb.setPixel(topX, topY - 2, fl.mid);
      });
      var fy = s.fly, t = f - fy.at;
      if (t >= 0 && t < 28) {
        var bx = fy.dir > 0 ? -4 + t * 5 : W + 3 - t * 5, by = Math.round(fy.y + fy.wob(t * 3)), open = t % 2 === 0;
        fb.setPixel(bx, by, WHITE);
        (open ? [[-1, -1], [1, -1], [-2, -1], [2, -1], [-1, 0], [1, 0]] : [[-1, -1], [1, -1]]).forEach(function (p) { fb.setPixel(bx + p[0], by + p[1], fy.c); });
      }
      return f >= s.end;
    }
  };

  /* ---------- 10. Sunrise: hill ridges draw in, stars fade, the sun comes up, birds cross ---------- */
  ideas.sunrise = {
    reveal: "rows",
    init: function (seed) {
      var r = rng(seed), ridges = [], bases = [33, 44, 55], amps = [7, 5, 3], colors = [[120, 60, 220], [0, 160, 120], [40, 200, 0]];
      bases.forEach(function (base, k) {
        var w = wander(r, amps[k]), w2 = wander(r, amps[k] * 0.4), ys = [];
        for (var x = 0; x < W; x++) ys.push(Math.round(base + w(x * 1.6) + w2(x * 5)));
        if (k) for (var x2 = 0; x2 < W; x2++) ys[x2] = Math.max(ys[x2], ridges[k - 1].ys[x2] + 3);
        ridges.push({ ys: ys, c: colors[k], at: 2 + k * 5 });
      });
      var pines = [];
      for (var i = 0, n = irand(r, 5, 10); i < n; i++) { var px = irand(r, 2, W - 3); pines.push({ x: px, y: ridges[2].ys[px], h: irand(r, 3, 6) }); }
      var stars = [];
      for (i = 0; i < 28; i++) { var sx = irand(r, 0, W - 1); stars.push({ x: sx, y: irand(r, 0, Math.max(0, ridges[0].ys[sx] - 4)), gone: 22 + irand(r, 0, 14), tw: irand(r, 0, 9) }); }
      var sunX = irand(r, 24, 104), birds = [];
      for (i = 0, n = irand(r, 2, 4); i < n; i++) birds.push({ at: 32 + irand(r, 0, 10), y: irand(r, 5, 18), dir: r() < 0.5 ? 1 : -1, sp: irand(r, 2, 3) });
      return { ridges: ridges, pines: pines, stars: stars, sun: { x: sunX, from: ridges[0].ys[sunX] + 6, to: ridges[0].ys[sunX] - 12 }, birds: birds, end: 60 };
    },
    step: function (fb, s, f) {
      s.stars.forEach(function (st) { if (f < st.gone && (f + st.tw) % 7 !== 0) fb.setPixel(st.x, st.y, WHITE); });
      var t = Math.max(0, Math.min(1, (f - 14) / 26)), sy = Math.round(s.sun.from + (s.sun.to - s.sun.from) * ease(t)), sc = t < 0.5 ? mix([255, 0, 0], [255, 100, 0], t * 2) : mix([255, 100, 0], [230, 160, 0], t * 2 - 1);
      var far = s.ridges[0].ys;
      if (f >= 12) for (var y = -5; y <= 5; y++) for (var x = -5; x <= 5; x++) {
        if (x * x + y * y > 26) continue;
        var px = s.sun.x + x, py = sy + y;
        if (px >= 0 && px < W && py < far[px]) fb.setPixel(px, py, sc);
      }
      if (t >= 1) for (var k = 0; k < 8; k++) {
        var a = k * Math.PI / 4, len = (f + k) % 4 < 2 ? 2 : 1;
        for (var j = 0; j < len; j++) { var rx = Math.round(s.sun.x + Math.cos(a) * (7 + j)), ry = Math.round(sy + Math.sin(a) * (7 + j)); if (rx >= 0 && rx < W && ry < far[Math.max(0, Math.min(W - 1, rx))]) fb.setPixel(rx, ry, sc); }
      }
      s.ridges.forEach(function (rg) {
        var upto = Math.min(W - 1, (f - rg.at) * 12);
        for (var x = 0; x <= upto; x++) {
          fb.setPixel(x, rg.ys[x], rg.c);
          if (x && Math.abs(rg.ys[x] - rg.ys[x - 1]) > 1) linePoints(x - 1, rg.ys[x - 1], x, rg.ys[x]).forEach(function (p) { fb.setPixel(p[0], p[1], rg.c); });
        }
      });
      if (f >= s.ridges[2].at + 11) s.pines.forEach(function (p) {
        for (var j = 1; j <= p.h; j++) { var half = Math.floor((p.h - j) / 2); fb.fillRect(p.x - half, p.y - j, 2 * half + 1, 1, [0, 160, 40]); }
      });
      s.birds.forEach(function (b) {
        var k = f - b.at;
        if (k < 0) return;
        var bx = b.dir > 0 ? -3 + k * b.sp : W + 2 - k * b.sp, up = k % 3 === 0;
        fb.setPixel(bx, b.y, [170, 170, 190]);
        fb.setPixel(bx - 1, b.y - (up ? 1 : 0), [170, 170, 190]); fb.setPixel(bx + 1, b.y - (up ? 1 : 0), [170, 170, 190]);
        fb.setPixel(bx - 2, b.y - (up ? 2 : 0), [170, 170, 190]); fb.setPixel(bx + 2, b.y - (up ? 2 : 0), [170, 170, 190]);
      });
      return f >= s.end;
    }
  };

  /* ---------- 11. Rain on a pond: ripples spread around lily pads, then a lotus opens ---------- */
  ideas.pond = {
    reveal: "iris",
    init: function (seed) {
      var r = rng(seed), pads = [], drops = [], i;
      for (i = 0; i < irand(r, 2, 3); i++) { var rx = irand(r, 5, 8); pads.push({ x: irand(r, 12, W - 13), y: irand(r, 14, 54), rx: rx, ry: Math.ceil(rx / 2), notch: r() * 6.28 }); }
      for (i = 0; i < irand(r, 12, 18); i++) drops.push({ x: irand(r, 6, W - 7), y: irand(r, 4, 59), at: irand(r, 0, 32), max: irand(r, 6, 13), c: pick(r, [CYAN, BLUE, [120, 200, 255]]) });
      var lotus = pads[irand(r, 0, pads.length - 1)];
      return { pads: pads, drops: drops, lotus: { x: lotus.x, y: lotus.y - 1, at: 40, c: pick(r, [PINK, SOFT_PINK, WHITE]) }, end: 50 };
    },
    step: function (fb, s, f) {
      s.drops.forEach(function (d) {
        var age = f - d.at;
        if (age < 0) return;
        if (age < 2) fb.setPixel(d.x, d.y, WHITE);
        [age, age - 3].forEach(function (rad, k) {
          if (rad < 1 || rad > d.max - k * 3) return;
          var c = rad > d.max * 0.6 ? BLUE : d.c;
          ellipsePoints(d.x, d.y, rad * 1.8, rad * 0.8).forEach(function (p) { fb.setPixel(p[0], p[1], c); });
        });
      });
      s.pads.forEach(function (p) {
        ellipsePoints(p.x, p.y, p.rx, p.ry).forEach(function (q) {
          var da = Math.abs(((q[2] - p.notch + 9.42) % 6.28) - 3.14);
          if (da > 0.35) fb.setPixel(q[0], q[1], [40, 200, 0]);
        });
      });
      var lt = f - s.lotus.at;
      if (lt >= 0) {
        var L = s.lotus, petals = [[0, 0], [0, -1]];
        if (lt >= 1) petals = petals.concat([[-1, -1], [1, -1], [0, -2]]);
        if (lt >= 2) petals = petals.concat([[-2, 0], [2, 0], [-2, -1], [2, -1], [-1, -2], [1, -2]]);
        petals.forEach(function (q) { fb.setPixel(L.x + q[0], L.y + q[1], L.c); });
        if (lt >= 2) fb.setPixel(L.x, L.y - 1, [230, 160, 0]);
      }
      return f >= s.end;
    }
  };

  /* ---------- 12. Murmuration: a flock of starlings swirls across at dusk ---------- */
  ideas.flock = {
    reveal: "wipe",
    init: function (seed) {
      var r = rng(seed), birds = [], i;
      for (i = 0; i < 90; i++) birds.push({ th: r() * 6.28, rho: Math.sqrt(r()), w: 0.04 + r() * 0.05, ph: r() * 6.28 });
      var trees = [], x = 0;
      while (x < W) { trees.push({ x: x, h: irand(r, 2, 7) }); x += irand(r, 3, 6); }
      return { birds: birds, cx: wander(r, 26), cy: wander(r, 7), sa: wander(r, 16), sb: wander(r, 7), shear: wander(r, 1.4), dir: r() < 0.5 ? 1 : -1,
        trees: trees, sun: irand(r, 16, 112), end: 62 };
    },
    step: function (fb, s, f) {
      for (var y = -5; y <= 0; y++) for (var x = -6; x <= 6; x++) if (x * x + y * y * 1.4 <= 38) fb.setPixel(s.sun + x, 58 + y, y > -2 ? [255, 0, 0] : [255, 100, 0]);
      s.trees.forEach(function (t, i) {
        var nx = i + 1 < s.trees.length ? s.trees[i + 1] : null;
        linePoints(t.x, 60 - t.h, nx ? nx.x : W - 1, nx ? 60 - nx.h : 60 - t.h).forEach(function (p) { fb.setPixel(p[0], p[1], [0, 120, 40]); });
      });
      var slide = f < 12 ? (12 - f) * 12 : f > 48 ? -(f - 48) * 12 : 0;
      var cx = 64 + s.cx(f * 1.5) - s.dir * slide, cy = 25 + s.cy(f * 1.5), a = 30 + s.sa(f * 2), b = 13 + s.sb(f * 2), sh = s.shear(f * 1.5);
      s.birds.forEach(function (bd, i) {
        var ang = bd.th + bd.w * f, u = bd.rho * Math.cos(ang), v = bd.rho * Math.sin(ang) * (0.6 + 0.4 * Math.sin(f * 0.09 + bd.th));
        fb.setPixel(Math.round(cx + a * u + sh * b * v), Math.round(cy + b * v * 0.9 + Math.sin(f * 0.3 + bd.ph)), [200, 200, 220]);
      });
      return f >= s.end;
    }
  };

  /* ---------- 13. Wildflowers: stems grow, seeds spiral out (the sunflower's golden angle), petals open ---------- */
  var SPECIES = [
    { name: "sunflower", petal: [230, 160, 0], c0: [255, 0, 0], c1: [255, 100, 0], petals: 21, len: 4 },
    { name: "daisy", petal: WHITE, c0: [255, 100, 0], c1: [230, 160, 0], petals: 21, len: 5 },
    { name: "coneflower", petal: PINK, c0: [255, 0, 0], c1: [255, 100, 0], petals: 13, len: 5 },
    { name: "aster", petal: [180, 0, 200], c0: [255, 100, 0], c1: [230, 160, 0], petals: 21, len: 4 },
    { name: "cornflower", petal: BLUE, c0: [180, 0, 200], c1: WHITE, petals: 13, len: 4 }];
  ideas.flowers = {
    reveal: "tiles",
    init: function (seed) {
      var r = rng(seed), n = irand(r, 1, 3), xs = n === 1 ? [irand(r, 44, 84)] : n === 2 ? [irand(r, 24, 44), irand(r, 84, 104)] : [irand(r, 18, 24), irand(r, 60, 68), irand(r, 104, 110)];
      var kinds = shuffle(r, SPECIES.slice()), list = [], end = 0;
      xs.forEach(function (x, i) {
        var sp = kinds[i], R = n === 1 ? irand(r, 9, 12) : n === 2 ? irand(r, 7, 10) : irand(r, 5, 7), cy = irand(r, R + sp.len + 2, 30), rot = r() * 6.28, d = irand(r, 0, 6);
        var stemTop = cy + R + 1, stemFrames = Math.ceil((H - 1 - stemTop) / 3), seedsAt = d + stemFrames, N = Math.round((R / 0.85) * (R / 0.85));
        var seeds = [];
        for (var k = 0; k < N; k++) {
          var rad = 0.85 * Math.sqrt(k), ang = k * 2.39996 + rot;
          seeds.push({ x: Math.round(x + rad * Math.cos(ang)), y: Math.round(cy + rad * Math.sin(ang)), f: seedsAt + Math.floor(k / N * 14), c: mix(sp.c0, sp.c1, k / N) });
        }
        var petals = [], petalsAt = seedsAt + 15;
        for (k = 0; k < sp.petals; k++) {
          var pa = rot + 2 * Math.PI * k / sp.petals, pts = [];
          for (var j = 1; j <= sp.len; j++) pts.push([Math.round(x + (R + j) * Math.cos(pa)), Math.round(cy + (R + j) * Math.sin(pa))]);
          petals.push({ pts: pts, f: petalsAt + Math.floor(k * 6 / sp.petals) });
        }
        var leaves = [[0.35, -1], [0.6, 1]].map(function (lf) { var ly = Math.round(H - 1 - (H - 1 - stemTop) * lf[0]); return { y: ly, side: lf[1] * (r() < 0.5 ? 1 : -1), f: d + Math.ceil((H - 1 - ly) / 3) + 1 }; });
        list.push({ x: x, cy: cy, R: R, d: d, stemTop: stemTop, seeds: seeds, petals: petals, leaves: leaves, sp: sp });
        end = Math.max(end, petalsAt + 8);
      });
      return { list: list, end: end + 10, label: list.map(function (fl) { return fl.sp.name; }).join(", ") };
    },
    step: function (fb, s, f) {
      s.list.forEach(function (fl) {
        var grown = Math.max(0, Math.min(H - 1 - fl.stemTop, (f - fl.d) * 3));
        for (var j = 0; j <= grown; j++) fb.setPixel(fl.x, H - 1 - j, [0, 160, 40]);
        fl.leaves.forEach(function (lf) { if (f >= lf.f) for (var k = 1; k <= 4; k++) fb.setPixel(fl.x + lf.side * k, lf.y - Math.floor(k / 2), GREENS[0]); });
        fl.seeds.forEach(function (sd) { if (sd.f <= f) fb.setPixel(sd.x, sd.y, sd.c); });
        fl.petals.forEach(function (p) {
          var k = f - p.f;
          if (k < 0) return;
          p.pts.slice(0, k === 0 ? 2 : p.pts.length).forEach(function (q) { fb.setPixel(q[0], q[1], fl.sp.petal); });
        });
      });
      return f >= s.end;
    }
  };

  /* ---------- 14. Fireflies: fireflies blink and drift over a pine tree line under the moon ---------- */
  ideas.fireflies = {
    reveal: "iris",
    init: function (seed) {
      var r = rng(seed), pines = [], flies = [], x = irand(r, -3, 3);
      while (x < W + 4) { pines.push({ x: x, h: irand(r, 10, 24), w: irand(r, 3, 6) }); x += irand(r, 7, 12); }
      for (var i = 0; i < 32; i++) flies.push({ x0: irand(r, 4, W - 5), y0: irand(r, 18, 58), wx: wander(r, 8), wy: wander(r, 4), rise: 0.1 + r() * 0.2,
        start: irand(r, 0, 18), cycle: irand(r, 8, 14), on: irand(r, 2, 4), ph: irand(r, 0, 13) });
      return { pines: pines, flies: flies, moon: { x: pick(r, [irand(r, 8, 22), irand(r, 106, 120)]), y: irand(r, 6, 11) }, end: 58 };
    },
    step: function (fb, s, f) {
      var m = s.moon;
      for (var y = -4; y <= 4; y++) for (var x = -4; x <= 4; x++) {
        if (x * x + y * y > 17) continue;
        if ((x - 2) * (x - 2) + (y + 1) * (y + 1) <= 12) continue;
        fb.setPixel(m.x + x, m.y + y, [255, 220, 150]);
      }
      s.pines.forEach(function (p) {
        var top = H - 1 - p.h, levels = Math.floor(p.h / 3);
        for (var y2 = top; y2 < H; y2++) fb.setPixel(p.x, y2, [0, 120, 40]);
        for (var j = 0; j < levels; j++) {
          var yy = top + 1 + j * 3, ww = 1 + Math.round(j * p.w / Math.max(1, levels - 1));
          linePoints(p.x, yy, p.x - ww, yy + 2).forEach(function (q) { fb.setPixel(q[0], q[1], [0, 120, 40]); });
          linePoints(p.x, yy, p.x + ww, yy + 2).forEach(function (q) { fb.setPixel(q[0], q[1], [0, 120, 40]); });
        }
      });
      s.flies.forEach(function (fl) {
        var t = f - fl.start;
        if (t < 0) return;
        var px = Math.round(fl.x0 + fl.wx(f * 2)), py = Math.round(fl.y0 + fl.wy(f * 2) - t * fl.rise), k = (f + fl.ph) % fl.cycle;
        if (k < fl.on) {
          [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(function (d) { fb.setPixel(px + d[0], py + d[1], [70, 100, 10]); });
          fb.setPixel(px, py, [220, 255, 60]);
        } else if (k === fl.on) fb.setPixel(px, py, [90, 120, 20]);
      });
      return f >= s.end;
    }
  };

  /* ---------- hand-off to the first screen ---------- */
  function copyRect(fb, src, x, y, w, h) {
    for (var yy = Math.max(0, y); yy < Math.min(H, y + h); yy++) for (var xx = Math.max(0, x); xx < Math.min(W, x + w); xx++) {
      var i = (yy * W + xx) * 3;
      fb.pixels[i] = src.pixels[i]; fb.pixels[i + 1] = src.pixels[i + 1]; fb.pixels[i + 2] = src.pixels[i + 2];
    }
  }
  function blank(fb, x, y, w, h) { fb.fillRect(x, y, w, h, [0, 0, 0]); }
  var REVEAL_STEPS = { tiles: 16, wipe: 16, iris: 14, rows: 16 };
  function reveal(kind, fb, next, k, order) {
    if (kind === "tiles") order.slice(0, k * 8).forEach(function (t) { blank(fb, t[0], t[1], 8, 8); copyRect(fb, next, t[0], t[1], 8, 8); });
    else if (kind === "wipe") { blank(fb, 0, 0, k * 8, H); copyRect(fb, next, 0, 0, k * 8, H); fb.fillRect(k * 8, 0, 1, H, k < 16 ? WHITE : [0, 0, 0]); }
    else if (kind === "rows") { blank(fb, 0, 0, W, k * 4); copyRect(fb, next, 0, 0, W, k * 4); }
    else if (kind === "iris") {
      var rad = k * 5.2;
      for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
        var dx = x - 63.5, dy = (y - 31.5) * 1.6;
        if (dx * dx + dy * dy <= rad * rad) { var i = (y * W + x) * 3; fb.pixels[i] = next.pixels[i]; fb.pixels[i + 1] = next.pixels[i + 1]; fb.pixels[i + 2] = next.pixels[i + 2]; }
      }
    }
  }

  if (typeof globalThis !== "undefined") globalThis.BootIdeas = { ideas: ideas, reveal: reveal, REVEAL_STEPS: REVEAL_STEPS, copyRect: copyRect, rng: rng, shuffle: shuffle };

  /* ---------- wiring ---------- */
  var nextKind = "spotify";
  var menu = document.getElementById("then");
  if (menu) menu.addEventListener("change", function () { nextKind = menu.value; boards.forEach(function (b) { b.next = drawNext(); }); });
  function drawNext() {
    var fb = new Framebuffer(W, H, FONT_3X5);
    Thumbs.render(fb, nextKind);
    return fb;
  }
  function newSeed() { return (Math.random() * 4294967296) >>> 0; }

  var boards = [];
  document.querySelectorAll("[data-boot]").forEach(function (box) {
    var canvas = box.querySelector("canvas"), label = box.querySelector(".seed");
    var fb = new Framebuffer(W, H, FONT_3X5), led = new LedRenderer(canvas, fb);
    led.pitch = 6; canvas.width = W * 6; canvas.height = H * 6; led.buildBase();
    var idea = ideas[box.getAttribute("data-boot")];
    var b = { fb: fb, led: led, idea: idea, next: drawNext(), visible: false };
    b.start = function (seed) {
      b.seed = seed; b.state = idea.init(seed); b.phase = "anim"; b.f = 0; b.k = 0; b.wait = 0;
      var r = rng(seed ^ 0x5bd1e995);
      b.order = [];
      for (var ty = 0; ty < 8; ty++) for (var tx = 0; tx < 16; tx++) b.order.push([tx * 8, ty * 8]);
      shuffle(r, b.order);
      if (label) label.textContent = "Seed " + seed + (b.state.label ? " (" + b.state.label + ")" : b.state.kind ? " (" + b.state.kind + ")" : b.state.from ? " (from " + b.state.from + ")" : "");
    };
    b.start(newSeed());
    box.querySelector("[data-act=new]").addEventListener("click", function () { b.start(newSeed()); });
    box.querySelector("[data-act=again]").addEventListener("click", function () { b.start(b.seed); });
    boards.push(b);
    if ("IntersectionObserver" in window) new IntersectionObserver(function (es) { b.visible = es[0].isIntersecting; }).observe(canvas);
    else b.visible = true;
  });

  function tick(b) {
    var fb = b.fb;
    fb.clear();
    if (b.phase === "anim") {
      var done = b.idea.step(fb, b.state, b.f, b.next);
      if (done) {
        if (b.idea.reveal === "own") { b.phase = "show"; b.wait = 25; }
        else { b.phase = "reveal"; b.k = 0; }
      } else b.f++;
    } else if (b.phase === "reveal") {
      b.k++;
      b.idea.step(fb, b.state, b.f + b.k, b.next);   // the animation keeps going under the hand-off
      reveal(b.idea.reveal, fb, b.next, b.k, b.order);
      if (b.k >= REVEAL_STEPS[b.idea.reveal]) { b.phase = "show"; b.wait = 25; }
    } else if (b.phase === "show") {
      copyRect(fb, b.next, 0, 0, W, H);
      if (--b.wait <= 0) { b.phase = "dark"; b.wait = 6; }
    } else if (--b.wait <= 0) b.start(newSeed());
    b.led.draw(true);
  }
  setInterval(function () { boards.forEach(function (b) { if (b.visible) tick(b); }); }, 100);
})();
