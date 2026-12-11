/*
 * Final designs page: every board shown here is drawn by the real js/screens.js, the same
 * code the simulator runs and the board will port, from fixed invented snapshots, so each
 * case (favorite leading, field leader, more favorites than fit, between rounds, idle)
 * is always on screen. Nothing here fetches anything.
 */
(function () {
  var W = 128, H = 64;

  var CEDAR = { id: "cedar", code: "CRO", name: "Cedar Ridge Open", shortName: "CEDAR RIDGE OPEN", status: "live", round: 2, totalRounds: 3, color: [60, 200, 90] };
  var LAKE = { id: "lake", code: "LSC", name: "Lakeshore Classic", shortName: "LAKESHORE CLASSIC", status: "live", round: 1, totalRounds: 4, color: [70, 130, 255] };
  var GRANITE = { id: "granite", code: "GPI", name: "Granite Peak Invitational", shortName: "GRANITE PEAK INV", status: "live", round: 3, totalRounds: 3, color: [255, 140, 30] };
  var UPCOMING = [
    { id: "winter", name: "Winter Chill Cup", shortName: "WINTER CHILL CUP", status: "upcoming", startDate: "2027-01-09", color: [120, 200, 255] },
    { id: "thaw", name: "Thaw Out Throwdown", shortName: "THAW OUT THROWDOWN", status: "upcoming", startDate: "2027-02-20", color: [200, 120, 255] }
  ];

  var PARS = [3, 4, 3, 3, 5, 3, 4, 3, 3, 4, 3, 3, 5, 3, 4, 3, 3, 4];
  /* Last-hole result per player (strokes minus par), so the cases show a birdie, bogey and so on. */
  var LAST = { p3: -1, p1: -1, p4: 0, p8: 1, p2: 2, p6: 0, p5: 0, p7: 1, p13: -2, p10: -1, p12: 0 };

  /* Invented hole-by-hole strokes that add up to the round score, ending with LAST[id]. */
  function holesFor(id, roundToPar, thru) {
    var diffs = [];
    for (var i = 0; i < thru; i++) diffs.push(0);
    if (thru) diffs[thru - 1] = LAST[id] || 0;
    var rest = roundToPar - (LAST[id] || 0), sign = rest < 0 ? -1 : 1;
    for (var k = 0; k < Math.abs(rest) && k * 2 < thru - 1; k++) diffs[k * 2] += sign;
    return PARS.map(function (par, h) { return h < thru ? par + diffs[h] : null; });
  }

  function pl(id, name, ev, div, place, tied, toPar, roundToPar, thru, status) {
    return { id: id, name: name, eventId: ev, division: div, place: place, tied: tied, toPar: toPar,
      roundToPar: roundToPar, thru: thru, status: status || "playing",
      holes: holesFor(id, roundToPar, thru), pars: PARS.slice(), lastHole: thru || null };
  }

  /* Cedar Ridge MPO: a leader nobody follows, and five favorites (one more than fits). */
  var cedarMpo = [
    pl("p4", "Ike Barlow", "cedar", "MPO", 5, true, -8, -5, 9),
    pl("p1", "Rowan Hale", "cedar", "MPO", 10, true, -7, -1, 11),
    pl("p8", "Theo Raskin", "cedar", "MPO", 15, true, -5, -3, 9),
    pl("p2", "Jasper Quill", "cedar", "MPO", 30, true, -2, -1, 10),
    pl("p6", "Cal Dorsey", "cedar", "MPO", 39, true, 0, 2, 6)
  ];
  /* Cedar Ridge FPO: a favorite is leading. */
  var cedarFpo = [
    pl("p3", "Tess Morrow", "cedar", "FPO", 1, false, -10, -3, 5),
    pl("p5", "Nora Vance", "cedar", "FPO", 7, true, -5, 0, 2),
    pl("p7", "Mira Lund", "cedar", "FPO", 18, true, 0, 1, 10)
  ];
  /* Granite Peak: round over, everyone finished (F), still shown until the next round. */
  var graniteFpo = [pl("p13", "Lena Strand", "granite", "FPO", 2, false, -11, -4, 18, "finished")];

  var CEDAR_L = Object.assign({}, CEDAR, { leaders: {
    MPO: { name: "Lark Pryor", place: 1, tied: false, toPar: -11, roundToPar: -2, thru: 12, status: "playing" },
    FPO: { id: "p3", name: "Tess Morrow", place: 1, tied: false, toPar: -10, roundToPar: -3, thru: 5, status: "playing" }
  } });
  var GRANITE_L = Object.assign({}, GRANITE, { leaders: {
    FPO: { name: "Dana Upton", place: 1, tied: false, toPar: -13, roundToPar: -6, thru: 18, status: "finished" }
  } });
  var LAKE_L = Object.assign({}, LAKE, { leaders: {
    MPO: { id: "p10", name: "Felix Ortega", place: 1, tied: true, toPar: -4, roundToPar: -4, thru: 8, status: "playing" }
  } });

  var FULL = {
    events: [CEDAR_L, LAKE_L, GRANITE_L].concat(UPCOMING),
    players: cedarFpo.concat(cedarMpo, graniteFpo, [
      pl("p10", "Felix Ortega", "lake", "MPO", 1, true, -4, -4, 8),
      pl("p12", "Sam Kettering", "lake", "MPO", 22, true, 1, 1, 7)
    ])
  };
  var IDLE = { events: UPCOMING, players: [] };

  /* Highlights: a small group of active players. */
  var SMALL = {
    events: FULL.events,
    players: FULL.players.filter(function (p) { return ["p3", "p1", "p8", "p2", "p13", "p10"].indexOf(p.id) !== -1; })
  };
  function highlightOf(id) {
    var pages = Screens.buildPages(SMALL, 6, "highlights");
    for (var i = 0; i < pages.length; i++) if (pages[i].featured.id === id) return { pages: pages, i: i };
    return { pages: pages, i: 0 };
  }

  function only(snapshot, eventId, division) {
    return {
      events: snapshot.events,
      players: snapshot.players.filter(function (p) { return p.eventId === eventId && p.division === division; })
    };
  }

  /* What each board shows: "cycle" pages through, the others hold one page. */
  var views = {
    cycle: function (t) { var pages = Screens.buildPages(FULL, 6, "events"); var i = Math.floor(t / 4) % pages.length; return { pages: pages, i: i }; },
    favLeads: function () { return { pages: Screens.buildPages(only(FULL, "cedar", "FPO"), 6, "events"), i: 0 }; },
    fieldLeads: function () { return { pages: Screens.buildPages(only(FULL, "cedar", "MPO"), 6, "events"), i: 0 }; },
    overflow: function () { return { pages: Screens.buildPages(only(FULL, "cedar", "MPO"), 6, "events"), i: 1 }; },
    finished: function () { return { pages: Screens.buildPages(only(FULL, "granite", "FPO"), 6, "events"), i: 0 }; },
    idle: function () { return { idle: true }; },
    hlCycle: function (t) { var pages = Screens.buildPages(SMALL, 6, "highlights"); return { pages: pages, i: Math.floor(t / 4) % pages.length }; },
    hlBirdie: function () { return highlightOf("p1"); },
    hlBogey: function () { return highlightOf("p2"); },
    hlFinished: function () { return highlightOf("p13"); }
  };

  var boards = [];
  document.querySelectorAll("canvas[data-view]").forEach(function (canvas) {
    var fb = new Framebuffer(W, H, FONT_3X5);
    boards.push({ fb: fb, led: new LedRenderer(canvas, fb), view: views[canvas.dataset.view], key: null });
  });

  var start = Date.now(), frame = 0;
  function tick() {
    var t = (Date.now() - start) / 1000;
    frame++;
    boards.forEach(function (b) {
      var v = b.view(t);
      var key = v.idle ? "idle" + (frame % 80) : "p" + v.i;
      if (key === b.key) return;
      b.key = key;
      b.fb.clear();
      if (v.idle) Screens.drawIdle(b.fb, IDLE, frame);
      else Screens.drawPage(b.fb, v.pages[v.i], v.i, v.pages.length);
      b.led.draw();
    });
  }
  tick();
  setInterval(tick, 50);
})();
