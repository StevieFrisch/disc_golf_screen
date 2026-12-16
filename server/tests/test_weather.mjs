/*
 * Weather (server/src/weather.js): weather codes, the board's summary of a real Open-Meteo reply
 * (fixtures/open-meteo-boston.json, read 2026-12-16 at 4:45 PM in Boston), the disc golf weekend,
 * place names, settings, reading at most every 10 minutes, and the place search, with a fake
 * Open-Meteo.  Run from the repo root:  node server/tests/test_weather.mjs
 */
import * as weather from "../src/weather.js";
import { cleanSettings, defaultSettings, BOARD_STATES } from "../src/settings.js";
import { BETWEEN_CHOICES, BETWEEN_EVENT_CHOICES } from "../src/phases.js";
import { readFileSync } from "fs";

const RAW = JSON.parse(readFileSync(new URL("./fixtures/open-meteo-boston.json", import.meta.url)));
const NOW = Date.parse("2026-12-16T21:45:00Z");   // 4:45 PM in Boston, when the fixture was read

let failures = 0, count = 0;
async function check(name, fn) {
  count++;
  try { await fn(); console.log("PASS  " + name); } catch (err) { failures++; console.log("FAIL  " + name + "\n      " + (err && err.message)); }
}
function eq(a, b, what) {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((what || "value") + ": wanted " + JSON.stringify(b) + ", got " + JSON.stringify(a));
}
function fakeDb() {
  const rows = new Map();
  return { rows, prepare() { return { bind(...args) { return { first: async () => (rows.has(args[0]) ? { value: rows.get(args[0]) } : null), run: async () => { rows.set(args[0], args[1]); } }; } }; } };
}
/* A fake Open-Meteo: the fixture for any forecast, two places for any search. */
function fakeOpenMeteo(opts = {}) {
  const log = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    log.push({ host: u.hostname, path: u.pathname, q: Object.fromEntries(u.searchParams), ua: (init.headers || {})["user-agent"] });
    if (opts.down) return new Response("busy", { status: 503 });
    if (u.pathname === "/v1/forecast") return new Response(JSON.stringify(RAW), { status: 200 });
    if (u.pathname === "/v1/search") return new Response(JSON.stringify({ results: [
      { name: "Somerville", latitude: 42.3876, longitude: -71.0995, admin1: "Massachusetts", country_code: "US", country: "United States" },
      { name: "Somerville", latitude: 42.3876, longitude: -71.0995, admin1: "Massachusetts", country_code: "US", country: "United States" },
      { name: "Somerville", latitude: 40.57427, longitude: -74.60988, admin1: "New Jersey", country_code: "US" }
    ] }), { status: 200 });
    return new Response("not found", { status: 404 });
  };
  return log;
}
const HOME = { name: "Boston", region: "Massachusetts", lat: 42.3584, lon: -71.0598 };
const COURSE = { name: "Leicester", region: "Massachusetts", lat: 42.2459, lon: -71.909 };

await check("weather codes: seven kinds (with a night clear and partly cloudy) and short names", () => {
  eq([0, 1, 2, 3, 45, 61, 66, 73, 77, 82, 86, 95, 99].map((c) => weather.kindOf(c, 1)), ["clear", "clear", "partly", "cloudy", "fog", "rain", "rain", "snow", "snow", "rain", "snow", "storm", "storm"]);
  eq([weather.kindOf(0, 0), weather.kindOf(2, 0), weather.kindOf(3, 0)], ["clearn", "partlyn", "cloudy"]);
  eq([weather.nameOf(0, 1), weather.nameOf(0, 0), weather.nameOf(71, 1), weather.nameOf(1234, 1)], ["SUNNY", "CLEAR", "LIGHT SNOW", "CLOUDY"]);
});

await check("summary of a real reply: now, the next 24 hours from this hour, today 6 AM to 9 PM, 7 days from today", () => {
  const s = weather.summarize(RAW, NOW);
  eq(s.hourNow, 16);
  eq(s.now, { t: 37, feels: 26, hum: 95, k: "snow", name: "SNOW", w: 18, g: 40, d: 274, uv: 0, hi: 59, lo: 32, p: 77 });
  eq([s.hours.length, s.hours[0].h, s.hours[1].h, s.hours[24].h], [25, 16, 17, 16]);
  eq(Object.keys(s.hours[0]), ["h", "t", "p", "k", "uv", "w", "g", "d"]);
  eq([s.today.length, s.today[0].h, s.today[15].h], [16, 6, 21]);
  eq(s.today.map((h) => h.uv), [0, 0, 0, 0, 1, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0], "UV by the hour, rounded (0.3 is 0, 0.55 is 1)");
  eq(s.days.map((d) => d.wd), ["WED", "THU", "FRI", "SAT", "SUN", "MON", "TUE"]);
  eq(s.days[2], { wd: "FRI", date: "2026-12-18", hi: 47, lo: 32, k: "cloudy", uv: 2, w: 13, g: 26, d: 259, p: 9 });
  const later = weather.summarize(RAW, NOW + 3 * 3600000);
  eq([later.hourNow, later.hours[0].h], [19, 19], "the hours move on between readings");
});

await check("disc golf weekend: the next Friday, Saturday and Sunday from today", () => {
  eq(weather.weekend(RAW, NOW).map((d) => d.wd + " " + d.date), ["FRI 2026-12-18", "SAT 2026-12-19", "SUN 2026-12-20"]);
  const sat = weather.weekend(RAW, Date.parse("2026-12-19T15:00:00Z")).map((d) => d.wd + " " + d.date);
  eq(sat, ["SAT 2026-12-19", "SUN 2026-12-20"], "on a Saturday: this weekend's days left (next Friday once the forecast reaches it)");
});

await check("place names: the board's letters, cut at a whole word", () => {
  eq(weather.placeName("Boston"), "BOSTON");
  eq(weather.placeName("São Paulo"), "SAO PAULO");
  eq(weather.placeName("North Andover Center Village"), "NORTH ANDOVER");
  eq(weather.placeName("Llanfairpwllgwyngyll"), "LLANFAIRPWLLGWYN");
  eq(weather.cleanPlace({ name: "X", lat: 91, lon: 0 }), null);
  eq(weather.cleanPlace({ name: "  ", lat: 1, lon: 1 }), null);
  eq(weather.cleanPlace({ name: "Boston\\n", region: "MA", lat: "42.35842", lon: -71.05978 }), { name: "Boston\\n", region: "MA", lat: 42.3584, lon: -71.0598 });
});

await check("settings: a sixth board state, layouts in the board's order, places checked, a choice between rounds and events", () => {
  const D = defaultSettings();
  eq(BOARD_STATES.includes("weather") && BETWEEN_CHOICES.includes("weather") && BETWEEN_EVENT_CHOICES.includes("weather"), true);
  eq(D.weather, { home: null, golf: null, layouts: weather.LAYOUTS, showPlace: true });
  const s = cleanSettings({ state: "weather", weather: { home: HOME, layouts: ["discgolf", "nope", "now", "now"], showPlace: false } }, D);
  eq([s.state, s.weather.layouts, s.weather.showPlace, s.weather.home.name, s.weather.golf], ["weather", ["now", "discgolf"], false, "Boston", null]);
  const t = cleanSettings({ weather: { golf: COURSE } }, s);
  eq([t.weather.home.name, t.weather.golf.name, t.weather.layouts], ["Boston", "Leicester", ["now", "discgolf"]], "one part at a time");
  eq(cleanSettings({ weather: { home: { name: "Nowhere", lat: "x", lon: 2 } } }, t).weather.home, null, "a bad place is dropped");
  eq(cleanSettings({}, { ...D, weather: undefined }).weather, D.weather, "older settings");
});

await check("reading: one forecast request with all it needs, then nothing for 10 minutes; a failure waits 5 minutes", async () => {
  const env = { DB: fakeDb() };
  let log = fakeOpenMeteo();
  await weather.pollIfOld(env, HOME, NOW);
  eq(log.length, 1);
  eq([log[0].host, log[0].q.temperature_unit, log[0].q.wind_speed_unit, log[0].q.timezone, log[0].q.forecast_days, log[0].ua], ["api.open-meteo.com", "fahrenheit", "mph", "auto", "8", "disc-golf-scoreboard (personal LED board)"]);
  eq(["uv_index", "wind_gusts_10m", "apparent_temperature"].every((v) => log[0].q.current.includes(v)) && log[0].q.daily.includes("uv_index_max") && log[0].q.hourly.includes("wind_direction_10m"), true);
  await weather.pollIfOld(env, HOME, NOW + 9 * 60000);
  eq(log.length, 1, "within 10 minutes");
  await weather.pollIfOld(env, HOME, NOW + 10 * 60000);
  eq(log.length, 2, "after 10 minutes");
  log = fakeOpenMeteo({ down: true });
  let threw = false;
  try { await weather.pollIfOld(env, HOME, NOW + 21 * 60000); } catch (e) { threw = true; }
  eq([threw, log.length], [true, 1]);
  await weather.pollIfOld(env, HOME, NOW + 23 * 60000);
  eq(log.length, 1, "no new try within 5 minutes of a failure");
  await weather.pollIfOld(env, HOME, NOW + 27 * 60000).catch(() => {});
  eq(log.length, 2, "tries again after 5 minutes");
});

await check("the board's reply: layouts, place (or none), now, hours, today, days, the disc golf weekend; nothing old", async () => {
  const env = { DB: fakeDb() };
  fakeOpenMeteo();
  const w = { home: HOME, golf: COURSE, layouts: weather.LAYOUTS, showPlace: true };
  eq(await weather.forBoard(env, w, NOW), { layouts: weather.LAYOUTS, ready: false, noPlace: false }, "nothing read yet");
  eq((await weather.forBoard(env, { ...w, home: null }, NOW)).noPlace, true, "no place set");
  for (const p of weather.placesFor(w)) await weather.pollIfOld(env, p, NOW);
  const r = await weather.forBoard(env, w, NOW + 60000);
  eq([r.ready, r.place, r.now.t, r.hours.length, r.today.length, r.days.length, r.golf.place, r.golf.days.map((d) => d.wd)], [true, "BOSTON", 37, 25, 16, 7, "LEICESTER", ["FRI", "SAT", "SUN"]]);
  eq("_daily" in r, false);
  eq(JSON.stringify(r).length < 4500, true, "small enough for the board: " + JSON.stringify(r).length + " characters");
  eq((await weather.forBoard(env, { ...w, showPlace: false }, NOW)).place, null);
  eq((await weather.forBoard(env, { ...w, layouts: ["now"] }, NOW)).golf, undefined, "no disc golf layout, no course");
  eq((await weather.forBoard(env, w, NOW + 4 * 3600000)).ready, false, "a reading over 3 hours old is not shown");
  eq(weather.placesFor({ home: HOME, golf: COURSE, layouts: ["now"] }).length, 1, "the course is read only for its layout");
});

await check("place search: US only, duplicates dropped, nothing stored", async () => {
  const env = { DB: fakeDb() };
  const log = fakeOpenMeteo();
  const r = await weather.search(env, "Somerville");
  eq(r.results.map((p) => p.name + ", " + p.region), ["Somerville, Massachusetts", "Somerville, New Jersey"]);
  eq([log[0].host, log[0].q.countryCode, log[0].q.name], ["geocoding-api.open-meteo.com", "US", "Somerville"]);
  eq(env.DB.rows.size, 0);
  eq((await weather.search(env, "a")).results, [], "too short: not even asked");
  eq(log.length, 1);
});

console.log(count + " weather rules: " + (failures ? failures + " FAILED" : "all passed"));
process.exit(failures ? 1 : 0);
