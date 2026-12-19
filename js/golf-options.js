/*
 * Live score layout options with bigger text (golf-options.html, owner 2026-12-18: "prototype some
 * options for disc golf live score displays where we adapt the bigger text I added for the departure
 * board"). Mockups only, on the real 128 x 64 grid with the board's fonts (small 3x5, medium 5x7) and
 * its score colors. "Today" is drawn by the real js/screens.js; the options are sketches.
 *
 * Two situations, the same in every option:
 *   cedar    Cedar Ridge Open MPO, round 2 of 3: a field leader nobody follows, and three favorites
 *            (one playing well, one in the middle, one finished).
 *   granite  Granite Peak Invitational MPO, final round: a favorite leads, and two favorites share a
 *            last name (Kevin and Bryan Shields), so their names get an initial.
 * LED rules kept: no text on lit pixels, headers are colored text on black, separators single lines,
 * fills only where the fill is the information (hole cells, the event's color stripe).
 */
(function () {
  "use strict";
  var W = 128, H = 64;
  var TEXT = [235, 235, 235], DIM = [120, 120, 120], LINE = [45, 45, 45], AMBER = [255, 140, 0];
  var UNDER = [40, 200, 0], OVER = [255, 0, 0], EAGLE = [0, 110, 255], PARC = [95, 95, 95], WORSE = [180, 20, 0];
  var PARS = [3, 4, 3, 3, 5, 3, 4, 3, 3, 4, 3, 3, 5, 3, 4, 3, 3, 4];

  var CEDAR = { id: "cedar", code: "CRO", name: "Cedar Ridge Open", shortName: "CEDAR RIDGE OPEN", status: "live", round: 2, totalRounds: 3, color: [60, 200, 90] };
  var LAKE = { id: "lake", code: "LSC", name: "Lakeshore Classic", shortName: "LAKESHORE CLASSIC", status: "live", round: 1, totalRounds: 4, color: [70, 130, 255] };
  var GRANITE = { id: "granite", code: "GPI", name: "Granite Peak Invitational", shortName: "GRANITE PEAK INV", status: "live", round: 3, totalRounds: 3, color: [255, 140, 30] };

  /* Invented hole-by-hole strokes adding up to the round score, the last hole played being `last` (strokes minus par). */
  function holes(roundToPar, thru, last) {
    var d = [], i;
    for (i = 0; i < thru; i++) d.push(0);
    if (thru) d[thru - 1] = last;
    var rest = roundToPar - last, sign = rest < 0 ? -1 : 1;
    for (i = 0; i < Math.abs(rest) && i * 2 < thru - 1; i++) d[i * 2] += sign;
    return PARS.map(function (par, h) { return h < thru ? par + d[h] : null; });
  }
  function pl(id, name, ev, place, tied, toPar, roundToPar, thru, last, status) {
    return { id: id, name: name, eventId: ev, division: "MPO", place: place, tied: tied, toPar: toPar, roundToPar: roundToPar,
      thru: thru, status: status || "playing", holes: holes(roundToPar, thru, last), pars: PARS.slice(), lastHole: thru || null };
  }
  var SCENES = {
    cedar: {
      event: CEDAR,
      leader: { name: "Lark Pryor", place: 1, tied: false, toPar: -11, roundToPar: -5, thru: 12, status: "playing", follow: false },
      players: [
        pl("p1", "David Fleck", "cedar", 3, true, -9, -4, 14, -1),
        pl("p2", "Stevie Frisch", "cedar", 12, true, -6, -2, 12, 0),
        pl("p4", "Andrew Cochran", "cedar", 31, false, -2, 1, 18, 1, "finished")
      ]
    },
    /* The hard case: a 3-digit round score, a long last name, even par, a big number over par, a place over 100. */
    lake: {
      event: LAKE,
      leader: { name: "Ike Barlow", place: 1, tied: false, toPar: -10, roundToPar: -10, thru: 18, status: "finished", follow: false },
      players: [
        pl("p10", "Stephen Durning", "lake", 22, true, 0, 0, 9, 0),
        pl("p20", "Alexander Featherstone", "lake", 61, true, 4, 4, 13, 1),
        pl("p21", "Cal Dorsey", "lake", 104, false, 12, 12, 16, 2)
      ]
    },
    granite: {
      event: GRANITE,
      leader: null,  // the leader is a favorite: Kevin's row is the top row
      players: [
        pl("p14", "Kevin Shields", "granite", 1, false, -22, -6, 11, -1),
        pl("p15", "Bryan Shields", "granite", 2, false, -21, -5, 18, 0, "finished")
      ]
    }
  };

  /* ---------- small helpers (as the board formats them) ---------- */
  function placeText(p) { return (p.tied && p.place < 100 ? "T" : "") + p.place; }
  function parText(v) { return v === 0 ? "E" : v > 0 ? "+" + v : String(v); }
  function parColor(v) { return v < 0 ? UNDER : v > 0 ? OVER : TEXT; }
  function thruText(p) { return p.status === "finished" ? "F" : p.status === "notStarted" ? "-" : String(p.thru); }
  function resultColor(d) { return d <= -2 ? EAGLE : d === -1 ? UNDER : d === 0 ? PARC : d === 1 ? OVER : WORSE; }
  function resultName(strokes, par) {
    var d = strokes - par;
    return strokes === 1 ? "ACE" : d <= -2 ? "EAGLE" : d === -1 ? "BIRDIE" : d === 0 ? "PAR" : d === 1 ? "BOGEY" : d === 2 ? "DOUBLE" : "+" + d;
  }
  function lastOf(p) {
    if (!p.lastHole || !p.holes) return null;
    var s = p.holes[p.lastHole - 1], par = p.pars[p.lastHole - 1];
    return { n: p.lastHole, d: s - par, name: resultName(s, par) };
  }
  function scale(c, k) { return [Math.round(c[0] * k), Math.round(c[1] * k), Math.round(c[2] * k)]; }
  /* Rows of a page: the leader first (amber place), then the favorites; a favorite who leads is the top row. */
  function rowsOf(scene) {
    var out = [];
    if (scene.leader) out.push({ p: scene.leader, leader: true, follow: false });
    scene.players.forEach(function (p) { out.push({ p: p, leader: p.place === 1, follow: true }); });
    return out;
  }
  /* Last names; an initial when two players on the page share one ("K. SHIELDS"). */
  function names(scene, full, tight) {
    var all = rowsOf(scene).map(function (r) { return r.p; }), last = {};
    all.forEach(function (p) { var l = p.name.split(" ").pop().toUpperCase(); last[l] = (last[l] || 0) + 1; });
    return function (p) {
      if (full) return p.name.toUpperCase();
      var parts = p.name.toUpperCase().split(" "), l = parts[parts.length - 1];
      return last[l] > 1 ? parts[0][0] + (tight ? "." : ". ") + l : l;
    };
  }

  /* ---------- fonts as on the board ---------- */
  function medium(fb, t, x, y, c) { var f = fb.font; fb.font = FONT_5X7; try { fb.drawText(t, x, y, c); } finally { fb.font = f; } }
  function mWidth(t) { t = String(t); return t.length ? t.length * 6 - 1 : 0; }
  function mRight(fb, t, right, y, c) { medium(fb, t, right - mWidth(t) + 1, y, c); }
  function mFit(t, w) { t = String(t); while (t.length && mWidth(t) > w) t = t.slice(0, -1); return t.replace(/[\s.]+$/, ""); }
  function big(fb, t, x, y, c, s) {
    t = String(t).toUpperCase();
    for (var n = 0; n < t.length; n++) {
      var g = FONT_3X5.glyphs[t[n]];
      if (!g) continue;
      for (var r = 0; r < 5; r++) for (var k = 0; k < 3; k++) if (g[r][k] === "#") fb.fillRect(x + (n * 4 + k) * s, y + r * s, s, s, c);
    }
  }
  function bWidth(t, s) { t = String(t); return t.length ? (t.length * 4 - 1) * s : 0; }
  function bRight(fb, t, right, y, c, s) { big(fb, t, right - bWidth(t, s) + 1, y, c, s); }
  function sFit(fb, t, w) { t = String(t); while (t.length && fb.textWidth(t) > w) t = t.slice(0, -1); return t.replace(/\s+$/, ""); }
  function header(fb, ev, y) {
    var round = "R" + ev.round + "/" + ev.totalRounds;
    fb.drawTextRight(round, 126, y, TEXT);
    fb.drawText(sFit(fb, ev.shortName + " MPO", 126 - fb.textWidth(round) - 5), 1, y, ev.color);
  }
  /* One cell per hole: played holes a 5 x 3 cell in the result's color, holes still to play a single dim dot. */
  function holeCells(fb, p, x, y, pitch) {
    for (var h = 0; h < 18; h++) {
      var s = p.holes ? p.holes[h] : null;
      if (s == null) fb.setPixel(x + h * pitch + 2, y + 1, [40, 40, 40]);
      else fb.fillRect(x + h * pitch, y, pitch - 2, 3, resultColor(s - p.pars[h]));
    }
  }

  var options = {};

  /* Today: the real board code. */
  options.today = function (fb, key) {
    var sc = SCENES[key], ev = Object.assign({}, sc.event, { leaders: { MPO: sc.leader || sc.players[0] } });
    var snap = { events: [ev], players: sc.players };
    var pages = Screens.buildPages(snap, 6, "events");
    if (pages.length) Screens.drawPage(fb, pages[0], 0, pages.length);
  };

  /* One score row (A and B): place and last name medium, the total medium, today's round small and
     dimmer (as on today's board), holes played small at the right edge. */
  function scoreRow(fb, r, nm, y, placeRight, nameX, totalRight, todayRight) {
    var p = r.p, total = parText(p.toPar);
    mRight(fb, placeText(p), placeRight, y, r.leader ? AMBER : DIM);
    medium(fb, mFit(nm(p), totalRight - mWidth(total) + 1 - 4 - nameX), nameX, y, r.follow ? TEXT : AMBER);
    mRight(fb, total, totalRight, y, parColor(p.toPar));
    if (p.roundToPar != null) fb.drawTextRight(parText(p.roundToPar), todayRight, y + 1, scale(parColor(p.roundToPar), 0.6));
    fb.drawTextRight(thruText(p), 126, y + 1, p.status === "finished" ? TEXT : DIM);
  }

  /* A (owner's pick, 2026-12-18, then "make the current score the same size as the overall score"):
     today's small header, then 4 rows: place, last name, the total and today's round all medium (today's
     dimmer, as on today's board), holes played small at the right edge. Two players with one last name:
     "K.SHIELDS" (no space, so it fits beside two medium scores). */
  options.a = function (fb, key) {
    var sc = SCENES[key], nm = names(sc, false, true);
    header(fb, sc.event, 1);
    fb.fillRect(1, 8, 126, 1, LINE);
    rowsOf(sc).slice(0, 4).forEach(function (r, i) {
      var y = 12 + i * 13, p = r.p, total = parText(p.toPar);
      /* columns: place to x 16, name from x 21, total to x 94, today to x 115 (two 3-character scores keep
         4 px between them), holes played to x 126 */
      mRight(fb, placeText(p), 16, y, r.leader ? AMBER : DIM);
      medium(fb, mFit(nm(p), 94 - mWidth(total) + 1 - 3 - 21), 21, y, r.follow ? TEXT : AMBER);
      mRight(fb, total, 94, y, parColor(p.toPar));
      if (p.roundToPar != null) mRight(fb, parText(p.roundToPar), 115, y, scale(parColor(p.roundToPar), 0.6));
      fb.drawTextRight(thruText(p), 126, y + 1, p.status === "finished" ? TEXT : DIM);
    });
  };

  /* B. Like the departure board: no header, 5 rows 13 px apart, and the event's color as one stripe down
     the left of all its rows (one stripe per tournament on the page). With fewer rows the event name
     and round take the last row's place (as the clock does on the departure board). */
  options.b = function (fb, key) {
    var sc = SCENES[key], nm = names(sc), rows = rowsOf(sc).slice(0, 5);
    rows.forEach(function (r, i) { scoreRow(fb, r, nm, 2 + i * 13, 21, 26, 105, 115); });
    var first = 0;
    for (var i = 1; i <= rows.length; i++) {  /* rows of one tournament share one stripe */
      if (i === rows.length || (rows[i].ev || sc.event) !== (rows[first].ev || sc.event)) {
        fb.fillRect(0, 2 + first * 13 - 1, 2, (i - 1 - first) * 13 + 9, (rows[first].ev || sc.event).color);
        first = i;
      }
    }
    if (rows.length < 5) {
      var ev = sc.event, t = sFit(fb, ev.shortName + "  R" + ev.round + "/" + ev.totalRounds, 124);
      fb.drawTextRight(t, 126, 55, ev.color);
    }
  };

  /* C. Two players a page: the tournament once at the top (each block names its own only when the two
     are at different tournaments), then per player: place and name medium, the total doubled, holes
     played, today's round and the last hole small, and a cell per hole. */
  function playerBlock(fb, p, nm, y0) {
    var last = lastOf(p);
    mRight(fb, placeText(p), 17, y0, p.place === 1 ? AMBER : DIM);
    var total = parText(p.toPar);
    bRight(fb, total, 126, y0 - 1, parColor(p.toPar), 2);
    medium(fb, mFit(nm(p), 126 - bWidth(total, 2) - 4 - 22), 22, y0, TEXT);
    var x = 1, thru = p.status === "finished" ? "FINISHED" : "THRU " + p.thru;
    fb.drawText(thru, x, y0 + 11, DIM); x += fb.textWidth(thru) + 6;
    fb.drawText("TODAY", x, y0 + 11, DIM); x += fb.textWidth("TODAY") + 4;
    fb.drawText(parText(p.roundToPar), x, y0 + 11, parColor(p.roundToPar));
    if (last) fb.drawTextRight(last.name, 126, y0 + 11, resultColor(last.d));
    holeCells(fb, p, 1, y0 + 18, 7);
  }
  options.c = function (fb, key) {
    var sc = SCENES[key], nm = names(sc, false), cards = sc.players.slice(0, 2);
    var same = cards.every(function (p) { return p.eventId === cards[0].eventId; });
    if (same) {
      header(fb, sc.event, 1);
      fb.fillRect(1, 8, 126, 1, LINE);
      cards.forEach(function (p, k) { playerBlock(fb, p, nm, 12 + k * 27); });
      if (cards.length > 1) fb.fillRect(1, 35, 126, 1, LINE);
    } else {
      cards.forEach(function (p, k) {
        var y0 = k * 32, ev = p.ev || sc.event;
        fb.drawText(sFit(fb, ev.shortName + " R" + ev.round, 126), 1, y0 + 1, ev.color);
        playerBlock(fb, p, nm, y0 + 8);
      });
      fb.fillRect(1, 31, 126, 1, LINE);
    }
  };

  /* D. One player a page, as big as it gets: full name medium, total tripled, place, holes played,
     today's round and the last hole, a cell per hole, and the field's leader with both scores. */
  options.d = function (fb, key) {
    var sc = SCENES[key], p = sc.players[0], ev = sc.event, last = lastOf(p);
    header(fb, ev, 1);
    fb.fillRect(1, 8, 126, 1, LINE);
    var total = parText(p.toPar);
    bRight(fb, total, 126, 12, parColor(p.toPar), 3);
    medium(fb, mFit(names(sc, true)(p), 126 - bWidth(total, 3) - 5), 1, 12, TEXT);
    medium(fb, placeText(p), 1, 22, p.place === 1 ? AMBER : TEXT);
    fb.drawText(p.status === "finished" ? "FINISHED" : "THRU " + p.thru, mWidth(placeText(p)) + 5, 23, DIM);
    var x = 1;
    fb.drawText("TODAY", x, 33, DIM); x += fb.textWidth("TODAY") + 4;
    medium(fb, parText(p.roundToPar), x, 32, parColor(p.roundToPar)); x += mWidth(parText(p.roundToPar)) + 8;
    if (last) { medium(fb, last.name, x, 32, resultColor(last.d)); x += mWidth(last.name) + 4; fb.drawText("ON " + last.n, x, 33, DIM); }
    holeCells(fb, p, 1, 43, 7);
    var lead = sc.leader;
    if (lead) {
      x = 1;
      var who = "LEADER " + lead.name.split(" ").pop().toUpperCase();
      fb.drawText(who, x, 50, AMBER); x += fb.textWidth(who) + 6;
      fb.drawText(parText(lead.toPar), x, 50, parColor(lead.toPar)); x += fb.textWidth(parText(lead.toPar)) + 6;
      fb.drawText("THRU " + lead.thru, x, 50, DIM);
      fb.drawText("TODAY", 1, 57, DIM);
      fb.drawText(parText(lead.roundToPar), 1 + fb.textWidth("TODAY") + 4, 57, parColor(lead.roundToPar));
    } else if (p.place === 1) fb.drawText("LEADING THE FIELD", 1, 52, AMBER);
  };

  /* E. Three rows, each with everything: place and name medium, the total doubled at the right edge,
     and under the name, small: holes played, today's score and the last hole. */
  options.e = function (fb, key) {
    var sc = SCENES[key], nm = names(sc);
    header(fb, sc.event, 1);
    fb.fillRect(1, 8, 126, 1, LINE);
    rowsOf(sc).slice(0, 3).forEach(function (r, i) {
      var y = 12 + i * 18, p = r.p, last = r.follow ? lastOf(p) : null, total = parText(p.toPar);
      mRight(fb, placeText(p), 17, y, r.leader ? AMBER : DIM);
      bRight(fb, total, 126, y - 1, parColor(p.toPar), 2);
      medium(fb, mFit(nm(p), 126 - bWidth(total, 2) - 4 - 22), 22, y, r.follow ? TEXT : AMBER);
      var x = 22, thru = p.status === "finished" ? "FINISHED" : "THRU " + p.thru;
      fb.drawText(thru, x, y + 10, DIM); x += fb.textWidth(thru) + 6;
      fb.drawText("TODAY", x, y + 10, DIM); x += fb.textWidth("TODAY") + 4;
      fb.drawText(parText(p.roundToPar), x, y + 10, parColor(p.roundToPar)); x += fb.textWidth(parText(p.roundToPar)) + 6;
      if (last) fb.drawText(last.name, x, y + 10, resultColor(last.d));
    });
  };

  options.SCENES = Object.keys(SCENES);
  if (typeof globalThis !== "undefined") globalThis.GolfOptions = options;

  if (typeof document !== "undefined" && document.querySelectorAll) {
    document.querySelectorAll("canvas[data-option]").forEach(function (canvas) {
      var fb = new Framebuffer(W, H, FONT_3X5), led = new LedRenderer(canvas, fb);
      led.pitch = 6; canvas.width = W * 6; canvas.height = H * 6; led.buildBase();
      options[canvas.getAttribute("data-option")](fb, canvas.getAttribute("data-scene") || "cedar");
      led.draw(true);
    });
  }
})();
