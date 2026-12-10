/*
 * Screen layouts for a 128x64 board. Pixel map of the leaderboard:
 *
 *   y 0-8    header: one event on the page -> event name (left) and round (right);
 *            several events -> a legend of event codes with their rounds
 *   y 9-62   six rows, 9 px each, text 5 px tall starting 2 px into the row
 *   y 63     page dots
 *
 *   columns  event code: x=1 | place: right edge x=27 | name: x=31 |
 *            to par: right edge x=107 | holes: right edge x=126
 */
var Screens = (function () {
  var W = 128;
  var HEADER_H = 9;
  var ROW_H = 9;
  var ROWS_PER_PAGE = 6;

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
    if (p.status === "finished") return "F";
    if (p.status === "notStarted" || !p.thru) return "-";
    return String(p.thru);
  }

  function formatPlace(p) {
    if (p.place == null) return "-";
    return (p.tied ? "T" : "") + p.place;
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

  function formatRound(ev) {
    return ev.round ? "R" + ev.round : "";
  }

  /*
   * All followed players at live events in one list, best place first.
   * Places come from different fields, so this is "who is doing best in their event",
   * not a combined leaderboard. Empty list means idle.
   * A live event stays on the board between rounds (final round results) until the
   * feed marks it complete.
   */
  function buildPages(snapshot) {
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
    var count = Math.ceil(players.length / ROWS_PER_PAGE);
    for (var i = 0; i < count; i++) {
      var rows = players.slice(i * ROWS_PER_PAGE, (i + 1) * ROWS_PER_PAGE).map(function (p) {
        return { player: p, event: events[p.eventId] };
      });
      var pageEvents = [];
      rows.forEach(function (r) { if (pageEvents.indexOf(r.event) === -1) pageEvents.push(r.event); });
      pages.push({ key: "page:" + i, rows: rows, events: pageEvents });
    }
    return pages;
  }

  function drawPageDots(fb, index, count) {
    if (count < 2) return;
    var total = count * 5 - 2;
    var x = Math.floor((W - total) / 2);
    for (var i = 0; i < count; i++) {
      fb.fillRect(x + i * 5, 63, 3, 1, i === index ? COLOR.text : COLOR.dotOff);
    }
  }

  function drawHeader(fb, events) {
    if (events.length === 1) {
      var ev = events[0];
      fb.fillRect(0, 0, W, HEADER_H, scale(ev.color, 0.3));
      var round = formatRound(ev) + (ev.round && ev.totalRounds ? "/" + ev.totalRounds : "");
      fb.drawTextRight(round, W - 3, 2, COLOR.text);
      fb.drawText(fb.fit(ev.shortName || ev.name, W - 3 - fb.textWidth(round) - 6 - 2), 2, 2, COLOR.text);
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

  function drawLeaderboard(fb, page, pageIndex, pageCount) {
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
  function drawIdle(fb, snapshot, frame) {
    var bx = Math.floor((W - 13) / 2), by = 3;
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

    fb.drawTextCenter("NO LIVE ROUNDS", 22, COLOR.text);

    var upcoming = (snapshot ? snapshot.events : [])
      .filter(function (e) { return e.status === "upcoming"; })
      .sort(function (a, b) { return String(a.startDate).localeCompare(String(b.startDate)); });

    if (upcoming.length) {
      var next = upcoming[0];
      fb.drawTextCenter("NEXT UP", 34, COLOR.dim);
      fb.drawTextCenter(fb.fit(next.shortName || next.name, W - 4), 43, COLOR.amber);
      if (next.startDate) fb.drawTextCenter(formatDate(next.startDate), 52, COLOR.dim);
    } else {
      fb.drawTextCenter("CHECK BACK SOON", 40, COLOR.dim);
    }
  }

  function drawLoading(fb) {
    fb.drawTextCenter("LOADING SCORES", 29, COLOR.dim);
  }

  return {
    buildPages: buildPages,
    drawLeaderboard: drawLeaderboard,
    drawIdle: drawIdle,
    drawLoading: drawLoading,
    eventCode: eventCode,
    ROWS_PER_PAGE: ROWS_PER_PAGE
  };
})();
