/*
 * The owner's rules for what the board shows around rounds (server/src/phases.js), with a fake clock.
 * Run: node server/tests/test_phases.mjs
 */
import { notePhase, boardView, isFinished } from "../src/phases.js";
import { roundsFor, noteRound } from "../src/sources/pdga.js";

let failures = 0, count = 0;
function check(name, got, want) {
  count++;
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g !== w) { failures++; console.log("FAIL " + name + "\n  got  " + g + "\n  want " + w); }
}

const MIN = 60 * 1000;
const TZ = "America/New_York";
const T0 = Date.parse("2027-03-06T15:00:00Z");  // a Saturday, 10:00 in New York
const settings = { layout: "highlights", cooldownRound: 15, betweenRounds: "results", cooldownEvent: 30, afterEvent: "results" };

function ev(id, status, round, totalRounds, extra) { return { id, name: id, status, round, totalRounds, color: [1, 2, 3], ...extra }; }
function pl(id, eventId, status, rounds) { return { id, name: id, eventId, status, toPar: -3, rounds: rounds || [] }; }
function snap(events, players, source) { return { updatedAt: "x", source: source || "sample", events, players }; }

/* Runs refreshes at the given times, returns the memo and a view function. */
function run(steps) {
  let memo = null;
  steps.forEach(([t, s]) => { memo = notePhase(memo, s, TZ, t); });
  return memo;
}
const view = (s, memo, t, st, onBoard) => boardView(s, st || settings, memo, t, onBoard);
const shown = (v) => v.snapshot.events.map((e) => e.id + ":" + e.status).join(",");

/* 1. Someone is playing: the round layout. */
{
  const s = snap([ev("a", "live", 2, 3), ev("next", "upcoming")], [pl("p1", "a", "playing"), pl("p2", "a", "finished")]);
  const m = run([[T0, s]]);
  const v = view(s, m, T0);
  check("playing: round", [v.phase, v.layout, shown(v)], ["round", "highlights", "next:upcoming,a:live"]);
}

/* 2. Everyone finished round 2 of 3: cooldown 15 minutes, then the round results page. */
{
  const playing = snap([ev("a", "live", 2, 3)], [pl("p1", "a", "playing")]);
  const done = snap([ev("a", "live", 2, 3)], [pl("p1", "a", "finished", [-3, -2])]);
  const m = run([[T0, playing], [T0 + MIN, done]]);
  check("finished round: cooldown", [view(done, m, T0 + 10 * MIN).phase, view(done, m, T0 + 10 * MIN).layout], ["cooldown", "highlights"]);
  check("cooldown ends", view(done, m, T0 + 10 * MIN).until, new Date(T0 + 15 * MIN).toISOString());
  const v = view(done, m, T0 + 16 * MIN);
  check("between: results", [v.phase, v.layout, shown(v)], ["between", "results", "a:live"]);
  const idle = view(done, m, T0 + 16 * MIN, { ...settings, betweenRounds: "idle" });
  check("between: idle choice", [idle.phase, idle.snapshot.events.length, idle.snapshot.players.length], ["between", 0, 0]);
  const noCool = view(done, m, T0 + 2 * MIN, { ...settings, cooldownRound: 0 });
  check("cooldown off", noCool.phase, "between");
  /* The next morning, before he tees off: still between rounds. */
  const morning = snap([ev("a", "live", 3, 3)], [pl("p1", "a", "notStarted", [-3, -2])]);
  const m2 = notePhase(m, morning, TZ, T0 + 18 * 60 * MIN);
  check("next round not started: between", view(morning, m2, T0 + 18 * 60 * MIN).phase, "between");
}

/* 3. The last round finishes: cooldown 30 (finished event shown as live), then final results until midnight the next day (or for Keep for hours). */
{
  const playing = snap([ev("a", "live", 3, 3)], [pl("p1", "a", "playing", [-3, -2])]);
  const done = snap([ev("a", "live", 3, 3)], [pl("p1", "a", "finished", [-3, -2, -4])]);
  const t = T0 + 5 * MIN;
  const m = run([[T0, playing], [t, done]]);
  check("finished event kept", Object.keys(m.finished), ["a"]);
  const c = view(done, m, t + 20 * MIN);
  check("after the event: cooldown with the round layout", [c.phase, c.layout, shown(c)], ["cooldown", "highlights", "a:live"]);
  const f = view(done, m, t + 40 * MIN);
  check("final results", [f.phase, f.layout, shown(f), f.snapshot.players.map((p) => p.id)], ["after", "results", "a:complete", ["p1"]]);
  const idle = view(done, m, t + 40 * MIN, { ...settings, afterEvent: "idle" });
  check("after: idle choice", [idle.phase, idle.snapshot.events.length], ["after", 0]);
  /* PDGA drops the event the day after it ends; the kept copy still shows. */
  const gone = snap([], [], "sample");
  const nextDay = Date.parse("2027-03-07T23:30:00Z");  // 18:30 Sunday in New York
  const m2 = notePhase(m, gone, TZ, nextDay);
  check("next day: still final results", view(gone, m2, nextDay).phase, "after");
  const later = Date.parse("2027-03-08T05:30:00Z");  // 00:30 Monday in New York
  const m3 = notePhase(m2, gone, TZ, later);
  check("midnight after the next day: off the board (remembered for Keep for)", [Object.keys(m3.finished).length, view(gone, m3, later).phase], [1, "none"]);
  const m4 = notePhase(m3, gone, TZ, t + 73 * 60 * MIN);
  check("forgotten after the longest Keep for", Object.keys(m4.finished).length, 0);
  /* Keep for (owner 2026-12-16): hours from when the event was first seen finished; off skips straight to between events. */
  const keep = (on, hours) => ({ ...settings, afterKeep: { on, hours } });
  check("finished time noted", m.finished.a.at, t);
  check("keep 2 hours: results", view(done, m, t + 119 * MIN, keep(true, 2)).phase, "after");
  check("keep 2 hours: until", view(done, m, t + 60 * MIN, keep(true, 2)).until, new Date(t + 120 * MIN).toISOString());
  check("keep 2 hours: then between events", view(done, m, t + 121 * MIN, keep(true, 2)).phase, "none");
  check("keep 48 hours: past the next midnight", view(gone, m3, later, keep(true, 48)).phase, "after");
  check("keep for off: cooldown still, then between events", [view(done, m, t + 20 * MIN, keep(false, 24)).phase, view(done, m, t + 40 * MIN, keep(false, 24)).phase], ["cooldown", "none"]);
  check("keep for: idle choice", view(done, m, t + 40 * MIN, { ...keep(true, 2), afterEvent: "idle" }).phase, "after");
  /* A player switched off the board drops from the kept copy. */
  const off = view(gone, m2, nextDay, null, (p) => p.id !== "p1");
  check("player switched off", off.phase, "none");
}

/* 4. Live wins: one event playing, another finished. Then between rounds before final results. */
{
  const s = snap([ev("a", "live", 1, 3), ev("b", "complete", 3, 3)], [pl("p1", "a", "playing"), pl("p2", "b", "finished", [-1, -1, -1])]);
  const m = run([[T0, s]]);
  const v = view(s, m, T0);
  check("live wins", [v.phase, shown(v), v.snapshot.players.map((p) => p.id)], ["round", "a:live", ["p1"]]);
  const s2 = snap([ev("a", "live", 1, 3), ev("b", "complete", 3, 3)], [pl("p1", "a", "finished", [-2]), pl("p2", "b", "finished", [-1, -1, -1])]);
  const m2 = notePhase(m, s2, TZ, T0 + MIN);
  const v2 = view(s2, m2, T0 + 30 * MIN);
  check("between before final", [v2.phase, shown(v2)], ["between", "a:live"]);
}

/* 5. PDGA's finished flag (players who missed the cut never finish the last round). */
{
  const s = snap([ev("a", "live", 3, 3, { finished: true })], [pl("p1", "a", "notStarted", [5, 6])]);
  check("finished flag", isFinished(s.events[0], s.players), true);
  const cut = snap([ev("a", "live", 3, 3)], [pl("p1", "a", "notStarted", [5, 6])]);
  check("cut player alone does not end the event", isFinished(cut.events[0], cut.players), false);
}

/* 6. Switching between demo and real scores forgets the other source's events. */
{
  const s = snap([ev("a", "complete", 3, 3)], [pl("p1", "a", "finished", [1, 2, 3])], "sample");
  const m = run([[T0, s]]);
  const real = snap([], [], "pdga");
  const m2 = notePhase(m, real, TZ, T0 + MIN);
  check("source switch", [m2.source, Object.keys(m2.finished).length, view(real, m, T0 + MIN).phase], ["pdga", 0, "none"]);
}

/* 7. Demo restarts its rounds: the event is live again, so its kept copy goes. */
{
  const done = snap([ev("a", "complete", 3, 3)], [pl("p1", "a", "finished", [1, 2, 3])]);
  const again = snap([ev("a", "live", 1, 3)], [pl("p1", "a", "notStarted")]);
  const m = run([[T0, done], [T0 + MIN, again]]);
  check("restart forgets the final", Object.keys(m.finished).length, 0);
}

/* 8. PDGA rounds: written down as they finish, filled from totals, or from the event total. */
{
  const seen = {}, pars = {};
  noteRound(seen, pars, { Round: 1, Completed: 1, RoundtoPar: -7, RoundScore: 47 });
  check("round noted", [seen, pars], [{ 1: -7 }, { 1: 54 }]);
  check("missing round from totals", roundsFor({ Round: 3, Completed: 0, RoundtoPar: -2, ToPar: -14, Rounds: "47,49,,,,,,,,,,," }, seen, [1, 2, 3], pars), [-7, -5]);
  check("one unknown from the total", roundsFor({ Round: 2, Completed: 1, RoundtoPar: -3, ToPar: -10 }, { 2: -3 }, [1, 2], {}), [-7, -3]);
  check("finals", roundsFor({ Round: 12, Completed: 1, ToPar: -20 }, { 1: -5, 2: -6, 3: -4, 4: -4, 12: -1 }, [1, 2, 3, 4, 12], {}), [-5, -6, -4, -4, -1]);
  check("DNF round ignored", (() => { const s = {}, p = {}; noteRound(s, p, { Round: 1, Completed: 1, RoundtoPar: 0, RoundScore: 999 }); return s; })(), {});
}

console.log(failures ? failures + " of " + count + " phase rules FAILED" : count + " phase rules: all passed");
process.exit(failures ? 1 : 0);
