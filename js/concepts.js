/*
 * Five rough board design concepts, drawn on the real 128 x 64 grid with the real font,
 * for choosing a direction before polishing. Exploration only: nothing here is used by
 * the simulator or the server. All players and events are invented (same as the sample).
 */
(function () {
  var W = 128, H = 64;
  var WHITE = [230, 230, 230], DIM = [120, 120, 120], FAINT = [40, 40, 40];
  var GREEN = [60, 220, 90], RED = [255, 70, 70], AMBER = [255, 176, 0];

  var EVENTS = {
    cedar: { id: "cedar", code: "CRO", name: "Cedar Ridge Open", shortName: "CEDAR RIDGE OPEN", status: "live", round: 2, totalRounds: 3, color: [60, 200, 90],
      leader: { name: "Bram Kestrel", place: 1, toPar: -10, thru: 13 } },
    lake: { id: "lake", code: "LSC", name: "Lakeshore Classic", shortName: "LAKESHORE CLASSIC", status: "live", round: 1, totalRounds: 4, color: [70, 130, 255],
      leader: { name: "Ada Marsh", place: 1, toPar: -7, thru: 10 } },
    granite: { id: "granite", code: "GPI", name: "Granite Peak Invitational", shortName: "GRANITE PEAK INV", status: "live", round: 3, totalRounds: 3, color: [255, 140, 30],
      leader: null }
  };

  var PLAYERS = [
    { id: "p13", name: "Lena Strand", eventId: "granite", place: 1, tied: false, toPar: -11, thru: 18, status: "finished" },
    { id: "p1", name: "Rowan Hale", eventId: "cedar", place: 2, tied: true, toPar: -7, thru: 12, status: "playing" },
    { id: "p9", name: "Wren Abbott", eventId: "lake", place: 3, tied: false, toPar: -5, thru: 9, status: "playing" },
    { id: "p2", name: "Jasper Quill", eventId: "cedar", place: 6, tied: true, toPar: -4, thru: 14, status: "playing" },
    { id: "p10", name: "Felix Ortega", eventId: "lake", place: 8, tied: true, toPar: -3, thru: 11, status: "playing" },
    { id: "p5", name: "Nora Vance", eventId: "cedar", place: 11, tied: false, toPar: -1, thru: 10, status: "playing" },
    { id: "p14", name: "Otis Fairweather", eventId: "granite", place: 15, tied: true, toPar: 0, thru: 18, status: "finished" },
    { id: "p11", name: "Juno Park", eventId: "lake", place: 22, tied: true, toPar: 2, thru: 6, status: "playing" }
  ];

  var SNAPSHOT = { updatedAt: "2026-12-10T18:00:00Z", events: Object.keys(EVENTS).map(function (k) { return EVENTS[k]; }), players: PLAYERS };

  var TICKER = "HALE BIRDIES 12, NOW -7 (T2)    STRAND WINS GRANITE PEAK AT -11    ABBOTT UP TO 3RD AT LAKESHORE    QUILL BOGEY 14, -4 (T6)    ";

  /* ---------- helpers ---------- */

  function scale(c, f) { return [Math.round(c[0] * f), Math.round(c[1] * f), Math.round(c[2] * f)]; }
  function par(n) { return n < 0 ? String(n) : n === 0 ? "E" : "+" + n; }
  function parColor(n) { return n < 0 ? GREEN : n === 0 ? WHITE : RED; }
  function place(p) { return (p.tied && p.place < 100 ? "T" : "") + p.place; }
  function thru(p) { return p.status === "finished" ? "F" : p.status === "notStarted" ? "-" : String(p.thru); }
  function initialName(name) { var w = name.split(" "); return w[0][0] + ". " + w.slice(1).join(" "); }
  function lastName(name) { var w = name.split(" "); return w[w.length - 1]; }
  function roundText(ev) { return "R" + ev.round + "/" + ev.totalRounds; }

  /* Text drawn at 2x or 3x by repeating each font pixel as a block. */
  function bigWidth(fb, text, s) { var n = String(text).length; return n ? (n * fb.font.advance - 1) * s : 0; }
  function big(fb, text, x, y, c, s) {
    var f = fb.font, t = String(text).toUpperCase();
    for (var i = 0; i < t.length; i++) {
      var g = f.glyphs[t[i]] || f.glyphs[" "];
      for (var r = 0; r < f.height; r++) for (var k = 0; k < f.width; k++) {
        if (g[r][k] === "#") fb.fillRect(x + (i * f.advance + k) * s, y + r * s, s, s, c);
      }
    }
  }
  function bigRight(fb, text, right, y, c, s) { big(fb, text, right - bigWidth(fb, text, s) + 1, y, c, s); }
  function bigCenter(fb, text, cx, y, c, s) { big(fb, text, Math.round(cx - bigWidth(fb, text, s) / 2), y, c, s); }
  function centerIn(fb, text, x0, x1, y, c) { fb.drawText(text, Math.round((x0 + x1 + 1 - fb.textWidth(text)) / 2), y, c); }

  function dots(fb, index, count, y) {
    if (count < 2) return;
    var x = Math.round((W - (count * 3 - 1)) / 2);
    for (var i = 0; i < count; i++) fb.fillRect(x + i * 3, y, 2, 1, i === index ? WHITE : FAINT);
  }

  function holeBar(fb, p, x, y, seg, gap, h, color) {
    for (var i = 0; i < 18; i++) {
      var done = p.status === "finished" || i < p.thru;
      fb.fillRect(x + i * (seg + gap), y, seg, h, done ? color : FAINT);
    }
  }

  function eventHeader(fb, ev) {
    fb.fillRect(0, 0, W, 9, scale(ev.color, 0.3));
    fb.drawText(ev.shortName, 2, 2, WHITE);
    fb.drawTextRight(roundText(ev), W - 3, 2, WHITE);
  }

  /* ---------- the five concepts; each draws one moment (t = seconds) ---------- */

  var concepts = {};

  /* 1. Leaderboard: today's design, drawn by the real screens.js. */
  concepts.leaderboard = function (fb, t) {
    var pages = Screens.buildPages(SNAPSHOT, Screens.rowsPerPage(H), "list");
    var i = Math.floor(t / 5) % pages.length;
    Screens.drawLeaderboard(fb, pages[i], i, pages.length);
    return "lb" + i;
  };

  /* 2. Spotlight: one player at a time, big enough to read across a room. */
  concepts.spotlight = function (fb, t) {
    var i = Math.floor(t / 4) % PLAYERS.length, p = PLAYERS[i], ev = EVENTS[p.eventId];
    eventHeader(fb, ev);
    big(fb, initialName(p.name).length > 15 ? lastName(p.name) : initialName(p.name), 2, 12, WHITE, 2);
    big(fb, par(p.toPar), 2, 26, parColor(p.toPar), 3);
    bigRight(fb, place(p), W - 3, 26, WHITE, 2);
    fb.drawTextRight(p.status === "finished" ? "FINISHED" : "THRU " + p.thru, W - 3, 38, DIM);
    holeBar(fb, p, 2, 47, 6, 1, 3, p.status === "finished" ? scale(ev.color, 0.8) : [110, 110, 110]);
    centerIn(fb, (i + 1) + " OF " + PLAYERS.length, 0, W - 1, 54, DIM);
    return "sp" + i;
  };

  /* 3. Split: left panel features one player, right panel lists the rest. */
  concepts.split = function (fb, t) {
    var i = Math.floor(t / 5) % PLAYERS.length, p = PLAYERS[i], ev = EVENTS[p.eventId];
    fb.fillRect(0, 0, 64, 9, scale(ev.color, 0.3));
    fb.drawText(ev.code + " " + roundText(ev), 2, 2, WHITE);
    var ln = lastName(p.name);
    if (bigWidth(fb, ln, 2) <= 60) big(fb, ln, 2, 12, WHITE, 2); else fb.drawText(fb.fit(ln, 60), 2, 15, WHITE);
    big(fb, par(p.toPar), 2, 26, parColor(p.toPar), 3);
    fb.drawText(place(p), 2, 45, WHITE);
    fb.drawTextRight(p.status === "finished" ? "F" : "THRU " + p.thru, 61, 45, DIM);
    holeBar(fb, p, 2, 53, 2, 1, 2, p.status === "finished" ? scale(ev.color, 0.8) : [110, 110, 110]);

    fb.fillRect(64, 0, 1, H, FAINT);
    fb.fillRect(65, 0, 63, 9, [28, 28, 28]);
    fb.drawText("FAVORITES", 67, 2, DIM);
    var rest = PLAYERS.filter(function (q) { return q !== p; }).slice(0, 6);
    rest.forEach(function (q, r) {
      var y = 11 + r * 9;
      fb.fillRect(66, y, 2, 5, EVENTS[q.eventId].color);
      fb.drawText(fb.fit(lastName(q.name), 36), 70, y, WHITE);
      fb.drawTextRight(par(q.toPar), 126, y, parColor(q.toPar));
    });
    dots(fb, i, PLAYERS.length, 63);
    return "sx" + i;
  };

  /* 4. Event pages: one event at a time, with the field leader on top for context. */
  concepts.event = function (fb, t) {
    var ids = Object.keys(EVENTS), e = Math.floor(t / 6) % ids.length, ev = EVENTS[ids[e]];
    eventHeader(fb, ev);
    var favs = PLAYERS.filter(function (p) { return p.eventId === ev.id; });
    var leader = ev.leader || { name: favs[0].name, place: favs[0].place, toPar: favs[0].toPar, thru: favs[0].thru, status: favs[0].status, fav: true };
    function row(y, p, nameColor, placeColor) {
      fb.drawTextRight(place(p), 15, y, placeColor);
      fb.drawText(fb.fit(initialName(p.name), 84), 19, y, nameColor);
      fb.drawTextRight(par(p.toPar), 107, y, parColor(p.toPar));
      fb.drawTextRight(p.status === "finished" ? "F" : String(p.thru), 126, y, DIM);
    }
    row(12, leader, leader.fav ? WHITE : AMBER, AMBER);
    fb.fillRect(1, 19, 126, 1, FAINT);
    favs.filter(function (p) { return !(leader.fav && p.name === leader.name); }).slice(0, 4).forEach(function (p, r) {
      row(22 + r * 9, p, WHITE, DIM);
    });
    dots(fb, e, ids.length, 63);
    return "ev" + e;
  };

  /* 5. Tiles + ticker: three players as big tiles, news scrolling along the bottom. */
  concepts.tiles = function (fb, t) {
    var pages = Math.ceil(PLAYERS.length / 3), pg = Math.floor(t / 6) % pages;
    var x = 2;
    Object.keys(EVENTS).forEach(function (k) {
      var ev = EVENTS[k], s = ev.code + " R" + ev.round;
      fb.drawText(s, x, 1, ev.color); x += fb.textWidth(s) + 8;
    });
    PLAYERS.slice(pg * 3, pg * 3 + 3).forEach(function (p, i) {
      var x0 = i * 43, x1 = x0 + 41, ev = EVENTS[p.eventId], cx = (x0 + x1 + 1) / 2;
      fb.fillRect(x0, 8, 42, 44, [14, 14, 14]);
      fb.fillRect(x0, 8, 42, 2, ev.color);
      centerIn(fb, fb.fit(lastName(p.name), 40), x0, x1, 13, WHITE);
      bigCenter(fb, par(p.toPar), cx, 21, parColor(p.toPar), 2);
      centerIn(fb, place(p), x0, x1, 34, WHITE);
      centerIn(fb, p.status === "finished" ? "F" : "THRU " + p.thru, x0, x1, 42, DIM);
    });
    fb.fillRect(0, 54, W, 1, FAINT);
    var tw = fb.textWidth(TICKER) + 4, off = Math.floor(t * 20) % tw;
    fb.drawText(TICKER, 2 - off, 57, AMBER);
    fb.drawText(TICKER, 2 - off + tw, 57, AMBER);
    return "tk" + pg + ":" + off;
  };

  /* ---------- wiring up the canvases ---------- */

  var boards = [];
  document.querySelectorAll("canvas[data-concept]").forEach(function (canvas) {
    var fb = new Framebuffer(W, H, FONT_3X5);
    boards.push({ fb: fb, led: new LedRenderer(canvas, fb), draw: concepts[canvas.dataset.concept], key: null });
  });

  var start = Date.now();
  function tick() {
    var t = (Date.now() - start) / 1000;
    boards.forEach(function (b) {
      b.fb.clear();
      var key = b.draw(b.fb, t);
      if (key !== b.key) { b.key = key; b.led.draw(); }
    });
  }
  tick();
  setInterval(tick, 50);
})();
