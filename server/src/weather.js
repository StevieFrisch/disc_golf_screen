/*
 * Weather board state (owner's feature 6, PHONE-FEATURES.md): Open-Meteo, free with no key for
 * non-commercial use, data under CC BY 4.0 (credited with a link on the phone page). This is the
 * only file that calls it (the forecast and the place search).
 *
 *   places     his home place and the disc golf course, each { name, region, lat, lon } from the
 *              place search (ZIP code or town, US only). Only that is kept.
 *   reading    one forecast request per place, at most every READ_EVERY_MS and only while the
 *              Weather state is on screen; the raw reply is kept in D1 (weather:<lat>,<lon>) and
 *              summed up for the board at each check-in, so the hours stay right between reads.
 *   board      reply.weather: the layouts he switched on, the place, now, the next 24 hours,
 *              today 6 AM to 9 PM (UV and wind), the next 7 days, the disc golf weekend, and rain
 *              or snow in 15-minute steps for the next 2 hours (`soon`, `wet` while it falls or is
 *              due within the hour). Shuffle mode sends the layouts he switched on; single-screen
 *              mode sends his one layout, plus his rain-or-snow layout while `wet` (owner, 2026-12-16).
 *              Whole numbers only; temperatures in Fahrenheit, wind in mph.
 */
import { getValue, putValue } from "./store.js";
import { forFont } from "./spotify.js";

/* The layouts he can switch on, in the board's order (sketch numbers on weather-ideas.html: 1 2 3 4 5 9 12 13 14). */
export const LAYOUTS = ["now", "hours", "days", "graph", "precip", "scene", "uvday", "windday", "windweek", "discgolf"];
export const MODES = ["shuffle", "single"];
/* Rain or snow counts from 0.004 inch (0.1 mm) in a 15-minute step: the board shows thousandths of an inch. */
const WET_MILS = 4;
export const READ_EVERY_MS = 10 * 60 * 1000;
const FAILED_WAIT_MS = 5 * 60 * 1000;
const STALE_MS = 3 * 60 * 60 * 1000;   // an older reading is not shown at all
const FORECAST = "https://api.open-meteo.com/v1/forecast";
const GEOCODE = "https://geocoding-api.open-meteo.com/v1/search";
const USER_AGENT = "disc-golf-scoreboard (personal LED board)";
const CURRENT = "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day,wind_speed_10m,wind_direction_10m,wind_gusts_10m,uv_index,precipitation";
const MINUTELY = "precipitation,snowfall,weather_code";
const HOURLY = "temperature_2m,precipitation_probability,weather_code,uv_index,wind_speed_10m,wind_gusts_10m,wind_direction_10m,is_day";
const DAILY = "weather_code,temperature_2m_max,temperature_2m_min,uv_index_max,wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant,precipitation_probability_max";
const WEEKDAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

function bases(env) {
  const dev = env.DEV === "1" && env.WEATHER_BASE ? env.WEATHER_BASE.replace(/\/+$/, "") : null;
  return { forecast: dev ? dev + "/v1/forecast" : FORECAST, geocode: dev ? dev + "/v1/search" : GEOCODE };
}

/* ---------- places ---------- */

/* A saved place, or null when it is not a usable one. */
export function cleanPlace(p) {
  if (!p || typeof p !== "object") return null;
  const lat = Number(p.lat), lon = Number(p.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const name = String(p.name || "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 40);
  if (!name) return null;
  return { name, region: String(p.region || "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 40), lat: Math.round(lat * 10000) / 10000, lon: Math.round(lon * 10000) / 10000 };
}

function placeKey(p) { return "weather:" + p.lat.toFixed(2) + "," + p.lon.toFixed(2); }

/* The place search: a ZIP code or a town, US only. Nothing is stored. */
export async function search(env, q) {
  q = String(q || "").trim().slice(0, 60);
  if (q.length < 2) return { results: [] };
  const url = bases(env).geocode + "?" + new URLSearchParams({ name: q, count: "8", language: "en", format: "json", countryCode: "US" });
  const res = await fetch(url, { headers: { accept: "application/json", "user-agent": USER_AGENT }, signal: AbortSignal.timeout(10000) });
  if (!res.ok) { const e = new Error("place search " + res.status); e.kind = res.status === 429 ? "busy" : "down"; throw e; }
  const body = await res.json();
  const seen = new Set();
  const results = (body.results || []).map((r) => cleanPlace({ name: r.name, region: [r.admin1, r.country_code === "US" ? "" : r.country].filter(Boolean).join(", "), lat: r.latitude, lon: r.longitude }))
    .filter((p) => p && !seen.has(p.name + "|" + p.region) && seen.add(p.name + "|" + p.region));
  return { results };
}

/* The world clock's city search (owner, 2026-12-17): any city in the world, with its time zone (the same
   Open-Meteo geocoding, no country filter). Nothing is stored. */
export async function searchWorld(env, q) {
  q = String(q || "").trim().slice(0, 60);
  if (q.length < 2) return { results: [] };
  const url = bases(env).geocode + "?" + new URLSearchParams({ name: q, count: "10", language: "en", format: "json" });
  const res = await fetch(url, { headers: { accept: "application/json", "user-agent": USER_AGENT }, signal: AbortSignal.timeout(10000) });
  if (!res.ok) { const e = new Error("city search " + res.status); e.kind = res.status === 429 ? "busy" : "down"; throw e; }
  const body = await res.json();
  const seen = new Set();
  const results = (body.results || [])
    .filter((r) => typeof r.timezone === "string" && r.timezone)
    .map((r) => { const p = cleanPlace({ name: r.name, region: [r.admin1 !== r.name ? r.admin1 : "", r.country].filter(Boolean).join(", "), lat: r.latitude, lon: r.longitude }); return p ? { ...p, tz: r.timezone } : null; })
    .filter((p) => p && !seen.has(p.name + "|" + p.region) && seen.add(p.name + "|" + p.region));
  return { results };
}

/* ---------- reading the forecast ---------- */

async function read(env, place, now) {
  const url = bases(env).forecast + "?" + new URLSearchParams({
    latitude: String(place.lat), longitude: String(place.lon), timezone: "auto", temperature_unit: "fahrenheit", wind_speed_unit: "mph",
    precipitation_unit: "inch", forecast_days: "8", current: CURRENT, hourly: HOURLY, daily: DAILY, minutely_15: MINUTELY, forecast_minutely_15: "12"
  });
  const res = await fetch(url, { headers: { accept: "application/json", "user-agent": USER_AGENT }, signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error("forecast " + res.status);
  const raw = await res.json();
  if (!raw || !raw.current || !raw.hourly || !raw.daily) throw new Error("forecast without data");
  const saved = { at: now, raw: { utc_offset_seconds: raw.utc_offset_seconds || 0, current: raw.current, hourly: raw.hourly, daily: raw.daily, minutely_15: raw.minutely_15 || null } };
  await putValue(env, placeKey(place), saved);
  return saved;
}

/* Reads a place's forecast unless it was read less than olderThan ago (or failed a short while ago). */
export async function pollIfOld(env, place, now = Date.now(), olderThan = READ_EVERY_MS) {
  place = cleanPlace(place);
  if (!place) return null;
  const saved = await getValue(env, placeKey(place));
  if (saved && now - saved.at >= 0 && now - saved.at < olderThan) return saved;
  const failed = await getValue(env, "weather_failed");
  if (failed && failed.key === placeKey(place) && now - failed.at < FAILED_WAIT_MS) return saved;
  try {
    return await read(env, place, now);
  } catch (err) {
    await putValue(env, "weather_failed", { key: placeKey(place), at: now, why: String(err.message).slice(0, 80) });
    throw err;
  }
}

/* The places the board needs now: home, plus the course when the disc golf layout is on. */
export function placesFor(w) {
  const out = [];
  if (w && cleanPlace(w.home)) out.push(cleanPlace(w.home));
  const uses = (w && w.mode === "single") ? [w.single, w.wetExtra && w.wetExtra.on ? w.wetExtra.layout : null] : (w && w.layouts) || [];
  if (uses.includes("discgolf") && cleanPlace(w.golf)) out.push(cleanPlace(w.golf));
  return out;
}

/* ---------- weather codes (WMO) ---------- */

/* Seven kinds for the icons; clear and partly cloudy have a night version. */
export function kindOf(code, isDay) {
  const night = isDay === 0;
  if (code === 0 || code === 1) return night ? "clearn" : "clear";
  if (code === 2) return night ? "partlyn" : "partly";
  if (code === 3) return "cloudy";
  if (code === 45 || code === 48) return "fog";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 95) return "storm";
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
  return "cloudy";
}

/* Short words for the board (its font: capitals, 3 x 5). */
export function nameOf(code, isDay) {
  const day = isDay !== 0;
  const names = {
    0: day ? "SUNNY" : "CLEAR", 1: day ? "MOSTLY SUNNY" : "MOSTLY CLEAR", 2: "PARTLY CLOUDY", 3: "CLOUDY", 45: "FOG", 48: "FREEZING FOG",
    51: "LIGHT DRIZZLE", 53: "DRIZZLE", 55: "HEAVY DRIZZLE", 56: "FREEZING DRIZZLE", 57: "FREEZING DRIZZLE",
    61: "LIGHT RAIN", 63: "RAIN", 65: "HEAVY RAIN", 66: "FREEZING RAIN", 67: "FREEZING RAIN",
    71: "LIGHT SNOW", 73: "SNOW", 75: "HEAVY SNOW", 77: "SNOW GRAINS", 80: "SHOWERS", 81: "SHOWERS", 82: "HEAVY SHOWERS",
    85: "SNOW SHOWERS", 86: "HEAVY SNOW", 95: "THUNDERSTORM", 96: "THUNDERSTORM", 99: "THUNDERSTORM"
  };
  return names[code] || "CLOUDY";
}

/* ---------- for the board ---------- */

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : null);
const dir = (v) => (typeof v === "number" && Number.isFinite(v) ? ((Math.round(v) % 360) + 360) % 360 : null);
function weekday(date) {
  const [y, m, d] = String(date).split("-").map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

/* Upper case in the board's letters, cut at a whole word to fit `max` characters. */
export function placeName(name, max = 16) {
  let s = forFont(String(name || "")).toUpperCase().replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max + 1).lastIndexOf(" ");
  return (cut > 3 ? s.slice(0, cut) : s.slice(0, max)).trim();
}

/*
 * The board's summary of a raw forecast at time `now` (ms): the hour "now" is his local hour at
 * the place, so the hourly lists stay right between readings.
 */
export function summarize(raw, now) {
  const off = (raw.utc_offset_seconds || 0) * 1000;
  const local = new Date(now + off).toISOString();
  const hourIso = local.slice(0, 13) + ":00", today = local.slice(0, 10);
  const H = raw.hourly, D = raw.daily, C = raw.current;
  let at = H.time.indexOf(hourIso);
  if (at < 0) at = 0;
  const hour = (i) => ({
    h: Number(String(H.time[i]).slice(11, 13)), t: num(H.temperature_2m[i]), p: num(H.precipitation_probability[i]),
    k: kindOf(H.weather_code[i], H.is_day ? H.is_day[i] : 1), uv: num(H.uv_index[i]), w: num(H.wind_speed_10m[i]), g: num(H.wind_gusts_10m[i]), d: dir(H.wind_direction_10m[i])
  });
  const hours = [];
  for (let i = at; i < Math.min(H.time.length, at + 25); i++) hours.push(hour(i));
  /* Today from 6 AM to 9 PM, for the UV and wind of the day. */
  const day = [];
  H.time.forEach((t, i) => { if (String(t).slice(0, 10) === today) { const hh = Number(String(t).slice(11, 13)); if (hh >= 6 && hh <= 21) day.push(hour(i)); } });
  const dayAt = (i) => ({
    wd: weekday(D.time[i]), date: D.time[i], hi: num(D.temperature_2m_max[i]), lo: num(D.temperature_2m_min[i]), k: kindOf(D.weather_code[i], 1),
    uv: num(D.uv_index_max[i]), w: num(D.wind_speed_10m_max[i]), g: num(D.wind_gusts_10m_max[i]), d: dir(D.wind_direction_10m_dominant[i]), p: num(D.precipitation_probability_max[i])
  });
  let first = D.time.indexOf(today);
  if (first < 0) first = 0;
  const days = [];
  for (let i = first; i < Math.min(D.time.length, first + 7); i++) days.push(dayAt(i));
  /* Rain or snow in the next 8 quarter hours (each value is the 15 minutes before its time), in thousandths of an inch. */
  const soon = [];
  const M = raw.minutely_15;
  if (M && Array.isArray(M.time)) {
    const nowIso = local.slice(0, 16);
    for (let i = 0; i < M.time.length && soon.length < 8; i++) {
      if (String(M.time[i]) <= nowIso) continue;
      const mils = (v) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v * 1000) : 0);
      const p = mils(M.precipitation && M.precipitation[i]), s = mils(M.snowfall && M.snowfall[i]);
      const k = kindOf(M.weather_code ? M.weather_code[i] : null, 1);
      soon.push({ end: String(M.time[i]).slice(11, 16), p, s, k: s > 0 || k === "snow" ? "snow" : "rain" });
    }
  }
  const nowMils = typeof C.precipitation === "number" && C.precipitation > 0 ? Math.round(C.precipitation * 1000) : 0;
  const wet = nowMils >= WET_MILS || soon.slice(0, 4).some((q) => q.p >= WET_MILS);
  return {
    hourNow: Number(local.slice(11, 13)),
    minuteNow: Number(local.slice(14, 16)),
    soon,
    wet,
    now: {
      t: num(C.temperature_2m), feels: num(C.apparent_temperature), hum: num(C.relative_humidity_2m), k: kindOf(C.weather_code, C.is_day),
      name: nameOf(C.weather_code, C.is_day), w: num(C.wind_speed_10m), g: num(C.wind_gusts_10m), d: dir(C.wind_direction_10m), uv: num(C.uv_index),
      hi: days.length ? days[0].hi : null, lo: days.length ? days[0].lo : null, p: days.length ? days[0].p : null
    },
    hours,
    today: day,
    days,
    _daily: (i) => dayAt(i)
  };
}

/* The next three weekend days (Friday, Saturday, Sunday) from today, at the course. */
export function weekend(raw, now) {
  const off = (raw.utc_offset_seconds || 0) * 1000;
  const today = new Date(now + off).toISOString().slice(0, 10);
  const D = raw.daily, out = [];
  const s = summarize(raw, now);
  for (let i = 0; i < D.time.length && out.length < 3; i++) {
    if (D.time[i] < today) continue;
    const wd = weekday(D.time[i]);
    if (wd === "FRI" || wd === "SAT" || wd === "SUN") out.push(s._daily(i));
  }
  return out;
}

/*
 * The layouts on the board: in shuffle mode the ones he switched on; in single-screen mode his one
 * layout, plus his rain-or-snow layout while it rains or snows this hour (`wet`).
 */
export function layoutsFor(w, wet) {
  if (w && w.mode === "single") {
    const one = LAYOUTS.includes(w.single) ? w.single : "now";
    const extra = w.wetExtra && w.wetExtra.on && LAYOUTS.includes(w.wetExtra.layout) && w.wetExtra.layout !== one ? w.wetExtra.layout : null;
    return wet && extra ? [one, extra] : [one];
  }
  return ((w && w.layouts) || []).filter((l) => LAYOUTS.includes(l));
}

/* reply.weather for the board, or null when there is nothing to show (no place yet, or no reading). */
export async function forBoard(env, w, now = Date.now()) {
  const home = cleanPlace(w && w.home);
  let layouts = layoutsFor(w, false);
  if (!home || !layouts.length) return { layouts, ready: false, noPlace: !home };
  const saved = await getValue(env, placeKey(home));
  if (!saved || now - saved.at > STALE_MS || now < saved.at - 60000) return { layouts, ready: false, noPlace: false };
  const s = summarize(saved.raw, now);
  delete s._daily;
  layouts = layoutsFor(w, s.wet);
  const out = { layouts, ready: true, readAt: new Date(saved.at).toISOString(), place: w.showPlace === false ? null : placeName(home.name), ...s };
  const golf = cleanPlace(w.golf);
  if (layoutsFor(w, true).includes("discgolf")) {
    const g = golf ? await getValue(env, placeKey(golf)) : null;
    out.golf = golf && g && now - g.at <= STALE_MS ? { place: placeName(golf.name, 20), days: weekend(g.raw, now) } : null;
  }
  return out;
}

/* The phone's view: the places, and the latest reading's time and now. */
export async function forPhone(env, w, now = Date.now()) {
  const home = cleanPlace(w && w.home), golf = cleanPlace(w && w.golf);
  const one = async (p) => {
    if (!p) return null;
    const saved = await getValue(env, placeKey(p));
    if (!saved) return { place: p, readAt: null };
    const s = summarize(saved.raw, now);
    return { place: p, readAt: new Date(saved.at).toISOString(), now: s.now, wet: s.wet };
  };
  const failed = await getValue(env, "weather_failed");
  return { home: await one(home), golf: await one(golf), problem: failed && now - failed.at < FAILED_WAIT_MS ? "The weather could not be read just now. It tries again in a few minutes." : null };
}
