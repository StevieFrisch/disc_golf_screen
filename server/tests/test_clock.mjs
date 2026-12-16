/*
 * The Clock board state (server/src/settings.js): the style setting, the reply's display.clock
 * (his date and weekday, today's sunrise and sunset in Boston) and the sunrise math.
 * Run from the repo root:  node server/tests/test_clock.mjs
 */
import { cleanSettings, defaultSettings, displayFor, sunTimes, BOARD_STATES, CLOCK_STYLES } from "../src/settings.js";

let failures = 0, count = 0;
function check(name, fn) {
  count++;
  try {
    fn();
    console.log("PASS  " + name);
  } catch (err) {
    failures++;
    console.log("FAIL  " + name + "\n      " + (err && err.message));
  }
}
function eq(a, b, what) {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((what || "value") + ": wanted " + JSON.stringify(b) + ", got " + JSON.stringify(a));
}
const near = (got, want, slack, what) => { if (Math.abs(got - want) > slack) throw new Error(what + ": wanted about " + want + ", got " + got); };

check("Clock is a board state with seven styles; the style is kept, bad ones fall back to big digits", () => {
  eq(BOARD_STATES.includes("clock") && !BOARD_STATES.includes("off"), true, "clock added; off is the power switch now");
  eq(CLOCK_STYLES, ["digits", "analog", "words", "binary", "sun", "edge", "corner"]);
  const d = defaultSettings();
  eq(d.clockStyle, "digits");
  const s = cleanSettings({ state: "clock", clockStyle: "words" }, d);
  eq([s.state, s.clockStyle], ["clock", "words"]);
  eq(cleanSettings({ clockStyle: "sundial" }, s).clockStyle, "words", "unknown style ignored");
  eq(cleanSettings({}, { ...d, clockStyle: "sundial" }).clockStyle, "digits", "a bad saved one is repaired");
});

check("the reply's display.clock only in the Clock state: style, his date and weekday, sunrise and sunset in his minutes", () => {
  const s = { ...cleanSettings({ state: "clock", clockStyle: "sun" }, defaultSettings()), timeZone: "America/New_York" };
  const c = displayFor(s, new Date("2026-12-16T20:42:27Z")).clock;
  eq([c.style, c.date, c.wd], ["sun", "2026-12-16", 3]);
  near(c.rise, 7 * 60 + 7, 2, "sunrise Dec 16");
  near(c.set, 16 * 60 + 13, 2, "sunset Dec 16");
  eq(displayFor(s, new Date("2026-12-17T04:30:00Z")).clock.date, "2026-12-16", "11:30 PM in Boston is still the 16th");
  eq(displayFor(s, new Date("2026-12-17T05:30:00Z")).clock.wd, 4, "after his midnight: Thursday");
  eq(displayFor({ ...s, state: "idle" }, new Date()).clock, undefined, "not sent in other states");
  eq(displayFor(s, new Date()).on, true);
});

check("sunrise and sunset in Boston within 2 minutes of the published times, polar days null", () => {
  const b = (y, m, d, off) => sunTimes(y, m, d, 42.3601, -71.0589, off);
  near(b(2026, 12, 21, -300).rise, 7 * 60 + 11, 2, "Dec 21 sunrise 7:11");
  near(b(2026, 12, 21, -300).set, 16 * 60 + 15, 2, "Dec 21 sunset 4:15");
  near(b(2026, 6, 20, -240).rise, 5 * 60 + 7, 2, "Jun 20 sunrise 5:07");
  near(b(2026, 6, 20, -240).set, 20 * 60 + 24, 2, "Jun 20 sunset 8:24");
  eq(sunTimes(2026, 6, 21, 80, 0, 0), null, "midnight sun");
  eq(sunTimes(2026, 12, 21, 80, 0, 0), null, "polar night");
});

console.log(count + " clock rules: " + (failures ? failures + " FAILED" : "all passed"));
process.exit(failures ? 1 : 0);
