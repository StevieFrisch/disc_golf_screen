/*
 * Score data source.
 *
 * MADE-UP SAMPLE DATA ONLY. Every event and player here is invented, and nothing in
 * this file contacts any website. When an approved feed is available, replace this
 * file with one that defines ScoreSource.fetchSnapshot() returning the same shape.
 *
 * The rest of the simulator only calls:
 *   ScoreSource.fetchSnapshot() -> Promise<Snapshot>
 *
 * Snapshot = {
 *   updatedAt: "2026-12-10T18:04:00.000Z",
 *   events: [{
 *     id: "cedar",
 *     name: "Cedar Ridge Open",       // full name
 *     shortName: "CEDAR RIDGE OPEN",  // what fits on the board (optional)
 *     code: "CRO",                    // 3-letter code shown on each row (optional)
 *     status: "live" | "upcoming" | "complete",  // "live" stays on between rounds
 *     round: 2, totalRounds: 3,       // live events
 *     startDate: "2027-01-09",        // upcoming events
 *     color: [r, g, b]                // accent color for this event on the board
 *   }],
 *   players: [{                       // only the players your friend follows
 *     id: "p1",
 *     name: "Rowan Hale",
 *     boardName: "R. HALE",           // optional; built from name if missing
 *     eventId: "cedar",
 *     place: 4, tied: true,           // place in the whole field
 *     toPar: -7,                      // total score to par for the event so far
 *     thru: 12,                       // holes completed in the current round
 *     status: "playing" | "finished" | "notStarted"   // for the current round
 *   }]
 * }
 *
 * Optional extras the simulator uses when present (sample data only):
 *   ScoreSource.scenarios, ScoreSource.setScenario(id)
 */
var ScoreSource = (function () {
  var HOLES = 18;

  var EVENTS = {
    cedar: { id: "cedar", code: "CRO", name: "Cedar Ridge Open", shortName: "CEDAR RIDGE OPEN", round: 2, totalRounds: 3, color: [60, 200, 90], fieldSize: 72 },
    lake: { id: "lake", code: "LSC", name: "Lakeshore Classic", shortName: "LAKESHORE CLASSIC", round: 1, totalRounds: 4, color: [70, 130, 255], fieldSize: 90 },
    granite: { id: "granite", code: "GPI", name: "Granite Peak Invitational", shortName: "GRANITE PEAK INV", round: 3, totalRounds: 3, color: [255, 140, 30], fieldSize: 48 },
    winter: { id: "winter", code: "WCC", name: "Winter Chill Cup", shortName: "WINTER CHILL CUP", startDate: "2027-01-09", color: [120, 200, 255] },
    thaw: { id: "thaw", code: "TOT", name: "Thaw Out Throwdown", shortName: "THAW OUT THROWDOWN", startDate: "2027-02-20", color: [200, 120, 255] }
  };

  var FOLLOWED = [
    ["p1", "Rowan Hale", "cedar"], ["p2", "Jasper Quill", "cedar"], ["p3", "Tess Morrow", "cedar"],
    ["p4", "Ike Barlow", "cedar"], ["p5", "Nora Vance", "cedar"], ["p6", "Cal Dorsey", "cedar"],
    ["p7", "Mira Lund", "cedar"], ["p8", "Theo Raskin", "cedar"],
    ["p9", "Wren Abbott", "lake"], ["p10", "Felix Ortega", "lake"], ["p11", "Juno Park", "lake"],
    ["p12", "Sam Kettering", "lake"],
    ["p13", "Lena Strand", "granite"], ["p14", "Otis Fairweather", "granite"]
  ];

  var SCENARIOS = [
    { id: "multi", label: "Three live events", live: ["cedar", "lake", "granite"] },
    { id: "single", label: "One live event", live: ["cedar"] },
    { id: "idle", label: "Nobody playing", live: [] }
  ];

  var world = null;

  /* Small seeded random generator so each scenario starts the same way. */
  function makeRandom(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function holeScore(rand) {
    var r = rand();
    if (r < 0.02) return -2;
    if (r < 0.27) return -1;
    if (r < 0.86) return 0;
    if (r < 0.98) return 1;
    return 2;
  }

  function startingScore(rand, round, thru) {
    var sum = 0;
    for (var i = 0; i < (round - 1) * HOLES + thru; i++) sum += holeScore(rand);
    return sum;
  }

  function buildWorld(scenarioId) {
    var scenario = SCENARIOS.filter(function (s) { return s.id === scenarioId; })[0] || SCENARIOS[0];
    var rand = makeRandom(20261210);
    var entrants = [];
    var events = Object.keys(EVENTS).map(function (id) {
      var def = EVENTS[id];
      var live = scenario.live.indexOf(id) !== -1;
      return Object.assign({}, def, { status: live ? "live" : (def.startDate ? "upcoming" : "complete") });
    });

    events.forEach(function (ev) {
      if (ev.status !== "live") return;
      var followed = FOLLOWED.filter(function (f) { return f[2] === ev.id; });
      followed.forEach(function (f, i) {
        var finished = ev.id === "granite" && i === 1;
        var thru = finished ? HOLES : 2 + Math.floor(rand() * 13);
        entrants.push({ id: f[0], name: f[1], eventId: ev.id, followed: true, thru: thru,
          toPar: startingScore(rand, ev.round, thru), status: finished ? "finished" : "playing" });
      });
      for (var n = followed.length; n < ev.fieldSize; n++) {
        var t = Math.floor(rand() * 17);
        entrants.push({ eventId: ev.id, followed: false, thru: t,
          toPar: startingScore(rand, ev.round, t), status: "playing" });
      }
    });
    return { events: events, entrants: entrants, rand: rand };
  }

  /* Fetches the round stays finished before the next round starts (or the event ends). */
  var BREAK_STEPS = 8;

  /* Each fetch moves the sample rounds forward a little, like a live feed would. */
  function step() {
    var rand = world.rand;
    world.entrants.forEach(function (e) {
      if (e.status === "notStarted") {
        if (rand() < 0.5) e.status = "playing";
        return;
      }
      if (e.status !== "playing") return;
      if (rand() > (e.followed ? 0.4 : 0.3)) return;
      e.toPar += holeScore(rand);
      e.thru += 1;
      if (e.thru >= HOLES) { e.thru = HOLES; e.status = "finished"; }
    });

    /* When everyone at an event has finished: pause, then start the next round or end the event. */
    world.events.forEach(function (ev) {
      if (ev.status !== "live") return;
      var field = world.entrants.filter(function (e) { return e.eventId === ev.id; });
      if (field.some(function (e) { return e.status !== "finished"; })) return;
      ev.breakSteps = (ev.breakSteps || 0) + 1;
      if (ev.breakSteps < BREAK_STEPS) return;
      ev.breakSteps = 0;
      if (ev.round < ev.totalRounds) {
        ev.round += 1;
        field.forEach(function (e) { e.thru = 0; e.status = "notStarted"; });
      } else {
        ev.status = "complete";
      }
    });
  }

  function placeOf(e) {
    var better = 0, same = 0;
    world.entrants.forEach(function (o) {
      if (o.eventId !== e.eventId) return;
      if (o.toPar < e.toPar) better++;
      else if (o.toPar === e.toPar) same++;
    });
    return { place: better + 1, tied: same > 1 };
  }

  function snapshot() {
    return {
      updatedAt: new Date().toISOString(),
      events: world.events.map(function (ev) {
        var out = { id: ev.id, code: ev.code, name: ev.name, shortName: ev.shortName, status: ev.status, color: ev.color.slice() };
        if (ev.status === "live") { out.round = ev.round; out.totalRounds = ev.totalRounds; }
        if (ev.startDate) out.startDate = ev.startDate;
        return out;
      }),
      players: world.entrants.filter(function (e) { return e.followed; }).map(function (e) {
        var p = placeOf(e);
        return { id: e.id, name: e.name, eventId: e.eventId, place: p.place, tied: p.tied,
          toPar: e.toPar, thru: e.thru, status: e.status };
      })
    };
  }

  function fetchSnapshot() {
    if (!world) world = buildWorld(SCENARIOS[0].id);
    else step();
    return Promise.resolve(snapshot());
  }

  function setScenario(id) {
    world = buildWorld(id);
  }

  return {
    fetchSnapshot: fetchSnapshot,
    scenarios: SCENARIOS.map(function (s) { return { id: s.id, label: s.label }; }),
    setScenario: setScenario
  };
})();
