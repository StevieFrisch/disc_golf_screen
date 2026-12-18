/*
 * World clock options (owner, 2026-12-17: "a world clock as a clock layout that shows world times from
 * 1-4 locations": one layout for one place, one for two, one for three or four). Mockups only, on the
 * real 128 x 64 grid with the board's fonts (small 3x5, medium 5x7), the clock's warm digits and the
 * weather's sun and moon icons. Fixed moment: 3:42 PM Wednesday Dec 16 in Boston (home).
 */
(function () {
  "use strict";
  var W = 128, H = 64;
  var WARM = [255, 190, 120], GRAY = [120, 120, 120], AMBER = [255, 140, 0], LINE = [70, 70, 70];
  var HOME_OFFSET = -300, AT = Date.UTC(2026, 11, 16, 20, 42, 27);
  var DAYS3 = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"], DAYS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
  var MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  /* name, minutes from UTC, sunrise and sunset (local hours, rough) */
  var CITIES = {
    london: { name: "LONDON", offset: 0, rise: 8, set: 16 },
    tokyo: { name: "TOKYO", offset: 540, rise: 7, set: 16.5 },
    sydney: { name: "SYDNEY", offset: 660, rise: 5.7, set: 20 },
    denver: { name: "DENVER", offset: -420, rise: 7.2, set: 16.6 }
  };

  /* ---------- drawing helpers (fonts as on the board) ---------- */
  function medium(fb, t, x, y, c) { var f = fb.font; fb.font = FONT_5X7; try { fb.drawText(t, x, y, c); } finally { fb.font = f; } }
  function mWidth(t) { t = String(t); return t.length ? t.length * 6 - 1 : 0; }
  function big(fb, t, x, y, c, s) {
    t = String(t).toUpperCase();
    for (var n = 0; n < t.length; n++) {
      var g = FONT_3X5.glyphs[t[n]];
      if (!g) continue;
      for (var r = 0; r < 5; r++) for (var k = 0; k < 3; k++) if (g[r][k] === "#") fb.fillRect(x + (n * 4 + k) * s, y + r * s, s, s, c);
    }
  }
  function bWidth(t, s) { t = String(t); return t.length ? (t.length * 4 - 1) * s : 0; }
  function icon(fb, kind, size, x, y) {
    var rows = WX_ICONS[size][kind];
    for (var r = 0; r < rows.length; r++) for (var k = 0; k < rows[r].length; k++) { var c = WX_PALETTE[rows[r][k]]; if (c) fb.setPixel(x + k, y + r, c); }
  }

  /* ---------- a city's time ---------- */
  function local(city) {
    var t = Math.floor(AT / 1000) + city.offset * 60, d = new Date(t * 1000);
    var h = d.getUTCHours(), m = d.getUTCMinutes(), wd = d.getUTCDay();
    var home = new Date((Math.floor(AT / 1000) + HOME_OFFSET * 60) * 1000);
    var diff = (city.offset - HOME_OFFSET) / 60, hours = h + m / 60;
    return { hm: (h % 12 || 12) + ":" + (m < 10 ? "0" : "") + m, ap: h < 12 ? "AM" : "PM", day3: DAYS3[wd], day: DAYS[wd],
      date: MONTHS[d.getUTCMonth()] + " " + d.getUTCDate(), otherDay: wd !== home.getUTCDay(),
      diff: (diff >= 0 ? "+" : "-") + Math.abs(diff) + (Math.abs(diff) === 1 ? " HR" : " HRS"), diffShort: (diff >= 0 ? "+" : "-") + Math.abs(diff) + "H",
      sky: hours >= city.rise && hours < city.set ? "clear" : "clearn" };
  }

  var options = {};

  /* 1A: one city, big warm digits like the digits clock; the date and how far from home under it. */
  options.oneBig = function (fb) {
    var c = CITIES.tokyo, t = local(c);
    medium(fb, c.name, 2, 2, WARM);
    icon(fb, t.sky, "S", 116, 1);
    var w = bWidth(t.hm, 5), x = Math.floor((W - w) / 2) - 6;
    big(fb, t.hm, x, 13, WARM, 5);
    fb.drawText(t.ap, x + w + 3, 33, [153, 114, 72]);
    fb.drawTextCenter(t.day + " " + t.date, 45, GRAY);
    fb.drawTextCenter(t.diff + " FROM HOME", 55, t.otherDay ? AMBER : GRAY);
  };

  /* 1B: one city, an analog dial (the analog clock's) on the left panel, the city and its time on the right. */
  options.oneDial = function (fb) {
    var c = CITIES.london, t = local(c), tmp = new Framebuffer(W, H, FONT_3X5);
    Screens.drawClock(tmp, { style: "analog", date: "2026-12-16", wd: 3 }, AT, c.offset);
    for (var y = 0; y < H; y++) for (var x = 0; x < 64; x++) {
      var i = (y * W + x) * 3;
      fb.pixels[i] = tmp.pixels[i]; fb.pixels[i + 1] = tmp.pixels[i + 1]; fb.pixels[i + 2] = tmp.pixels[i + 2];
    }
    medium(fb, c.name, 68, 4, WARM);
    big(fb, t.hm, 68, 16, WARM, 2);
    fb.drawText(t.ap, 68 + bWidth(t.hm, 2) + 3, 21, [153, 114, 72]);
    fb.drawText(t.day3 + " " + t.date, 68, 34, GRAY);
    fb.drawText(t.diff, 68, 43, t.otherDay ? AMBER : GRAY);
    icon(fb, t.sky, "M", 68, 49);
  };

  /* 2A: two cities, one per panel. */
  options.twoSide = function (fb) {
    [CITIES.london, CITIES.tokyo].forEach(function (c, k) {
      var t = local(c), x0 = k * 64, cx = x0 + 32;
      medium(fb, c.name, cx - Math.floor(mWidth(c.name) / 2), 3, WARM);
      var w = bWidth(t.hm, 3);
      big(fb, t.hm, cx - Math.floor(w / 2), 16, WARM, 3);
      var line = t.ap + " " + t.day3;
      fb.drawText(line, cx - Math.floor(fb.textWidth(line) / 2), 36, GRAY);
      fb.drawText(t.diffShort, cx - Math.floor(fb.textWidth(t.diffShort) / 2), 44, t.otherDay ? AMBER : GRAY);
      icon(fb, t.sky, "S", cx - 5, 52);
    });
    fb.fillRect(63, 4, 1, 56, LINE);
  };

  /* 2B: two cities, stacked: the city and its day on the left, the time big on the right. */
  options.twoStack = function (fb) {
    [CITIES.london, CITIES.tokyo].forEach(function (c, k) {
      var t = local(c), y0 = k * 32;
      icon(fb, t.sky, "S", 1, y0 + 4);
      medium(fb, c.name, 15, y0 + 5, WARM);
      fb.drawText(t.day3 + " " + t.diffShort, 15, y0 + 17, t.otherDay ? AMBER : GRAY);
      var w = bWidth(t.hm, 3);
      big(fb, t.hm, 113 - w, y0 + 8, WARM, 3);
      fb.drawText(t.ap, 116, y0 + 18, [153, 114, 72]);
    });
    fb.fillRect(2, 31, 124, 1, LINE);
  };

  /* 3A: rows: sun or moon, the city, the day when it is not home's, the time. Four rows 16 px apart, three 21 apart. */
  function rows(fb, list) {
    var pitch = list.length > 3 ? 16 : 21, top = list.length > 3 ? 0 : 1;
    list.forEach(function (c, i) {
      var t = local(c), y0 = top + i * pitch;
      icon(fb, t.sky, "S", 1, y0 + 3);
      medium(fb, c.name, 15, y0 + 4, WARM);
      if (t.otherDay) fb.drawText(t.day3, 66, y0 + 6, AMBER);
      medium(fb, t.hm, 112 - mWidth(t.hm) + 1, y0 + 4, WARM);
      fb.drawText(t.ap, 115, y0 + 6, [153, 114, 72]);
    });
  }
  options.rows4 = function (fb) { rows(fb, [CITIES.london, CITIES.tokyo, CITIES.sydney, CITIES.denver]); };
  options.rows3 = function (fb) { rows(fb, [CITIES.london, CITIES.tokyo, CITIES.sydney]); };

  /* 3B: cards, two per panel: the city, the sun or moon, the time, the day and how far from home. Three: the third across both panels. */
  function card(fb, c, x0, y0, wide) {
    var t = local(c);
    medium(fb, c.name, x0 + 2, y0 + 1, WARM);
    icon(fb, t.sky, "S", x0 + (wide ? 124 : 60) - 10, y0 + 0);
    big(fb, t.hm, x0 + 2, y0 + 11, WARM, 2);
    fb.drawText(t.ap, x0 + 2 + bWidth(t.hm, 2) + 3, y0 + 16, [153, 114, 72]);
    fb.drawText(t.day3 + " " + t.diffShort, wide ? x0 + 70 : x0 + 2, wide ? y0 + 16 : y0 + 24, t.otherDay ? AMBER : GRAY);
  }
  options.cards4 = function (fb) {
    [CITIES.london, CITIES.tokyo, CITIES.sydney, CITIES.denver].forEach(function (c, i) { card(fb, c, (i % 2) * 64, Math.floor(i / 2) * 32, false); });
    fb.fillRect(63, 2, 1, 60, LINE);
    fb.fillRect(2, 31, 124, 1, LINE);
  };
  options.cards3 = function (fb) {
    card(fb, CITIES.london, 0, 0, false);
    card(fb, CITIES.tokyo, 64, 0, false);
    card(fb, CITIES.sydney, 0, 32, true);
    fb.fillRect(63, 2, 1, 28, LINE);
    fb.fillRect(2, 31, 124, 1, LINE);
  };

  if (typeof globalThis !== "undefined") globalThis.WorldClockOptions = options;
})();
