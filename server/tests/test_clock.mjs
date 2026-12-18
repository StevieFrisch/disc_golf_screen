/*
 * The Clock board state (server/src/settings.js): the style setting, the reply's display.clock
 * (his date and weekday, today's sunrise and sunset in Boston) and the sunrise math.
 * Run from the repo root:  node server/tests/test_clock.mjs
 */
import { cleanSettings, defaultSettings, displayFor, sunTimes, BOARD_STATES, CLOCK_STYLES, cleanWorldCities, clockFor, utcOffset, WORLD_MAX } from "../src/settings.js";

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

check("Clock is a board state with eight styles (the world clock since 2026-12-17); the style is kept, bad ones fall back to big digits", () => {
  eq(BOARD_STATES.includes("clock") && !BOARD_STATES.includes("off"), true, "clock added; off is the power switch now");
  eq(CLOCK_STYLES, ["digits", "analog", "words", "binary", "sun", "edge", "corner", "world"]);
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

const LONDON = { name: "London", region: "England, United Kingdom", tz: "Europe/London", lat: 51.5085, lon: -0.1257 };
const TOKYO = { name: "Tokyo", region: "Japan", tz: "Asia/Tokyo", lat: 35.6895, lon: 139.6917 };
const KOLKATA = { name: "Kolkata", region: "India", tz: "Asia/Kolkata", lat: 22.5626, lon: 88.363 };
const SVALBARD = { name: "Longyearbyen", region: "Svalbard", tz: "Arctic/Longyearbyen", lat: 78.22, lon: 15.65, label: "Svalbard" };

check("world clock cities: at most 4, a known time zone and a place, his label or the city's name (2026-12-17)", () => {
  eq(CLOCK_STYLES.includes("world"), true);
  const got = cleanWorldCities([LONDON, { ...TOKYO, label: "  Mom and Dad  " }, { name: "Bad", tz: "Not/AZone", lat: 1, lon: 1 },
    { name: "No place", tz: "UTC" }, KOLKATA, SVALBARD, { name: "Fifth", tz: "UTC", lat: 0, lon: 0 }]);
  eq(got.length, WORLD_MAX);
  eq(got.map((c) => c.label), ["London", "Mom and Dad", "Kolkata", "Svalbard"]);
  eq(got[0], { name: "London", region: "England, United Kingdom", label: "London", tz: "Europe/London", lat: 51.5085, lon: -0.1257 });
  eq(cleanWorldCities([{ ...LONDON, label: "A label far too long for the board" }])[0].label.length, 14, "labels are cut to 14");
  eq(cleanWorldCities("nonsense"), []);
  const s = cleanSettings({ clockStyle: "world", worldClock: { cities: [TOKYO] } }, defaultSettings());
  eq([s.clockStyle, s.worldClock.cities.map((c) => c.name)], ["world", ["Tokyo"]]);
  eq(cleanSettings({ pageSeconds: 9 }, s).worldClock.cities.length, 1, "other saves keep the cities");
});

check("world clock reply: each city's offset with daylight saving, its sunrise and sunset, the dates around his", () => {
  const winter = new Date(Date.UTC(2026, 11, 16, 20, 42, 27)), summer = new Date(Date.UTC(2026, 6, 1, 12, 0, 0));
  const cities = cleanWorldCities([LONDON, TOKYO, KOLKATA, SVALBARD]);
  const w = clockFor({ clockStyle: "world", worldClock: { cities } }, winter, utcOffset("America/New_York", winter));
  eq(w.style, "world");
  eq(w.world.map((c) => [c.label, c.offset]), [["LONDON", 0], ["TOKYO", 540], ["KOLKATA", 330], ["SVALBARD", 60]]);
  eq(w.days, ["DEC 14", "DEC 15", "DEC 16", "DEC 17", "DEC 18"]);
  near(w.world[0].rise, 484, 6, "London sunrise in December (8:04)");
  near(w.world[0].set, 953, 6, "London sunset in December (15:53)");
  eq([w.world[3].rise, w.world[3].set], [0, 0], "Svalbard in December: polar night");
  const s = clockFor({ clockStyle: "world", worldClock: { cities } }, summer, utcOffset("America/New_York", summer));
  eq(s.world.map((c) => c.offset), [60, 540, 330, 120], "London and Svalbard on summer time; Tokyo and Kolkata have none");
  eq([s.world[3].rise, s.world[3].set], [0, 1440], "Svalbard in July: midnight sun");
  eq(clockFor({ clockStyle: "world", worldClock: { cities: [] } }, winter, -300).style, "digits", "no cities: the digits clock");
  const nye = new Date(Date.UTC(2027, 0, 1, 3, 0, 0));  // 10 PM Dec 31 in Boston
  eq(clockFor({ clockStyle: "world", worldClock: { cities } }, nye, utcOffset("America/New_York", nye)).days, ["DEC 29", "DEC 30", "DEC 31", "JAN 1", "JAN 2"], "across the new year");
});

console.log(count + " clock rules: " + (failures ? failures + " FAILED" : "all passed"));
process.exit(failures ? 1 : 0);
