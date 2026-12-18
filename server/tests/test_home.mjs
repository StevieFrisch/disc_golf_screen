/*
 * Phone home page settings (server/src/settings.js, phases.js): the power switch (the old Off
 * state), seconds per page, the quiet-hours dim level, and what Disc golf shows between rounds
 * and between events.  Run from the repo root:  node server/tests/test_home.mjs
 */
import { cleanSettings, defaultSettings, displayFor, idleNow, IDLE_SCREENS } from "../src/settings.js";
import { golfShows } from "../src/phases.js";

let failures = 0, count = 0;
function check(name, fn) {
  count++;
  try { fn(); console.log("PASS  " + name); } catch (err) { failures++; console.log("FAIL  " + name + "\n      " + (err && err.message)); }
}
function eq(a, b, what) {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((what || "value") + ": wanted " + JSON.stringify(b) + ", got " + JSON.stringify(a));
}
const D = defaultSettings();
const NOON = new Date("2026-12-16T17:00:00Z");

check("power: its own switch that keeps the chosen state; an old saved Off state becomes power off", () => {
  eq([D.power, D.state], [true, "golf"]);
  const s = cleanSettings({ state: "clock" }, D);
  const off = cleanSettings({ power: false }, s);
  eq([off.power, off.state], [false, "clock"]);
  eq(displayFor(off, NOON).on, false);
  eq(cleanSettings({ power: true }, off).state, "clock", "back on: the same state");
  const old = cleanSettings({}, { ...D, state: "off" });
  eq([old.power, old.state], [false, "golf"], "old saved off");
  eq([cleanSettings({ state: "off" }, s).power, cleanSettings({ state: "off" }, s).state], [false, "clock"], "an old phone sending off");
});

check("seconds per page: any whole number from 3 to 120", () => {
  eq(cleanSettings({ pageSeconds: 7 }, D).pageSeconds, 7);
  eq(cleanSettings({ pageSeconds: 1 }, D).pageSeconds, 3);
  eq(cleanSettings({ pageSeconds: 500 }, D).pageSeconds, 120);
  eq(cleanSettings({ pageSeconds: "x" }, D).pageSeconds, D.pageSeconds);
});

check("quiet hours dim level: 5 to 50 percent, 10 to start, never above his brightness", () => {
  eq(D.quiet.dim, 10);
  const q = (dim) => cleanSettings({ quiet: { enabled: true, start: "00:00", end: "23:59", mode: "dim", dim } }, D);
  eq(q(30).quiet.dim, 30);
  eq([q(1).quiet.dim, q(90).quiet.dim], [5, 50]);
  eq(displayFor(q(30), NOON).brightness, 0.3);
  eq(displayFor({ ...q(30), brightness: 20 }, NOON).brightness, 0.2);
  eq(cleanSettings({}, { ...D, quiet: { enabled: false, start: "23:00", end: "07:00", mode: "dim" } }).quiet.dim, 10, "older settings");
});

check("Disc golf between rounds and between events: another board state, or dark between events", () => {
  eq(D.betweenEvents, { on: true, show: "nextup" });
  eq(golfShows(D, "round"), "golf");
  eq(golfShows(D, "between"), "golf", "results");
  eq(golfShows({ ...D, betweenRounds: "transit" }, "between"), "transit");
  eq(golfShows(D, "none"), "nextup");
  const s = cleanSettings({ betweenRounds: "clock", betweenEvents: { show: "spotify" } }, D);
  eq([s.betweenRounds, s.betweenEvents], ["clock", { on: true, show: "spotify" }]);
  eq(golfShows(s, "none"), "spotify");
  const dark = cleanSettings({ betweenEvents: { on: false } }, s);
  eq([dark.betweenEvents, golfShows(dark, "none")], [{ on: false, show: "spotify" }, "dark"]);
  eq(cleanSettings({ betweenEvents: { show: "golf" }, betweenRounds: "nope" }, s).betweenEvents.show, "spotify", "bad values ignored");
  eq(golfShows(dark, "after"), "golf", "after the event follows its own choice");
  const d = displayFor(dark, NOON, "dark");
  eq([d.on, d.state, d.chosen], [false, "golf", "golf"]);
  const c = displayFor(s, NOON, "clock");
  eq([c.on, c.state, c.chosen, Boolean(c.clock)], [true, "clock", "golf", true], "the clock between rounds");
});

check("the no-live-rounds screen: a between-events choice, no longer an idle animation", () => {
  eq([D.idleScreen, cleanSettings({ idleScreen: "basket" }, D).idleScreen], ["life", "life"], "basket is not an idle animation");
  const n = displayFor(D, NOON, "nextup");
  eq([n.on, n.state, n.idle, n.chosen], [true, "idle", "basket", "golf"], "the board draws its basket screen");
  eq(displayFor(D, NOON, "idle").idle, "life", "the idle animation");
  eq(displayFor({ ...D, state: "idle" }, NOON).idle, "life", "the Idle board state");
  const old = { ...JSON.parse(JSON.stringify(D)), idleScreen: "basket", betweenEvents: { on: true, show: "idle" } };
  const moved = cleanSettings(old, D);
  eq([moved.idleScreen, moved.betweenEvents.show], ["life", "nextup"], "old settings keep the basket between events");
  eq(cleanSettings({ ...old, betweenEvents: { on: false, show: "clock" } }, D).betweenEvents, { on: false, show: "clock" }, "another choice stays");
  eq(cleanSettings({ ...old, idleScreen: "life" }, D).betweenEvents.show, "idle", "Life between events stays");
  eq(cleanSettings({ betweenEvents: { show: "idle" } }, moved).betweenEvents.show, "idle", "he can still pick the idle animation");
});

check("after event Keep for: on with 24 hours by default, 1 to 72 whole hours", () => {
  eq(D.afterKeep, { on: true, hours: 24 });
  eq(cleanSettings({ afterKeep: { hours: 6 } }, D).afterKeep, { on: true, hours: 6 });
  eq(cleanSettings({ afterKeep: { on: false } }, D).afterKeep, { on: false, hours: 24 });
  eq([cleanSettings({ afterKeep: { hours: 500 } }, D).afterKeep.hours, cleanSettings({ afterKeep: { hours: 0 } }, D).afterKeep.hours, cleanSettings({ afterKeep: { hours: "x" } }, D).afterKeep.hours], [72, 1, 24]);
  eq(cleanSettings({}, { ...D, afterKeep: undefined }).afterKeep, { on: true, hours: 24 }, "older settings");
});

check("idle animations and shuffle: every pick in turn, never twice in a row, the same for the same time", () => {
  eq(D.idleShuffle, { on: false, minutes: 10, pick: IDLE_SCREENS });
  eq(cleanSettings({ idleScreen: "fire" }, D).idleScreen, "fire");
  eq(displayFor(cleanSettings({ idleScreen: "maze" }, D), NOON, "idle").idle, "maze");
  const s = cleanSettings({ idleShuffle: { on: true, minutes: 5, pick: ["ants", "fish", "nope", "fish", "rain", "life"] } }, D);
  eq(s.idleShuffle, { on: true, minutes: 5, pick: ["life", "rain", "fish", "ants"] }, "known picks, page order, each once");
  const seq = [];
  for (let e = 0; e < 40; e++) seq.push(idleNow(s, e * 5 * 60000 + 1000));
  for (let i = 1; i < seq.length; i++) if (seq[i] === seq[i - 1]) throw new Error("same twice in a row at " + i + ": " + seq.join(","));
  for (let r = 0; r < 10; r++) eq(seq.slice(r * 4, r * 4 + 4).slice().sort(), ["ants", "fish", "life", "rain"], "each round has every pick");
  eq(idleNow(s, 2 * 5 * 60000 + 299000), seq[2], "the same for the whole 5 minutes");
  eq(displayFor(s, new Date(3 * 5 * 60000 + 10), "idle").idle, seq[3]);
  eq(displayFor(s, NOON, "nextup").idle, "basket", "next-up screen not shuffled");
  const two = cleanSettings({ idleShuffle: { pick: ["warp", "snake"] } }, s);
  eq([0, 1, 2, 3].map((e) => idleNow(two, e * 300000)), ["warp", "snake", "warp", "snake"]);
  eq(idleNow(cleanSettings({ idleShuffle: { pick: ["maze"] } }, s), 0), "maze");
  eq(idleNow(cleanSettings({ idleShuffle: { pick: [] } }, { ...s, idleScreen: "fire" }), 0), "fire", "nothing picked: the single choice");
  eq(idleNow(cleanSettings({ idleShuffle: { on: false } }, { ...s, idleScreen: "fire" }), 0), "fire");
  eq([cleanSettings({ idleShuffle: { minutes: 0 } }, D).idleShuffle.minutes, cleanSettings({ idleShuffle: { minutes: 9999 } }, D).idleShuffle.minutes], [1, 240]);
});

check("panel test (2026-12-18): 32 shades and Wi-Fi power saving by default; 16, 32 or 64; sent to the board", () => {
  const d = defaultSettings();
  eq(d.panel, { depth: 5, save: true });
  eq(displayFor(d, NOON).panel, { depth: 5, save: true });
  const s = cleanSettings({ panel: { depth: 4, save: false } }, d);
  eq([s.panel, displayFor(s, NOON).panel], [{ depth: 4, save: false }, { depth: 4, save: false }]);
  eq(cleanSettings({ panel: { depth: 6 } }, s).panel, { depth: 6, save: false }, "one at a time");
  eq(cleanSettings({ panel: { depth: 3, save: "yes" } }, s).panel, { depth: 4, save: false }, "bad values keep what was saved");
  eq(cleanSettings({}, { ...d, panel: undefined }).panel, { depth: 5, save: true }, "older settings");
});

console.log(count + " home rules: " + (failures ? failures + " FAILED" : "all passed"));
process.exit(failures ? 1 : 0);
