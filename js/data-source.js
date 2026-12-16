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
 *     round: 2, totalRounds: 3,       // live and complete events
 *     roundLabel: "F",                // optional: shown instead of R2/3 (SF semis, F finals, PO playoff)
 *     leaders: { MPO: Leader, ... },  // live and complete events: who leads each division followed there (optional)
 *     startDate: "2027-01-09",        // upcoming events
 *     color: [r, g, b]                // accent color for this event on the board
 *   }],
 *   players: [{                       // only the players your friend follows
 *     id: "p1",
 *     name: "David Fleck",
 *     boardName: "R. HALE",           // optional; built from name if missing
 *     eventId: "cedar",
 *     division: "MPO",                // optional; event pages group by event and division
 *     place: 4, tied: true,           // place in the division
 *     toPar: -7,                      // total score to par for the event so far
 *     roundToPar: -3,                 // this round's score to par (null before the player starts)
 *     rounds: [-7, -9],               // optional: each finished round's score to par, in order (null = unknown)
 *     holes: [3, 2, 4, null, ...],    // optional: strokes per hole this round, null = not played yet
 *     pars: [3, 3, 4, 3, ...],        // optional: par per hole (same length as holes)
 *     lastHole: 3,                    // optional: number of the hole most recently scored
 *     thru: 12,                       // holes completed in the current round
 *     status: "playing" | "finished" | "notStarted" | "dnf"   // for the current round
 *   }]
 * }
 * Leader = { id, name, boardName, place, tied, toPar, roundToPar, rounds, thru, status }
 *   (id matches a player's id when the leader is one of the followed players)
 *
 * Optional extras the simulator uses when present (sample data only):
 *   ScoreSource.scenarios, ScoreSource.setScenario(id)
 *
 * Extras for the server (server/), which cannot keep the simulated rounds in memory
 * between runs, so it saves and restores them:
 *   ScoreSource.roster                     -> [{ id, name }] of the invented players
 *   ScoreSource.exportState() / importState(state)
 *
 * This file is plain script (no modules) so it still works from file://. It also sets
 * globalThis.ScoreSource so the server can load the same file.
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
    /* The owner's five test names (2026-12-16); the nine invented players are gone (owner, 2026-12-16). */
    ["p1", "David Fleck", "cedar", "MPO"], ["p2", "Stevie Frisch", "cedar", "MPO"], ["p4", "Andrew Cochran", "cedar", "MPO"],
    ["p10", "Stephen Durning", "lake", "MPO"],
    ["p14", "Kevin Shields", "granite", "MPO"], ["p15", "Bryan Shields", "granite", "MPO"]
  ];

  /*
   * Scripted players (owner, 2026-12-16): at Granite Peak, Kevin Shields wins by one over Bryan Shields.
   * Bryan has finished at -21 (-7, -8, -6); Kevin is at -22 through 11 holes of the last round and
   * plays his last seven holes as set here (a birdie, a bogey, five pars), so he leads the whole way
   * and wins by one. holes: each hole to par; rest: the holes still to play.
   */
  var SCRIPTED = {
    p14: { rounds: [-8, -7], holes: [-1, 0, -1, 0, -1, -1, 0, -1, 0, -1, -1], rest: [0, -1, 0, 0, 1, 0, 0] },
    p15: { rounds: [-7, -8], holes: [-1, 0, 0, -1, 0, 0, -1, 0, 1, 0, -1, 0, 0, -1, 0, -1, -1, 0], rest: [] }
  };

  /* Invented course pars, the same for every sample event (par 61 over 18 holes). */
  var PARS = [3, 4, 3, 3, 5, 3, 4, 3, 3, 4, 3, 3, 5, 3, 4, 3, 3, 4];

  /* Invented names for the rest of each field (only shown when one of them leads). */
  var FIELD_FIRST = ["Bram", "Ada", "Corin", "Dana", "Elias", "Faye", "Gus", "Hollis", "Ines", "Jett",
    "Kai", "Lark", "Milo", "Nell", "Oren", "Pia", "Quinn", "Rhea", "Silas", "Tova"];
  var FIELD_LAST = ["Kestrel", "Marsh", "Ashby", "Brook", "Calder", "Dunmore", "Ellery", "Finch", "Garrow",
    "Holt", "Ivers", "Juniper", "Keel", "Larkin", "Moss", "Nyland", "Orchard", "Pryor", "Rook", "Sable",
    "Thorn", "Upton", "Vale", "Wick"];

  var SCENARIOS = [
    { id: "multi", label: "Three live events", live: ["cedar", "lake", "granite"] },
    { id: "single", label: "One live event", live: ["cedar"] },
    { id: "idle", label: "Nobody playing", live: [] }
  ];

  var world = null;

  /* Small seeded random generator so each scenario starts the same way. */
  /* The current seed lives on the function (rand.seed) so the state can be saved. */
  function makeRandom(seed) {
    var rand = function () {
      var s = rand.seed | 0;
      s = (s + 0x6D2B79F5) | 0;
      rand.seed = s;
      var t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    rand.seed = seed;
    return rand;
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

  /* The rounds before `round`, each to par (same random draws, in the same order, as startingScore). */
  function earlierRounds(rand, round) {
    var out = [];
    for (var r = 1; r < round; r++) {
      var sum = 0;
      for (var i = 0; i < HOLES; i++) sum += holeScore(rand);
      out.push(sum);
    }
    return out;
  }

  function total(list) {
    return list.reduce(function (s, v) { return s + v; }, 0);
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
        var sc = SCRIPTED[f[0]];
        if (sc) {
          var done = sc.holes.length >= HOLES;
          var td = total(sc.holes);
          entrants.push({ id: f[0], name: f[1], eventId: ev.id, division: f[3], followed: true, thru: sc.holes.length,
            holes: sc.holes.map(function (d, k) { return PARS[k] + d; }), today: td, rounds: sc.rounds.slice(), toPar: total(sc.rounds) + td,
            status: done ? "finished" : "playing", rest: sc.rest.slice() });
          return;
        }
        var finished = ev.id === "granite" && i === 1;
        var thru = finished ? HOLES : 2 + Math.floor(rand() * 13);
        var holes = [];
        for (var h = 0; h < thru; h++) holes.push(PARS[h] + holeScore(rand));
        var today = holes.reduce(function (s, v, k) { return s + v - PARS[k]; }, 0);
        var before = earlierRounds(rand, ev.round);
        entrants.push({ id: f[0], name: f[1], eventId: ev.id, division: f[3], followed: true, thru: thru, holes: holes,
          today: today, rounds: before, toPar: total(before) + today, status: finished ? "finished" : "playing" });
      });
      for (var n = followed.length; n < ev.fieldSize; n++) {
        var t = Math.floor(rand() * 17);
        var td = startingScore(rand, 1, t);
        var prev = earlierRounds(rand, ev.round);
        entrants.push({ eventId: ev.id, division: n % 3 === 0 ? "FPO" : "MPO", followed: false, thru: t,
          name: FIELD_FIRST[n % FIELD_FIRST.length] + " " + FIELD_LAST[(n * 7 + ev.fieldSize) % FIELD_LAST.length],
          today: td, rounds: prev, toPar: total(prev) + td, status: "playing" });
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
      var hs = e.rest && e.rest.length ? e.rest.shift() : holeScore(rand);
      if (e.holes) e.holes.push(PARS[e.thru] + hs);
      e.toPar += hs;
      e.today = (e.today || 0) + hs;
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
      field.forEach(function (e) { e.rounds = (e.rounds || []).concat([e.today || 0]); });  // the round just finished
      if (ev.round < ev.totalRounds) {
        ev.round += 1;
        field.forEach(function (e) { e.thru = 0; e.today = 0; if (e.holes) e.holes = []; e.status = "notStarted"; e.rest = null; });
      } else {
        ev.status = "complete";
      }
    });
  }

  /* Place within the player's own division at the event. */
  function placeOf(e) {
    var better = 0, same = 0;
    world.entrants.forEach(function (o) {
      if (o.eventId !== e.eventId || o.division !== e.division) return;
      if (o.toPar < e.toPar) better++;
      else if (o.toPar === e.toPar) same++;
    });
    return { place: better + 1, tied: same > 1 };
  }

  /* The leader of each division that has a followed player (first one listed if tied). */
  function leadersOf(ev) {
    var out = {};
    world.entrants.forEach(function (e) {
      if (e.eventId !== ev.id || !e.followed) return;
      if (out[e.division]) return;
      var best = null;
      world.entrants.forEach(function (o) {
        if (o.eventId !== ev.id || o.division !== e.division) return;
        if (!best || o.toPar < best.toPar || (o.toPar === best.toPar && o.followed && !best.followed)) best = o;
      });
      var p = placeOf(best);
      out[e.division] = { id: best.id, name: best.name, place: p.place, tied: p.tied, toPar: best.toPar,
        roundToPar: best.status === "notStarted" ? null : best.today, rounds: roundsOf(best, ev), thru: best.thru, status: best.status };
    });
    return out;
  }

  /* Finished rounds to par: the saved ones, plus this round once the player has finished it. */
  function roundsOf(e, ev) {
    var done = (e.rounds || []).slice();
    if (ev.status === "live" && e.status === "finished") done.push(e.today || 0);
    return done;
  }

  function snapshot() {
    var byId = {};
    world.events.forEach(function (ev) { byId[ev.id] = ev; });
    return {
      updatedAt: new Date().toISOString(),
      events: world.events.map(function (ev) {
        var out = { id: ev.id, code: ev.code, name: ev.name, shortName: ev.shortName, status: ev.status, color: ev.color.slice() };
        if (ev.status === "live" || ev.status === "complete") { out.round = ev.round; out.totalRounds = ev.totalRounds; out.leaders = leadersOf(ev); }
        if (ev.startDate) out.startDate = ev.startDate;
        return out;
      }),
      players: world.entrants.filter(function (e) { return e.followed; }).map(function (e) {
        var p = placeOf(e);
        var holes = PARS.map(function (par, k) { return e.holes && k < e.holes.length ? e.holes[k] : null; });
        return { id: e.id, name: e.name, eventId: e.eventId, division: e.division, place: p.place, tied: p.tied,
          toPar: e.toPar, roundToPar: e.status === "notStarted" ? null : e.today, rounds: roundsOf(e, byId[e.eventId]), thru: e.thru, status: e.status,
          holes: holes, pars: PARS.slice(), lastHole: e.holes && e.holes.length ? e.holes.length : null };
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

  function exportState() {
    if (!world) world = buildWorld(SCENARIOS[0].id);
    return JSON.parse(JSON.stringify({ seed: world.rand.seed, events: world.events, entrants: world.entrants }));
  }

  function importState(state) {
    /* State saved before divisions and hole scores were added cannot be continued, nor state with
       other followed players than FOLLOWED (names changed or players removed): start fresh. */
    var want = FOLLOWED.map(function (f) { return f[0] + "|" + f[1]; }).sort().join(",");
    var had = state && state.entrants ? state.entrants.filter(function (e) { return e.followed; }).map(function (e) { return e.id + "|" + e.name; }).sort().join(",") : "";
    if (!state || !state.entrants || had !== want || !state.entrants.every(function (e) { return e.division && (!e.followed || e.holes) && Array.isArray(e.rounds); })) {
      world = buildWorld(SCENARIOS[0].id);
      return;
    }
    world = { events: state.events, entrants: state.entrants, rand: makeRandom(state.seed) };
  }

  return {
    fetchSnapshot: fetchSnapshot,
    scenarios: SCENARIOS.map(function (s) { return { id: s.id, label: s.label }; }),
    setScenario: setScenario,
    roster: FOLLOWED.map(function (f) { return { id: f[0], name: f[1] }; }),
    exportState: exportState,
    importState: importState
  };
})();

if (typeof globalThis !== "undefined") globalThis.ScoreSource = ScoreSource;
