/*
 * Weather screen ideas (weather-ideas.html): rough sketches of a weather board state on the real
 * 128 x 64 grid with the real 3 x 5 font, for the owner to pick from. Invented Boston weather; the
 * page's menu changes the current conditions so every icon can be seen. Icons are drawn from circles
 * and lines here; a picked design would get hand-made pixel icons and whole-number code like the
 * other board screens.
 */
(function () {
  "use strict";
  var W = 128, H = 64;
  var WHITE = [230, 230, 235], DIM = [120, 122, 135], FAINT = [40, 40, 50], AMBER = [255, 170, 40];
  var BLUE = [70, 140, 255], SNOWC = [190, 215, 255], SUN = [255, 190, 30], CLOUD = [195, 200, 212], DARK = [105, 105, 122];

  var NAMES = { clear: "SUNNY", partly: "PARTLY CLOUDY", cloudy: "CLOUDY", rain: "LIGHT RAIN", snow: "LIGHT SNOW", storm: "THUNDERSTORM", fog: "FOG" };
  var NOW = { temp: 34, feels: 27, hi: 38, lo: 27, wind: "NW 12", humidity: 64, chance: 40 };
  var HOURS = [
    { h: "4P", t: 33, c: "cloudy", p: 20 }, { h: "5P", t: 31, c: "snow", p: 60 }, { h: "6P", t: 30, c: "snow", p: 80 },
    { h: "7P", t: 29, c: "snow", p: 70 }, { h: "8P", t: 28, c: "cloudy", p: 30 }, { h: "9P", t: 27, c: "partly", p: 10 }
  ];
  var DAYS = [
    { d: "TUE", hi: 38, lo: 27, c: null, p: 40 }, { d: "WED", hi: 31, lo: 22, c: "snow", p: 80 }, { d: "THU", hi: 29, lo: 18, c: "partly", p: 10 },
    { d: "FRI", hi: 35, lo: 24, c: "clear", p: 0 }, { d: "SAT", hi: 41, lo: 33, c: "rain", p: 60 }
  ];
  var DAY24 = [34, 33, 31, 30, 29, 28, 27, 26, 25, 24, 23, 22, 21, 20, 19, 18, 19, 21, 24, 26, 28, 29, 30, 30];
  var RAIN24 = [20, 60, 80, 70, 30, 10, 5, 5, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 5, 0, 0, 0, 10, 20];
  var SOON = [0, 0, 1, 1, 2, 3, 3, 2, 2, 1, 1, 0];
  /* The place name, shown when the page's "Show the place" switch is on (a phone switch later). */
  var PLACE = "BOSTON", PLACE_COLOR = [150, 140, 110];
  function showPlace() { var b = document.getElementById("wx-place"); return !b || b.checked; }   /* next 3 hours in 15-minute steps, 0 dry to 3 heavy */

  /* ---------- drawing helpers ---------- */
  function set(fb, x, y, c) { fb.setPixel(Math.round(x), Math.round(y), c); }
  function scale(c, k) { return [Math.round(c[0] * k), Math.round(c[1] * k), Math.round(c[2] * k)]; }
  function disc(fb, cx, cy, r, c) {
    for (var y = Math.floor(-r); y <= r; y++) for (var x = Math.floor(-r); x <= r; x++) if (x * x + y * y <= r * r + r * 0.6) fb.setPixel(Math.round(cx + x), Math.round(cy + y), c);
  }
  function line(fb, x0, y0, x1, y1, c) {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    var dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1, e = dx + dy;
    for (;;) { fb.setPixel(x0, y0, c); if (x0 === x1 && y0 === y1) return; var e2 = 2 * e; if (e2 >= dy) { e += dy; x0 += sx; } if (e2 <= dx) { e += dx; y0 += sy; } }
  }
  function tw(t, s) { t = String(t); return t.length ? (t.length * 4 - 1) * (s || 1) : 0; }
  function text(fb, t, x, y, c, s) {
    t = String(t).toUpperCase(); s = s || 1;
    for (var n = 0; n < t.length; n++) {
      var rows = FONT_3X5.glyphs[t[n]] || FONT_3X5.glyphs["?"];
      for (var r = 0; r < 5; r++) for (var col = 0; col < 3; col++) if (rows[r][col] === "#") fb.fillRect(x + (n * 4 + col) * s, y + r * s, s, s, c);
    }
  }
  function textRight(fb, t, right, y, c, s) { text(fb, t, right - tw(t, s) + 1, y, c, s); }
  function textMid(fb, t, cx, y, c, s) { text(fb, t, Math.round(cx - tw(t, s) / 2), y, c, s); }
  /* A temperature with a degree mark (the font has none yet): returns the width. */
  function deg(fb, x, y, s, c) {
    if (s === 1) { fb.fillRect(x, y, 2, 2, c); return 2; }
    var d = s + 1;
    fb.fillRect(x, y, d, 1, c); fb.fillRect(x, y + d - 1, d, 1, c); fb.fillRect(x, y, 1, d, c); fb.fillRect(x + d - 1, y, 1, d, c);
    return d;
  }
  function temp(fb, n, x, y, c, s) {
    s = s || 1;
    text(fb, n, x, y, c, s);
    return tw(n, s) + s + deg(fb, x + tw(n, s) + s, y, s, c);
  }
  function tempWidth(n, s) { s = s || 1; return tw(n, s) + s + (s === 1 ? 2 : s + 1); }
  function tempMid(fb, n, cx, y, c, s) { temp(fb, n, Math.round(cx - tempWidth(n, s) / 2), y, c, s); }
  function tempRight(fb, n, right, y, c, s) { temp(fb, n, right - tempWidth(n, s) + 1, y, c, s); }
  function clockText() {
    var d = new Date(), h = d.getHours(), m = d.getMinutes();
    return (h % 12 || 12) + ":" + (m < 10 ? "0" : "") + m + (h < 12 ? " AM" : " PM");
  }

  /* ---------- icons, in a box of s x s ---------- */
  function sun(fb, cx, cy, s, turn) {
    var r = Math.max(2, s * 0.22), a0 = turn || 0;
    disc(fb, cx, cy, r, SUN);
    for (var k = 0; k < 8; k++) {
      var a = a0 + k * Math.PI / 4, r1 = r + Math.max(1.5, s * 0.08), r2 = r + Math.max(2.5, s * 0.2);
      line(fb, cx + Math.cos(a) * r1, cy + Math.sin(a) * r1, cx + Math.cos(a) * r2, cy + Math.sin(a) * r2, SUN);
    }
  }
  function cloud(fb, x, y, w, c) {
    var h = w * 0.5;
    disc(fb, x + w * 0.3, y + h * 0.62, h * 0.36, c);
    disc(fb, x + w * 0.57, y + h * 0.42, h * 0.5, c);
    disc(fb, x + w * 0.8, y + h * 0.68, h * 0.3, c);
    fb.fillRect(Math.round(x + w * 0.16), Math.round(y + h * 0.66), Math.round(w * 0.74), Math.max(1, Math.round(h * 0.34)), c);
  }
  function icon(fb, cond, x, y, s, t) {
    t = t || 0;
    if (cond === "clear") sun(fb, x + s / 2, y + s / 2, s);
    else if (cond === "partly") { sun(fb, x + s * 0.38, y + s * 0.36, s * 0.75); cloud(fb, x + s * 0.12, y + s * 0.42, s * 0.86, CLOUD); }
    else if (cond === "cloudy") { cloud(fb, x + s * 0.3, y + s * 0.12, s * 0.7, DIM); cloud(fb, x, y + s * 0.34, s * 0.9, CLOUD); }
    else if (cond === "fog") { for (var k = 0; k < 4; k++) fb.fillRect(Math.round(x + (k % 2) * s * 0.12), Math.round(y + s * 0.2 + k * s * 0.2), Math.round(s * 0.88), 1, DIM); }
    else {
      var dark = cond === "storm";
      cloud(fb, x, y, s, dark ? DARK : CLOUD);
      var top = y + s * 0.55;
      if (cond === "snow") {
        for (var i = 0; i < 3; i++) {
          var fx = x + s * (0.22 + i * 0.28), fy = top + s * (i % 2 ? 0.28 : 0.12);
          set(fb, fx, fy, SNOWC);
          if (s >= 14) { set(fb, fx - 1, fy, SNOWC); set(fb, fx + 1, fy, SNOWC); set(fb, fx, fy - 1, SNOWC); set(fb, fx, fy + 1, SNOWC); }
        }
      } else {
        for (var j = 0; j < 3; j++) { var dx = x + s * (0.25 + j * 0.25); line(fb, dx, top + s * 0.08, dx - Math.max(1, s * 0.08), top + s * 0.08 + Math.max(2, s * 0.22), BLUE); }
        if (dark) {
          var bx = x + s * 0.55, by = top;
          line(fb, bx, by, bx - s * 0.12, by + s * 0.2, SUN); line(fb, bx - s * 0.12, by + s * 0.2, bx + s * 0.04, by + s * 0.2, SUN); line(fb, bx + s * 0.04, by + s * 0.2, bx - s * 0.08, by + s * 0.42, SUN);
        }
      }
    }
  }

  var sketches = {};

  /* 1. Right now: big icon and temperature, the details underneath. */
  sketches.now = function (fb, cond) {
    icon(fb, cond, 2, 3, 30);
    temp(fb, NOW.temp, 38, 4, WHITE, 4);
    text(fb, NAMES[cond], 38, 29, DIM);
    textRight(fb, "HI", 108, 6, DIM); tempRight(fb, NOW.hi, 126, 6, WHITE);
    textRight(fb, "LO", 108, 14, DIM); tempRight(fb, NOW.lo, 126, 14, WHITE);
    if (showPlace()) textRight(fb, PLACE, 126, 29, PLACE_COLOR);
    fb.fillRect(2, 40, 124, 1, FAINT);
    text(fb, "FEELS", 2, 45, DIM); temp(fb, NOW.feels, 25, 45, WHITE);
    text(fb, "WIND", 50, 45, DIM); text(fb, NOW.wind, 69, 45, WHITE);
    text(fb, cond === "snow" ? "SNOW" : "RAIN", 2, 54, DIM); text(fb, NOW.chance + "%", 25, 54, WHITE);
    text(fb, "HUMID", 50, 54, DIM); text(fb, NOW.humidity + "%", 73, 54, WHITE);
    textRight(fb, clockText(), 126, 58, DIM);
  };

  /* 2. Now and the next hours: a panel for now, a column for each of the next six hours. */
  sketches.hours = function (fb, cond) {
    icon(fb, cond, 9, 2, 22);
    tempMid(fb, NOW.temp, 21, 27, WHITE, 2);
    textMid(fb, "H" + NOW.hi + " L" + NOW.lo, 21, 41, DIM);
    if (showPlace()) textMid(fb, PLACE, 21, 48, PLACE_COLOR);
    textMid(fb, clockText().split(" ")[0], 21, 55, DIM);
    fb.fillRect(42, 2, 1, 60, FAINT);
    HOURS.forEach(function (hr, i) {
      var cx = 51 + i * 14;
      textMid(fb, hr.h, cx, 2, DIM);
      icon(fb, hr.c, cx - 5, 9, 11);
      tempMid(fb, hr.t, cx, 23, WHITE);
      var bh = Math.round(hr.p / 100 * 20);
      fb.fillRect(cx - 3, 50 - bh, 6, bh, scale(hr.c === "snow" ? SNOWC : BLUE, 0.75));
      fb.fillRect(cx - 3, 50, 6, 1, FAINT);
      if (hr.p >= 20) textMid(fb, hr.p, cx, 54, DIM);
    });
  };

  /* 3. Five days: a column a day, today first. */
  sketches.days = function (fb, cond) {
    DAYS.forEach(function (d, i) {
      var cx = 13 + i * 25, c = d.c || cond;
      textMid(fb, d.d, cx, 2, i === 0 ? AMBER : DIM);
      icon(fb, c, cx - 7, 10, 15);
      tempMid(fb, d.hi, cx, 28, WHITE);
      tempMid(fb, d.lo, cx, 35, DIM);
      if (d.p >= 20) textMid(fb, d.p + "%", cx, 42, scale(BLUE, 0.9));
    });
    fb.fillRect(0, 50, 128, 1, FAINT);
    text(fb, "NOW", 2, 55, DIM);
    var w = temp(fb, NOW.temp, 16, 55, WHITE);
    text(fb, NAMES[cond], 16 + w + 4, 55, DIM);
    if (showPlace()) textRight(fb, PLACE, 126, 55, PLACE_COLOR);
  };

  /* 4. The next 24 hours as a graph: temperature line, chance of rain or snow underneath. */
  sketches.graph = function (fb, cond) {
    temp(fb, NOW.temp, 2, 1, WHITE, 2);
    icon(fb, cond, 25, 0, 12);
    textRight(fb, "H38  L18", 126, 3, DIM);
    if (showPlace()) text(fb, PLACE, 42, 3, PLACE_COLOR);
    var max = Math.max.apply(null, DAY24), min = Math.min.apply(null, DAY24);
    var x0 = 14, step = 112 / 23, top = 17, bot = 42;
    var ys = DAY24.map(function (t) { return bot - (t - min) / (max - min) * (bot - top); });
    for (var i = 0; i < 23; i++) {
      for (var x = Math.round(x0 + i * step); x <= Math.round(x0 + (i + 1) * step); x++) {
        var f = (x - (x0 + i * step)) / step, y = Math.round(ys[i] + (ys[i + 1] - ys[i]) * f);
        fb.fillRect(x, y + 1, 1, bot - y, [45, 28, 6]);
      }
      line(fb, x0 + i * step, ys[i], x0 + (i + 1) * step, ys[i + 1], AMBER);
    }
    text(fb, String(max), 1, top - 2, DIM); text(fb, String(min), 1, bot - 4, DIM);
    RAIN24.forEach(function (p, i) { var bh = Math.round(p / 100 * 7); if (bh) fb.fillRect(Math.round(x0 + i * step) - 1, 52 - bh, 3, bh, scale(i < 6 ? SNOWC : BLUE, 0.7)); });
    fb.fillRect(x0, 52, 113, 1, FAINT);
    text(fb, "NOW", x0, 57, DIM);
    [["12A", 8], ["6A", 14], ["12P", 20]].forEach(function (l) { textMid(fb, l[0], x0 + l[1] * step, 57, DIM); });
    set(fb, x0, ys[0], WHITE);
  };

  /* 5. A living scene: the weather drawn as a small animated scene, temperature on top. */
  var flakes = [];
  for (var fi = 0; fi < 40; fi++) flakes.push([(fi * 37) % 128, (fi * 53) % 56, 0.4 + (fi % 5) * 0.15, fi * 0.7]);
  sketches.scene = function (fb, cond, t) {
    var ground = 56;
    var snowy = cond === "snow";
    fb.fillRect(0, ground, W, 8, snowy ? [150, 160, 180] : [20, 45, 20]);
    if (cond === "clear" || cond === "partly") sun(fb, 104, 15, 20, t * 0.03);
    if (cond !== "clear" && cond !== "fog") {
      var cc = cond === "storm" ? DARK : cond === "partly" ? CLOUD : scale(CLOUD, 0.85);
      [[0, 6, 30, 0.12], [50, 2, 36, 0.07], [95, 9, 26, 0.1]].forEach(function (k, i) {
        if (cond === "partly" && i === 1) return;
        var x = ((k[0] + t * k[3]) % 170) - 30;
        cloud(fb, x, k[1], k[2], cc);
      });
    }
    if (cond === "rain" || cond === "storm") {
      for (var i = 0; i < 34; i++) {
        var x = (i * 29) % 128, y = ((i * 17) + t * (2 + (i % 3))) % 40 + 16;
        line(fb, x, y, x - 1, y + 3, scale(BLUE, 0.85));
        if (y > 50) set(fb, x - 2, ground - 1, scale(BLUE, 0.6));
      }
      if (cond === "storm" && t % 60 < 3) {
        line(fb, 70, 14, 64, 30, SUN); line(fb, 64, 30, 72, 30, SUN); line(fb, 72, 30, 66, 48, SUN);
      }
    }
    if (snowy) flakes.forEach(function (f) { var y = (f[1] + t * f[2]) % 56, x = f[0] + Math.round(Math.sin(t * 0.08 + f[3]) * 2); set(fb, x, y, SNOWC); });
    if (cond === "fog") for (var b = 0; b < 6; b++) { var off = (t * (0.3 + b * 0.1) + b * 30) % 160 - 30; fb.fillRect(Math.round(off), 12 + b * 7, 60, 2, [55, 58, 66]); }
    fb.fillRect(0, 0, Math.max(tempWidth(NOW.temp, 3), tw(NAMES[cond]), showPlace() ? tw(PLACE) : 0) + 6, showPlace() ? 42 : 35, [0, 0, 0]);   // a dark patch, so clouds pass behind the numbers
    temp(fb, NOW.temp, 3, 3, WHITE, 3);
    text(fb, NAMES[cond], 3, 21, WHITE);
    text(fb, "H" + NOW.hi + " L" + NOW.lo, 3, 28, DIM);
    if (showPlace()) text(fb, PLACE, 3, 35, PLACE_COLOR);
    textRight(fb, clockText(), 126, 58, snowy ? [60, 65, 80] : [90, 120, 90]);
  };

  /* 6. Rain or snow soon: a message and the next three hours in 15-minute steps. */
  sketches.soon = function (fb, cond) {
    var wet = cond === "rain" || cond === "snow" || cond === "storm", kind = cond === "snow" ? "SNOW" : "RAIN";
    var msg = wet ? kind + " IN 30 MIN" : "DRY FOR 3 HRS";
    textMid(fb, msg, 64, 4, wet ? WHITE : DIM, 2);
    SOON.forEach(function (v, i) {
      var h = wet ? [0, 8, 16, 24][v] : 0, x = 4 + i * 10;
      if (h) fb.fillRect(x, 44 - h, 9, h, kind === "SNOW" ? SNOWC : BLUE);
      fb.fillRect(x, 44, 9, 1, FAINT);
    });
    text(fb, "NOW", 4, 48, DIM); textMid(fb, "1H", 44, 48, DIM); textMid(fb, "2H", 84, 48, DIM); textRight(fb, "3H", 123, 48, DIM);
    var w = temp(fb, NOW.temp, 4, 57, WHITE);
    text(fb, NAMES[cond], 4 + w + 4, 57, DIM);
    textRight(fb, clockText(), 126, 57, DIM);
  };

  /* 7. One panel each: now on the left panel, tomorrow on the right one. */
  sketches.panels = function (fb, cond) {
    textMid(fb, "NOW", 31, 2, AMBER);
    icon(fb, cond, 20, 9, 22);
    tempMid(fb, NOW.temp, 31, 34, WHITE, 2);
    textMid(fb, NAMES[cond].split(" ").pop(), 31, 48, DIM);
    textMid(fb, "H" + NOW.hi + " L" + NOW.lo, 31, 56, DIM);
    fb.fillRect(63, 4, 1, 56, FAINT);
    var d = DAYS[1];
    textMid(fb, d.d, 95, 2, DIM);
    icon(fb, d.c, 84, 9, 22);
    temp(fb, d.hi, 77, 34, WHITE, 2);
    temp(fb, d.lo, 100, 34, DIM, 2);
    textMid(fb, "SNOW " + d.p + "%", 95, 48, scale(SNOWC, 0.9));
    textMid(fb, clockText(), 95, 56, DIM);
  };

  /* ---------- UV and wind (owner, 2026-12-16) ---------- */
  /* UV shown with an invented June day, so the colors show (in December Boston's UV stays at 1 or 2). */
  var UV_DAY = [0, 1, 2, 3, 5, 6, 8, 8, 8, 7, 5, 3, 2, 1, 0];   /* 6A to 8P */
  var UV_NOW = 8, UV_HOUR = 6;   /* noon */
  function uvColor(v) { return v <= 2 ? [60, 200, 60] : v <= 5 ? [240, 220, 30] : v <= 7 ? [255, 130, 0] : v <= 10 ? [240, 40, 40] : [170, 70, 255]; }
  function uvName(v) { return v <= 2 ? "LOW" : v <= 5 ? "MODERATE" : v <= 7 ? "HIGH" : v <= 10 ? "VERY HIGH" : "EXTREME"; }
  function hourLabel(i) { var h = 6 + i; return (h % 12 || 12) + (h < 12 ? "A" : "P"); }
  /* The hours with UV 3 or more, as "10A-4P". */
  function sunscreen() {
    var first = -1, last = -1;
    UV_DAY.forEach(function (v, i) { if (v >= 3) { if (first < 0) first = i; last = i; } });
    return first < 0 ? "" : hourLabel(first) + "-" + hourLabel(last + 1);
  }

  /* 8. UV gauge: the UV index on a colored dial, its level, today's peak and when sunscreen is needed. */
  sketches.uvgauge = function (fb) {
    var cx = 33, cy = 40, r = 28;
    for (var a = 0; a <= 180; a += 1.5) {
      var v = Math.round(a / 180 * 12), rad = Math.PI - a * Math.PI / 180;
      for (var rr = r - 4; rr <= r; rr++) set(fb, cx + Math.cos(rad) * rr, cy - Math.sin(rad) * rr, scale(uvColor(v), v <= UV_NOW ? 1 : 0.25));
    }
    var na = Math.PI - (UV_NOW / 12) * Math.PI;
    line(fb, cx, cy, cx + Math.cos(na) * (r - 7), cy - Math.sin(na) * (r - 7), WHITE);
    disc(fb, cx, cy, 1, WHITE);
    textMid(fb, String(UV_NOW), cx, 46, uvColor(UV_NOW), 2);
    textMid(fb, uvName(UV_NOW), cx, 58, uvColor(UV_NOW));
    text(fb, "UV INDEX", 72, 4, DIM);
    text(fb, "PEAK 8 AT 1P", 72, 16, WHITE);
    text(fb, "SUNSCREEN", 72, 28, DIM);
    text(fb, sunscreen(), 72, 35, WHITE);
    textRight(fb, clockText(), 126, 58, DIM);
  };

  /* 9. UV through the day: a colored bar for each hour, now marked, the sunscreen hours on top. */
  sketches.uvday = function (fb) {
    text(fb, "UV " + UV_NOW, 2, 2, uvColor(UV_NOW), 2);
    text(fb, uvName(UV_NOW), 2, 15, uvColor(UV_NOW));
    if (showPlace()) textMid(fb, PLACE, 64, 2, PLACE_COLOR);
    textRight(fb, "SUNSCREEN", 126, 2, DIM);
    textRight(fb, sunscreen(), 126, 9, WHITE);
    var base = 50;
    UV_DAY.forEach(function (v, i) {
      var x = 4 + i * 8, h = Math.round(v / 11 * 26);
      if (h) fb.fillRect(x, base - h, 6, h, scale(uvColor(v), i === UV_HOUR ? 1 : 0.6));
      fb.fillRect(x, base, 6, 1, FAINT);
    });
    fb.fillRect(4 + UV_HOUR * 8 + 2, base + 2, 2, 2, WHITE);
    text(fb, "6A", 4, 57, DIM); textMid(fb, "12P", 4 + 6 * 8 + 3, 57, DIM); textMid(fb, "6P", 4 + 12 * 8 + 3, 57, DIM);
  };

  /* Wind: from the northwest at 12 mph, gusts to 25; the next hours for the flow sketch. */
  var WIND = { from: 315, speed: 12, gust: 25, dir: "NW" };
  var WIND_HOURS = [12, 14, 16, 18, 15, 13, 11, 10, 9, 8, 8, 7];
  var GUST_HOURS = [25, 27, 30, 32, 28, 24, 21, 18, 16, 15, 14, 12];

  /* 10. Wind compass: an arrow showing where the wind blows, the speed big, the gusts underneath. */
  sketches.compass = function (fb, cond, t) {
    var cx = 32, cy = 32, r = 26;
    for (var a = 0; a < 360; a += 3) { var ra = a * Math.PI / 180; set(fb, cx + Math.sin(ra) * r, cy - Math.cos(ra) * r, a % 90 === 0 ? WHITE : FAINT); }
    for (var k = 0; k < 360; k += 45) { var rk = k * Math.PI / 180; line(fb, cx + Math.sin(rk) * (r - 3), cy - Math.cos(rk) * (r - 3), cx + Math.sin(rk) * r, cy - Math.cos(rk) * r, DIM); }
    textMid(fb, "N", cx, 1, DIM);
    /* The arrow points where the wind goes; it sways a little, more in the gusts. */
    var sway = Math.sin(t * 0.15) * 6 + (t % 50 < 8 ? Math.sin(t * 1.3) * 6 : 0);
    var to = (WIND.from + 180 + sway) * Math.PI / 180, tip = r - 6;
    var tx = cx + Math.sin(to) * tip, ty = cy - Math.cos(to) * tip, bx = cx - Math.sin(to) * tip, by = cy + Math.cos(to) * tip;
    line(fb, bx, by, tx, ty, AMBER);
    var left = to + 2.6, right = to - 2.6;
    line(fb, tx, ty, tx + Math.sin(left) * 6, ty - Math.cos(left) * 6, AMBER);
    line(fb, tx, ty, tx + Math.sin(right) * 6, ty - Math.cos(right) * 6, AMBER);
    text(fb, String(WIND.speed), 68, 6, WHITE, 4);
    text(fb, "MPH", 68 + tw(String(WIND.speed), 4) + 3, 21, DIM);
    text(fb, "FROM " + WIND.dir, 68, 31, WHITE);
    text(fb, "GUSTS " + WIND.gust, 68, 40, t % 50 < 8 ? AMBER : DIM);
    textRight(fb, clockText(), 126, 58, DIM);
  };

  /* 11. Wind flow: streaks blow across the board with the wind's direction and speed; the next hours along the bottom. */
  var streaks = [];
  for (var si = 0; si < 44; si++) {
    var hx = Math.imul(si + 1, 2654435761) >>> 0, hy = Math.imul(si + 7, 2246822519) >>> 0;
    streaks.push([hx % 168 - 20, hy % 66 - 10, 4 + (si % 4) * 2, si]);
  }
  sketches.flow = function (fb, cond, t) {
    var to = (WIND.from + 180) * Math.PI / 180, vx = Math.sin(to), vy = -Math.cos(to);
    var gust = t % 50 < 8, sp = (gust ? 2.2 : 1.2) * WIND.speed / 12;
    streaks.forEach(function (st) {
      var d = (t * sp * (1 + (st[3] % 3) * 0.3) + st[3] * 17) % 180;
      var x = ((st[0] + 20 + vx * d) % 168 + 168) % 168 - 20, y = ((st[1] + 10 + vy * d) % 66 + 66) % 66 - 10;
      if (y > 46) return;
      line(fb, x, y, x - vx * st[2], y - vy * st[2], gust ? [150, 175, 210] : [80, 95, 120]);
    });
    fb.fillRect(0, 0, 52, 22, [0, 0, 0]);
    text(fb, WIND.dir + " " + WIND.speed, 2, 2, WHITE, 2);
    text(fb, "GUSTS " + WIND.gust, 2, 14, gust ? AMBER : DIM);
    fb.fillRect(0, 47, 128, 17, [0, 0, 0]);
    fb.fillRect(0, 47, 128, 1, FAINT);
    WIND_HOURS.forEach(function (w, i) {
      var x = 4 + i * 10, h = Math.round(w / 32 * 10);
      fb.fillRect(x, 58 - h, 6, h, [80, 120, 170]);
      set(fb, x + 2, 58 - Math.round(GUST_HOURS[i] / 32 * 10), WHITE); set(fb, x + 3, 58 - Math.round(GUST_HOURS[i] / 32 * 10), WHITE);
    });
    text(fb, "NEXT 12 HRS", 2, 59, DIM);
    textRight(fb, clockText(), 126, 59, DIM);
  };

  /* ---------- wind over the day and the week, and the disc golf forecast (owner, 2026-12-16) ---------- */
  /* An arrow centered at (cx, cy) pointing where the wind blows (it comes from `from` degrees). */
  function arrow(fb, cx, cy, len, from, c) {
    var to = (from + 180) * Math.PI / 180, dx = Math.sin(to), dy = -Math.cos(to);
    var tx = cx + dx * len / 2, ty = cy + dy * len / 2;
    line(fb, cx - dx * len / 2, cy - dy * len / 2, tx, ty, c);
    var l = to + 2.5, r = to - 2.5, hl = Math.max(2, len * 0.45);
    line(fb, tx, ty, tx + Math.sin(l) * hl, ty - Math.cos(l) * hl, c);
    line(fb, tx, ty, tx + Math.sin(r) * hl, ty - Math.cos(r) * hl, c);
  }
  function compassName(deg) { return ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(((deg % 360) + 360) % 360 / 45) % 8]; }
  var WIND_COLOR = [80, 130, 200];

  /* Today, 6 AM to 9 PM: wind speed by the hour, gusts as white marks, where it comes from every 3 hours. */
  var TODAY_WIND = [6, 7, 8, 10, 12, 14, 15, 17, 18, 16, 12, 11, 10, 9, 8, 7];
  var TODAY_GUST = [12, 14, 16, 20, 24, 28, 30, 32, 32, 29, 25, 22, 20, 18, 16, 14];
  var TODAY_DIR = [270, 270, 280, 290, 300, 300, 310, 315, 315, 315, 320, 320, 330, 330, 340, 340];
  var NOW_HOUR = 10;   /* 4 PM */

  /* 12. Wind today: the day's wind as bars, gusts on top, direction arrows, now marked. */
  sketches.windday = function (fb) {
    text(fb, compassName(TODAY_DIR[NOW_HOUR]) + " " + TODAY_WIND[NOW_HOUR], 2, 1, WHITE, 2);
    text(fb, "GUSTS " + TODAY_GUST[NOW_HOUR], 2, 13, DIM);
    if (showPlace()) textRight(fb, PLACE, 126, 1, PLACE_COLOR);
    textRight(fb, "PEAK 18 G32 2P", 126, 13, DIM);
    var base = 50, top = 24, max = 34;
    TODAY_WIND.forEach(function (w, i) {
      var x = 4 + i * 7 + 1, h = Math.round(w / max * (base - top)), g = base - Math.round(TODAY_GUST[i] / max * (base - top));
      fb.fillRect(x, base - h, 5, h, scale(WIND_COLOR, i === NOW_HOUR ? 1.3 : i < NOW_HOUR ? 0.55 : 0.85));
      fb.fillRect(x, g, 5, 1, i < NOW_HOUR ? DIM : WHITE);
      fb.fillRect(x, base, 5, 1, FAINT);
    });
    for (var i = 1; i < TODAY_DIR.length; i += 3) arrow(fb, 4 + i * 7 + 3, 20, 5, TODAY_DIR[i], DIM);
    fb.fillRect(4 + NOW_HOUR * 7 + 2, base + 2, 3, 2, WHITE);
    text(fb, "6A", 5, 57, DIM); textMid(fb, "12P", 4 + 6 * 7 + 3, 57, DIM); textMid(fb, "6P", 4 + 12 * 7 + 3, 57, DIM);
  };

  /* The week from today (Wednesday): wind from, top speed and gusts each day. */
  var WEEK = [
    { d: "WED", from: 315, w: 18, g: 32 }, { d: "THU", from: 270, w: 9, g: 18 }, { d: "FRI", from: 225, w: 7, g: 14 }, { d: "SAT", from: 180, w: 11, g: 20 },
    { d: "SUN", from: 315, w: 16, g: 30 }, { d: "MON", from: 0, w: 8, g: 15 }, { d: "TUE", from: 45, w: 6, g: 12 }
  ];
  var WEEKEND = { FRI: 1, SAT: 1, SUN: 1 };

  /* 13. Wind this week: a column a day, the weekend (Friday to Sunday) marked. */
  sketches.windweek = function (fb) {
    text(fb, "WIND THIS WEEK", 2, 1, DIM);
    if (showPlace()) textRight(fb, PLACE, 126, 1, PLACE_COLOR);
    WEEK.forEach(function (d, i) {
      var cx = 9 + i * 18, wk = WEEKEND[d.d];
      if (wk) fb.fillRect(cx - 8, 8, 16, 56, [22, 16, 4]);
      textMid(fb, d.d, cx, 10, wk ? AMBER : DIM);
      arrow(fb, cx, 22, 8, d.from, WHITE);
      textMid(fb, String(d.w), cx, 30, WHITE, 2);
      textMid(fb, "G" + d.g, cx, 43, DIM);
      var h = Math.round(d.g / 34 * 10);
      fb.fillRect(cx - 3, 61 - h, 6, h, scale(WIND_COLOR, 0.5));
      var hw = Math.round(d.w / 34 * 10);
      fb.fillRect(cx - 3, 61 - hw, 6, hw, WIND_COLOR);
    });
  };

  /* 14. Disc golf forecast: the coming Friday, Saturday and Sunday at a course he picks (not home). */
  var COURSE = "CEDAR RIDGE";
  var DG = [
    { d: "FRI", c: "partly", hi: 41, lo: 30, from: 225, w: 7, g: 14, uv: 2 },
    { d: "SAT", c: "cloudy", hi: 44, lo: 35, from: 180, w: 11, g: 20, uv: 1 },
    { d: "SUN", c: "clear", hi: 36, lo: 24, from: 315, w: 16, g: 30, uv: 2 }
  ];
  sketches.discgolf = function (fb) {
    text(fb, "DISC GOLF", 2, 1, AMBER);
    if (showPlace()) textRight(fb, COURSE, 126, 1, PLACE_COLOR);
    fb.fillRect(0, 8, 128, 1, FAINT);
    DG.forEach(function (d, i) {
      var x0 = i * 43, cx = x0 + 21;
      if (i) fb.fillRect(x0 - 1, 11, 1, 51, FAINT);
      textMid(fb, d.d, cx, 11, WHITE);
      icon(fb, d.c, x0 + 3, 18, 13);
      temp(fb, d.hi, x0 + 19, 19, WHITE, 2);
      text(fb, "LOW", x0 + 3, 34, DIM); temp(fb, d.lo, x0 + 20, 34, DIM);
      arrow(fb, x0 + 6, 43, 6, d.from, WHITE);
      text(fb, String(d.w), x0 + 12, 41, WHITE);
      text(fb, "G" + d.g, x0 + 23, 41, DIM);
      text(fb, "UV", x0 + 3, 49, DIM); text(fb, String(d.uv), x0 + 14, 49, uvColor(d.uv));
      text(fb, uvName(d.uv), x0 + 3, 56, scale(uvColor(d.uv), 0.8));
    });
  };

  /* ---------- wiring ---------- */
  var boards = [];
  document.querySelectorAll("canvas[data-wx]").forEach(function (canvas) {
    var fb = new Framebuffer(W, H, FONT_3X5), led = new LedRenderer(canvas, fb);
    led.pitch = 6; canvas.width = W * 6; canvas.height = H * 6; led.buildBase();
    var b = { fb: fb, led: led, draw: sketches[canvas.getAttribute("data-wx")], visible: true, key: null };
    if ("IntersectionObserver" in window) new IntersectionObserver(function (es) { b.visible = es[0].isIntersecting; }).observe(canvas);
    boards.push(b);
  });
  var sel = document.getElementById("wx-cond"), frame = 0;
  function tick(force) {
    frame++;
    boards.forEach(function (b) {
      var animated = b.draw === sketches.scene || b.draw === sketches.compass || b.draw === sketches.flow;
      if (!force && (!b.visible || (!animated && frame % 10))) return;
      b.fb.clear();
      b.draw(b.fb, sel.value, frame);
      b.led.draw(true);
    });
  }
  sel.addEventListener("change", function () { tick(true); });
  document.getElementById("wx-place").addEventListener("change", function () { tick(true); });
  tick(true);
  setInterval(function () { tick(false); }, 100);
})();
