/*
 * Idle screen ideas (idle-ideas.html): rough animated sketches on the real 128 x 64 grid, for the owner
 * to pick from. Each idea is code (not stored frames), stepped 10 times a second, and uses only
 * Framebuffer primitives so a picked one can be ported to CircuitPython like life.js / life.py.
 * Random numbers come from a seeded generator, so a sketch is the same every time it starts.
 */
(function () {
  "use strict";
  var W = 128, H = 64;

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
  function scale(c, k) { return [Math.round(c[0] * k), Math.round(c[1] * k), Math.round(c[2] * k)]; }
  function line(fb, x0, y0, x1, y1, c) {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    var dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1, e = dx + dy;
    for (;;) {
      fb.setPixel(x0, y0, c);
      if (x0 === x1 && y0 === y1) return;
      var e2 = 2 * e;
      if (e2 >= dy) { e += dy; x0 += sx; }
      if (e2 <= dx) { e += dx; y0 += sy; }
    }
  }
  function disc(fb, cx, cy, r, c) {
    for (var y = -r; y <= r; y++) for (var x = -r; x <= r; x++) if (x * x + y * y <= r * r + r) fb.setPixel(cx + x, cy + y, c);
  }

  var ideas = {};

  /* ---------- 1. Disc flight: a throw curves into the basket, the chains shake ---------- */
  ideas.flight = {
    init: function () { return { r: rng(7), throwAt: 0, shake: 0, trail: [], hold: 0, disc: null }; },
    step: function (fb, s, f) {
      var r = s.r;
      if (!s.disc && f >= s.throwAt) {
        var miss = r() < 0.25;
        s.disc = { t: 0, sx: 4, sy: irand(r, 38, 50), cx: irand(r, 30, 80), cy: irand(r, -6, 24),
          tx: miss ? irand(r, 121, 127) : 113, ty: miss ? 57 : 36, miss: miss,
          c: [[255, 120, 20], [255, 60, 150], [40, 200, 255], [140, 255, 40]][irand(r, 0, 3)] };
        s.trail = [];
      }
      var d = s.disc;
      if (d && d.t < 1) {
        d.t = Math.min(1, d.t + 0.03);
        var u = 1 - d.t;
        d.x = u * u * d.sx + 2 * u * d.t * d.cx + d.t * d.t * d.tx;
        d.y = u * u * d.sy + 2 * u * d.t * d.cy + d.t * d.t * d.ty;
        s.trail.push([d.x, d.y]);
        if (s.trail.length > 14) s.trail.shift();
        if (d.t >= 1) { if (!d.miss) s.shake = 14; s.hold = 18; }
      } else if (d) {
        if (!d.miss && d.y < 41) d.y += 1;   // drops from the chains into the tray
        if (s.trail.length) s.trail.shift();
        if (--s.hold <= 0) { s.disc = null; s.throwAt = f + 6; }
      }
      /* ground and basket */
      fb.fillRect(0, 58, W, 1, [20, 50, 20]);
      fb.fillRect(113, 30, 1, 28, [110, 110, 120]);
      fb.fillRect(108, 29, 11, 1, [255, 200, 0]);
      var wob = s.shake > 0 ? (s.shake % 4 < 2 ? 1 : -1) : 0;
      for (var x = 109; x <= 117; x += 2) {
        var off = (x === 113) ? 0 : wob * (x % 4 === 1 ? 1 : -1);
        fb.fillRect(x + off, 30, 1, 9, [150, 150, 160]);
      }
      if (s.shake > 0) s.shake--;
      fb.fillRect(107, 41, 13, 1, [255, 200, 0]);
      fb.fillRect(108, 42, 11, 2, [90, 90, 100]);
      fb.fillRect(110, 57, 7, 1, [90, 90, 100]);
      if (d) {
        s.trail.forEach(function (p, i) { fb.setPixel(p[0], p[1], scale(d.c, 0.08 + 0.4 * i / s.trail.length)); });
        fb.fillRect(Math.round(d.x) - 1, Math.round(d.y), 3, 1, d.c);
      }
    }
  };

  /* ---------- 2. Night sky: twinkling stars, a moon, a skyline, now and then a shooting star ---------- */
  ideas.night = {
    init: function () {
      var r = rng(11), stars = [], b = [], x = 0;
      for (var i = 0; i < 70; i++) stars.push({ x: irand(r, 0, 127), y: irand(r, 0, 40), p: r() * 6.3, v: 0.05 + r() * 0.15 });
      while (x < W) { var w = irand(r, 7, 16), h = irand(r, 8, 24); b.push({ x: x, w: w, h: h, seed: irand(r, 1, 9999) }); x += w + irand(r, 0, 2); }
      return { r: r, stars: stars, b: b, shoot: null };
    },
    step: function (fb, s, f) {
      s.stars.forEach(function (st) {
        var k = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(f * st.v + st.p));
        fb.setPixel(st.x, st.y, scale([200, 210, 255], k));
      });
      disc(fb, 100, 13, 6, [255, 240, 190]);
      disc(fb, 103, 11, 6, [0, 0, 0]);
      if (!s.shoot && s.r() < 0.02) s.shoot = { x: irand(s.r, 10, 90), y: irand(s.r, 2, 12), n: 0 };
      if (s.shoot) {
        var sh = s.shoot;
        for (var i = 0; i < 7; i++) fb.setPixel(sh.x + sh.n * 2 - i * 2, sh.y + sh.n - i, scale([255, 255, 255], 1 - i / 7));
        if (++sh.n > 14) s.shoot = null;
      }
      s.b.forEach(function (bd) {
        fb.fillRect(bd.x, H - bd.h, bd.w, bd.h, [14, 14, 30]);
        var wr = rng(bd.seed + Math.floor(f / 60) * 7);
        for (var y = H - bd.h + 2; y < H - 2; y += 3) for (var x = bd.x + 2; x < bd.x + bd.w - 2; x += 3) {
          if (wr() < 0.3) fb.setPixel(x, y, [255, 180, 60]);
        }
      });
    }
  };

  /* ---------- 3. Digital rain: streaks falling down the panels ---------- */
  ideas.rain = {
    init: function () {
      var r = rng(3), drops = [];
      for (var i = 0; i < 46; i++) drops.push({ x: irand(r, 0, 63) * 2, y: irand(r, -60, 64), v: 0.6 + r() * 1.4, len: irand(r, 6, 18) });
      return { r: r, drops: drops };
    },
    step: function (fb, s) {
      s.drops.forEach(function (d) {
        for (var i = 0; i < d.len; i++) fb.setPixel(d.x, Math.floor(d.y) - i, i === 0 ? [255, 230, 170] : scale([255, 150, 20], 0.85 * (1 - i / d.len)));
        d.y += d.v;
        if (d.y - d.len > H) { d.y = irand(s.r, -20, 0); d.x = irand(s.r, 0, 63) * 2; d.v = 0.6 + s.r() * 1.4; }
      });
    }
  };

  /* ---------- 4. Warp: stars stream out from the middle ---------- */
  ideas.warp = {
    init: function () {
      var r = rng(5), st = [];
      for (var i = 0; i < 90; i++) st.push({ x: r() * 2 - 1, y: r() * 2 - 1, z: r() });
      return { r: r, st: st };
    },
    step: function (fb, s) {
      s.st.forEach(function (p) {
        var px = 64 + (p.x / p.z) * 20, py = 32 + (p.y / p.z) * 20;
        p.z -= 0.018;
        var nx = 64 + (p.x / p.z) * 20, ny = 32 + (p.y / p.z) * 20;
        if (p.z <= 0.05 || nx < 0 || nx >= W || ny < 0 || ny >= H) { p.x = s.r() * 2 - 1; p.y = s.r() * 2 - 1; p.z = 1; return; }
        line(fb, px, py, nx, ny, scale([200, 220, 255], Math.min(1, 1.1 - p.z)));
      });
    }
  };

  /* ---------- 5. Aquarium: fish, bubbles, swaying weed ---------- */
  var FISH = ["..##...", ".####.#", "#######", ".####.#", "..##..."];
  ideas.fish = {
    init: function () {
      var r = rng(9), fish = [];
      [[255, 130, 20], [60, 200, 255], [255, 220, 0], [255, 80, 160]].forEach(function (c, i) {
        fish.push({ x: irand(r, 0, 120), y: 8 + i * 11, dir: i % 2 ? -1 : 1, v: 0.4 + r() * 0.6, c: c, p: r() * 6 });
      });
      return { r: r, fish: fish, bubbles: [] };
    },
    step: function (fb, s, f) {
      for (var x = 0; x < W; x++) { fb.setPixel(x, 61, [60, 50, 25]); if ((x * 7) % 5 < 3) fb.setPixel(x, 62, [90, 75, 35]); fb.setPixel(x, 63, [60, 50, 25]); }
      [12, 40, 77, 104, 118].forEach(function (bx, i) {
        var h = 14 + (i * 5) % 12;
        for (var y = 0; y < h; y++) fb.setPixel(bx + Math.round(Math.sin(y * 0.45 + f * 0.12 + i) * (y / 8)), 60 - y, [20, 150 - y * 3, 40]);
      });
      if (f % 9 === 0) s.bubbles.push({ x: 40 + irand(s.r, -1, 1), y: 58 });
      s.bubbles = s.bubbles.filter(function (b) { b.y -= 0.7; fb.setPixel(b.x + Math.round(Math.sin(b.y * 0.5)), b.y, [120, 180, 255]); return b.y > 0; });
      s.fish.forEach(function (fi) {
        fi.x += fi.dir * fi.v;
        if (fi.x > W + 2) fi.dir = -1;
        if (fi.x < -9) fi.dir = 1;
        var y0 = Math.round(fi.y + Math.sin(f * 0.08 + fi.p) * 2);
        for (var yy = 0; yy < 5; yy++) for (var xx = 0; xx < 7; xx++) {
          if (FISH[yy][xx] !== "#") continue;
          fb.setPixel(Math.round(fi.x) + (fi.dir > 0 ? 6 - xx : xx), y0 + yy, fi.c);
        }
        fb.setPixel(Math.round(fi.x) + (fi.dir > 0 ? 5 : 1), y0 + 1, [0, 0, 0]);
      });
    }
  };

  /* ---------- 6. Campfire: the classic heat-spreading fire over two logs ---------- */
  var FW = 56, FH = 40, FX = 36, FY = 18;
  var FIRE = [];
  (function () {
    for (var i = 0; i <= 36; i++) {
      var k = i / 36;
      FIRE.push(k < 0.33 ? [Math.round(255 * k * 3), 0, 0] : k < 0.75 ? [255, Math.round(200 * (k - 0.33) / 0.42), 0] : [255, 200 + Math.round(55 * (k - 0.75) / 0.25), Math.round(200 * (k - 0.75) / 0.25)]);
    }
    FIRE[0] = [0, 0, 0];
  })();
  ideas.fire = {
    init: function () { return { r: rng(13), h: new Uint8Array(FW * FH) }; },
    step: function (fb, s) {
      var h = s.h, r = s.r;
      /* hottest over the middle of the logs, cooler toward their ends */
      for (var x = 0; x < FW; x++) { var edge = Math.abs(x - FW / 2); h[(FH - 1) * FW + x] = edge < 20 ? Math.max(0, 36 - Math.floor(edge * edge / 14) - (r() < 0.3 ? 6 : 0)) : 0; }
      for (var y = 1; y < FH; y++) for (x = 0; x < FW; x++) {
        var src = y * FW + x, v = h[src], rd = Math.floor(r() * 4);
        var dst = src - FW - (rd & 1 ? 1 : 0) + (rd === 2 ? 1 : 0);
        if (dst >= 0 && dst < FW * FH) h[dst] = Math.max(0, v - (r() < 0.55 ? 1 : 0) - (r() < 0.25 ? 1 : 0));
      }
      for (y = 0; y < FH; y++) for (x = 0; x < FW; x++) { var t = h[y * FW + x]; if (t) fb.setPixel(FX + x, FY + y, FIRE[t]); }
      line(fb, 40, 61, 88, 56, [110, 60, 25]); line(fb, 40, 62, 88, 57, [80, 45, 20]);
      line(fb, 40, 56, 88, 61, [110, 60, 25]); line(fb, 40, 57, 88, 62, [80, 45, 20]);
    }
  };

  /* ---------- 7. Snake on autopilot: heads for the food, grows, starts over when stuck ---------- */
  ideas.snake = {
    init: function () { return this.reset({ r: rng(21) }); },
    reset: function (s) {
      s.body = [[10, 8], [9, 8], [8, 8]]; s.dir = [1, 0]; s.dead = 0; this.food(s); return s;
    },
    food: function (s) {
      do { s.food = [irand(s.r, 0, 31), irand(s.r, 0, 15)]; } while (s.body.some(function (b) { return b[0] === s.food[0] && b[1] === s.food[1]; }));
    },
    step: function (fb, s, f) {
      var me = this;
      if (s.dead) { if (--s.dead === 0) me.reset(s); }
      else if (f % 2 === 0) {
        var head = s.body[0], best = null, bestD = 1e9;
        [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
          if (d[0] === -s.dir[0] && d[1] === -s.dir[1]) return;
          var nx = head[0] + d[0], ny = head[1] + d[1];
          if (nx < 0 || ny < 0 || nx > 31 || ny > 15) return;
          if (s.body.slice(0, -1).some(function (b) { return b[0] === nx && b[1] === ny; })) return;
          var free = 0;   // a little look-ahead: prefer a square with room around it
          [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (e) {
            var ax = nx + e[0], ay = ny + e[1];
            if (ax >= 0 && ay >= 0 && ax <= 31 && ay <= 15 && !s.body.some(function (b) { return b[0] === ax && b[1] === ay; })) free++;
          });
          var dist = Math.abs(nx - s.food[0]) + Math.abs(ny - s.food[1]) + (free < 2 ? 40 : 0);
          if (dist < bestD) { bestD = dist; best = d; }
        });
        if (!best) s.dead = 20;
        else {
          s.dir = best;
          var n = [head[0] + best[0], head[1] + best[1]];
          s.body.unshift(n);
          if (n[0] === s.food[0] && n[1] === s.food[1]) me.food(s); else s.body.pop();
        }
      }
      var flash = s.dead && s.dead % 4 < 2;
      s.body.forEach(function (b, i) {
        var c = flash ? [255, 40, 40] : i === 0 ? [180, 255, 120] : scale([40, 220, 80], 1 - 0.6 * i / s.body.length);
        fb.fillRect(b[0] * 4, b[1] * 4, 3, 3, c);
      });
      fb.fillRect(s.food[0] * 4, s.food[1] * 4, 3, 3, [255, 60, 60]);
    }
  };

  /* ---------- 8. Maze: carved one corridor at a time, then solved ---------- */
  var MW = 63, MH = 31;   // cells; corridors on odd pixels
  ideas.maze = {
    init: function () { return this.reset({ seed: 1 }); },
    reset: function (s) {
      s.r = rng(s.seed++); s.open = new Uint8Array(W * H); s.stack = [[0, 0]]; s.seen = new Uint8Array(MW * MH);
      s.seen[0] = 1; s.open[1 * W + 1] = 1; s.path = null; s.shown = 0; s.hold = 0; return s;
    },
    step: function (fb, s) {
      var r = s.r;
      for (var k = 0; k < 14 && s.stack.length; k++) {
        var c = s.stack[s.stack.length - 1], nb = [];
        [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
          var nx = c[0] + d[0], ny = c[1] + d[1];
          if (nx >= 0 && ny >= 0 && nx < MW && ny < MH && !s.seen[ny * MW + nx]) nb.push([nx, ny, d]);
        });
        if (!nb.length) { s.stack.pop(); continue; }
        var n = nb[Math.floor(r() * nb.length)];
        s.seen[n[1] * MW + n[0]] = 1;
        s.open[(c[1] * 2 + 1 + n[2][1]) * W + c[0] * 2 + 1 + n[2][0]] = 1;
        s.open[(n[1] * 2 + 1) * W + n[0] * 2 + 1] = 1;
        s.stack.push([n[0], n[1]]);
      }
      if (!s.stack.length && !s.path) {   // solve: breadth-first from top left to bottom right
        var prev = new Int32Array(W * H).fill(-1), q = [1 * W + 1], goal = (MH * 2 - 1) * W + MW * 2 - 1;
        prev[q[0]] = q[0];
        while (q.length) {
          var p = q.shift();
          if (p === goal) break;
          [1, -1, W, -W].forEach(function (d) { var t = p + d; if (s.open[t] && prev[t] < 0) { prev[t] = p; q.push(t); } });
        }
        s.path = [];
        for (var at = goal; at !== 1 * W + 1; at = prev[at]) s.path.push(at);
        s.path.push(1 * W + 1);
        s.path.reverse();
      }
      for (var i = 0; i < W * H; i++) if (s.open[i]) fb.setPixel(i % W, Math.floor(i / W), [25, 35, 90]);
      if (s.stack.length) { var hd = s.stack[s.stack.length - 1]; fb.setPixel(hd[0] * 2 + 1, hd[1] * 2 + 1, [255, 255, 255]); }
      if (s.path) {
        s.shown = Math.min(s.path.length, s.shown + 6);
        for (i = 0; i < s.shown; i++) fb.setPixel(s.path[i] % W, Math.floor(s.path[i] / W), [255, 170, 0]);
        if (s.shown === s.path.length && ++s.hold > 40) this.reset(s);
      }
    }
  };

  /* ---------- 9. Ants: three of Langton's ants, each leaving its own color ---------- */
  ideas.ants = {
    init: function () {
      return { g: new Uint8Array(W * H), steps: 0, ants: [{ x: 40, y: 32, d: 0, c: 1 }, { x: 64, y: 20, d: 1, c: 2 }, { x: 90, y: 40, d: 2, c: 3 }] };
    },
    step: function (fb, s) {
      var COL = [null, [255, 90, 40], [40, 180, 255], [160, 255, 60]], DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
      for (var k = 0; k < 25; k++) s.ants.forEach(function (a) {
        var i = a.y * W + a.x;
        if (!s.g[i]) { a.d = (a.d + 1) % 4; s.g[i] = a.c; } else { a.d = (a.d + 3) % 4; s.g[i] = 0; }
        a.x = (a.x + DX[a.d] + W) % W; a.y = (a.y + DY[a.d] + H) % H;
      });
      if ((s.steps += 25) > 14000) { var fresh = ideas.ants.init(); s.g = fresh.g; s.ants = fresh.ants; s.steps = 0; }
      for (var i = 0; i < W * H; i++) if (s.g[i]) fb.setPixel(i % W, Math.floor(i / W), scale(COL[s.g[i]], 0.6));
      s.ants.forEach(function (a) { fb.setPixel(a.x, a.y, [255, 255, 255]); });
    }
  };

  /* ---------- 10. Pendulum wave: 15 swings of slightly different lengths drift in and out of line ---------- */
  ideas.pendulum = {
    init: function () { return {}; },
    step: function (fb, s, f) {
      var t = f / 10;   // seconds
      fb.fillRect(63, 0, 1, H, [25, 25, 25]);
      for (var i = 0; i < 15; i++) {
        var y = 4 + i * 4, ang = 2 * Math.PI * t * (20 + i) / 40;   // all line up again every 40 s
        var x = 64 + Math.round(Math.sin(ang) * 58);
        var hue = i / 15, c = [Math.round(255 * Math.max(0, Math.cos(hue * 6.28))), Math.round(255 * Math.max(0, Math.cos((hue - 0.33) * 6.28))), Math.round(255 * Math.max(0, Math.cos((hue - 0.66) * 6.28)))];
        fb.fillRect(x - 1, y - 1, 3, 3, c);
        var bx = 64 + Math.round(Math.sin(ang - 0.25) * 58);
        fb.setPixel(bx, y, scale(c, 0.3));
      }
    }
  };

  /* ---------- wiring: animate only the boards in view ---------- */
  var boards = [];
  document.querySelectorAll("canvas[data-idea]").forEach(function (canvas) {
    var fb = new Framebuffer(W, H, FONT_3X5), led = new LedRenderer(canvas, fb);
    led.pitch = 6; canvas.width = W * 6; canvas.height = H * 6; led.buildBase();
    var idea = ideas[canvas.getAttribute("data-idea")];
    var b = { fb: fb, led: led, idea: idea, state: idea.init(), frame: 0, visible: false };
    boards.push(b);
    if ("IntersectionObserver" in window) new IntersectionObserver(function (es) { b.visible = es[0].isIntersecting; }).observe(canvas);
    else b.visible = true;
    fb.clear(); idea.step(fb, b.state, 0); led.draw(true);
  });
  setInterval(function () {
    boards.forEach(function (b) {
      if (!b.visible) return;
      b.frame++;
      b.fb.clear();
      b.idea.step(b.fb, b.state, b.frame);
      b.led.draw(true);
    });
  }, 100);
})();
