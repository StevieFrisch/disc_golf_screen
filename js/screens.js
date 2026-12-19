/*
 * Screen layouts for the 128x64 board (two 64x64 panels side by side).
 * Layouts: "events" (scores, the default; see drawEventPage), "big" (the same pages in bigger text;
 * see drawBigEventPage), "highlights" (split panels; see drawHighlightPage) and "list", one mixed
 * list of every player. Pixel map of "list":
 *
 *   y 0-8    header: one event on the page -> event name (left) and round (right);
 *            several events -> a legend of event codes with their rounds
 *   y 9..    rows of 9 px, text 5 px tall starting 2 px into the row; as many as
 *            fit above the dots (6 on 128x64)
 *   last y   page dots
 *
 *   columns  event code: x=1 | place: right edge x=27 | name: x=31 |
 *            to par: right edge x=107 | holes: right edge x=126
 */
var Screens = (function () {
  var HEADER_H = 9;
  var ROW_H = 9;

  /* Rows that fit between the header and the page-dot row. */
  function rowsPerPage(height) {
    return Math.floor((height - HEADER_H - 1) / ROW_H);
  }

  var COLOR = {
    text: [235, 235, 235],
    dim: [120, 120, 120],
    dotOff: [45, 45, 45],
    under: [40, 200, 0],
    even: [235, 235, 235],
    over: [255, 0, 0],
    finished: [235, 235, 235],
    amber: [255, 140, 0],
    gray: [110, 110, 110],
    disc: [255, 40, 90]
  };

  function scale(c, f) {
    return [Math.round(c[0] * f), Math.round(c[1] * f), Math.round(c[2] * f)];
  }

  function formatToPar(n) {
    if (n === 0) return "E";
    return n > 0 ? "+" + n : String(n);
  }

  function parColor(n) {
    if (n < 0) return COLOR.under;
    if (n > 0) return COLOR.over;
    return COLOR.even;
  }

  function formatThru(p) {
    if (p.status === "dnf") return "DNF";
    if (p.status === "finished") return "F";
    if (p.status === "notStarted" || !p.thru) return "-";
    return String(p.thru);
  }

  /* "T3" when tied; from 100 on just the number ("111"), so it fits before the name. */
  function formatPlace(p) {
    if (p.place == null) return "-";
    return (p.tied && p.place < 100 ? "T" : "") + p.place;
  }

  /*
   * Event name without the extras real names carry: tour prefixes ("DGPT+", "PDGA"),
   * years, and sponsor tails ("presented by Discraft").
   * "DGPT+ Ledgestone Open" -> "Ledgestone Open".
   */
  var NAME_PREFIX = /^(DGPT\+?|PDGA|DGPT-|Disc Golf Pro Tour|Pro Tour|Elite Series|\d{4})[\s:\-]+/i;
  var NAME_TAIL = /\s+(-\s+)?(presented by|powered by|sponsored by|pres\.? by|p\/b)\s.*$/i;

  function shortEventName(name) {
    var s = String(name || "").trim().replace(NAME_TAIL, "");
    var before;
    do { before = s; s = s.replace(NAME_PREFIX, ""); } while (s !== before);
    s = s.replace(/\s+\d{4}$/, "").replace(/\s+/g, " ").trim();
    return s || String(name || "").trim();
  }

  /* Cuts text at a whole word so it fits maxWidth; one long word is cut mid-word. */
  function fitWords(fb, text, maxWidth) {
    var fitted = fb.fit(text, maxWidth);
    if (fitted.length >= text.length) return fitted;
    var lastSpace = fitted.lastIndexOf(" ");
    return lastSpace > 0 ? fitted.slice(0, lastSpace) : fitted;
  }

  function boardName(p) {
    if (p.boardName) return p.boardName;
    var parts = String(p.name).trim().split(/\s+/);
    if (parts.length < 2) return parts[0];
    return parts[0][0] + ". " + parts.slice(1).join(" ");
  }

  /* Three-letter event code: from the feed if given, else the first letters of the name. */
  function eventCode(ev) {
    if (ev.code) return String(ev.code).slice(0, 3);
    var words = String(ev.name).split(/\s+/).filter(Boolean);
    var code = words.map(function (w) { return w[0]; }).join("");
    return (code.length >= 2 ? code : String(ev.name).replace(/\s+/g, "")).slice(0, 3);
  }

  /* "R2", or the feed's label for semis, finals and playoff ("SF", "F", "PO"). */
  function formatRound(ev) {
    if (ev.roundLabel) return ev.roundLabel;
    return ev.round ? "R" + ev.round : "";
  }

  /*
   * All followed players at live events in one list, best place first.
   * Places come from different fields, so this is "who is doing best in their event",
   * not a combined leaderboard. Empty list means idle.
   * A live event stays on the board between rounds (final round results) until the
   * feed marks it complete.
   */
  function buildPages(snapshot, perPage, layout) {
    if (layout === "highlights") return buildHighlightPages(snapshot);
    if (layout === "results") return buildResultsPages(snapshot);
    if (layout === "big") return buildEventPages(snapshot, "big");
    if (layout !== "list") return buildEventPages(snapshot, "event");
    perPage = perPage || rowsPerPage(64);
    if (!snapshot) return [];
    var events = {};
    snapshot.events.forEach(function (ev) { if (ev.status === "live") events[ev.id] = ev; });
    var players = snapshot.players.filter(function (p) { return events[p.eventId]; });
    if (!players.length) return [];

    /* No score yet counts as far behind, as on the other layouts (the board's Python sorts the same way). */
    players.sort(function (a, b) {
      var pa = a.place == null ? 9999 : a.place, pb = b.place == null ? 9999 : b.place;
      return (pa - pb) || ((a.toPar == null ? 999 : a.toPar) - (b.toPar == null ? 999 : b.toPar)) || boardName(a).localeCompare(boardName(b));
    });

    var pages = [];
    var count = Math.ceil(players.length / perPage);
    for (var i = 0; i < count; i++) {
      var rows = players.slice(i * perPage, (i + 1) * perPage).map(function (p) {
        return { player: p, event: events[p.eventId] };
      });
      var pageEvents = [];
      rows.forEach(function (r) { if (pageEvents.indexOf(r.event) === -1) pageEvents.push(r.event); });
      pages.push({ kind: "mixed", key: "page:" + i, rows: rows, events: pageEvents });
    }
    return pages;
  }

  /*
   * Event pages (the default layout): one page per event and division, the division's
   * leader on the top row, then up to EVENT_ROWS favorites; more favorites continue on
   * the next page with the same header and leader. Groups with the best-placed favorite
   * come first.
   */
  var EVENT_ROWS = 4;
  /* Big scores: 4 rows a page, the leader's included (3 favorites under a leader, 4 when there is none). */
  var BIG_ROWS = 4;

  function sameAs(a, b) {
    return a && b && ((a.id != null && a.id === b.id) || (a.id == null && a.name === b.name));
  }

  /* kind "event" (Scores) or "big" (Big scores): the same groups, a different number of rows a page. */
  function buildEventPages(snapshot, kind) {
    if (!snapshot) return [];
    var events = {};
    snapshot.events.forEach(function (ev) { if (ev.status === "live") events[ev.id] = ev; });
    var groups = {}, order = [];
    snapshot.players.forEach(function (p) {
      if (!events[p.eventId]) return;
      var key = p.eventId + ":" + (p.division || "");
      if (!groups[key]) { groups[key] = { event: events[p.eventId], division: p.division || "", players: [] }; order.push(key); }
      groups[key].players.push(p);
    });
    var byPlace = function (a, b) {
      var pa = a.place == null ? 9999 : a.place, pb = b.place == null ? 9999 : b.place;
      return (pa - pb) || ((a.toPar == null ? 999 : a.toPar) - (b.toPar == null ? 999 : b.toPar)) || boardName(a).localeCompare(boardName(b));
    };
    order.forEach(function (k) { groups[k].players.sort(byPlace); });
    order.sort(function (a, b) { return byPlace(groups[a].players[0], groups[b].players[0]) || a.localeCompare(b); });

    var pages = [];
    order.forEach(function (k) {
      var g = groups[k];
      var leader = (g.event.leaders && g.event.leaders[g.division]) || null;
      var leaderIsFavorite = Boolean(leader && g.players.some(function (p) { return sameAs(p, leader); }));
      var rows = g.players.filter(function (p) { return !(leaderIsFavorite && sameAs(p, leader)); });
      var per = kind === "big" ? BIG_ROWS - (leader ? 1 : 0) : EVENT_ROWS;
      var parts = Math.max(1, Math.ceil(rows.length / per));
      for (var i = 0; i < parts; i++) {
        pages.push({
          kind: kind, key: kind + ":" + k + ":" + i, event: g.event, events: [g.event], division: g.division,
          leader: leader, leaderIsFavorite: leaderIsFavorite,
          rows: rows.slice(i * per, (i + 1) * per), part: i, parts: parts
        });
      }
    });
    return pages;
  }

  /* Page dots on the bottom row; narrower dots when there are many pages, none if they cannot fit. */
  function drawPageDots(fb, index, count) {
    if (count < 2) return;
    var step = count * 5 - 2 <= fb.width - 4 ? 5 : 3;
    var total = count * step - 2;
    if (total > fb.width - 4) return;
    var x = Math.floor((fb.width - total) / 2);
    for (var i = 0; i < count; i++) {
      fb.fillRect(x + i * step, fb.height - 1, step - 2, 1, i === index ? COLOR.text : COLOR.dotOff);
    }
  }

  function drawHeader(fb, events) {
    var W = fb.width;
    if (events.length === 1) {
      var ev = events[0];
      var round = formatRound(ev) + (!ev.roundLabel && ev.round && ev.totalRounds ? "/" + ev.totalRounds : "");
      fb.drawTextRight(round, W - 3, 2, COLOR.text);
      fb.drawText(fitWords(fb, ev.shortName || shortEventName(ev.name), W - 3 - fb.textWidth(round) - 6 - 2), 2, 2, ev.color);
      return;
    }
    /* Legend: "CRO R2  LSC R1  GPI R3", each in its event color. */
    var x = 2;
    events.forEach(function (ev) {
      var label = eventCode(ev) + " " + formatRound(ev);
      if (x + fb.textWidth(label) > W - 2) return;
      fb.drawText(label, x, 2, ev.color);
      x += fb.textWidth(label) + 9;
    });
  }

  /*
   * Event page pixel map (128 x 64):
   *   y 2-6    header: short name + division in the event color (left), round white (right); nothing
   *            lit behind it (the owner, 2026-12-16, after seeing the panels: text on a lit band is unreadable)
   *   y 12     leader row (place amber; name amber, or white when the leader is a favorite)
   *   y 19     thin separator
   *   y 22, 31, 40, 49   favorites
   *   columns: place right edge x=15, name x=19 (to x=80), total to par right edge x=94,
   *            this round to par right edge x=110 (dimmer), holes right edge x=126
   *   y 63     page dots
   */
  function drawEventRow(fb, p, y, placeColor, nameColor) {
    fb.drawTextRight(formatPlace(p), 15, y, placeColor);
    fb.drawText(fb.fit(boardName(p), 62), 19, y, nameColor);
    if (p.toPar != null) fb.drawTextRight(formatToPar(p.toPar), 94, y, parColor(p.toPar));
    if (p.roundToPar != null && p.status !== "notStarted") fb.drawTextRight(formatToPar(p.roundToPar), 110, y, scale(parColor(p.roundToPar), 0.6));
    fb.drawTextRight(formatThru(p), 126, y, p.status === "finished" ? COLOR.finished : COLOR.dim);
  }

  function drawEventPage(fb, page, pageIndex, pageCount) {
    var W = fb.width, ev = page.event;
    var round = formatRound(ev) + (!ev.roundLabel && ev.round && ev.totalRounds ? "/" + ev.totalRounds : "");
    fb.drawTextRight(round, W - 3, 2, COLOR.text);
    var div = page.division ? " " + page.division : "";
    var room = W - 3 - fb.textWidth(round) - 6 - 2 - fb.textWidth(div);
    fb.drawText(fitWords(fb, ev.shortName || shortEventName(ev.name), room) + div, 2, 2, ev.color);

    var y = 22;
    if (page.leader) {
      drawEventRow(fb, page.leader, 12, COLOR.amber, page.leaderIsFavorite ? COLOR.text : COLOR.amber);
      fb.fillRect(1, 19, W - 2, 1, COLOR.dotOff);
    } else {
      y = 12;
    }
    page.rows.forEach(function (p, i) { drawEventRow(fb, p, y + i * ROW_H, COLOR.dim, COLOR.text); });
    drawPageDots(fb, pageIndex, pageCount);
  }

  /* ---------- Highlights layout (split panels) ---------- */

  var RESULT = {
    eagle: [0, 110, 255], par: [95, 95, 95], parText: [150, 150, 150], double: [180, 20, 0], unplayed: [25, 25, 25]
  };
  var HIGHLIGHT_LIST_ROWS = 6;

  /* Color for a hole result (strokes minus par): blue eagle or better, green birdie, gray par, red bogey, dark red worse. */
  function resultColor(diff) {
    return diff <= -2 ? RESULT.eagle : diff === -1 ? COLOR.under : diff === 0 ? RESULT.par : diff === 1 ? COLOR.over : RESULT.double;
  }

  function resultName(strokes, par) {
    var d = strokes - par;
    if (strokes === 1) return "ACE";
    if (d <= -3) return "ALBATROSS";
    return d === -2 ? "EAGLE" : d === -1 ? "BIRDIE" : d === 0 ? "PAR" : d === 1 ? "BOGEY" : d === 2 ? "DOUBLE" : d === 3 ? "TRIPLE" : "+" + d;
  }

  /* The player's most recent hole as { n, strokes, par }, or null. */
  function lastHoleOf(p) {
    if (!p.lastHole || !p.holes || !p.pars) return null;
    var strokes = p.holes[p.lastHole - 1], par = p.pars[p.lastHole - 1];
    return strokes == null || par == null ? null : { n: p.lastHole, strokes: strokes, par: par };
  }

  function lastName(p) {
    var b = boardName(p), dot = b.indexOf(". ");
    return dot !== -1 ? b.slice(dot + 2) : b.split(" ").pop();
  }

  /* Text drawn s times bigger (each font pixel becomes an s x s block). CircuitPython: Label scale=s. */
  function scaledWidth(fb, text, s) { var n = String(text).length; return n ? (n * fb.font.advance - 1) * s : 0; }
  function drawScaled(fb, text, x, y, c, s) {
    var f = fb.font, t = String(text).toUpperCase();
    for (var i = 0; i < t.length; i++) {
      var g = f.glyphs[t[i]] || f.glyphs[" "];
      for (var r = 0; r < f.height; r++) {
        for (var k = 0; k < f.width; k++) {
          if (g[r][k] === "#") fb.fillRect(x + (i * f.advance + k) * s, y + r * s, s, s, c);
        }
      }
    }
  }

  /*
   * One page per active player at a live event, best placed first. The featured player
   * fills the left panel; the right panel lists the others (best placed first, up to 6).
   */
  function buildHighlightPages(snapshot) {
    if (!snapshot) return [];
    var events = {};
    snapshot.events.forEach(function (ev) { if (ev.status === "live") events[ev.id] = ev; });
    var players = snapshot.players.filter(function (p) { return events[p.eventId]; });
    players.sort(function (a, b) {
      var pa = a.place == null ? 9999 : a.place, pb = b.place == null ? 9999 : b.place;
      return (pa - pb) || ((a.toPar == null ? 999 : a.toPar) - (b.toPar == null ? 999 : b.toPar)) || boardName(a).localeCompare(boardName(b));
    });
    return players.map(function (p) {
      return {
        kind: "highlight", key: "hl:" + p.eventId + ":" + p.id, featured: p, event: events[p.eventId], events: [events[p.eventId]],
        others: players.filter(function (q) { return q !== p; }).slice(0, HIGHLIGHT_LIST_ROWS).map(function (q) {
          return { player: q, event: events[q.eventId] };
        })
      };
    });
  }

  /*
   * Highlights pixel map (128 x 64, split at the seam between the two panels):
   *   left panel  x 0-63:  y 2-6 header in the event color (code, division, round), on black
   *                        y 12 last name at 2x (1x if too long), y 25 total to par at 3x,
   *                        "TODAY" + this round (right), y 43 place + holes, y 50 last hole
   *                        and its result, y 57 one cell per hole colored by result
   *   divider     x 64
   *   right panel x 65-127: y 0-8 header "PLAYERS ... LAST", rows of 9 px from y 11:
   *                        event color bar x 66, last name x 70, total right edge x 115,
   *                        last-hole square x 120-124
   *   y 63        page dots (one per player)
   */
  function drawHighlightPage(fb, page, pageIndex, pageCount) {
    var W = fb.width, p = page.featured, ev = page.event;
    var LEFT = 64, R = LEFT - 3;

    var round = formatRound(ev) + (!ev.roundLabel && ev.round && ev.totalRounds ? "/" + ev.totalRounds : "");
    fb.drawText(fb.fit(eventCode(ev) + (p.division ? " " + p.division : "") + " " + round, LEFT - 4), 2, 2, ev.color);

    var ln = lastName(p);
    if (scaledWidth(fb, ln, 2) <= LEFT - 4) drawScaled(fb, ln, 2, 12, COLOR.text, 2);
    else fb.drawText(fb.fit(ln, LEFT - 4), 2, 15, COLOR.text);

    if (p.toPar != null) drawScaled(fb, formatToPar(p.toPar), 2, 25, parColor(p.toPar), 3);
    if (p.roundToPar != null && p.status !== "notStarted") {
      fb.drawTextRight("TODAY", R, 26, COLOR.dim);
      fb.drawTextRight(formatToPar(p.roundToPar), R, 33, scale(parColor(p.roundToPar), 0.8));
    }

    fb.drawText(formatPlace(p), 2, 43, COLOR.text);
    var holesText = p.status === "finished" ? "FINISHED" : p.status === "dnf" ? "DNF" : p.status === "notStarted" ? "NOT STARTED" : "THRU " + p.thru;
    fb.drawTextRight(holesText, R, 43, COLOR.dim);

    var lh = lastHoleOf(p);
    if (lh) {
      fb.drawText("H" + lh.n, 2, 50, COLOR.dim);
      var d = lh.strokes - lh.par;
      fb.drawTextRight(resultName(lh.strokes, lh.par), R, 50, d === 0 ? RESULT.parText : resultColor(d));
    }
    if (p.holes && p.pars) {
      var n = p.holes.length, step = n <= 18 ? 3 : 2;
      var x0 = Math.floor((LEFT - (n * step - 1)) / 2);
      for (var i = 0; i < n; i++) {
        var st = p.holes[i], par = p.pars[i];
        fb.fillRect(x0 + i * step, 57, step - 1, 2, st != null && par != null ? resultColor(st - par) : RESULT.unplayed);
      }
    }

    fb.fillRect(LEFT, 0, 1, fb.height - 1, COLOR.dotOff);
    fb.drawText("PLAYERS", LEFT + 3, 2, COLOR.dim);
    fb.drawTextRight("LAST", W - 2, 2, COLOR.dim);
    page.others.forEach(function (row, r) {
      var q = row.player, y = 11 + r * ROW_H;
      fb.fillRect(LEFT + 2, y, 2, 5, row.event.color);
      fb.drawText(fb.fit(lastName(q), 28), LEFT + 6, y, COLOR.text);
      if (q.toPar != null) fb.drawTextRight(formatToPar(q.toPar), 115, y, parColor(q.toPar));
      var qh = lastHoleOf(q);
      if (qh) fb.fillRect(120, y, 5, 5, resultColor(qh.strokes - qh.par));
    });

    drawPageDots(fb, pageIndex, pageCount);
  }

  /* ---------- Results layout (between rounds and after the event; the server picks it) ---------- */

  var RESULT_ROWS = 5;
  var RESULT_MAX_ROUNDS = 5;

  /* Places first, then score; no place or score counts as far behind (same in screens.py). */
  function byPlace(a, b) {
    var pa = a.place == null ? 9999 : a.place, pb = b.place == null ? 9999 : b.place;
    return (pa - pb) || ((a.toPar == null ? 999 : a.toPar) - (b.toPar == null ? 999 : b.toPar)) || boardName(a).localeCompare(boardName(b));
  }

  /*
   * One page per event and division, like the Scores layout: the division's leader on top,
   * then the players by place, RESULT_ROWS rows a page (the leader repeats on later pages).
   * Shows each player's finished rounds (`rounds`), so events with no finished round are left out.
   */
  function buildResultsPages(snapshot) {
    if (!snapshot) return [];
    var events = {};
    snapshot.events.forEach(function (ev) { if (ev.status === "live" || ev.status === "complete") events[ev.id] = ev; });
    var groups = {}, order = [];
    snapshot.players.forEach(function (p) {
      if (!events[p.eventId]) return;
      var key = p.eventId + ":" + (p.division || "");
      if (!groups[key]) { groups[key] = { event: events[p.eventId], division: p.division || "", players: [] }; order.push(key); }
      groups[key].players.push(p);
    });
    order.forEach(function (k) { groups[k].players.sort(byPlace); });
    order.sort(function (a, b) { return byPlace(groups[a].players[0], groups[b].players[0]) || (a < b ? -1 : a > b ? 1 : 0); });

    var pages = [];
    order.forEach(function (k) {
      var g = groups[k];
      var leader = (g.event.leaders && g.event.leaders[g.division]) || null;
      var leaderIsFavorite = Boolean(leader && g.players.some(function (p) { return sameAs(p, leader); }));
      var rows = g.players.filter(function (p) { return !(leaderIsFavorite && sameAs(p, leader)); });
      var rounds = 0;
      g.players.concat(leader ? [leader] : []).forEach(function (p) { rounds = Math.max(rounds, (p.rounds || []).length); });
      if (!rounds) return;
      var per = leader ? RESULT_ROWS - 1 : RESULT_ROWS;
      var parts = Math.max(1, Math.ceil(rows.length / per));
      for (var i = 0; i < parts; i++) {
        pages.push({
          kind: "results", key: "results:" + k + ":" + i, event: g.event, events: [g.event], division: g.division,
          leader: leader, leaderIsFavorite: leaderIsFavorite, rounds: rounds,
          rows: rows.slice(i * per, (i + 1) * per), part: i, parts: parts
        });
      }
    });
    return pages;
  }

  /* "FINAL" once the event is over, else "AFTER R2/4". */
  function resultsTitle(ev, rounds) {
    if (ev.status === "complete" || ev.finished) return "FINAL";
    return "AFTER R" + rounds + (ev.totalRounds ? "/" + ev.totalRounds : "");
  }

  /*
   * Results page pixel map (128 x 64):
   *   y 2-6    header: short name + division in the event color (left), FINAL or AFTER R2/4 white (right)
   *   y 11     column labels R1.. (right edges 15 px apart, the last at x=105; 13 px apart for 5 rounds)
   *            and TOT (right edge x=126)
   *   y 17     separator
   *   y 20+9i  rows (stripe behind every other one): place right edge x=15, name x=19, each round
   *            dimmed except the best (bright, underlined at y+6), total in par colors
   *   y 63     page dots
   * Up to the last 5 rounds; the leader on the top row in amber (white name if a favorite).
   */
  function drawResultsPage(fb, page, pageIndex, pageCount) {
    var W = fb.width, ev = page.event;
    var shown = Math.min(page.rounds, RESULT_MAX_ROUNDS), first = page.rounds - shown;
    var gap = shown > 4 ? 13 : 15;
    var edges = [];
    for (var k = 0; k < shown; k++) edges.push(105 - (shown - 1 - k) * gap);

    var title = resultsTitle(ev, page.rounds);
    fb.drawTextRight(title, W - 3, 2, COLOR.text);
    var div = page.division ? " " + page.division : "";
    var room = W - 3 - fb.textWidth(title) - 6 - 2 - fb.textWidth(div);
    fb.drawText(fitWords(fb, ev.shortName || shortEventName(ev.name), room) + div, 2, 2, ev.color);

    for (var c = 0; c < shown; c++) fb.drawTextRight("R" + (first + c + 1), edges[c], 11, COLOR.gray);
    fb.drawTextRight("TOT", 126, 11, COLOR.gray);
    fb.fillRect(1, 17, W - 2, 1, COLOR.dotOff);

    var nameRoom = edges[0] - 12 - 19 - 2;
    var rows = (page.leader ? [page.leader] : []).concat(page.rows);
    rows.forEach(function (p, i) {
      var y = 20 + i * ROW_H;
      var isLeader = page.leader && i === 0;
      fb.drawTextRight(formatPlace(p), 15, y, isLeader ? COLOR.amber : COLOR.dim);
      var name = boardName(p);
      if (fb.textWidth(name) > nameRoom) name = fb.fit(lastName(p), nameRoom);
      fb.drawText(name, 19, y, isLeader && !page.leaderIsFavorite ? COLOR.amber : COLOR.text);

      var all = p.rounds || [];
      var known = all.filter(function (v) { return v != null; });
      var best = known.length ? Math.min.apply(null, known) : null;
      for (var c = 0; c < shown; c++) {
        var v = all[first + c];
        if (v == null) {
          if (first + c < all.length) fb.drawTextRight("-", edges[c], y, COLOR.dim);
          continue;
        }
        var text = formatToPar(v);
        if (v === best) {
          fb.drawTextRight(text, edges[c], y, parColor(v));
          if (known.length > 1) fb.fillRect(edges[c] - fb.textWidth(text) + 1, y + 6, fb.textWidth(text), 1, scale(parColor(v), 0.6));
        } else {
          fb.drawTextRight(text, edges[c], y, scale(parColor(v), 0.45));
        }
      }
      if (p.status === "dnf") fb.drawTextRight("DNF", 126, y, COLOR.dim);
      else if (p.toPar != null) fb.drawTextRight(formatToPar(p.toPar), 126, y, parColor(p.toPar));
      else fb.drawTextRight("-", 126, y, COLOR.dim);
    });
    drawPageDots(fb, pageIndex, pageCount);
  }

  /*
   * Big scores pixel map (layout "big"; owner, 2026-12-18: option A of golf-options.png, on trial next to
   * Scores until it replaces it). The same pages as Scores, 4 rows each, in the medium font:
   *   y 1-5    header: short name + division in the event color (left), round white (right edge x 126)
   *   y 8      thin separator
   *   y 12, 25, 38, 51   rows (7 px): the leader first (place amber; name amber, or white when a favorite
   *            leads), then the favorites
   *   columns: place right edge x 16, last name from x 21 (with an initial when two on the page share it:
   *            "K.SHIELDS"; cut to fit), total right edge x 94, today's round right edge x 115 (dimmer;
   *            not for players who have not started or did not finish), holes played in the small font,
   *            right edge x 126, at y + 1
   *   y 63     page dots
   */
  function mediumRight(fb, text, right, y, c) { mediumText(fb, text, right - mediumWidth(text) + 1, y, c); }
  function mediumFit(text, w) {
    var t = String(text);
    while (t.length && mediumWidth(t) > w) t = t.slice(0, -1);
    return t.replace(/[ .]+$/, "");
  }
  function bigName(p, shared) {
    var last = String(lastName(p)).toUpperCase();
    if (shared[last] > 1) {
      var first = String(p.name || boardName(p) || "").trim();
      if (first) return first[0].toUpperCase() + "." + last;
    }
    return last;
  }
  function drawBigRow(fb, p, y, placeColor, nameColor, shared) {
    var total = p.toPar != null ? formatToPar(p.toPar) : "";
    mediumRight(fb, formatPlace(p), 16, y, placeColor);
    mediumText(fb, mediumFit(bigName(p, shared), 94 - mediumWidth(total) + 1 - 3 - 21), 21, y, nameColor);
    if (total) mediumRight(fb, total, 94, y, parColor(p.toPar));
    if (p.roundToPar != null && p.status !== "notStarted" && p.status !== "dnf") mediumRight(fb, formatToPar(p.roundToPar), 115, y, scale(parColor(p.roundToPar), 0.6));
    fb.drawTextRight(formatThru(p), 126, y + 1, p.status === "finished" ? COLOR.finished : COLOR.dim);
  }
  function drawBigEventPage(fb, page, pageIndex, pageCount) {
    var W = fb.width, ev = page.event;
    var round = formatRound(ev) + (!ev.roundLabel && ev.round && ev.totalRounds ? "/" + ev.totalRounds : "");
    fb.drawTextRight(round, W - 2, 1, COLOR.text);
    var div = page.division ? " " + page.division : "";
    var room = W - 2 - fb.textWidth(round) - 5 - fb.textWidth(div);
    fb.drawText(fitWords(fb, ev.shortName || shortEventName(ev.name), room) + div, 1, 1, ev.color);
    fb.fillRect(1, 8, W - 2, 1, COLOR.dotOff);
    var all = (page.leader ? [page.leader] : []).concat(page.rows), shared = {};
    all.forEach(function (p) { var l = String(lastName(p)).toUpperCase(); shared[l] = (shared[l] || 0) + 1; });
    var first = 0;
    if (page.leader) {
      drawBigRow(fb, page.leader, 12, COLOR.amber, page.leaderIsFavorite ? COLOR.text : COLOR.amber, shared);
      first = 1;
    }
    page.rows.forEach(function (p, i) { drawBigRow(fb, p, 12 + (first + i) * 13, COLOR.dim, COLOR.text, shared); });
    drawPageDots(fb, pageIndex, pageCount);
  }

  /* Draws one page of any layout. */
  function drawPage(fb, page, pageIndex, pageCount) {
    if (page.kind === "results") drawResultsPage(fb, page, pageIndex, pageCount);
    else if (page.kind === "event") drawEventPage(fb, page, pageIndex, pageCount);
    else if (page.kind === "big") drawBigEventPage(fb, page, pageIndex, pageCount);
    else if (page.kind === "highlight") drawHighlightPage(fb, page, pageIndex, pageCount);
    else drawLeaderboard(fb, page, pageIndex, pageCount);
  }

  function drawLeaderboard(fb, page, pageIndex, pageCount) {
    if (page.kind === "event") return drawEventPage(fb, page, pageIndex, pageCount);
    var W = fb.width;
    drawHeader(fb, page.events);

    page.rows.forEach(function (row, i) {
      var p = row.player;
      var y = HEADER_H + i * ROW_H;
      var ty = y + 2;
      fb.drawText(eventCode(row.event), 1, ty, row.event.color);
      fb.drawTextRight(formatPlace(p), 27, ty, COLOR.dim);
      fb.drawText(fb.fit(boardName(p), 94 - 31), 31, ty, COLOR.text);
      if (p.toPar != null) fb.drawTextRight(formatToPar(p.toPar), 107, ty, parColor(p.toPar));
      fb.drawTextRight(formatThru(p), 126, ty, p.status === "finished" ? COLOR.finished : COLOR.dim);
    });

    drawPageDots(fb, pageIndex, pageCount);
  }

  var BASKET = [
    ".YYYYYYYYYYY.",
    "..c.c.c.c.c..",
    "..c.c.c.c.c..",
    "...c.c.c.c...",
    "....c.c.c....",
    ".YYYYYYYYYYY.",
    ".Y.........Y.",
    "..Y.......Y..",
    "...YYYYYYY...",
    "......p......",
    "......p......",
    "......p......",
    "....ppppp...."
  ];

  var DAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
  var MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

  function formatDate(iso) {
    var parts = String(iso).split("-").map(Number);
    var d = new Date(parts[0], parts[1] - 1, parts[2]);
    if (isNaN(d)) return "";
    return DAYS[d.getDay()] + " " + MONTHS[d.getMonth()] + " " + d.getDate();
  }

  /* frame counts up 10 times a second; used for the disc throw animation. */
  /* The idle content is 64 px tall; on a taller board it is centered vertically. */
  function drawIdle(fb, snapshot, frame) {
    var W = fb.width;
    var oy = Math.max(0, Math.floor((fb.height - 64) / 2));
    var bx = Math.floor((W - 13) / 2), by = 3 + oy;
    var cycle = frame % 80;
    var chainHit = cycle >= 20 && cycle < 30 && cycle % 2 === 0;
    fb.drawBitmap(BASKET, bx, by, {
      Y: COLOR.amber,
      c: chainHit ? COLOR.text : COLOR.gray,
      p: COLOR.gray
    });

    if (cycle < 20) {
      var t = cycle / 20;
      var x = -3 + t * (bx + 5 + 3);
      var y = (by + 12) + (by + 3 - (by + 12)) * t - Math.sin(Math.PI * t) * 9;
      fb.fillRect(Math.round(x), Math.round(y), 3, 1, COLOR.disc);
    } else if (cycle < 60) {
      fb.fillRect(bx + 5, by + 7, 3, 1, COLOR.disc);
    }

    fb.drawTextCenter("NO LIVE ROUNDS", 22 + oy, COLOR.text);

    var upcoming = (snapshot ? snapshot.events : [])
      .filter(function (e) { return e.status === "upcoming"; })
      .sort(function (a, b) { return String(a.startDate).localeCompare(String(b.startDate)); });

    if (upcoming.length) {
      var next = upcoming[0];
      fb.drawTextCenter("NEXT UP", 34 + oy, COLOR.dim);
      fb.drawTextCenter(fitWords(fb, next.shortName || shortEventName(next.name), W - 4), 43 + oy, COLOR.amber);
      if (next.startDate) fb.drawTextCenter(formatDate(next.startDate), 52 + oy, COLOR.dim);
    } else {
      fb.drawTextCenter("CHECK BACK SOON", 40 + oy, COLOR.dim);
    }
  }

  /*
   * Start-up (owner, 2026-12-17): the board is dark until its first check-in brings something to
   * show, then plays the sunrise (js/sunrise.js). HELLO WORLD (and LOADING SCORES before it) went.
   */
  function drawLoading(fb) { /* nothing: a dark board */ }

  /*
   * Update screen (owner, 2026-12-17, layout B of update-screen-options.png): shown for UPDATE_MS
   * after the board installs a release (the check-in where its trial passes), after it went back
   * from a failed one (from the start of the release it went back to), or after a download failed.
   * u = { kind: "installed" | "failed" | "error", release, was, now, why, files, kb, start, startS,
   *       rssi, memKb } (missing values leave their row out)
   *   y 1        header in its color at x 2: UPDATE INSTALLED (green), UPDATE FAILED (red),
   *              DOWNLOAD FAILED (amber); "R<release>" in white, right edge x 125
   *   y 8        a gray line x 2-125
   *   y 12 + 8n  rows: label in gray at x 2, value at x 46 (20 characters); the reason wraps between
   *              words, 3 lines at most
   *   y 63       a gray line from x 0 that shrinks to nothing over the 10 s (drawUpdateCountdown)
   */
  var UPDATE_MS = 10000;
  var UPDATE_LINE = [60, 60, 60];
  var UPDATE_VALUE_CHARS = 20;

  /* Words into lines of at most max characters (a longer word is cut), at most n lines. */
  function wrapLines(text, max, n) {
    var words = String(text == null ? "" : text).split(" "), out = [], cur = "";
    for (var i = 0; i < words.length; i++) {
      var w = words[i];
      while (w.length > max) {
        if (cur) { out.push(cur); cur = ""; }
        out.push(w.slice(0, max));
        w = w.slice(max);
      }
      if (!w) continue;
      if (!cur) cur = w;
      else if (cur.length + 1 + w.length <= max) cur += " " + w;
      else { out.push(cur); cur = w; }
    }
    if (cur) out.push(cur);
    return out.slice(0, n);
  }

  function updateRows(u) {
    var rows = [], kind = u.kind;
    if (kind === "installed") {
      rows.push(["RELEASE", u.was != null ? u.release + " (WAS " + u.was + ")" : String(u.release), COLOR.text]);
      rows.push(["RESULT", "PASSED", COLOR.under]);  // owner, 2026-12-18: "PASSED" (was "PASSED ITS TRIAL")
      if (u.files != null) rows.push(["FILES", u.files + ", " + u.kb + " KB", COLOR.text]);
      if (u.start) rows.push(["START", u.startS != null ? u.start + ", " + u.startS + " S" : u.start, COLOR.text]);
      if (u.rssi != null) rows.push(["WI-FI", u.rssi + " DBM", COLOR.text]);
      if (u.memKb != null) rows.push(["MEMORY", u.memKb + " KB FREE", COLOR.text]);
      return rows;
    }
    var failed = kind === "failed", c = failed ? COLOR.over : COLOR.amber;
    rows.push(["RELEASE", String(u.release), COLOR.text]);
    var why = wrapLines(u.why || "unknown", UPDATE_VALUE_CHARS, 3);
    for (var i = 0; i < why.length; i++) rows.push([i === 0 ? "WHY" : "", why[i], c]);
    if (u.now != null) rows.push(["NOW ON", "RELEASE " + u.now, failed ? COLOR.amber : COLOR.text]);
    rows.push(["NEXT", failed ? "NOT TRIED AGAIN" : "RETRY IN 10 MIN", COLOR.text]);
    return rows;
  }

  function updateCountdownWidth(fb, leftMs) {
    var t = Math.max(0, Math.min(UPDATE_MS, leftMs));
    return Math.floor((t * fb.width + UPDATE_MS - 1) / UPDATE_MS);
  }

  function drawUpdateCountdown(fb, leftMs) {
    fb.fillRect(0, fb.height - 1, fb.width, 1, [0, 0, 0]);
    var w = updateCountdownWidth(fb, leftMs);
    if (w > 0) fb.fillRect(0, fb.height - 1, w, 1, COLOR.dim);
  }

  /*
   * Color test (owner, 2026-12-17; the phone's Colors page, server/src/palette.js): one color family's
   * 4 shades side by side, to pick the board's palette by eye on the LEDs.
   * ct = { id, name, shades: [4 to 8 x [r, g, b]], picked (0 or the shade's number), n, count }
   *   y 1      the family's name in white at x 2; "n/count" in gray, right edge x 125
   *   y 8      a gray line x 2-125
   *   columns  x 32c to 32c+31 for shade c+1 (16 px wide when there are more than 4 shades, up to 8:
   *            owner 2026-12-17, more Spotify greens), each in its shade:
   *     y 11-20  the shade's number at 2x, centered
   *     y 24-35  a swatch 12 tall, 4 px in from the column's sides (2 px in 16 px columns): the color
   *              itself, the one place a fill is the point
   *     y 39, 46 "ABC" and "-12" at 1x, centered
   *     y 53     a line as wide as the swatch
   *     y 57     "PICK" in white under his pick, else "NOW" in gray under shade 1 (the color today)
   */
  var COLOR_TEST_LINE = [60, 60, 60];
  function drawColorTest(fb, ct) {
    var count = String(ct.n) + "/" + String(ct.count);
    fb.drawText(fb.fit(ct.name || "", 96), 2, 1, COLOR.text);
    fb.drawTextRight(count, fb.width - 3, 1, COLOR.dim);
    fb.fillRect(2, 8, fb.width - 4, 1, COLOR_TEST_LINE);
    var shades = (ct.shades || []).slice(0, 8);
    var w = shades.length > 4 ? 16 : 32, pad = w === 32 ? 4 : 2;
    for (var c = 0; c < shades.length; c++) {
      var col = shades[c], x0 = c * w;
      var num = String(c + 1);
      drawScaled(fb, num, x0 + Math.floor((w - scaledWidth(fb, num, 2)) / 2), 11, col, 2);
      fb.fillRect(x0 + pad, 24, w - 2 * pad, 12, col);
      fb.drawText("ABC", x0 + Math.floor((w - fb.textWidth("ABC")) / 2), 39, col);
      fb.drawText("-12", x0 + Math.floor((w - fb.textWidth("-12")) / 2), 46, col);
      fb.fillRect(x0 + pad, 53, w - 2 * pad, 1, col);
      var mark = ct.picked === c + 1 ? ["PICK", COLOR.text] : c === 0 && !(ct.picked === 1) ? ["NOW", COLOR.dim] : null;
      if (mark) fb.drawText(mark[0], x0 + Math.floor((w - fb.textWidth(mark[0])) / 2), 57, mark[1]);
    }
  }

  function drawUpdate(fb, u, leftMs) {
    var head = u.kind === "installed" ? ["UPDATE INSTALLED", COLOR.under] :
      u.kind === "failed" ? ["UPDATE FAILED", COLOR.over] : ["DOWNLOAD FAILED", COLOR.amber];
    fb.drawText(head[0], 2, 1, head[1]);
    fb.drawTextRight("R" + u.release, fb.width - 3, 1, COLOR.text);
    fb.fillRect(2, 8, fb.width - 4, 1, UPDATE_LINE);
    var rows = updateRows(u);
    for (var i = 0; i < rows.length; i++) {
      if (rows[i][0]) fb.drawText(rows[i][0], 2, 12 + i * 8, COLOR.dim);
      fb.drawText(rows[i][1], 46, 12 + i * 8, rows[i][2]);
    }
    drawUpdateCountdown(fb, leftMs);
  }

  /*
   * Spotify "now playing" (feature 3; Spotify asked for the word "Spotify" on the screen).
   * sp = { kind, title, artists, album, durationMs, progressMs, playing }; positionMs = where the
   * song is now (spotifyPosition); art = { size, palette, index } (the album cover, or null).
   *
   * Without a cover:
   *   y 1-5    "NOW PLAYING ON SPOTIFY" in green, or "PAUSED ON SPOTIFY" in amber, at x 2 (no band:
   *            the owner, 2026-12-16, after seeing the panels: nothing lit behind text)
   *   y 11-20  title at 2x (owner, 2026-12-17, layout B of spotify-title-options.png; before, a
   *            long title went onto two 1x lines); then artists (joined by ", ") y 25, album y 32
   *            (1x). A title that fits on two 2x lines, split between whole words, takes y 11 and
   *            y 23 and stands still, with artists y 36 and album y 43 (owner, the same day); one
   *            too long for two lines scrolls on one.
   *   x 2-125  every line; y 50-52 progress bar x 2-125 (the track a single gray line on y 51, the
   *            part played 3 px tall); y 57 time so far (left) and length
   *            (right edge x 125)
   *            (the turning record over the bar's right end, versions 7 to 20, removed by the owner
   *            on 2026-12-17)
   * With a cover (owner's layout A):
   *   y 1-5    the same header
   *   x 0-47, y 10-57  the cover
   *   x 52-125 title y 12 at 2x (scrolling), artists y 26, album y 33 (1x), bar y 45-47, times y 51;
   *            a title that fits on two 2x lines takes y 11 and y 23, artists y 36, and no album
   *            (no room; the cover shows it)
   * Text wider than its space scrolls (spotifyScroll): still for SCROLL_PAUSE_MS, then one pixel
   * every SCROLL_STEP_MS until its end shows, still again, then back to the start. The time is
   * the song's position, so the board and the mirror scroll alike, and paused text stands still.
   */
  var SPOTIFY = {
    green: [0, 255, 0], title: [235, 235, 235], artist: [170, 170, 170],
    album: [90, 90, 90], bar: [40, 40, 40], time: [170, 170, 170]
  };
  var SCROLL_STEP_MS = 100, SCROLL_PAUSE_MS = 2000;
  function clockTime(ms) {
    var s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, sec = s % 60;
    return (h ? h + ":" + (m < 10 ? "0" : "") + m : String(m)) + ":" + (sec < 10 ? "0" : "") + sec;
  }

  /* Where the song is now: Spotify's reading moved on by the time since, while playing; never past the end. */
  function spotifyPosition(sp, readAtMs, nowMs) {
    var pos = (sp.progressMs || 0) + (sp.playing ? Math.max(0, nowMs - readAtMs) : 0);
    return sp.durationMs > 0 ? Math.min(pos, sp.durationMs) : pos;
  }

  /* How far (pixels) text textW wide is moved left in a space areaW wide, at song position posMs. */
  function spotifyScroll(textW, areaW, posMs) {
    var over = textW - areaW;
    if (over <= 0) return 0;
    var travel = over * SCROLL_STEP_MS, t = Math.floor(Math.max(0, posMs)) % (SCROLL_PAUSE_MS * 2 + travel);
    if (t < SCROLL_PAUSE_MS) return 0;
    t -= SCROLL_PAUSE_MS;
    return t < travel ? Math.floor(t / SCROLL_STEP_MS) : over;
  }

  /* Text at scale s (1 or 2) drawn only between x0 and x1 (inclusive); unknown characters as "?". */
  function drawClipped(fb, text, x, y, c, s, x0, x1) {
    var f = fb.font, t = String(text).toUpperCase();
    for (var i = 0; i < t.length; i++) {
      var gx = x + i * f.advance * s;
      if (gx > x1 || gx + f.width * s <= x0) continue;
      var g = f.glyphs[t[i]] || f.glyphs["?"];
      for (var r = 0; r < f.height; r++) {
        for (var k = 0; k < f.width; k++) {
          if (g[r][k] !== "#") continue;
          for (var dy = 0; dy < s; dy++) {
            for (var dx = 0; dx < s; dx++) {
              var px = gx + k * s + dx;
              if (px >= x0 && px <= x1) fb.setPixel(px, y + r * s + dy, c);
            }
          }
        }
      }
    }
  }

  /* The lines and the progress row of the Spotify screen, with or without a cover. */
  function spotifyLayout(fb, sp, hasArt) {
    var lines = [], W = fb.width;
    var artists = (sp.artists || []).join(", ");
    var title = String(sp.title || "");
    if (hasArt) {
      var X = 52, AW = 74, two = title ? spotifyTwoLines(fb, title, AW) : null;
      if (two) {
        lines.push({ text: two[0], x: X, y: 11, w: AW, s: 2, c: SPOTIFY.title });
        lines.push({ text: two[1], x: X, y: 23, w: AW, s: 2, c: SPOTIFY.title });
        if (artists) lines.push({ text: artists, x: X, y: 36, w: AW, s: 1, c: SPOTIFY.artist });
      } else {
        if (title) lines.push({ text: title, x: X, y: 12, w: AW, s: 2, c: SPOTIFY.title });
        if (artists) lines.push({ text: artists, x: X, y: 26, w: AW, s: 1, c: SPOTIFY.artist });
        if (sp.album) lines.push({ text: String(sp.album), x: X, y: 33, w: AW, s: 1, c: SPOTIFY.album });
      }
      return { lines: lines, barX: X, barW: AW, barY: 45, timeY: 51, right: X + AW - 1 };
    }
    var y = 11, pair = title ? spotifyTwoLines(fb, title, W - 4) : null;
    if (pair) {
      lines.push({ text: pair[0], x: 2, y: 11, w: W - 4, s: 2, c: SPOTIFY.title });
      lines.push({ text: pair[1], x: 2, y: 23, w: W - 4, s: 2, c: SPOTIFY.title });
      y = 36;
    } else if (title) {
      lines.push({ text: title, x: 2, y: y, w: W - 4, s: 2, c: SPOTIFY.title });
      y += 14;
    }
    if (artists) { lines.push({ text: artists, x: 2, y: y, w: W - 4, s: 1, c: SPOTIFY.artist }); y += 7; }
    if (sp.album) lines.push({ text: String(sp.album), x: 2, y: y, w: W - 4, s: 1, c: SPOTIFY.album });
    return { lines: lines, barX: 2, barW: W - 4, barY: 50, timeY: 57, right: W - 3 };
  }

  /* A title too wide for one 2x line that fits on two, split between whole words (as many as fit on
     the first): the two lines; else null (it fits on one, or is too long and scrolls on one). */
  function spotifyTwoLines(fb, title, maxW) {
    var width = function (t) { return scaledWidth(fb, t, 2); };
    if (width(title) <= maxW) return null;
    var words = String(title).split(" ").filter(function (w) { return w; });
    if (words.length < 2 || width(words[0]) > maxW) return null;
    var first = words[0], i = 1;
    while (i < words.length && width(first + " " + words[i]) <= maxW) first += " " + words[i++];
    var rest = words.slice(i).join(" ");
    return rest && width(rest) <= maxW ? [first, rest] : null;
  }

  function lineWidth(fb, line) { return scaledWidth(fb, line.text, line.s); }

  /* How far each line is scrolled at this position (the board redraws a line when its number changes). */
  function spotifyScrolls(fb, sp, positionMs, hasArt) {
    return spotifyLayout(fb, sp, hasArt).lines.map(function (l) { return spotifyScroll(lineWidth(fb, l), l.w, positionMs); });
  }

  /* One line: its rows cleared, then the text moved left by its scroll and cut to its space. */
  function drawSpotifyLine(fb, line, positionMs) {
    fb.fillRect(line.x, line.y, line.w, 5 * line.s, [0, 0, 0]);
    var off = spotifyScroll(lineWidth(fb, line), line.w, positionMs);
    drawClipped(fb, line.text, line.x - off, line.y, line.c, line.s, line.x, line.x + line.w - 1);
  }

  /* The bar and the two times: their rows cleared, then drawn. They move in whole seconds. */
  function drawSpotifyProgress(fb, sp, positionMs, lay) {
    var paused = !sp.playing;
    positionMs = Math.floor(Math.max(0, positionMs || 0) / 1000) * 1000;
    fb.fillRect(lay.barX, lay.barY, lay.barW, 3, [0, 0, 0]);
    fb.fillRect(lay.barX, lay.barY + 1, lay.barW, 1, SPOTIFY.bar);
    fb.fillRect(lay.barX, lay.timeY, lay.right - lay.barX + 1, 5, [0, 0, 0]);
    var dur = sp.durationMs || 0, pos = Math.max(0, Math.min(positionMs || 0, dur || Infinity));
    if (dur > 0) {
      var w = Math.round(lay.barW * pos / dur);
      if (w > 0) fb.fillRect(lay.barX, lay.barY, w, 3, paused ? scale(SPOTIFY.green, 0.4) : SPOTIFY.green);
      fb.drawTextRight(clockTime(dur), lay.right, lay.timeY, SPOTIFY.time);
    }
    fb.drawText(clockTime(pos), lay.barX, lay.timeY, SPOTIFY.time);
  }

  function drawArt(fb, art, x0, y0) {
    var n = art.size;
    for (var y = 0; y < n; y++) {
      for (var x = 0; x < n; x++) fb.setPixel(x0 + x, y0 + y, art.palette[art.index[y * n + x]] || [0, 0, 0]);
    }
  }

  /* The whole screen. art: the cover ({ size, palette, index }) or null for the screen without one. */
  function drawSpotify(fb, sp, positionMs, art) {
    var W = fb.width, paused = !sp.playing;
    var band = paused ? COLOR.amber : SPOTIFY.green;
    fb.drawText(paused ? "PAUSED ON SPOTIFY" : "NOW PLAYING ON SPOTIFY", 2, 1, band);
    if (art) drawArt(fb, art, 0, 10);
    var lay = spotifyLayout(fb, sp, Boolean(art));
    lay.lines.forEach(function (l) { drawSpotifyLine(fb, l, positionMs); });
    drawSpotifyProgress(fb, sp, positionMs, lay);
  }

  /*
   * MBTA next departures (feature 4). One row per direction he follows, with its next departure.
   * transit = the reply's transit: { order: "fixed" | "soonest", rows: [{ badge, color, textColor,
   * bus, star, next: [{ in, out, headsign, live, boarding, badge?, color?, textColor?, bus? }] }] }
   * in his order (a departure's own badge, colors and bus win: a row can combine lines), with in and out in
   * seconds after the reply's serverTime; elapsedMs = time since that reply; clock = "7:42 AM" or "".
   * Rows shown: those with a departure that has not left (its first such one), at most TRANSIT_ROWS (5);
   * with more, starred rows first, then the soonest of the rest (ties: his order). Then in his order
   * ("fixed") or soonest on top ("soonest").
   * Layout F (owner, 2026-12-17, transit-options-2.png; before: 6 rows of small text under a
   * "NEXT ARRIVALS" header with the clock). Text in the medium font (FONT_5X7). Pixel map:
   *   rows     5 rows 13 px apart from y 0 (no header, no clock): a stripe x 0-1, y 0-8 in the route's
   *            color (badgeColor; the color is the information: which line), the text on y + 1 to y + 7
   *   name     where it goes at x 5, white; a bus's number or a Green Line branch's letter first, in the
   *            route's color, 5 px before it; cut to fit before the time: STREET, STATION, SQUARE,
   *            CENTER, AVENUE, TERMINAL shortened first (ST, STA, SQ, CTR, AVE, TERM), then whole words
   *            dropped from the end, then letters (transitName)
   *   time     right edge x 126: "4 MIN" as a medium 4 and a small MIN (y + 3, 2 px after it);
   *            ARR, BRD, NOW and "1H 5M" whole in the medium font
   *   live     a real-time prediction: the time in white with the live icon (5 x 5, arcs from its
   *            bottom right corner, y + 2) 2 px left of it; a timetable time is gray with no icon
   *            transit.liveIcon false (phone switch): no icon, live times only by their color
   *   two      transit.two (phone switch "Show the next two departures"): each row shows its next two
   *            departures, "3, 12 MIN" (the first's MIN dropped when both are minutes; "ARR, 6 MIN"),
   *            each part in its own color; the second at the right edge, the first 4 px left of it
   *            with the live icon (if the first is live) before it
   *   clock    with 4 rows or fewer (owner, 2026-12-17): the clock in the 5th row's place, medium font,
   *            gray, right edge x 126, y 53 (drawTransitClock, after the 5th row was cleared)
   * Time (the MBTA's display guidelines): "BRD" while a subway train boards, else "ARR" (subway) or
   * "NOW" (bus) at 30 s or less (amber), else whole minutes rounded half up ("4 MIN"; "1H 5M" from
   * an hour). A trip whose departure has passed is gone. Where it goes is cut to fit before the time.
   */
  var TRANSIT = { band: [170, 170, 170], head: [235, 235, 235], live: [255, 255, 255], sched: [120, 120, 120], soon: [255, 140, 0] };
  var TRANSIT_ROWS = 5, TRANSIT_PITCH = 13;
  var TRANSIT_ABBR = { STREET: "ST", STATION: "STA", SQUARE: "SQ", CENTER: "CTR", AVENUE: "AVE", TERMINAL: "TERM" };
  var LIVE_ICON = ["..###", ".#...", "#..##", "#.#..", "#.#.#"];
  var SOON_LABELS = ["ARR", "BRD", "NOW"];

  /* The time shown for one departure, elapsedMs after the reply; null once it has left. */
  function transitLabel(a, elapsedMs) {
    var leave = a.out * 1000 - elapsedMs, come = a.in * 1000 - elapsedMs;
    if (leave < 0) return null;
    if (a.boarding && !a.bus) return "BRD";
    if (come <= 30000) return a.bus ? "NOW" : "ARR";
    var m = Math.floor((come + 30000) / 60000);
    if (m < 60) return m + " MIN";
    return Math.floor(m / 60) + "H" + (m % 60 ? " " + (m % 60) + "M" : "");
  }

  /* The rows on screen now (see the top comment). */
  function transitRows(transit, elapsedMs) {
    var list = (transit && transit.rows) || [], found = [], want = transit && transit.two === true ? 2 : 1;
    for (var i = 0; i < list.length; i++) {
      var r = list[i], next = r.next || [], got = [];
      for (var j = 0; j < next.length && got.length < want; j++) {
        var n = next[j], label = transitLabel({ in: n.in, out: n.out, boarding: n.boarding, bus: "bus" in n ? n.bus : r.bus }, elapsedMs);
        if (label !== null) got.push({ n: n, label: label, bus: Boolean("bus" in n ? n.bus : r.bus) });
      }
      if (got.length) found.push({ i: i, r: r, n: got[0].n, label: got[0].label, bus: got[0].bus, second: got[1] || null });
    }
    var soonest = function (x, y) { return x.n.in - y.n.in || x.i - y.i; };
    if (found.length > TRANSIT_ROWS) {
      var starred = found.filter(function (x) { return x.r.star === true; });
      var rest = found.filter(function (x) { return x.r.star !== true; }).sort(soonest);
      found = starred.concat(rest).slice(0, TRANSIT_ROWS);
    }
    found.sort(transit && transit.order === "soonest" ? soonest : function (x, y) { return x.i - y.i; });
    return found.map(function (x) {
      return { badge: String(x.n.badge || x.r.badge || "?"), color: x.n.color || x.r.color || [120, 120, 120],
        textColor: x.n.textColor || x.r.textColor || [255, 255, 255],
        headsign: String(x.n.headsign || ""), label: x.label, soon: SOON_LABELS.indexOf(x.label) !== -1, bus: x.bus,
        live: x.n.live === true, icon: x.n.live === true && !(transit && transit.liveIcon === false), label2: x.second ? x.second.label : null,
        soon2: Boolean(x.second && SOON_LABELS.indexOf(x.second.label) !== -1), live2: Boolean(x.second && x.second.n.live === true) };
    });
  }

  /* A route's badge text color: the route's own color, raised so its brightest part is at least 200
     (the MBTA's blue, green and commuter rail purple are too dark for text on black). */
  function badgeColor(c) {
    var m = Math.max(c[0], c[1], c[2]);
    return m >= 200 ? c.slice() : m <= 0 ? [200, 200, 200] : [Math.floor(c[0] * 200 / m), Math.floor(c[1] * 200 / m), Math.floor(c[2] * 200 / m)];
  }

  /* Text in the medium font (FONT_5X7): the framebuffer's font is swapped in for the call. */
  function mediumText(fb, text, x, y, c) {
    var f = fb.font;
    fb.font = FONT_5X7;
    try { fb.drawText(text, x, y, c); } finally { fb.font = f; }
  }
  function mediumWidth(text) { var n = String(text).length; return n ? n * FONT_5X7.advance - 1 : 0; }

  /* Where it goes, to fit w pixels in the medium font: common words shortened first, then whole words
     dropped from the end, then letters (never half a word while a whole one can go). */
  function transitName(name, w) {
    var t = String(name).toUpperCase();
    if (mediumWidth(t) <= w) return t;
    var words = t.split(" ").map(function (word) { return TRANSIT_ABBR.hasOwnProperty(word) ? TRANSIT_ABBR[word] : word; });
    while (words.length > 1 && mediumWidth(words.join(" ")) > w) words.pop();
    t = words.join(" ");
    while (t.length && mediumWidth(t) > w) t = t.slice(0, -1);
    return t.replace(/\s+$/, "");
  }

  /* A time with its right edge at right: "4 MIN" as a medium 4 and a small MIN, else the label whole in
     the medium font. Returns its left x. */
  function drawTransitTime(fb, label, right, y, c) {
    var m = /^(\d+) MIN$/.exec(label);
    if (m) {
      fb.drawTextRight("MIN", right, y + 2, c);
      right -= fb.textWidth("MIN") + 2;
      label = m[1];
    }
    var left = right - mediumWidth(label) + 1;
    mediumText(fb, label, left, y, c);
    return left;
  }

  /* The clock in the 5th row's place (with 4 rows or fewer), on that row's cleared pixels. */
  function drawTransitClock(fb, clock) {
    if (clock) mediumText(fb, clock, fb.width - 2 - mediumWidth(clock) + 1, (TRANSIT_ROWS - 1) * TRANSIT_PITCH + 1, TRANSIT.band);
  }

  /* Row i (0 to 4): its 9 rows of pixels cleared, then drawn (row null: left empty). */
  function drawTransitRow(fb, i, row) {
    var y0 = i * TRANSIT_PITCH, y = y0 + 1, right = fb.width - 2;
    fb.fillRect(0, y0, fb.width, 9, [0, 0, 0]);
    if (!row) return;
    fb.fillRect(0, y0, 2, 9, badgeColor(row.color));
    var c = row.soon ? TRANSIT.soon : row.live ? TRANSIT.live : TRANSIT.sched, left;
    if (row.label2) {
      var left2 = drawTransitTime(fb, row.label2, right, y, row.soon2 ? TRANSIT.soon : row.live2 ? TRANSIT.live : TRANSIT.sched);
      var mins = / MIN$/, first = (mins.test(row.label) && mins.test(row.label2) ? row.label.slice(0, -4) : row.label) + ",";
      left = left2 - 4 - mediumWidth(first) + 1;
      mediumText(fb, first, left, y, c);
    } else left = drawTransitTime(fb, row.label, right, y, c);
    if (row.icon) {
      left -= 7;
      for (var dy = 0; dy < 5; dy++) for (var dx = 0; dx < 5; dx++) if (LIVE_ICON[dy].charAt(dx) === "#") fb.setPixel(left + dx, y + 1 + dy, c);
    }
    var x = 5, pre = row.bus ? row.badge : /^GL[A-Z]$/.test(row.badge) ? row.badge.charAt(2) : "";
    if (pre) {
      mediumText(fb, pre, x, y, badgeColor(row.color));
      x += mediumWidth(pre) + 5;
    }
    mediumText(fb, transitName(row.headsign, left - 4 - x), x, y, TRANSIT.head);
  }

  /*
   * One train (transit.one, phone "One train"): one direction he follows, as its single row, with a fun view.
   * transit.one = { view: "strip" | "platform", stop, to, stations: [3-letter codes], here (index of
   * his stop), more: { before, after }, trains: [{ p (hundredths of a station from the first shown),
   * go (seconds until it is at his stop, or null), mine (the next departure's train) }] }.
   * Departures: the row's, labels as in the rows ("ARR" and "BRD" spelled out: "ARRIVING", "BOARDING").
   * Strip pixel map:
   *   y 1-5    badge x 0-14 as in the rows, "TO <where>" gray at x 18
   *   y 23-26  trains, 8 x 4 centered on the station position (whole pixels, rounded down): the line's
   *            color, dimmer (55%) for others; 3 windows on y 24; a headlight on y 25 at the front
   *            (amber: the next train); a train with go moves toward his stop, reaching it go seconds
   *            after the reply
   *   y 29-32  stations sp = 19 apart (less when more than 7) from x 6: 3 x 4 light dots, his stop
   *            5 x 6 white with the line color inside; the line (2 px, y 30-31) between them, dimmer
   *            toward the edge when the line goes on
   *            one.flip (the train goes north): drawn right to left, trains facing left
   *   y 37     codes, 3 letters centered under each station (his white, others gray); none for a bus
   *            (its stops' names say little: just the dots)
   *   y 46-55  the next time at 2x at x 2 in its color; the clock gray, right edge x 125, y 52
   * Platform pixel map:
   *   y 3-7    stop name white at x 3, where it goes gray right edge x 125; y 11 a line in the line color
   *            (no band, wall tiles or floor: nothing lit behind text, the owner 2026-12-16)
   *   y 12-45  the next time at 2x centered at y 15 ("ARRIVING"
   *            while a train pulls in, "BOARDING" while it stands with open doors)
   *   y 27-43  three cars (body, line-color stripe, unlit windows, two doors each that show as unlit gaps
   *            while open, front nose with a headlight; no wheels or other fine detail), the front car
   *            at x: pulling in over the last 30 s (x from -60 to 70, slowing down), standing at 70 with
   *            open doors while it boards or once it is due, pulling out over 6 s after it leaves (to
   *            230, speeding up). The board remembers the train between frames (transitOneStep): one
   *            that started to pull in never goes back, and one at the platform stays with its doors
   *            open until it is gone from the departures (the server keeps a train standing at the
   *            platform listed until the MBTA shows it has left)
   *   y 50-51  the platform's edge: amber dots every 4 px; the clock at y 56, right edge x 125
   */
  var ONE = { body: [170, 172, 182], lamp: [255, 190, 120],
    light: [235, 235, 235], trainWin: [30, 30, 40], tail: [255, 230, 180] };

  /* The single row's departures that have not left, with their labels. */
  function oneNext(transit, elapsedMs) {
    var r = (transit.rows || [])[0], out = [];
    if (!r) return out;
    var next = r.next || [];
    for (var i = 0; i < next.length; i++) {
      var n = next[i], label = transitLabel({ in: n.in, out: n.out, boarding: n.boarding, bus: "bus" in n ? n.bus : r.bus }, elapsedMs);
      if (label !== null) out.push({ n: n, label: label });
    }
    return out;
  }
  function oneColor(x) { return SOON_LABELS.indexOf(x.label) !== -1 ? TRANSIT.soon : x.n.live === true ? TRANSIT.live : TRANSIT.sched; }
  function oneBig(label) { return label === "BRD" ? "BOARDING" : label === "ARR" ? "ARRIVING" : label; }
  /* A train's place now (hundredths of a station): one with go moves toward his stop. */
  function oneTrainAt(t, here, elapsedMs) {
    var goal = here * 100, p = typeof t.p === "number" ? t.p : 0;
    if (typeof t.go !== "number" || p >= goal) return p;
    var ms = t.go * 1000;
    if (ms <= 0 || elapsedMs >= ms) return goal;
    if (elapsedMs <= 0) return p;
    return p + Math.floor((goal - p) * elapsedMs / ms);
  }
  function oneStations(fb, n) {
    var sp = n > 1 ? Math.min(19, Math.floor(114 / (n - 1))) : 0;
    return { x0: 6, sp: sp };
  }

  /*
   * The platform's memory, one step (the board calls this once per frame and keeps what it returns):
   * null (no train) or { trip (its trip id, or for the timetable the board ms it leaves), x (the front
   * car), open (doors), leaveAt (board ms it started to pull out, or null) }. nowMs is the board's own clock.
   */
  function transitOneStep(mem, transit, elapsedMs, nowMs) {
    var list = oneNext(transit, elapsedMs), d0 = list.length ? list[0] : null;
    /* Which train: its trip id, else (timetable) when it leaves on the board's clock, give or take 2 s across replies. */
    var trip = !d0 ? null : d0.n.trip != null ? String(d0.n.trip) : nowMs - elapsedMs + d0.n.out * 1000;
    if (mem && mem.leaveAt !== null) {
      var g = nowMs - mem.leaveAt;
      if (g >= 0 && g < 6000) return { trip: mem.trip, x: 70 + Math.floor(160 * g * g / 36000000), open: false, leaveAt: mem.leaveAt };
      mem = null;
    }
    var tx = null, open = false;
    if (d0) {
      var come = d0.n.in * 1000 - elapsedMs;
      if (d0.n.boarding === true || come <= 0) { tx = 70; open = true; }
      else if (come <= 30000) { var q = 30000 - come; tx = -60 + Math.floor(130 * q * (60000 - q) / 900000000); }
    }
    if (mem) {
      var same = d0 && (typeof trip === "string" ? trip === mem.trip : typeof mem.trip === "number" && Math.abs(trip - mem.trip) <= 2000);
      if (same) {
        var x = tx === null ? mem.x : Math.max(mem.x, tx);
        return { trip: mem.trip, x: x, open: mem.open || (open && x >= 70), leaveAt: null };
      }
      if (mem.open) return { trip: mem.trip, x: 70, open: false, leaveAt: nowMs };
    }
    return tx === null ? null : { trip: trip, x: tx, open: open, leaveAt: null };
  }

  /* What the one-train screen shows now, as plain values: the board redraws only when these change. */
  function transitOneState(transit, elapsedMs, mem) {
    var one = transit.one || {}, list = oneNext(transit, elapsedMs), st = { view: one.view === "platform" ? "platform" : "strip",
      labels: list.slice(0, 3).map(function (x) { return x.label + (x.n.live === true ? "+" : ""); }) };
    if (st.view === "strip") st.trains = (one.trains || []).map(function (t) { return oneTrainAt(t, one.here || 0, elapsedMs); });
    else st.train = mem ? [mem.x, mem.open, mem.leaveAt !== null] : null;
    return st;
  }

  /* One car: body, the line-color stripe, unlit windows, and two doors that show only as unlit gaps
     while open; the front car has its nose and headlight. No wheels, roof line, door panels or door
     windows (owner, 2026-12-16: too small or too close in shade to read on the panels). */
  function drawOneCar(fb, x, y, col, open, front) {
    fb.fillRect(x, y, 46, 17, ONE.body);
    fb.fillRect(x, y + 11, 46, 2, col);
    for (var w = 3; w + 5 <= 46; w += 12) fb.fillRect(x + w, y + 3, 5, 5, [0, 0, 0]);
    if (open) for (var d = 10; d <= 34; d += 24) fb.fillRect(x + d, y + 2, 4, 15, [0, 0, 0]);
    if (front) {
      fb.fillRect(x + 46, y + 2, 3, 15, ONE.body);
      fb.fillRect(x + 46, y + 3, 2, 5, [0, 0, 0]);
      fb.fillRect(x + 46, y + 11, 3, 2, col);
      fb.setPixel(x + 48, y + 14, ONE.lamp);
      fb.fillRect(x + 49, y + 4, 1, 13, ONE.body);
    }
  }

  function drawOneStrip(fb, transit, elapsedMs, st, clock) {
    var one = transit.one || {}, r = transit.rows[0], col = r.color || [120, 120, 120], list = oneNext(transit, elapsedMs);
    var b = String(r.badge || "?").slice(0, 3);
    fb.drawText(b, Math.floor((15 - fb.textWidth(b)) / 2), 1, badgeColor(col));
    fb.drawText(fb.fit("TO " + (one.to || ""), fb.width - 2 - 18), 18, 1, TRANSIT.sched);
    var codes = one.stations || [], n = codes.length, here = one.here || 0;
    if (n) {
      var g = oneStations(fb, n), x0 = g.x0, sp = g.sp, last = x0 + (n - 1) * sp, more = one.more || {}, flip = one.flip === true;
      if (flip ? more.after : more.before) fb.fillRect(0, 30, x0, 2, scale(col, 0.4));
      fb.fillRect(x0, 30, last - x0 + 1, 2, col);
      if (flip ? more.before : more.after) fb.fillRect(last + 1, 30, fb.width - last - 1, 2, scale(col, 0.4));
      for (var i = 0; i < n; i++) {
        var x = x0 + (flip ? n - 1 - i : i) * sp;
        if (i === here) { fb.fillRect(x - 2, 28, 5, 6, [255, 255, 255]); fb.fillRect(x - 1, 29, 3, 4, col); }
        else fb.fillRect(x - 1, 29, 3, 4, ONE.light);
        if (r.bus !== true) fb.drawText(String(codes[i]).slice(0, 3), x - 5, 37, i === here ? [255, 255, 255] : TRANSIT.sched);
      }
      var trains = one.trains || [];
      for (var k = 0; k < trains.length; k++) {
        var tp = flip ? (n - 1) * 100 - st.trains[k] : st.trains[k];
        var tx = x0 + Math.floor(tp * sp / 100) - 4, mine = trains[k].mine === true;
        fb.fillRect(tx, 23, 8, 4, mine ? col : scale(col, 0.55));
        for (var w = 1; w <= 5; w += 2) fb.setPixel(tx + (flip ? w + 1 : w), 24, ONE.trainWin);
        fb.setPixel(tx + (flip ? 0 : 7), 25, mine ? TRANSIT.soon : ONE.tail);
      }
    }
    if (list.length) {
      var big = oneBig(list[0].label);
      drawScaled(fb, big, 2, 46, oneColor(list[0]), 2);
    }
    if (clock) fb.drawTextRight(clock, fb.width - 3, 52, TRANSIT.sched);
  }

  function drawOnePlatform(fb, transit, elapsedMs, mem, clock) {
    var one = transit.one || {}, r = transit.rows[0], col = r.color || [120, 120, 120], list = oneNext(transit, elapsedMs);
    fb.fillRect(0, 11, fb.width, 1, col);
    var name = fb.fit(one.stop || "", 60);
    fb.drawText(name, 3, 3, [255, 255, 255]);
    var nw = fb.textWidth(name);
    fb.drawTextRight(fb.fit(one.to || "", fb.width - 3 - (3 + nw + 5)), fb.width - 3, 3, TRANSIT.sched);
    var here = mem && mem.leaveAt === null;
    if (here || list.length) {
      var big = here ? (mem.open ? "BOARDING" : "ARRIVING") : oneBig(list[0].label);
      drawScaled(fb, big, Math.floor((fb.width - scaledWidth(fb, big, 2)) / 2), 15, here ? TRANSIT.soon : oneColor(list[0]), 2);
    }
    if (mem) {
      drawOneCar(fb, mem.x - 100, 27, col, mem.open, false);
      drawOneCar(fb, mem.x - 50, 27, col, mem.open, false);
      drawOneCar(fb, mem.x, 27, col, mem.open, true);
    }
    for (var dx = 0; dx < fb.width; dx += 4) fb.fillRect(dx, 50, 2, 2, TRANSIT.soon);
    if (clock) fb.drawTextRight(clock, fb.width - 3, 56, [200, 200, 200]);
  }

  /*
   * Clock (board state "clock", phone Clock tab). clock = the reply's display.clock: { style, date
   * ("2026-12-16", his day), wd (0 Sunday to 6), rise, set (sunrise and sunset, minutes after his
   * midnight, or null) }; msUtc = the time now (ms; only the time of day is used), offset = minutes
   * from UTC. Everything in whole numbers (the analog hands from a table of sines in thousandths),
   * so the board's Python draws the same pixels. Styles:
   *   digits   "3:42" at 5x centered at y 10 (warm white), "PM" small after it, "WEDNESDAY DEC 16" y 46
   *   analog   a dotted ring (r 29 around 31, 31), 12 ticks, hour, minute and red second hands; the
   *            time at 2x at x 70, y 12, the weekday and date under it
   *   words    an 8 x 15 letter grid, only the words of the time drawn ("IT IS TWENTY MINUTES TO FOUR",
   *            to the five minutes below, AM or PM; the other letters dark), a dot at y 60 for each
   *            minute past those five
   *   binary   15:42:27 as six columns of 4 squares (1, 2, 4, 8 from the bottom), an off bit a single
   *            gray dot in its middle, the digit under each
   *   sun      today's arc from sunrise (left) to sunset (right), the sun on it by the time; "SUNSET
   *            IN 31 MIN" (at night "SUNRISE 7:08") on top; the time at 2x under the horizon
   *   edge     dots around the edge from the top middle, one for each minute gone by (the rest dark),
   *            an amber dot for the seconds; the time at 3x in the middle, the date under it
   *   corner   just "3:42 PM", small and gray, in the bottom right corner
   *   world    (owner, 2026-12-17; options 1A, 2B and 3B of worldclock-options.png) clock.world = 1 to 4
   *            cities [{ label, offset (minutes from UTC now), rise, set (minutes after the city's own
   *            midnight) }] and clock.days = his date two days either side ("DEC 16"; days[2] today).
   *            The layout follows how many: one (1A) the city top left (medium), sun or moon top right,
   *            its time in warm digits at 5x as the digits clock, its day and date at y 45, how far from
   *            home at y 55; two (2B) stacked halves: sun or moon x 1, the city x 15 (y + 5), its short
   *            day and how far at y + 17, the time at 3x ending at x 112 (y + 8), AM/PM x 116, a line
   *            at y 31; three or four (3B) cards two per panel (three: the third across the bottom):
   *            the city, sun or moon at its right, the time at 2x (y + 11), the day and how far (y + 24;
   *            across: y + 16 at x 70), lines at x 63 and y 31. Sun: day there (rise <= its time < set);
   *            amber: another day than his. A name too wide for the medium font is small, shortened
   *            at whole words. No cities: the digits clock.
   */
  var SIN120 = [0,52,105,156,208,259,309,358,407,454,500,545,588,629,669,707,743,777,809,839,866,891,914,934,951,966,978,988,995,999,1000,999,995,988,978,966,951,934,914,891,866,839,809,777,743,707,669,629,588,545,500,454,407,358,309,259,208,156,105,52,0,-52,-105,-156,-208,-259,-309,-358,-407,-454,-500,-545,-588,-629,-669,-707,-743,-777,-809,-839,-866,-891,-914,-934,-951,-966,-978,-988,-995,-999,-1000,-999,-995,-988,-978,-966,-951,-934,-914,-891,-866,-839,-809,-777,-743,-707,-669,-629,-588,-545,-500,-454,-407,-358,-309,-259,-208,-156,-105,-52];
  var CLOCK_STYLES = ["digits", "analog", "words", "binary", "sun", "edge", "corner", "world"];
  var DAYS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
  var MONTHS3 = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  var CK = { warm: [255, 190, 120], gray: [120, 120, 120], amber: [255, 140, 0], white: [255, 255, 255] };
  var WORDS = ["ITLISBAMPMHALFE", "QUARTERTWENTYAK", "FIVETENMINUTESR", "PASTGTOONETWOLZ", "THREEFOURFIVEMQ", "SIXSEVENEIGHTUY", "NINETENELEVENWD", "TWELVEOCLOCKPNA"];
  var WORD_AT = { IT: [0, 0, 2], IS: [0, 3, 2], AM: [0, 6, 2], PM: [0, 8, 2], HALF: [0, 10, 4], QUARTER: [1, 0, 7], TWENTY: [1, 7, 6],
    FIVE_M: [2, 0, 4], TEN_M: [2, 4, 3], MINUTES: [2, 7, 7], PAST: [3, 0, 4], TO: [3, 5, 2], ONE: [3, 7, 3], TWO: [3, 10, 3],
    THREE: [4, 0, 5], FOUR: [4, 5, 4], FIVE: [4, 9, 4], SIX: [5, 0, 3], SEVEN: [5, 3, 5], EIGHT: [5, 8, 5], NINE: [6, 0, 4], TEN: [6, 4, 3],
    ELEVEN: [6, 7, 6], TWELVE: [7, 0, 6], OCLOCK: [7, 6, 6] };
  var HOUR_WORDS = ["TWELVE", "ONE", "TWO", "THREE", "FOUR", "FIVE", "SIX", "SEVEN", "EIGHT", "NINE", "TEN", "ELEVEN"];

  function mod(a, n) { return ((a % n) + n) % n; }
  /* His time of day: { h (0-23), m, s }. */
  function clockAt(msUtc, offset) {
    var t = mod(Math.floor(msUtc / 1000) + (offset || 0) * 60, 86400);
    return { h: Math.floor(t / 3600), m: Math.floor(t / 60) % 60, s: t % 60 };
  }
  function hm12(t) { return (t.h % 12 || 12) + ":" + (t.m < 10 ? "0" : "") + t.m; }
  function ampm(t) { return t.h < 12 ? "AM" : "PM"; }
  function minText(min) { var h = Math.floor(min / 60), m = min % 60; return (h % 12 || 12) + ":" + (m < 10 ? "0" : "") + m; }
  function clockDate(clock) {
    var p = String(clock.date || "").split("-"), mo = Number(p[1]), d = Number(p[2]);
    var wd = typeof clock.wd === "number" && Math.floor(clock.wd) === clock.wd && clock.wd >= 0 && clock.wd < 7 ? clock.wd : null;
    return { day: wd === null ? "" : DAYS[wd], short: wd === null ? "" : DAYS[wd].slice(0, 3),
      md: mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? MONTHS3[mo - 1] + " " + d : "" };
  }
  function joinText(a, b) { return a && b ? a + " " + b : a || b; }
  function clockStyle(clock) { return clock && CLOCK_STYLES.indexOf(clock.style) !== -1 ? clock.style : "digits"; }
  function hasSun(clock) { return typeof clock.rise === "number" && typeof clock.set === "number" && clock.set > clock.rise; }
  /* What the clock shows, as plain values: the board redraws only when they change. */
  function clockState(clock, msUtc, offset) {
    var st = clockStyle(clock), t = clockAt(msUtc, offset);
    var secs = st === "analog" || st === "binary" || st === "edge";
    var world = st === "world" ? JSON.stringify([clock.world || [], clock.days || []]) : "";
    return [st, t.h, t.m, secs ? t.s : -1, String(clock.date || ""), clock.wd, clock.rise, clock.set, world].join("|");
  }

  function clockLine(fb, x0, y0, x1, y1, c, w) {
    var dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1, err = dx + dy;
    for (;;) {
      fb.fillRect(x0, y0, w, w, c);
      if (x0 === x1 && y0 === y1) return;
      var e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }
  /* A point at angle k (0 to 119, 3 degrees each, clockwise from 12) and radius r around cx, cy. */
  function clockPoint(cx, cy, r, k) {
    k = mod(k, 120);
    return [cx + Math.floor((r * SIN120[k] + 500) / 1000), cy - Math.floor((r * SIN120[mod(k + 30, 120)] + 500) / 1000)];
  }

  function drawClockDigits(fb, t, dt) {
    var txt = hm12(t), w = scaledWidth(fb, txt, 5);
    drawScaled(fb, txt, Math.floor((fb.width - w) / 2) - 6, 10, CK.warm, 5);
    fb.drawText(ampm(t), Math.floor((fb.width + w) / 2) - 3, 30, scale(CK.warm, 0.6));
    fb.drawTextCenter(joinText(dt.day, dt.md), 46, CK.gray);
  }
  function drawClockAnalog(fb, t, dt) {
    var cx = 31, cy = 31, k, p;
    for (k = 0; k < 120; k += 2) { p = clockPoint(cx, cy, 29, k); fb.setPixel(p[0], p[1], [70, 70, 76]); }
    for (k = 0; k < 12; k++) {
      p = clockPoint(cx, cy, 26, k * 10);
      if (k % 3) fb.setPixel(p[0], p[1], CK.gray); else fb.fillRect(p[0] - 1, p[1] - 1, 2, 2, CK.white);
    }
    p = clockPoint(cx, cy, 15, Math.floor(((t.h % 12) * 60 + t.m) / 6)); clockLine(fb, cx, cy, p[0], p[1], CK.white, 2);
    p = clockPoint(cx, cy, 23, Math.floor((t.m * 60 + t.s) / 30)); clockLine(fb, cx, cy, p[0], p[1], [210, 210, 210], 1);
    p = clockPoint(cx, cy, 25, t.s * 2); clockLine(fb, cx, cy, p[0], p[1], [255, 60, 40], 1);
    fb.fillRect(cx - 1, cy - 1, 3, 3, CK.amber);
    var txt = hm12(t);
    drawScaled(fb, txt, 70, 12, CK.white, 2);
    fb.drawText(ampm(t), 70 + scaledWidth(fb, txt, 2) + 4, 17, CK.gray);
    fb.drawText(dt.day, 70, 32, CK.gray);
    fb.drawText(dt.md, 70, 40, CK.gray);
  }
  function drawClockWords(fb, t) {
    var m5 = t.m - t.m % 5, h = t.h % 12, lit = ["IT", "IS", t.h < 12 ? "AM" : "PM"];
    var mins = { 5: ["FIVE_M", "MINUTES"], 10: ["TEN_M", "MINUTES"], 15: ["QUARTER"], 20: ["TWENTY", "MINUTES"], 25: ["TWENTY", "FIVE_M", "MINUTES"], 30: ["HALF"] };
    if (m5 === 0) lit.push(HOUR_WORDS[h], "OCLOCK");
    else if (m5 <= 30) lit = lit.concat(mins[m5], ["PAST", HOUR_WORDS[h]]);
    else lit = lit.concat(mins[60 - m5], ["TO", HOUR_WORDS[(h + 1) % 12]]);
    var on = {};
    lit.forEach(function (w) { var a = WORD_AT[w]; for (var i = 0; i < a[2]; i++) on[a[0] * 15 + a[1] + i] = true; });
    for (var r = 0; r < WORDS.length; r++) for (var i = 0; i < 15; i++) if (on[r * 15 + i]) fb.drawText(WORDS[r].charAt(i), 5 + i * 8, 2 + r * 7, CK.warm);
    for (var k = 0; k < t.m % 5; k++) fb.fillRect(52 + k * 7, 60, 3, 2, CK.amber);
  }
  function drawClockBinary(fb, t) {
    var digits = [Math.floor(t.h / 10), t.h % 10, Math.floor(t.m / 10), t.m % 10, Math.floor(t.s / 10), t.s % 10];
    var cols = [CK.amber, CK.amber, [80, 200, 255], [80, 200, 255], [255, 80, 120], [255, 80, 120]];
    for (var i = 0; i < 6; i++) {
      var x = 14 + i * 17 + (i >> 1) * 6;
      for (var b = 0; b < 4; b++) {
        var y = 40 - b * 10, on = digits[i] & (1 << b);
        if (!on) { fb.setPixel(x + 3, y + 3, [60, 60, 66]); continue; }
        fb.fillRect(x, y, 7, 7, cols[i]);
        fb.setPixel(x, y, [0, 0, 0]); fb.setPixel(x + 6, y, [0, 0, 0]); fb.setPixel(x, y + 6, [0, 0, 0]); fb.setPixel(x + 6, y + 6, [0, 0, 0]);
      }
      fb.drawText(String(digits[i]), x + 2, 52, scale(cols[i], 0.7));
    }
  }
  function drawClockSun(fb, t, clock) {
    var x0 = 8, N = 112, base = 40, hgt = 30, now = t.h * 60 + t.m, orange = [255, 120, 20];
    for (var n = 0; n <= N; n++) fb.setPixel(x0 + n, base - Math.floor(4 * hgt * n * (N - n) / (N * N)), (x0 + n) % 3 ? [70, 50, 20] : [120, 90, 30]);
    fb.fillRect(0, base + 1, fb.width, 1, [60, 60, 70]);
    var top;
    if (now >= clock.rise && now < clock.set) {
      var sn = Math.floor(N * (now - clock.rise) / (clock.set - clock.rise)), sx = x0 + sn, sy = base - Math.floor(4 * hgt * sn * (N - sn) / (N * N));
      for (var dy = -3; dy <= 3; dy++) for (var dx = -3; dx <= 3; dx++) {
        var d = dx * dx + dy * dy;
        if (d <= 9) fb.setPixel(sx + dx, sy + dy, d <= 4 ? [255, 200, 60] : orange);
      }
      var left = clock.set - now;
      top = ["SUNSET IN " + (left < 60 ? left + " MIN" : Math.floor(left / 60) + "H" + (left % 60 ? " " + (left % 60) + "M" : "")), scale(orange, 0.9)];
    } else top = ["SUNRISE " + minText(clock.rise) + " AM", CK.gray];
    fb.drawTextCenter(top[0], 2, top[1]);
    fb.drawText(minText(clock.rise), 2, 44, CK.gray);
    fb.drawTextRight(minText(clock.set), fb.width - 3, 44, orange);
    var txt = hm12(t), w = scaledWidth(fb, txt, 2), x = Math.floor((fb.width - w - 10) / 2);
    drawScaled(fb, txt, x, 48, CK.white, 2);
    fb.drawText(ampm(t), x + w + 3, 53, CK.gray);
  }
  function drawClockEdge(fb, t, dt) {
    var pts = [];
    for (var k = 0; k < 60; k++) {
      var d = (Math.floor(k * 376 / 60) + 63) % 376, x, y;
      if (d < 126) { x = 1 + d; y = 1; } else if (d < 188) { x = 126; y = 1 + d - 126; } else if (d < 314) { x = 126 - (d - 188); y = 62; } else { x = 1; y = 62 - (d - 314); }
      pts.push([x, y]);
    }
    for (k = 0; k < t.m; k++) fb.fillRect(pts[k][0] - 1, pts[k][1] - 1, 2, 2, k === t.m - 1 ? CK.white : [0, 150, 255]);
    fb.fillRect(pts[t.s][0] - 1, pts[t.s][1] - 1, 2, 2, CK.amber);
    var txt = hm12(t), w = scaledWidth(fb, txt, 3);
    drawScaled(fb, txt, Math.floor((fb.width - w) / 2), 16, CK.white, 3);
    fb.drawTextCenter(joinText(joinText(dt.short, dt.md), ampm(t)), 40, CK.gray);
  }

  /* ---------- the world clock ---------- */
  var WORLD_LINE = [70, 70, 70];
  /* Each city now: its time, how many days from his (-1, 0, 1), its weekday and date, day or night there, minutes from his time. */
  function worldCities(clock, msUtc, offset) {
    var um = mod(Math.floor(msUtc / 60000), 1440), home = Math.floor((um + Math.floor(offset || 0)) / 1440);
    return (Array.isArray(clock.world) ? clock.world : []).slice(0, 4).map(function (c) {
      c = c && typeof c === "object" ? c : {};
      var off = typeof c.offset === "number" ? Math.floor(c.offset) : 0, local = um + off;
      var shift = Math.floor(local / 1440) - home, lm = mod(local, 1440);
      var rise = typeof c.rise === "number" ? c.rise : 360, set = typeof c.set === "number" ? c.set : 1080;
      var wd = typeof clock.wd === "number" && Math.floor(clock.wd) === clock.wd ? mod(clock.wd + shift, 7) : null;
      return { label: String(c.label || "?"), t: { h: Math.floor(lm / 60), m: lm % 60, s: 0 }, shift: shift, wd: wd,
        md: (Array.isArray(clock.days) ? clock.days[shift + 2] : "") || "", day: lm >= rise && lm < set, diff: off - Math.floor(offset || 0) };
    });
  }
  /* How far from his time: "+14H", "+5:30H", "-3H"; long: "+14 HRS FROM HOME", "SAME TIME AS HOME". */
  function worldDiff(min, long) {
    var a = Math.abs(min), h = Math.floor(a / 60), m = a % 60;
    var s = (min < 0 ? "-" : "+") + h + (m ? ":" + (m < 10 ? "0" : "") + m : "");
    if (!long) return s + "H";
    if (!min) return "SAME TIME AS HOME";
    return s + (a === 60 ? " HR" : " HRS") + " FROM HOME";
  }
  function worldDay(c, short) { return c.wd === null ? "" : short ? DAYS[c.wd].slice(0, 3) : DAYS[c.wd]; }
  function worldSky(fb, c, x, y) { wxIcon(fb, c.day ? "clear" : "clearn", "S", x, y); }
  /* Text cut to w pixels in the small font: whole words dropped from the end, then letters. */
  function worldFit(fb, t, w) {
    var words = t.split(" ");
    while (fb.textWidth(t) > w && words.length > 1) { words.pop(); t = words.join(" "); }
    while (t.length && fb.textWidth(t) > w) t = t.slice(0, -1);
    return t.replace(/\s+$/, "");
  }
  /* A name in w pixels: medium when it fits, else small; two: on two small lines (y - 1, y + 5) when one
     is not enough (the first line as many whole words as fit); else shortened. */
  function worldName(fb, name, x, y, w, c, two) {
    if (mediumWidth(name) <= w) { mediumText(fb, name, x, y, c); return; }
    if (fb.textWidth(name) <= w || !two || name.indexOf(" ") === -1) { fb.drawText(worldFit(fb, name, w), x, y + 1, c); return; }
    var words = name.split(" "), n = 1;
    while (n < words.length - 1 && fb.textWidth(words.slice(0, n + 1).join(" ")) <= w) n++;
    fb.drawText(worldFit(fb, words.slice(0, n).join(" "), w), x, y - 1, c);
    fb.drawText(worldFit(fb, words.slice(n).join(" "), w), x, y + 5, c);
  }
  function drawWorldOne(fb, c) {
    worldName(fb, c.label, 2, 2, 110, CK.warm);
    worldSky(fb, c, 116, 1);
    var txt = hm12(c.t), w = scaledWidth(fb, txt, 5), x = Math.floor((fb.width - w) / 2) - 6;
    drawScaled(fb, txt, x, 13, CK.warm, 5);
    fb.drawText(ampm(c.t), x + w + 3, 33, scale(CK.warm, 0.6));
    fb.drawTextCenter(joinText(worldDay(c, false), c.md), 45, CK.gray);
    fb.drawTextCenter(worldDiff(c.diff, true), 55, c.shift ? CK.amber : CK.gray);
  }
  function drawWorldTwo(fb, list) {
    for (var k = 0; k < 2; k++) {
      var c = list[k], y0 = k * 32, txt = hm12(c.t), tx = 113 - scaledWidth(fb, txt, 3);
      worldSky(fb, c, 1, y0 + 4);
      worldName(fb, c.label, 15, y0 + 5, tx - 4 - 15, CK.warm, true);
      fb.drawText(joinText(worldDay(c, true), worldDiff(c.diff, false)), 15, y0 + 17, c.shift ? CK.amber : CK.gray);
      drawScaled(fb, txt, tx, y0 + 8, CK.warm, 3);
      fb.drawText(ampm(c.t), 116, y0 + 18, scale(CK.warm, 0.6));
    }
    fb.fillRect(2, 31, 124, 1, WORLD_LINE);
  }
  function worldCard(fb, c, x0, y0, wide) {
    var right = x0 + (wide ? 124 : 60), txt = hm12(c.t);
    worldSky(fb, c, right - 10, y0);
    worldName(fb, c.label, x0 + 2, y0 + 1, right - 14 - x0, CK.warm);
    drawScaled(fb, txt, x0 + 2, y0 + 11, CK.warm, 2);
    fb.drawText(ampm(c.t), x0 + 5 + scaledWidth(fb, txt, 2), y0 + 16, scale(CK.warm, 0.6));
    fb.drawText(joinText(worldDay(c, true), worldDiff(c.diff, false)), wide ? x0 + 70 : x0 + 2, wide ? y0 + 16 : y0 + 24, c.shift ? CK.amber : CK.gray);
  }
  function drawWorldCards(fb, list) {
    if (list.length >= 4) {
      for (var i = 0; i < 4; i++) worldCard(fb, list[i], (i % 2) * 64, Math.floor(i / 2) * 32, false);
      fb.fillRect(63, 2, 1, 60, WORLD_LINE);
    } else {
      worldCard(fb, list[0], 0, 0, false);
      worldCard(fb, list[1], 64, 0, false);
      worldCard(fb, list[2], 0, 32, true);
      fb.fillRect(63, 2, 1, 28, WORLD_LINE);
    }
    fb.fillRect(2, 31, 124, 1, WORLD_LINE);
  }
  function drawClockWorld(fb, clock, msUtc, offset) {
    var list = worldCities(clock, msUtc, offset);
    if (list.length === 1) drawWorldOne(fb, list[0]);
    else if (list.length === 2) drawWorldTwo(fb, list);
    else drawWorldCards(fb, list);
  }

  function drawClock(fb, clock, msUtc, offset) {
    clock = clock || {};
    var st = clockStyle(clock), t = clockAt(msUtc, offset), dt = clockDate(clock);
    if (st === "sun" && !hasSun(clock)) st = "digits";
    if (st === "world" && !(Array.isArray(clock.world) && clock.world.length)) st = "digits";
    if (st === "digits") drawClockDigits(fb, t, dt);
    else if (st === "analog") drawClockAnalog(fb, t, dt);
    else if (st === "words") drawClockWords(fb, t);
    else if (st === "binary") drawClockBinary(fb, t);
    else if (st === "sun") drawClockSun(fb, t, clock);
    else if (st === "edge") drawClockEdge(fb, t, dt);
    else if (st === "world") drawClockWorld(fb, clock, msUtc, offset);
    else fb.drawTextRight(hm12(t) + " " + ampm(t), fb.width - 3, 58, [150, 150, 150]);
  }

  /* mem: the platform's memory after this frame's transitOneStep (undefined: worked out with no memory). */
  function drawTransitOne(fb, transit, elapsedMs, clock, mem) {
    if ((transit.one || {}).view === "platform") {
      drawOnePlatform(fb, transit, elapsedMs, mem === undefined ? transitOneStep(null, transit, elapsedMs, 0) : mem, clock);
    } else drawOneStrip(fb, transit, elapsedMs, transitOneState(transit, elapsedMs, null), clock);
  }

  function drawTransit(fb, transit, elapsedMs, clock, mem) {
    if (transit && transit.one && transit.rows && transit.rows.length) { drawTransitOne(fb, transit, elapsedMs, clock, mem); return; }
    var rows = transitRows(transit, elapsedMs);
    for (var i = 0; i < TRANSIT_ROWS; i++) drawTransitRow(fb, i, rows[i] || null);
    if (rows.length < TRANSIT_ROWS) drawTransitClock(fb, clock);
  }

  /* ---------- weather (board version 15, owner's feature 6) ----------
   * Drawn from reply.weather (server/src/weather.js): whole numbers, Fahrenheit and mph. Icons from
   * js/wxicons.js (sizes L 24, M 14, S 10). One layout per page; the page and the living scene's frame
   * come from the server's time (weatherPage, tick = ms / 100), so the board and the mirror agree.
   *
   *   now       icon L at 3,4; temperature 4x at 32,4; condition 32,29; HI and LO right; place right y 22;
   *             line y 39; FEELS and WIND y 44, RAIN or SNOW and UV y 53; clock bottom right y 58
   *   hours     left panel 0-41 (icon L, temperature 2x, H/L, place, clock without AM/PM); line x 42;
   *             the next six hours at x 51 + 14 i: hour, icon S, temperature, chance bar (bottom y 49), chance
   *   days      five columns at x 13 + 25 i: day (today amber), icon M, high, low, chance; band y 49:
   *             NOW, temperature, condition, place right
   *   graph     temperature 2x, icon S, place, H and L of the 24 hours; line chart x 14-126, y 17-42
   *             (the line only: nothing filled under it); chance bars y 45-51; times y 57
   *   precip    rain or snow this hour: a message 2x (SNOW NOW, RAIN IN 25 MIN, DRY THIS HOUR) at y 1, when it
   *             stops or starts y 13, place right; eight 15-minute bars at x 4 + 15 i (bottom y 45, this hour
   *             bright, the next dimmer, a line at x 63), NOW 30M 1H 90M 2H y 49; this hour's amount or chance
   *             y 57, clock right
   *   scene     the ground a line at y 56 (nothing filled under it, so the clock below is on black), sky by condition (sun or moon, drifting clouds, rain, snow, lightning,
   *             fog), temperature 3x, condition, H/L and place on a dark patch, clock bottom right
   *   uvday     UV now 2x and its level; place; sunscreen hours and the peak right; a bar per hour
   *             6 AM to 9 PM at x 8 + 7 i in the UV colors (bottom y 49), now marked, times y 57
   *   windday   wind now 2x, gusts, place, peak; a bar per hour 6 AM to 9 PM with gust marks and
   *             arrows every 3 hours; hours past dimmer; now marked; times y 57
   *   windweek  seven columns at x 9 + 18 i: day, arrow, top speed 2x, gusts, bars; Friday to Sunday
   *             named in amber (no band behind them)
   *   discgolf  WEEKEND AHEAD (the owner's name for it, 2026-12-16) and the course, cut to 70 px; three columns of 43: day, icon M, high 2x, low, wind arrow,
   *             speed and gusts, UV and its level
   */
  var WEATHER_LAYOUTS = ["now", "hours", "days", "graph", "precip", "scene", "uvday", "windday", "windweek", "discgolf"];
  /* The layouts that show the clock (the board redraws them each minute). */
  var WEATHER_CLOCK = ["now", "hours", "precip", "scene"];
  var WET_MILS = 4;   /* 0.004 inch in 15 minutes counts as rain or snow (server/src/weather.js) */
  var WX = {
    text: [230, 230, 235], dim: [120, 122, 135], faint: [40, 40, 50], amber: [255, 170, 40], rain: [0, 110, 255],
    snow: [200, 220, 255], place: [150, 140, 110], wind: [0, 110, 255], windNow: [120, 175, 255],
    grass: [40, 100, 40], snowGround: [150, 160, 180], bolt: [230, 160, 0], fogBand: [55, 58, 66]
  };
  var WX_SIZES = { L: 24, M: 14, S: 10 };
  function fd(a, b) { return Math.floor(a / b); }
  function wxScale(c, k) { return [fd(c[0] * k, 1000), fd(c[1] * k, 1000), fd(c[2] * k, 1000)]; }
  function wxNum(n) { return n === null || n === undefined ? "--" : String(n); }
  function wxText(fb, t, x, y, c) { fb.drawText(String(t), x, y, c); }
  function wxRight(fb, t, right, y, c) { fb.drawTextRight(String(t), right, y, c); }
  function wxMid(fb, t, cx, y, c) { t = String(t); fb.drawText(t, cx - fd(fb.textWidth(t), 2), y, c); }
  function wxMid2(fb, t, cx, y, c, s) { t = String(t); drawScaled(fb, t, cx - fd(scaledWidth(fb, t, s), 2), y, c, s); }
  /* A temperature: the digits s times bigger, then the degree sign (2x next to 4x digits, else 1x). */
  function wxDegScale(s) { return s >= 4 ? 2 : 1; }
  function wxTempWidth(fb, n, s) { var d = wxDegScale(s); return scaledWidth(fb, wxNum(n), s) + (n === null || n === undefined ? 0 : s + 3 * d); }
  function wxTemp(fb, n, x, y, c, s) {
    s = s || 1;
    drawScaled(fb, wxNum(n), x, y, c, s);
    if (n !== null && n !== undefined) drawScaled(fb, "°", x + scaledWidth(fb, wxNum(n), s) + s, y, c, wxDegScale(s));
  }
  function wxTempMid(fb, n, cx, y, c, s) { wxTemp(fb, n, cx - fd(wxTempWidth(fb, n, s || 1), 2), y, c, s); }
  function wxTempRight(fb, n, right, y, c, s) { wxTemp(fb, n, right - wxTempWidth(fb, n, s || 1) + 1, y, c, s); }
  function wxIcon(fb, kind, size, x, y) {
    var rows = (WX_ICONS[size] || {})[kind] || WX_ICONS[size].cloudy;
    for (var r = 0; r < rows.length; r++) for (var k = 0; k < rows[r].length; k++) {
      var c = WX_PALETTE[rows[r][k]];
      if (c) fb.setPixel(x + k, y + r, c);
    }
  }
  function wxLine(fb, x0, y0, x1, y1, c) { clockLine(fb, x0, y0, x1, y1, c, 1); }
  function hourLabel(h) { return h === 0 ? "12A" : h < 12 ? h + "A" : h === 12 ? "12P" : (h - 12) + "P"; }
  function compass(d) { return d === null || d === undefined ? "" : ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][fd(d + 22, 45) % 8]; }
  function uvColor(v) { return v === null || v === undefined || v <= 2 ? [60, 200, 60] : v <= 5 ? [240, 220, 30] : v <= 7 ? [255, 130, 0] : v <= 10 ? [240, 40, 40] : [170, 70, 255]; }
  function uvName(v) { return v === null || v === undefined ? "" : v <= 2 ? "LOW" : v <= 5 ? "MODERATE" : v <= 7 ? "HIGH" : v <= 10 ? "VERY HIGH" : "EXTREME"; }
  function wetColor(kind) { return kind === "snow" ? WX.snow : WX.rain; }
  /* An arrow centered at cx, cy pointing where the wind blows (it comes from d degrees); half its length is h. */
  function wxArrow(fb, cx, cy, h, d, c) {
    if (d === null || d === undefined) return;
    var k = fd(mod(d + 180, 360), 3);
    var tip = clockPoint(cx, cy, h, k), tail = clockPoint(cx, cy, h, k + 60);
    wxLine(fb, tail[0], tail[1], tip[0], tip[1], c);
    var hl = h > 3 ? 3 : 2;
    var a = clockPoint(tip[0], tip[1], hl, k + 50), b = clockPoint(tip[0], tip[1], hl, k + 70);
    wxLine(fb, tip[0], tip[1], a[0], a[1], c);
    wxLine(fb, tip[0], tip[1], b[0], b[1], c);
  }
  /* Today's hours (6 AM to 9 PM) by the hour of the day. */
  function wxTodayAt(w, h) { for (var i = 0; i < (w.today || []).length; i++) if (w.today[i].h === h) return w.today[i]; return null; }
  function wxNowLabel(w) { var k = w.now && w.now.k; return k === "snow" ? "SNOW" : "RAIN"; }

  function drawWxNow(fb, w, clock) {
    var n = w.now;
    wxIcon(fb, n.k, "L", 3, 4);
    wxTemp(fb, n.t, 32, 4, WX.text, 4);
    wxText(fb, n.name, 32, 29, WX.dim);
    wxRight(fb, "HI", 108, 6, WX.dim); wxTempRight(fb, n.hi, 126, 6, WX.text, 1);
    wxRight(fb, "LO", 108, 14, WX.dim); wxTempRight(fb, n.lo, 126, 14, WX.text, 1);
    if (w.place && 32 + wxTempWidth(fb, n.t, 4) + 4 <= 127 - fb.textWidth(w.place)) wxRight(fb, w.place, 126, 22, WX.place);
    fb.fillRect(2, 39, 124, 1, WX.faint);
    wxText(fb, "FEELS", 2, 44, WX.dim); wxTemp(fb, n.feels, 25, 44, WX.text, 1);
    wxText(fb, "WIND", 50, 44, WX.dim);
    wxText(fb, (compass(n.d) + " " + wxNum(n.w)).trim() + (n.g !== null && n.w !== null && n.g >= n.w + 5 ? " G" + n.g : ""), 69, 44, WX.text);
    wxText(fb, wxNowLabel(w), 2, 53, WX.dim); wxText(fb, wxNum(n.p) + (n.p === null ? "" : "%"), 25, 53, WX.text);
    wxText(fb, "UV", 50, 53, WX.dim); wxText(fb, wxNum(n.uv), 61, 53, uvColor(n.uv)); wxText(fb, uvName(n.uv), 61 + fb.textWidth(wxNum(n.uv)) + 4, 53, WX.dim);
    if (clock) wxRight(fb, clock, 126, 58, WX.dim);
  }

  function drawWxHours(fb, w, clock) {
    var n = w.now;
    wxIcon(fb, n.k, "L", 9, 2);
    wxTempMid(fb, n.t, 21, 28, WX.text, 2);
    wxMid(fb, "H" + wxNum(n.hi) + " L" + wxNum(n.lo), 21, 41, WX.dim);
    if (w.place) wxMid(fb, fb.fit(w.place, 40), 21, 48, WX.place);
    if (clock) wxMid(fb, clock.split(" ")[0], 21, 56, WX.dim);
    fb.fillRect(42, 2, 1, 60, WX.faint);
    for (var i = 0; i < 6; i++) {
      var hr = (w.hours || [])[i + 1];
      if (!hr) break;
      var cx = 51 + i * 14;
      wxMid(fb, hourLabel(hr.h), cx, 2, WX.dim);
      wxIcon(fb, hr.k, "S", cx - 5, 9);
      wxTempMid(fb, hr.t, cx, 21, WX.text, 1);
      var p = hr.p || 0, bh = fd(p * 20, 100);
      if (bh) fb.fillRect(cx - 3, 50 - bh, 6, bh, wxScale(wetColor(hr.k), 750));
      fb.fillRect(cx - 3, 50, 6, 1, WX.faint);
      if (p >= 20) wxMid(fb, String(p), cx, 54, WX.dim);
    }
  }

  function drawWxDays(fb, w) {
    for (var i = 0; i < 5; i++) {
      var d = (w.days || [])[i];
      if (!d) break;
      var cx = 13 + i * 25;
      wxMid(fb, d.wd, cx, 2, i === 0 ? WX.amber : WX.dim);
      wxIcon(fb, i === 0 && w.now ? w.now.k : d.k, "M", cx - 7, 9);
      wxTempMid(fb, d.hi, cx, 26, WX.text, 1);
      wxTempMid(fb, d.lo, cx, 33, WX.dim, 1);
      if ((d.p || 0) >= 20) wxMid(fb, d.p + "%", cx, 40, wxScale(WX.rain, 900));
    }
    fb.fillRect(0, 49, 128, 1, WX.faint);
    wxText(fb, "NOW", 2, 54, WX.dim);
    var x = 16 + wxTempWidth(fb, w.now.t, 1) + 4;
    wxTemp(fb, w.now.t, 16, 54, WX.text, 1);
    var placeW = w.place ? fb.textWidth(w.place) : 0;
    var room = (w.place ? 126 - placeW - 4 : 126) - x + 1;
    wxText(fb, fb.fit(w.now.name, room), x, 54, WX.dim);
    if (w.place) wxRight(fb, w.place, 126, 54, WX.place);
  }

  function drawWxGraph(fb, w) {
    var hours = (w.hours || []).slice(0, 24), n = hours.length;
    wxTemp(fb, w.now.t, 2, 1, WX.text, 2);
    var ix = 2 + wxTempWidth(fb, w.now.t, 2) + 3;
    wxIcon(fb, w.now.k, "S", ix, 1);
    var temps = hours.map(function (h) { return h.t; }).filter(function (t) { return t !== null; });
    if (n < 2 || !temps.length) return;
    var max = Math.max.apply(null, temps), min = Math.min.apply(null, temps);
    var hl = "H" + max + " L" + min;
    wxRight(fb, hl, 126, 3, WX.dim);
    if (w.place) {
      var px = ix + 13, room = 126 - fb.textWidth(hl) - 4 - px + 1;
      if (room >= 12) wxText(fb, fb.fit(w.place, room), px, 3, WX.place);
    }
    var x0 = 14, span = 112, top = 17, bot = 42;
    var xs = [], ys = [];
    for (var i = 0; i < n; i++) {
      xs.push(x0 + fd(i * span, n - 1));
      var t = hours[i].t === null ? min : hours[i].t;
      ys.push(max === min ? fd(top + bot, 2) : bot - fd((t - min) * (bot - top), max - min));
    }
    for (i = 0; i < n - 1; i++) wxLine(fb, xs[i], ys[i], xs[i + 1], ys[i + 1], WX.amber);
    wxText(fb, String(max), 1, top - 2, WX.dim);
    wxText(fb, String(min), 1, bot - 4, WX.dim);
    for (i = 0; i < n; i++) {
      var bh = fd((hours[i].p || 0) * 7, 100);
      if (bh) fb.fillRect(xs[i] - 1, 52 - bh, 3, bh, wxScale(wetColor(hours[i].k), 700));
    }
    fb.fillRect(x0, 52, span + 1, 1, WX.faint);
    wxText(fb, "NOW", x0, 57, WX.dim);
    var lastRight = x0 + fb.textWidth("NOW");
    for (i = 1; i < n; i++) {
      var h = hours[i].h;
      if (h % 6) continue;
      var lab = hourLabel(h), lx = xs[i] - fd(fb.textWidth(lab), 2);
      if (lx <= lastRight + 2 || lx + fb.textWidth(lab) > 127) continue;
      wxText(fb, lab, lx, 57, WX.dim);
      lastRight = lx + fb.textWidth(lab);
    }
    fb.setPixel(xs[0], ys[0], WX.text);
  }

  /* "17:15" -> 1035 minutes; "5:15" for the board. */
  function wxMinutes(hhmm) { var p = String(hhmm).split(":"); return Number(p[0]) * 60 + Number(p[1]); }
  function wxTime12(m) { m = mod(m, 1440); var h = fd(m, 60), mm = m % 60; return (h % 12 || 12) + ":" + (mm < 10 ? "0" : "") + mm; }
  function wxInches(mils) { var h = fd(mils + 5, 10); return fd(h, 100) + "." + (h % 100 < 10 ? "0" : "") + (h % 100); }

  function drawWxPrecip(fb, w, clock) {
    var q = (w.soon || []).slice(0, 8), n = q.length, i;
    var nowMin = (w.hourNow || 0) * 60 + (w.minuteNow || 0);
    var first = -1;
    for (i = 0; i < n; i++) if (q[i].p >= WET_MILS) { first = i; break; }
    var kind = first >= 0 && q[first].k === "snow" ? "SNOW" : "RAIN", msg, sub;
    if (!n) { msg = "THIS HOUR"; sub = "NO 15-MINUTE FORECAST YET"; }
    else if (first === 0) {
      msg = kind + " NOW";
      var stop = -1;
      for (i = 1; i < n; i++) if (q[i].p < WET_MILS) { stop = i; break; }
      sub = stop < 0 ? "FOR 2 HOURS OR MORE" : "UNTIL ABOUT " + wxTime12(wxMinutes(q[stop - 1].end));
    } else if (first > 0 && first < 4) {
      var mins = mod(wxMinutes(q[first].end) - 15 - nowMin, 1440);
      msg = mins > 0 ? kind + " IN " + mins + " MIN" : kind + " NOW";
      sub = "FROM ABOUT " + wxTime12(wxMinutes(q[first].end) - 15);
    } else {
      msg = "DRY THIS HOUR";
      sub = first > 0 ? kind + " FROM ABOUT " + wxTime12(wxMinutes(q[first].end) - 15) : "NONE IN THE NEXT 2 HOURS";
    }
    wxMid2(fb, msg, 64, 1, first >= 0 && first < 4 ? WX.text : WX.dim, 2);
    wxText(fb, sub, 2, 13, WX.dim);
    if (w.place && 2 + fb.textWidth(sub) + 4 <= 127 - fb.textWidth(w.place)) wxRight(fb, w.place, 126, 13, WX.place);
    for (i = 0; i < 8; i++) {
      var x = 4 + i * 15;
      fb.fillRect(x, 45, 13, 1, WX.faint);
      if (i >= n) continue;
      var h = q[i].p ? Math.min(24, 2 + fd(q[i].p, 2)) : 0;
      if (h) fb.fillRect(x, 45 - h, 13, h, wxScale(wetColor(q[i].k), i < 4 ? 1000 : 550));
    }
    fb.fillRect(63, 20, 1, 26, WX.faint);
    wxText(fb, "NOW", 4, 49, WX.dim); wxMid(fb, "30M", 33, 49, WX.dim); wxMid(fb, "1H", 63, 49, WX.dim); wxMid(fb, "90M", 93, 49, WX.dim); wxRight(fb, "2H", 122, 49, WX.dim);
    var sum = 0;
    for (i = 0; i < Math.min(4, n); i++) sum += q[i].p;
    var hr = (w.hours || [])[0];
    wxText(fb, sum >= WET_MILS ? (sum < 5 ? "UNDER 0.01" : wxInches(sum)) + " IN THIS HOUR" : "CHANCE THIS HOUR " + (hr && hr.p !== null && hr.p !== undefined ? hr.p + "%" : "--"), 2, 57, sum >= WET_MILS ? WX.text : WX.dim);
    if (clock) wxRight(fb, clock, 126, 57, WX.dim);
  }

  /* The living scene, frame t (one per 100 ms of the server's time). */
  function drawWxScene(fb, w, clock, t) {
    var k = w.now.k, snowy = k === "snow", i;
    fb.fillRect(0, 56, 128, 1, snowy ? WX.snowGround : WX.grass);
    if (k === "clear" || k === "partly") wxIcon(fb, "clear", "L", 92, 3);
    if (k === "clearn" || k === "partlyn") wxIcon(fb, "clearn", "L", 92, 3);
    if (k !== "clear" && k !== "clearn" && k !== "fog") {
      var shape = k === "storm" ? "storm" : "cloudy";
      var clouds = [[0, 4, 12], [60, 0, 7], [105, 8, 10]];
      for (i = 0; i < 3; i++) {
        if ((k === "partly" || k === "partlyn") && i === 1) continue;
        var cx = mod(clouds[i][0] + fd(t * clouds[i][2], 100), 170) - 30;
        drawWxCloud(fb, cx, clouds[i][1], shape === "storm" ? WX_PALETTE.d : (i === 1 ? WX_PALETTE.g : WX_PALETTE.w));
      }
    }
    if (k === "rain" || k === "storm") {
      for (i = 0; i < 34; i++) {
        var x = (i * 29) % 128, y = mod(i * 17 + t * (2 + i % 3), 40) + 16;
        wxLine(fb, x, y, x - 1, y + 2, wxScale(WX.rain, 850));
        if (y > 50) fb.setPixel(x - 2, 55, wxScale(WX.rain, 600));
      }
      if (k === "storm" && t % 60 < 3) {
        wxLine(fb, 70, 14, 64, 30, WX.bolt); wxLine(fb, 64, 30, 72, 30, WX.bolt); wxLine(fb, 72, 30, 66, 48, WX.bolt);
      }
    }
    if (snowy) {
      for (i = 0; i < 40; i++) {
        var fy = mod((i * 53) % 56 + fd(t * (4 + (i % 5) * 2), 10), 56), fx = (i * 37) % 128 + fd(SIN120[mod(t * 2 + i * 7, 120)] * 2, 1000);
        fb.setPixel(fx, fy, WX.snow);
      }
    }
    if (k === "fog") {
      for (i = 0; i < 6; i++) fb.fillRect(mod(fd(t * (3 + i), 10) + i * 30, 160) - 30, 12 + i * 7, 60, 2, WX.fogBand);
    }
    var pw = Math.max(wxTempWidth(fb, w.now.t, 3), fb.textWidth(w.now.name), w.place ? fb.textWidth(w.place) : 0);
    fb.fillRect(0, 0, pw + 6, w.place ? 42 : 35, [0, 0, 0]);
    wxTemp(fb, w.now.t, 3, 3, WX.text, 3);
    wxText(fb, w.now.name, 3, 21, WX.text);
    wxText(fb, "H" + wxNum(w.now.hi) + " L" + wxNum(w.now.lo), 3, 28, WX.dim);
    if (w.place) wxText(fb, w.place, 3, 35, WX.place);
    if (clock) wxRight(fb, clock, 126, 58, WX.dim);
  }
  /* A cloud for the scene: the big cloudy icon's front cloud shape, in one color. */
  function drawWxCloud(fb, x, y, c) {
    var rows = WX_ICONS.L.cloudy;
    for (var r = 0; r < rows.length; r++) for (var k = 0; k < rows[r].length; k++) if (rows[r][k] === "w") fb.setPixel(x + k, y + r, c);
  }

  function drawWxUvDay(fb, w) {
    var uv = w.now.uv, today = w.today || [];
    drawScaled(fb, "UV " + wxNum(uv), 2, 2, uvColor(uv), 2);
    wxText(fb, uvName(uv), 2, 15, uvColor(uv));
    if (w.place) wxText(fb, w.place, 2, 22, WX.place);
    var first = -1, last = -1, peak = null, peakH = null;
    for (var i = 0; i < today.length; i++) {
      var v = today[i].uv;
      if (v !== null && v >= 3) { if (first < 0) first = today[i].h; last = today[i].h; }
      if (v !== null && (peak === null || v > peak)) { peak = v; peakH = today[i].h; }
    }
    wxRight(fb, "SUNSCREEN", 126, 2, WX.dim);
    wxRight(fb, first < 0 ? "NOT NEEDED" : hourLabel(first) + "-" + hourLabel((last + 1) % 24), 126, 9, first < 0 ? WX.dim : WX.text);
    if (peak !== null) wxRight(fb, "PEAK " + peak + " " + hourLabel(peakH), 126, 16, WX.dim);
    for (i = 0; i < 16; i++) {
      var hr = wxTodayAt(w, 6 + i), x = 8 + i * 7;
      var u = hr && hr.uv !== null ? Math.min(hr.uv, 12) : 0, h = fd(u * 22, 11);
      if (h) fb.fillRect(x, 50 - h, 6, h, wxScale(uvColor(u), 6 + i === w.hourNow ? 1000 : 600));
      fb.fillRect(x, 50, 6, 1, WX.faint);
    }
    if (w.hourNow >= 6 && w.hourNow <= 21) fb.fillRect(8 + (w.hourNow - 6) * 7 + 2, 52, 2, 2, WX.text);
    wxText(fb, "6A", 8, 57, WX.dim); wxMid(fb, "12P", 8 + 6 * 7 + 3, 57, WX.dim); wxMid(fb, "6P", 8 + 12 * 7 + 3, 57, WX.dim);
  }

  function drawWxWindDay(fb, w) {
    var n = w.now, i;
    drawScaled(fb, (compass(n.d) + " " + wxNum(n.w)).trim(), 2, 1, WX.text, 2);
    wxText(fb, "GUSTS " + wxNum(n.g), 2, 13, WX.dim);
    if (w.place) wxRight(fb, w.place, 126, 1, WX.place);
    var max = 10, peak = null;
    for (i = 0; i < 16; i++) {
      var hr = wxTodayAt(w, 6 + i);
      if (!hr) continue;
      max = Math.max(max, hr.g || 0, hr.w || 0);
      if (hr.w !== null && (!peak || hr.w > peak.w)) peak = hr;
    }
    if (peak) wxRight(fb, "PEAK " + peak.w + (peak.g !== null ? " G" + peak.g : "") + " " + hourLabel(peak.h), 126, 13, WX.dim);
    for (i = 0; i < 16; i++) {
      var h2 = wxTodayAt(w, 6 + i), x = 8 + i * 7;
      fb.fillRect(x, 50, 5, 1, WX.faint);
      if (!h2) continue;
      var past = 6 + i < w.hourNow, cur = 6 + i === w.hourNow;
      var bh = fd((h2.w || 0) * 26, max);
      if (bh) fb.fillRect(x, 50 - bh, 5, bh, cur ? WX.windNow : wxScale(WX.wind, past ? 550 : 850));
      if (h2.g !== null) fb.fillRect(x, 50 - fd(h2.g * 26, max), 5, 1, past ? WX.dim : WX.text);
      if (i % 3 === 1) wxArrow(fb, x + 2, 20, 2, h2.d, WX.dim);
    }
    if (w.hourNow >= 6 && w.hourNow <= 21) fb.fillRect(8 + (w.hourNow - 6) * 7 + 1, 52, 3, 2, WX.text);
    wxText(fb, "6A", 8, 57, WX.dim); wxMid(fb, "12P", 8 + 6 * 7 + 2, 57, WX.dim); wxMid(fb, "6P", 8 + 12 * 7 + 2, 57, WX.dim);
  }

  function drawWxWindWeek(fb, w) {
    var days = (w.days || []).slice(0, 7), max = 10, i;
    for (i = 0; i < days.length; i++) max = Math.max(max, days[i].g || 0, days[i].w || 0);
    for (i = 0; i < days.length; i++) {
      var d = days[i], cx = 9 + i * 18, wk = d.wd === "FRI" || d.wd === "SAT" || d.wd === "SUN";
      wxMid(fb, d.wd, cx, 10, wk ? WX.amber : WX.dim);
      wxArrow(fb, cx, 22, 4, d.d, WX.text);
      wxMid2(fb, wxNum(d.w), cx, 30, WX.text, 2);
      wxMid(fb, "G" + wxNum(d.g), cx, 43, WX.dim);
      var gh = fd((d.g || 0) * 10, max), hw = fd((d.w || 0) * 10, max);
      if (gh) fb.fillRect(cx - 3, 61 - gh, 6, gh, wxScale(WX.wind, 500));
      if (hw) fb.fillRect(cx - 3, 61 - hw, 6, hw, WX.wind);
    }
    wxText(fb, "WIND THIS WEEK", 2, 1, WX.dim);
    if (w.place) wxRight(fb, w.place, 126, 1, WX.place);
  }

  function drawWxDiscGolf(fb, w) {
    wxText(fb, "WEEKEND AHEAD", 2, 1, WX.amber);
    fb.fillRect(0, 8, 128, 1, WX.faint);
    var g = w.golf;
    if (!g || !g.days || !g.days.length) {
      wxMid(fb, "SET THE COURSE", 64, 26, WX.dim);
      wxMid(fb, "ON THE PHONE", 64, 34, WX.dim);
      return;
    }
    wxRight(fb, fb.fit(g.place, 70), 126, 1, WX.place);
    for (var i = 0; i < g.days.length && i < 3; i++) {
      var d = g.days[i], x0 = i * 43, cx = x0 + 21;
      if (i) fb.fillRect(x0 - 1, 11, 1, 51, WX.faint);
      wxMid(fb, d.wd, cx, 11, WX.text);
      wxIcon(fb, d.k, "M", x0 + 2, 17);
      wxTemp(fb, d.hi, x0 + 19, 19, WX.text, 2);
      wxText(fb, "LOW", x0 + 3, 34, WX.dim); wxTemp(fb, d.lo, x0 + 20, 34, WX.dim, 1);
      wxArrow(fb, x0 + 6, 43, 3, d.d, WX.text);
      wxText(fb, wxNum(d.w), x0 + 12, 41, WX.text);
      wxText(fb, "G" + wxNum(d.g), x0 + 23, 41, WX.dim);
      wxText(fb, "UV", x0 + 3, 49, WX.dim); wxText(fb, wxNum(d.uv), x0 + 14, 49, uvColor(d.uv));
      wxText(fb, uvName(d.uv), x0 + 3, 56, wxScale(uvColor(d.uv), 800));
    }
  }

  /* The weather page on screen at the server's time (one layout per page, a fixed schedule). */
  function weatherPage(weather, serverMs, pageMs) {
    var list = ((weather && weather.layouts) || []).filter(function (l) { return WEATHER_LAYOUTS.indexOf(l) !== -1; });
    if (!list.length) return null;
    return list[mod(fd(serverMs, pageMs || 8000), list.length)];
  }

  /* Draws one weather layout. clock: "3:42 PM" or ""; t: the scene's frame (server ms / 100). */
  function drawWeather(fb, weather, layout, clock, t) {
    if (!weather || !weather.ready || !weather.now) {
      wxIcon(fb, "cloudy", "L", 52, 8);
      wxMid(fb, "WEATHER", 64, 38, WX.text);
      wxMid(fb, !weather || weather.noPlace ? "SET THE PLACE ON THE PHONE" : "WAITING FOR THE FORECAST", 64, 48, WX.dim);
      return;
    }
    if (layout === "hours") drawWxHours(fb, weather, clock);
    else if (layout === "days") drawWxDays(fb, weather);
    else if (layout === "graph") drawWxGraph(fb, weather);
    else if (layout === "scene") drawWxScene(fb, weather, clock, t || 0);
    else if (layout === "precip") drawWxPrecip(fb, weather, clock);
    else if (layout === "uvday") drawWxUvDay(fb, weather);
    else if (layout === "windday") drawWxWindDay(fb, weather);
    else if (layout === "windweek") drawWxWindWeek(fb, weather);
    else if (layout === "discgolf") drawWxDiscGolf(fb, weather);
    else drawWxNow(fb, weather, clock);
  }

  return {
    drawTransit: drawTransit,
    transitOneState: transitOneState,
    transitOneStep: transitOneStep,
    drawClock: drawClock,
    drawWeather: drawWeather,
    weatherPage: weatherPage,
    WEATHER_LAYOUTS: WEATHER_LAYOUTS,
    WEATHER_CLOCK: WEATHER_CLOCK,
    clockState: clockState,
    clockAt: clockAt,
    CLOCK_STYLES: CLOCK_STYLES,
    drawTransitRow: drawTransitRow,
    drawTransitClock: drawTransitClock,
    transitRows: transitRows,
    transitLabel: transitLabel,
    drawSpotify: drawSpotify,
    spotifyPosition: spotifyPosition,
    spotifyScroll: spotifyScroll,
    spotifyScrolls: spotifyScrolls,
    spotifyLayout: spotifyLayout,
    drawSpotifyLine: drawSpotifyLine,
    drawSpotifyProgress: drawSpotifyProgress,
    spotifyTwoLines: spotifyTwoLines,
    buildPages: buildPages,
    drawPage: drawPage,
    drawLeaderboard: drawLeaderboard,
    drawIdle: drawIdle,
    drawLoading: drawLoading,
    drawUpdate: drawUpdate,
    drawColorTest: drawColorTest,
    drawUpdateCountdown: drawUpdateCountdown,
    updateCountdownWidth: updateCountdownWidth,
    wrapLines: wrapLines,
    UPDATE_MS: UPDATE_MS,
    eventCode: eventCode,
    shortEventName: shortEventName,
    rowsPerPage: rowsPerPage
  };
})();
