/*
 * Phone home page settings (server/src/settings.js, phases.js): the power switch (the old Off
 * state), seconds per page, the quiet-hours dim level, and what Disc golf shows between rounds
 * and between events.  Run from the repo root:  node server/tests/test_home.mjs
 */
import { cleanSettings, defaultSettings, displayFor } from "../src/settings.js";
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
  eq(D.betweenEvents, { on: true, show: "idle" });
  eq(golfShows(D, "round"), "golf");
  eq(golfShows(D, "between"), "golf", "results");
  eq(golfShows({ ...D, betweenRounds: "transit" }, "between"), "transit");
  eq(golfShows(D, "none"), "idle");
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

console.log(count + " home rules: " + (failures ? failures + " FAILED" : "all passed"));
process.exit(failures ? 1 : 0);
