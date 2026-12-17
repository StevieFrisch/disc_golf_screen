/*
 * Departure board text options (transit-options.html, owner 2026-12-17: "make the text bigger",
 * willing to drop 1 to 3 departures). Mockups only, drawn on the real 128 x 64 grid with the board's
 * colors and the departures' real labels (Screens.transitRows). Three text sizes:
 *   small   the board's 3x5 font (today)
 *   medium  a 5x7 font sketched here (6 px a character): not on the board yet
 *   big     the 3x5 font doubled (6x10, 8 px a character)
 */
(function () {
  "use strict";
  var W = 128;
  /* ---------- the 5x7 font (a sketch; would join js/font.js if picked) ---------- */
  var M = {
    A: [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"], B: ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."],
    C: [".###.", "#...#", "#....", "#....", "#....", "#...#", ".###."], D: ["####.", "#...#", "#...#", "#...#", "#...#", "#...#", "####."],
    E: ["#####", "#....", "#....", "####.", "#....", "#....", "#####"], F: ["#####", "#....", "#....", "####.", "#....", "#....", "#...."],
    G: [".###.", "#...#", "#....", "#.###", "#...#", "#...#", ".####"], H: ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
    I: [".###.", "..#..", "..#..", "..#..", "..#..", "..#..", ".###."], J: ["..###", "...#.", "...#.", "...#.", "...#.", "#..#.", ".##.."],
    K: ["#...#", "#..#.", "#.#..", "##...", "#.#..", "#..#.", "#...#"], L: ["#....", "#....", "#....", "#....", "#....", "#....", "#####"],
    M: ["#...#", "##.##", "#.#.#", "#.#.#", "#...#", "#...#", "#...#"], N: ["#...#", "#...#", "##..#", "#.#.#", "#..##", "#...#", "#...#"],
    O: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."], P: ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."],
    Q: [".###.", "#...#", "#...#", "#...#", "#.#.#", "#..#.", ".##.#"], R: ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
    S: [".####", "#....", "#....", ".###.", "....#", "....#", "####."], T: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
    U: ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."], V: ["#...#", "#...#", "#...#", "#...#", "#...#", ".#.#.", "..#.."],
    W: ["#...#", "#...#", "#...#", "#.#.#", "#.#.#", "#.#.#", ".#.#."], X: ["#...#", "#...#", ".#.#.", "..#..", ".#.#.", "#...#", "#...#"],
    Y: ["#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."], Z: ["#####", "....#", "...#.", "..#..", ".#...", "#....", "#####"],
    0: [".###.", "#...#", "#..##", "#.#.#", "##..#", "#...#", ".###."], 1: ["..#..", ".##..", "..#..", "..#..", "..#..", "..#..", ".###."],
    2: [".###.", "#...#", "....#", "...#.", "..#..", ".#...", "#####"], 3: ["#####", "...#.", "..#..", "...#.", "....#", "#...#", ".###."],
    4: ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."], 5: ["#####", "#....", "####.", "....#", "....#", "#...#", ".###."],
    6: ["..##.", ".#...", "#....", "####.", "#...#", "#...#", ".###."], 7: ["#####", "....#", "...#.", "..#..", ".#...", ".#...", ".#..."],
    8: [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."], 9: [".###.", "#...#", "#...#", ".####", "....#", "...#.", ".##.."],
    " ": [".....", ".....", ".....", ".....", ".....", ".....", "....."], ",": [".....", ".....", ".....", ".....", ".##..", "..#..", ".#..."],
    ":": [".....", ".##..", ".##..", ".....", ".##..", ".##..", "....."], ".": [".....", ".....", ".....", ".....", ".....", ".##..", ".##.."],
    "-": [".....", ".....", ".....", "#####", ".....", ".....", "....."], "/": ["....#", "....#", "...#.", "..#..", ".#...", "#....", "#...."],
    "'": ["..#..", "..#..", ".#...", ".....", ".....", ".....", "....."], "&": [".##..", "#..#.", "#.#..", ".#...", "#.#.#", "#..#.", ".##.#"]
  };
  function mWidth(t) { return t.length ? t.length * 6 - 1 : 0; }
  function mText(fb, t, x, y, c) {
    t = String(t).toUpperCase();
    for (var n = 0; n < t.length; n++) {
      var g = M[t[n]] || M[" "];
      for (var r = 0; r < 7; r++) for (var k = 0; k < 5; k++) if (g[r][k] === "#") fb.setPixel(x + n * 6 + k, y + r, c);
    }
  }
  function mRight(fb, t, right, y, c) { mText(fb, t, right - mWidth(String(t)) + 1, y, c); }
  function mFit(t, w) { t = String(t).toUpperCase(); while (t.length && mWidth(t) > w) t = t.slice(0, -1); return t.replace(/\s+$/, ""); }
  /* The board font doubled */
  function bWidth(t) { return t.length ? (t.length * 4 - 1) * 2 : 0; }
  function bText(fb, t, x, y, c) {
    t = String(t).toUpperCase();
    for (var n = 0; n < t.length; n++) {
      var g = FONT_3X5.glyphs[t[n]] || FONT_3X5.glyphs[" "] || ["...", "...", "...", "...", "..."];
      for (var r = 0; r < 5; r++) for (var k = 0; k < 3; k++) if (g[r][k] === "#") fb.fillRect(x + (n * 4 + k) * 2, y + r * 2, 2, 2, c);
    }
  }
  function bRight(fb, t, right, y, c) { bText(fb, t, right - bWidth(String(t)) + 1, y, c); }
  function bFit(t, w) { t = String(t).toUpperCase(); while (t.length && bWidth(t) > w) t = t.slice(0, -1); return t.replace(/\s+$/, ""); }
  /* Where it goes, to fit w pixels: common words shortened first, then whole words dropped, then letters. */
  var ABBR = [["STREET", "ST"], ["STATION", "STA"], ["SQUARE", "SQ"], ["CENTER", "CTR"], ["AVENUE", "AVE"], ["TERMINAL", "TERM"]];
  function fitName(t, w, width) {
    t = String(t).toUpperCase();
    if (width(t) <= w) return t;
    ABBR.forEach(function (a) { t = t.replace(new RegExp("\\b" + a[0] + "\\b"), a[1]); });
    if (width(t) <= w) return t;
    var words = t.split(" ");
    while (words.length > 1 && width(words.join(" ")) > w) words.pop();
    t = words.join(" ");
    while (t.length && width(t) > w) t = t.slice(0, -1);
    return t;
  }

  /* ---------- colors and the live icon, as on the board ---------- */
  var GRAY = [170, 170, 170], HEAD = [235, 235, 235], LIVE = [255, 255, 255], SCHED = [120, 120, 120], SOON = [255, 140, 0];
  var ICON = ["..###", ".#...", "#..##", "#.#..", "#.#.#"];
  function icon(fb, x, y, c) { for (var dy = 0; dy < 5; dy++) for (var dx = 0; dx < 5; dx++) if (ICON[dy][dx] === "#") fb.setPixel(x + dx, y + dy, c); }
  function timeColor(r) { return r.soon ? SOON : r.live ? LIVE : SCHED; }
  function badgeColor(c) { var m = Math.max(c[0], c[1], c[2]); return m >= 200 ? c : [Math.floor(c[0] * 200 / m), Math.floor(c[1] * 200 / m), Math.floor(c[2] * 200 / m)]; }
  /* "4 MIN" -> ["4", "MIN"]; "ARR" -> ["ARR", ""]; "1H 5M" stays whole */
  function split(label) { var m = /^(\d+) MIN$/.exec(label); return m ? [m[1], "MIN"] : [label, ""]; }

  /* ---------- sample departures (the phone thumbnails' plus a Green Line train) ---------- */
  function kind(badge, color, bus) { return { badge: badge, color: color, textColor: [255, 255, 255], bus: bus }; }
  var RED = kind("RED", [255, 0, 0], false), OR = kind("OR", [255, 100, 0], false), B77 = kind("77", [255, 220, 0], true),
    GRN = kind("E", [0, 255, 0], false), CR = kind("CR", [180, 0, 200], false);
  function nx(sIn, sOut, head, live, boarding) { return { in: sIn, out: sOut, headsign: head, live: live, boarding: Boolean(boarding) }; }
  function row(k, next) { var r = { star: false, next: next }; for (var key in k) r[key] = k[key]; return r; }
  var DATA = { order: "fixed", liveIcon: true, rows: [
    row(RED, [nx(40, 80, "Alewife", true, true), nx(700, 740, "Alewife", true)]),
    row(RED, [nx(250, 290, "Braintree", true), nx(950, 990, "Braintree", true)]),
    row(B77, [nx(420, 420, "Harvard Station", true), nx(1320, 1320, "Harvard Station", false)]),
    row(OR, [nx(560, 600, "Forest Hills", true), nx(1100, 1140, "Forest Hills", true)]),
    row(GRN, [nx(780, 800, "Heath Street", true), nx(1260, 1280, "Heath Street", true)]),
    row(CR, [nx(1500, 1500, "Wachusett", false), nx(5100, 5100, "Wachusett", false)]) ] };
  function rows(n, two) {
    var d = JSON.parse(JSON.stringify(DATA));
    d.two = Boolean(two);
    return Screens.transitRows(d, 0).slice(0, n);
  }
  var CLOCK = "3:42 PM";

  /* ---------- the options ---------- */
  var options = {};

  /* Today: the board's own drawing. */
  options.today = function (fb) { Screens.drawTransit(fb, JSON.parse(JSON.stringify(DATA)), 0, CLOCK); };

  /* A: 6 rows, medium font, no header. Rows 10 px apart from y 2. */
  options.a = function (fb) {
    rows(6).forEach(function (r, i) {
      var y = 2 + i * 10, c = timeColor(r);
      var t = split(r.label), right = 127;
      mText(fb, r.badge.slice(0, 3), 0, y, badgeColor(r.color));
      if (t[1]) { fb.drawTextRight(t[1], right, y + 2, c); right -= fb.textWidth(t[1]) + 2; }
      mRight(fb, t[0], right, y, c);
      var end = right - mWidth(t[0]);
      if (r.icon) { icon(fb, end - 6, y + 1, c); end -= 7; }
      mText(fb, fitName(r.headsign, end - 3 - 20, mWidth), 20, y, HEAD);
    });
  };

  /* B: 5 rows, medium font, the small header and clock kept. Rows 11 px apart from y 9. */
  options.b = function (fb) {
    fb.drawText("NEXT ARRIVALS", 2, 1, GRAY);
    fb.drawTextRight(CLOCK, 125, 1, GRAY);
    rows(5).forEach(function (r, i) {
      var y = 9 + i * 11, c = timeColor(r);
      var t = split(r.label), right = 127;
      mText(fb, r.badge.slice(0, 3), 0, y, badgeColor(r.color));
      if (t[1]) { fb.drawTextRight(t[1], right, y + 2, c); right -= fb.textWidth(t[1]) + 2; }
      mRight(fb, t[0], right, y, c);
      var end = right - mWidth(t[0]);
      if (r.icon) { icon(fb, end - 6, y + 1, c); end -= 7; }
      mText(fb, fitName(r.headsign, end - 3 - 20, mWidth), 20, y, HEAD);
    });
  };

  /* C: 4 rows, medium names, the minutes doubled with a small MIN. Small header kept. Rows 14 px apart. */
  options.c = function (fb) {
    fb.drawText("NEXT ARRIVALS", 2, 1, GRAY);
    fb.drawTextRight(CLOCK, 125, 1, GRAY);
    rows(4).forEach(function (r, i) {
      var y = 10 + i * 14, c = timeColor(r), t = split(r.label), right = 127;
      if (t[1]) { fb.drawTextRight(t[1], right, y + 5, c); right -= fb.textWidth(t[1]) + 2; }
      bRight(fb, t[0], right, y, c);
      var end = right - bWidth(t[0]) + 1;
      if (r.icon) { icon(fb, end - 7, y + 3, c); end -= 8; }
      mText(fb, r.badge.slice(0, 3), 0, y + 2, badgeColor(r.color));
      mText(fb, fitName(r.headsign, end - 3 - 20, mWidth), 20, y + 2, HEAD);
    });
  };

  /* D: 4 rows, everything doubled (MIN dropped: the big number is minutes). No header. Rows 16 px apart. */
  options.d = function (fb) {
    rows(4).forEach(function (r, i) {
      var y = 3 + i * 16, c = timeColor(r), t = split(r.label)[0];
      bRight(fb, t, 127, y, c);
      var end = 127 - bWidth(t) + 1;
      if (r.icon) { icon(fb, end - 7, y + 3, c); end -= 8; }
      mText(fb, r.badge.slice(0, 3), 0, y + 2, badgeColor(r.color));
      bText(fb, fitName(r.headsign, end - 3 - 20, bWidth), 20, y, HEAD);
    });
  };

  /* E: 3 rows of two lines: where it goes and the time doubled, then the next ones in the medium font. */
  options.e = function (fb) {
    rows(3, true).forEach(function (r, i) {
      var y = 1 + i * 21, c = timeColor(r), t = split(r.label), right = 127;
      if (t[1]) { fb.drawTextRight(t[1], right, y + 5, c); right -= fb.textWidth(t[1]) + 2; }
      bRight(fb, t[0], right, y, c);
      var end = right - bWidth(t[0]) + 1;
      if (r.icon) { icon(fb, end - 7, y + 3, c); end -= 8; }
      mText(fb, r.badge.slice(0, 3), 0, y + 2, badgeColor(r.color));
      bText(fb, fitName(r.headsign, end - 3 - 20, bWidth), 20, y, HEAD);
      if (r.label2) mText(fb, "THEN " + r.label2, 20, y + 12, r.live2 ? GRAY : SCHED);
    });
  };

  /* ================= round 2: different structures (owner 2026-12-17: "design them a little differently") ================= */
  /* Large: the medium font doubled (10 x 14, 12 px a character), for minutes. */
  function lWidth(t) { return t.length ? t.length * 12 - 2 : 0; }
  function lText(fb, t, x, y, c) {
    t = String(t).toUpperCase();
    for (var n = 0; n < t.length; n++) {
      var g = M[t[n]] || M[" "];
      for (var r = 0; r < 7; r++) for (var k = 0; k < 5; k++) if (g[r][k] === "#") fb.fillRect(x + n * 12 + k * 2, y + r * 2, 2, 2, c);
    }
  }
  /* A stripe in the line's color (the color is the information: which line). */
  function stripe(fb, x, y, w, h, r) { fb.fillRect(x, y, w, h, badgeColor(r.color)); }
  /* Bus numbers and Green Line branch letters stay as text before the name; a line's own name does not. */
  function prefix(r) { return r.badge.length === 1 || /^\d/.test(r.badge) ? r.badge : ""; }
  /* The name with its prefix, medium font, fitted to w; returns nothing, draws at x, y. */
  function nameM(fb, r, x, y, w) {
    var p = prefix(r);
    if (p) { mText(fb, p, x, y, badgeColor(r.color)); var pw = mWidth(p) + 5; x += pw; w -= pw; }
    mText(fb, fitName(r.headsign, w, mWidth), x, y, HEAD);
  }
  /* Minutes as number + small MIN (or ARR / BRD / NOW), right edge at `right`, medium font; returns its left x. */
  function minutesM(fb, r, right, y) {
    var t = split(r.label), c = timeColor(r);
    if (t[1]) { fb.drawTextRight(t[1], right, y + 2, c); right -= fb.textWidth(t[1]) + 2; }
    mRight(fb, t[0], right, y, c);
    var left = right - mWidth(t[0]) + 1;
    if (r.icon) { icon(fb, left - 7, y + 1, c); left -= 7; }
    return left;
  }

  /* F: color stripes, 5 roomy rows, no header. */
  options.f = function (fb) {
    rows(5).forEach(function (r, i) {
      var y = 1 + i * 13;
      stripe(fb, 0, y - 1, 2, 9, r);
      var left = minutesM(fb, r, 127, y);
      nameM(fb, r, 5, y, left - 4 - 5);
    });
  };

  /* G: next up, big, then three more. */
  options.g = function (fb) {
    var list = rows(4), r = list[0];
    if (r) {
      stripe(fb, 0, 1, 2, 27, r);
      var t = split(r.label), c = timeColor(r), right = 127;
      if (t[1]) { fb.drawTextRight(t[1], right, 20, c); right -= fb.textWidth(t[1]) + 2; }
      lText(fb, t[0], right - lWidth(t[0]) + 1, 11, c);
      var left = right - lWidth(t[0]) + 1;
      if (r.icon) { icon(fb, left - 8, 16, c); left -= 8; }
      fb.drawText(r.bus ? "BUS " + r.badge : r.badge.length === 1 ? "GREEN " + r.badge : r.badge === "CR" ? "COMMUTER RAIL" : r.badge + " LINE", 5, 2, badgeColor(r.color));
      mText(fb, fitName(r.headsign, left - 4 - 5, mWidth), 5, 13, HEAD);
    }
    fb.fillRect(0, 31, 128, 1, [60, 60, 60]);
    list.slice(1).forEach(function (r2, i) {
      var y = 35 + i * 10;
      stripe(fb, 0, y, 2, 7, r2);
      var left2 = minutesM(fb, r2, 127, y);
      nameM(fb, r2, 5, y, left2 - 4 - 5);
    });
  };

  /* H: four cards, two per panel: the line's color along the top, where it goes, big minutes. */
  options.h = function (fb) {
    rows(4).forEach(function (r, i) {
      var x0 = (i % 2) * 64, y0 = Math.floor(i / 2) * 32, c = timeColor(r), t = split(r.label);
      stripe(fb, x0 + 1, y0, 62, 2, r);
      var p = prefix(r), nx = x0 + 2, w = 60;
      if (p) { mText(fb, p, nx, y0 + 5, badgeColor(r.color)); nx += mWidth(p) + 5; w -= mWidth(p) + 5; }
      mText(fb, fitName(r.headsign, w, mWidth), nx, y0 + 5, HEAD);
      var tw = lWidth(t[0]) + (t[1] ? fb.textWidth(t[1]) + 3 : 0) + (r.icon ? 8 : 0), x = x0 + Math.floor((64 - tw) / 2);
      if (r.icon) { icon(fb, x, y0 + 20, c); x += 8; }
      lText(fb, t[0], x, y0 + 15, c);
      if (t[1]) fb.drawText(t[1], x + lWidth(t[0]) + 3, y0 + 24, c);
    });
  };

  /* I: times first, like an airport board: minutes in a column on the left, then the line and where it goes. */
  options.i = function (fb) {
    rows(5).forEach(function (r, i) {
      var y = 1 + i * 13, t = split(r.label), c = timeColor(r);
      mRight(fb, t[0], 17, y, c);
      if (t[1]) fb.drawText(t[1], 20, y + 2, c);
      stripe(fb, 34, y - 1, 2, 9, r);
      nameM(fb, r, 39, y, 127 - 39);  /* live: white minutes, timetable: gray (no icon: it would sit far from its time) */
    });
  };

  /* K: two columns, one per panel, three each: where it goes, and the minutes under it. All six kept. */
  options.k = function (fb) {
    rows(6).forEach(function (r, i) {
      var x0 = Math.floor(i / 3) * 64, y0 = (i % 3) * 21 + 1, c = timeColor(r), t = split(r.label);
      stripe(fb, x0, y0, 2, 18, r);
      nameM(fb, r, x0 + 5, y0 + 1, 57);
      var x = x0 + 5;
      mText(fb, t[0], x, y0 + 11, c);
      x += mWidth(t[0]) + 2;
      if (t[1]) { fb.drawText(t[1], x, y0 + 13, c); x += fb.textWidth(t[1]) + 3; }
      if (r.icon) icon(fb, x, y0 + 12, c);
    });
  };

  if (typeof globalThis !== "undefined") globalThis.TransitOptions = options;

  document.querySelectorAll && document.querySelectorAll("canvas[data-option]").forEach(function (canvas) {
    var fb = new Framebuffer(128, 64, FONT_3X5), led = new LedRenderer(canvas, fb);
    led.pitch = 6; canvas.width = 128 * 6; canvas.height = 64 * 6; led.buildBase();
    options[canvas.getAttribute("data-option")](fb);
    led.draw(true);
  });
})();
