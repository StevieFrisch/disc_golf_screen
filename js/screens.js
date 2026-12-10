/*
 * Screen layouts for the 128x64 board (two 64x64 panels side by side).
 * Two layouts: "events" (default, see drawEventPage for its pixel map) and "list", one
 * mixed list of every favorite. Pixel map of the "list" layout:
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
    header: [28, 28, 28],
    stripe: [14, 14, 14],
    dotOff: [45, 45, 45],
    under: [70, 230, 90],
    even: [235, 235, 235],
    over: [255, 60, 60],
    finished: [235, 235, 235],
    amber: [255, 176, 0],
    gray: [110, 110, 110],
    disc: [255, 70, 170]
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
    if (layout !== "list") return buildEventPages(snapshot);
    perPage = perPage || rowsPerPage(64);
    if (!snapshot) return [];
    var events = {};
    snapshot.events.forEach(function (ev) { if (ev.status === "live") events[ev.id] = ev; });
    var players = snapshot.players.filter(function (p) { return events[p.eventId]; });
    if (!players.length) return [];

    players.sort(function (a, b) {
      var pa = a.place == null ? 9999 : a.place, pb = b.place == null ? 9999 : b.place;
      return (pa - pb) || (a.toPar - b.toPar) || boardName(a).localeCompare(boardName(b));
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

  function sameAs(a, b) {
    return a && b && ((a.id != null && a.id === b.id) || (a.id == null && a.name === b.name));
  }

  function buildEventPages(snapshot) {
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
      var parts = Math.max(1, Math.ceil(rows.length / EVENT_ROWS));
      for (var i = 0; i < parts; i++) {
        pages.push({
          kind: "event", key: "event:" + k + ":" + i, event: g.event, events: [g.event], division: g.division,
          leader: leader, leaderIsFavorite: leaderIsFavorite,
          rows: rows.slice(i * EVENT_ROWS, (i + 1) * EVENT_ROWS), part: i, parts: parts
        });
      }
    });
    return pages;
  }

  function drawPageDots(fb, index, count) {
    if (count < 2) return;
    var total = count * 5 - 2;
    var x = Math.floor((fb.width - total) / 2);
    for (var i = 0; i < count; i++) {
      fb.fillRect(x + i * 5, fb.height - 1, 3, 1, i === index ? COLOR.text : COLOR.dotOff);
    }
  }

  function drawHeader(fb, events) {
    var W = fb.width;
    if (events.length === 1) {
      var ev = events[0];
      fb.fillRect(0, 0, W, HEADER_H, scale(ev.color, 0.3));
      var round = formatRound(ev) + (!ev.roundLabel && ev.round && ev.totalRounds ? "/" + ev.totalRounds : "");
      fb.drawTextRight(round, W - 3, 2, COLOR.text);
      fb.drawText(fitWords(fb, ev.shortName || shortEventName(ev.name), W - 3 - fb.textWidth(round) - 6 - 2), 2, 2, COLOR.text);
      return;
    }
    /* Legend: "CRO R2  LSC R1  GPI R3", each in its event color. */
    fb.fillRect(0, 0, W, HEADER_H, COLOR.header);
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
   *   y 0-8    header band in the event color: short name + division (left), round (right)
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
    fb.fillRect(0, 0, W, HEADER_H, scale(ev.color, 0.3));
    var round = formatRound(ev) + (!ev.roundLabel && ev.round && ev.totalRounds ? "/" + ev.totalRounds : "");
    fb.drawTextRight(round, W - 3, 2, COLOR.text);
    var div = page.division ? " " + page.division : "";
    var room = W - 3 - fb.textWidth(round) - 6 - 2 - fb.textWidth(div);
    fb.drawText(fitWords(fb, ev.shortName || shortEventName(ev.name), room) + div, 2, 2, COLOR.text);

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

  /* Draws one page of either layout. */
  function drawPage(fb, page, pageIndex, pageCount) {
    if (page.kind === "event") drawEventPage(fb, page, pageIndex, pageCount);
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
      if (i % 2 === 1) fb.fillRect(0, y, W, ROW_H, COLOR.stripe);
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

  function drawLoading(fb) {
    fb.drawTextCenter("LOADING SCORES", Math.floor(fb.height / 2) - 3, COLOR.dim);
  }

  return {
    buildPages: buildPages,
    drawPage: drawPage,
    drawLeaderboard: drawLeaderboard,
    drawIdle: drawIdle,
    drawLoading: drawLoading,
    eventCode: eventCode,
    shortEventName: shortEventName,
    rowsPerPage: rowsPerPage
  };
})();
