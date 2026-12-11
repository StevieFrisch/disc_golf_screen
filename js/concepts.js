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

  /* ================= Round 2: highlights and stats ================= */

  /* Invented course: par and length (feet) per hole, and the field's average strokes per hole. */
  var PARS = [3, 4, 3, 3, 5, 3, 4, 3, 3, 4, 3, 3, 5, 3, 4, 3, 3, 4];
  var LENGTHS = [280, 390, 255, 300, 610, 240, 410, 265, 330, 420, 290, 312, 640, 268, 455, 300, 245, 430];
  var FIELD_AVG = [3.0, 4.1, 3.0, 2.9, 4.6, 3.1, 4.2, 3.0, 3.1, 4.0, 2.9, 2.9, 4.7, 3.2, 4.1, 3.0, 2.8, 4.1];

  /* Strokes per hole this round (invented). */
  var HOLES = {
    p1: [3, 3, 2, 3, 4, 3, 4, 2, 3, 4, 3, 2],
    p9: [3, 4, 3, 2, 4, 3, 5, 3, 3],
    p2: [3, 4, 3, 3, 4, 3, 4, 3, 4, 4, 3, 3, 4, 4],
    p10: [2, 4, 3, 3, 4, 3, 3, 3, 3, 4, 3],
    p5: [3, 4, 4, 3, 5, 3, 4, 3, 3, 4],
    p13: [3, 3, 3, 2, 4, 3, 4, 3, 3, 4, 2, 3, 4, 3, 4, 3, 2, 4],
    p14: [3, 4, 3, 4, 5, 3, 4, 2, 3, 4, 3, 3, 5, 3, 4, 3, 3, 4],
    p11: [3, 5, 3, 3, 5, 4]
  };

  /*
   * Throws on each player's last hole, only where a scorekeeper tracked them: where the disc
   * ended up after each throw and how far from the basket (feet). From PDGA's live throw status.
   */
  var TRAILS = {
    p1: [{ zone: "C1", dist: 18 }, { zone: "IN" }],
    p2: [{ zone: "OFF FWY", dist: 95 }, { zone: "C2", dist: 40 }, { zone: "C1", dist: 6 }, { zone: "IN" }],
    p13: [{ zone: "FWY", dist: 160 }, { zone: "C2", dist: 45 }, { zone: "C1", dist: 4 }, { zone: "IN" }]
  };

  /* Round stats from PDGA's stats service: percentages, parked and OB are counts. */
  var STATS = {
    p1: { FWH: 78, C1R: 58, C2R: 75, PKD: 2, C1X: 88, OB: 0 },
    p9: { FWH: 71, C1R: 44, C2R: 67, PKD: 1, C1X: 75, OB: 1 },
    p2: { FWH: 64, C1R: 43, C2R: 57, PKD: 0, C1X: 80, OB: 1 },
    p10: { FWH: 82, C1R: 55, C2R: 73, PKD: 1, C1X: 100, OB: 0 },
    p5: { FWH: 60, C1R: 40, C2R: 60, PKD: 0, C1X: 67, OB: 2 },
    p13: { FWH: 83, C1R: 61, C2R: 78, PKD: 3, C1X: 91, OB: 0 }
  };
  var STAT_NAMES = { FWH: "FAIRWAY HITS", C1R: "C1 IN REGULATION", C2R: "C2 IN REGULATION", PKD: "PARKED", C1X: "C1X PUTTING", OB: "OB" };

  var EAGLE = [80, 170, 255], PARC = [95, 95, 95], DOUBLE = [150, 30, 30], UNPLAYED = [25, 25, 25];
  var ZONE_COLOR = { FWY: WHITE, "OFF FWY": AMBER, C2: [120, 200, 255], C1: GREEN, OB: RED, IN: GREEN };

  function byId(id) { return PLAYERS.filter(function (p) { return p.id === id; })[0]; }
  function holesOf(p) { return HOLES[p.id] || []; }
  function roundToParOf(p) { return holesOf(p).reduce(function (s, v, i) { return s + v - PARS[i]; }, 0); }
  function resultColor(diff) { return diff <= -2 ? EAGLE : diff === -1 ? GREEN : diff === 0 ? PARC : diff === 1 ? RED : DOUBLE; }
  function resultName(strokes, parN) {
    var d = strokes - parN;
    if (strokes === 1) return "ACE";
    return d <= -2 ? "EAGLE" : d === -1 ? "BIRDIE" : d === 0 ? "PAR" : d === 1 ? "BOGEY" : d === 2 ? "DOUBLE" : "+" + d;
  }
  function lastHole(p) {
    var h = holesOf(p), i = h.length - 1;
    return i < 0 ? null : { n: i + 1, par: PARS[i], len: LENGTHS[i], strokes: h[i], avg: FIELD_AVG[i] };
  }
  /* 18 cells colored by result: green birdie, gray par, red bogey, blue eagle; faint = not played. */
  function resultBar(fb, p, x, y, w, gap, h) {
    var holes = holesOf(p);
    for (var i = 0; i < 18; i++) fb.fillRect(x + i * (w + gap), y, w, h, i < holes.length ? resultColor(holes[i] - PARS[i]) : UNPLAYED);
  }

  var FEW = ["p1", "p2", "p9", "p13"].map(byId);  /* a small group of active players */

  /* Left 64 x 64 panel: the featured player. */
  function featured(fb, p, withHoleLine) {
    var ev = EVENTS[p.eventId], rtp = roundToParOf(p);
    fb.fillRect(0, 0, 64, 9, scale(ev.color, 0.3));
    fb.drawText(ev.code + " " + roundText(ev), 2, 2, WHITE);
    var ln = lastName(p.name);
    if (bigWidth(fb, ln, 2) <= 60) big(fb, ln, 2, 12, WHITE, 2); else fb.drawText(fb.fit(ln, 60), 2, 15, WHITE);
    big(fb, par(p.toPar), 2, 25, parColor(p.toPar), 3);
    fb.drawTextRight("TODAY", 61, 26, DIM);
    fb.drawTextRight(par(rtp), 61, 33, scale(parColor(rtp), 0.8));
    fb.drawText(place(p), 2, 43, WHITE);
    fb.drawTextRight(p.status === "finished" ? "F" : "THRU " + p.thru, 61, 43, DIM);
    if (withHoleLine) {
      var lh = lastHole(p);
      fb.drawText("H" + lh.n, 2, 50, DIM);
      fb.drawTextRight(resultName(lh.strokes, lh.par), 61, 50, resultColor(lh.strokes - lh.par));
      resultBar(fb, p, 5, 57, 2, 1, 2);
    } else {
      resultBar(fb, p, 5, 52, 2, 1, 3);
    }
  }

  /* 6. Split + last hole: featured player left, their last hole (and throws, if tracked) right. */
  concepts.splitHole = function (fb, t) {
    var i = Math.floor(t / 6) % FEW.length, p = FEW[i], lh = lastHole(p), d = lh.strokes - lh.par;
    featured(fb, p, false);
    fb.fillRect(64, 0, 1, H, FAINT);
    fb.fillRect(65, 0, 63, 9, [28, 28, 28]);
    fb.drawText("HOLE " + lh.n, 67, 2, WHITE);
    fb.drawTextRight("PAR " + lh.par, 126, 2, DIM);
    fb.drawText(lh.len + " FT", 67, 12, DIM);
    big(fb, String(lh.strokes), 67, 20, resultColor(d), 3);
    fb.drawText(resultName(lh.strokes, lh.par), 81, 22, resultColor(d));
    fb.drawText("FIELD " + lh.avg.toFixed(1), 81, 30, DIM);
    var trail = TRAILS[p.id];
    if (trail) {
      trail.forEach(function (s, k) {
        var y = 39 + k * 6;
        fb.drawText(String(k + 1), 67, y, DIM);
        fb.drawText(s.zone === "IN" ? "IN THE BASKET" : s.zone + " " + s.dist + "FT", 73, y, ZONE_COLOR[s.zone] || WHITE);
      });
    } else {
      fb.drawText("THROWS NOT", 67, 42, [90, 90, 90]);
      fb.drawText("TRACKED", 67, 49, [90, 90, 90]);
    }
    return "sh" + i;
  };

  /* 7. Split + list for more players: featured left with last hole, right a list with a last-hole square. */
  concepts.splitMany = function (fb, t) {
    var i = Math.floor(t / 5) % PLAYERS.length, p = PLAYERS[i];
    featured(fb, p, true);
    fb.fillRect(64, 0, 1, H, FAINT);
    fb.fillRect(65, 0, 63, 9, [28, 28, 28]);
    fb.drawText("FAVORITES", 67, 2, DIM);
    fb.drawTextRight("LH", 126, 2, DIM);
    PLAYERS.filter(function (q) { return q !== p; }).slice(0, 6).forEach(function (q, r) {
      var y = 11 + r * 9, lh = lastHole(q);
      fb.fillRect(66, y, 2, 5, EVENTS[q.eventId].color);
      fb.drawText(fb.fit(lastName(q.name), 28), 70, y, WHITE);
      fb.drawTextRight(par(q.toPar), 115, y, parColor(q.toPar));
      if (lh) fb.fillRect(120, y, 5, 5, resultColor(lh.strokes - lh.par));
    });
    dots(fb, i, PLAYERS.length, 63);
    return "sm" + i;
  };

  /* 8. Last hole replay: one player, their last hole drawn tee to basket with each throw. */
  concepts.holeReplay = function (fb, t) {
    var list = FEW.slice(), i = Math.floor(t / 6) % list.length, p = list[i], ev = EVENTS[p.eventId], lh = lastHole(p), d = lh.strokes - lh.par;
    fb.fillRect(0, 0, W, 9, scale(ev.color, 0.3));
    fb.drawText(initialName(p.name), 2, 2, WHITE);
    fb.drawTextRight(place(p) + "  " + par(p.toPar), W - 3, 2, WHITE);
    fb.drawText("HOLE " + lh.n + "  PAR " + lh.par + "  " + lh.len + " FT", 2, 12, DIM);
    bigRight(fb, resultName(lh.strokes, lh.par), W - 3, 11, resultColor(d), 1);
    var trail = TRAILS[p.id];
    var x0 = 6, x1 = 116, ly = 38;
    var xAt = function (dist) { return Math.round(x0 + (1 - Math.min(dist, lh.len) / lh.len) * (x1 - x0)); };
    fb.fillRect(x0, ly, x1 - x0, 1, FAINT);
    fb.fillRect(x0 - 2, ly - 1, 3, 3, WHITE);                       /* tee pad */
    fb.drawBitmap(["#####", ".###.", "..#..", ".###.", "#####"], x1 + 2, ly - 2, { "#": [200, 200, 200] });  /* basket */
    fb.drawText("TEE", 2, ly + 5, DIM);
    if (trail) {
      trail.forEach(function (s, k) {
        if (s.zone === "IN") return;
        var x = xAt(s.dist), c = ZONE_COLOR[s.zone] || WHITE, label = s.zone + " " + s.dist;
        fb.fillRect(x - 1, ly - 1, 3, 3, c);
        var lx = Math.max(1, Math.min(W - 1 - fb.textWidth(label), x - Math.floor(fb.textWidth(label) / 2)));
        fb.drawText(label, lx, k % 2 ? ly + 5 : ly - 8, c);
      });
    } else {
      centerIn(fb, "THROWS NOT TRACKED ON THIS CARD", 0, W - 1, ly - 9, [90, 90, 90]);
    }
    fb.drawText("FIELD AVG " + lh.avg.toFixed(1), 2, 55, DIM);
    fb.drawTextRight("TODAY " + par(roundToParOf(p)), W - 3, 55, scale(parColor(roundToParOf(p)), 0.8));
    return "hr" + i;
  };

  /* 9. Scorecard grid: up to 6 players, every hole of the round as a colored cell. Good for many players. */
  concepts.scorecard = function (fb, t) {
    var pages = Math.ceil(PLAYERS.length / 6), pg = Math.floor(t / 6) % pages;
    fb.fillRect(0, 0, W, 9, [28, 28, 28]);
    fb.drawText("HOLE", 2, 2, DIM);
    for (var h = 0; h < 18; h += 3) fb.drawText(String(h + 1), 27 + h * 5, 2, DIM);
    PLAYERS.slice(pg * 6, pg * 6 + 6).forEach(function (p, r) {
      var y = 11 + r * 8, rtp = roundToParOf(p);
      fb.fillRect(0, y, 2, 5, EVENTS[p.eventId].color);
      fb.drawText(fb.fit(lastName(p.name), 20), 3, y, WHITE);
      resultBar(fb, p, 27, y, 4, 1, 5);
      fb.drawTextRight(par(rtp), 126, y, parColor(rtp));
    });
    dots(fb, pg, pages, 63);
    return "sc" + pg;
  };

  /* 10. Stat comparison: a few players side by side on this round's stats. */
  concepts.statCompare = function (fb, t) {
    var trio = [["p1", "p2", "p9"], ["p10", "p5", "p13"]], pg = Math.floor(t / 7) % trio.length;
    var ps = trio[pg].map(byId);
    fb.fillRect(0, 0, W, 9, [28, 28, 28]);
    fb.drawText("ROUND STATS", 2, 2, WHITE);
    fb.drawTextRight("TODAY", W - 3, 2, DIM);
    var cols = [52, 89, 126];
    ps.forEach(function (p, k) { fb.drawTextRight(fb.fit(lastName(p.name), 34), cols[k], 11, EVENTS[p.eventId].color); });
    ["FWH", "C1R", "C2R", "PKD", "C1X", "OB"].forEach(function (key, r) {
      var y = 19 + r * 7;
      fb.drawText(key, 2, y, DIM);
      var vals = ps.map(function (p) { return STATS[p.id][key]; });
      var best = key === "OB" ? Math.min.apply(null, vals) : Math.max.apply(null, vals);
      vals.forEach(function (v, k) {
        var text = key === "PKD" || key === "OB" ? String(v) : v + "%";
        fb.drawTextRight(text, cols[k], y, v === best ? GREEN : WHITE);
      });
    });
    dots(fb, pg, trio.length, 63);
    return "st" + pg;
  };

  /* 11. Stat leaders: one stat per page, all active players ranked with bars. Good for many players. */
  concepts.statLeaders = function (fb, t) {
    var keys = ["C1X", "FWH", "C1R", "PKD"], s = Math.floor(t / 6) % keys.length, key = keys[s];
    fb.fillRect(0, 0, W, 9, [28, 28, 28]);
    fb.drawText(STAT_NAMES[key], 2, 2, WHITE);
    fb.drawTextRight("TODAY", W - 3, 2, DIM);
    var ids = Object.keys(STATS).sort(function (a, b) { return STATS[b][key] - STATS[a][key]; }).slice(0, 6);
    var max = Math.max.apply(null, ids.map(function (id) { return STATS[id][key]; })) || 1;
    ids.forEach(function (id, r) {
      var p = byId(id), v = STATS[id][key], y = 11 + r * 8;
      fb.drawTextRight(String(r + 1), 6, y, DIM);
      fb.drawText(fb.fit(lastName(p.name), 36), 10, y, WHITE);
      var bw = Math.max(1, Math.round((v / max) * 52));
      fb.fillRect(50, y + 1, bw, 3, scale(EVENTS[p.eventId].color, 0.8));
      fb.drawTextRight(key === "PKD" ? String(v) : v + "%", 126, y, r === 0 ? GREEN : WHITE);
    });
    dots(fb, s, keys.length, 63);
    return "sl" + s;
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
