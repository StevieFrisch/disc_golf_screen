/*
 * MBTA next arrivals (PHONE-FEATURES.md, feature 4). Every MBTA call lives here.
 *
 * Data: the MBTA V3 API (api-v3.mbta.com), public, under the MassDOT Developers License Agreement:
 * the phone page credits MassDOT as the provider; no MBTA or MassDOT logos; nothing that suggests
 * the board is official. MBTA_API_KEY (a free key, stored by the owner as a Cloudflare secret) is
 * optional: with it 1,000 requests a minute, without it 20 a minute by IP address. Either way this
 * makes about 3 a minute.
 *
 * Settings: settings.transit.stops, up to MAX_STOPS stops he picked (id, name, and optionally the
 * routes and directions to keep). One request reads the predictions for all of them:
 *   /predictions?filter[stop]=a,b,c&include=route,trip,vehicle
 * with If-Modified-Since (a 304 does not count against the limit). Read only while the board state
 * is Transit and the board is on: when the board checks in or the phone's mirror asks, if the
 * last reading is FRESH_MS old or more (one shared reading), and by the every-minute job as a
 * fallback. A 429 answer stops all calls until the limit resets (at least MIN_BACKOFF_MS).
 *
 * Kept in D1 "mbta_now" (overwritten each time): when it was read, for which stops, the answer's
 * Last-Modified, and the arrivals with absolute times. The board gets them as seconds after the
 * reply's serverTime (forBoard), so it counts down by itself between check-ins.
 *
 * What is shown follows the MBTA's real-time display guidelines: the time is the arrival time, or
 * the departure time when there is none; a prediction without a departure time (the trip ends
 * here) or whose departure has passed is hidden; skipped and cancelled stops are hidden. The board
 * shows "ARR" (subway) or "NOW" (bus) at 30 s or less, and "BRD" while a subway train is stopped
 * at the platform ("boarding", decided here from the vehicle).
 *
 * Local testing only (needs DEV=1): MBTA_API_BASE points at a fake MBTA.
 */
import { getValue, putValue } from "./store.js";
import { forFont } from "./spotify.js";

const API = "https://api-v3.mbta.com";
export const MAX_STOPS = 3;
export const MAX_ARRIVALS = 12;          // sent to the board, soonest first
export const FRESH_MS = 20 * 1000;       // a check-in reads the MBTA again when the reading is this old
export const CHECKIN_SECONDS = 20;       // how often the board checks in while it shows Transit
const STALE_MS = 10 * 60 * 1000;         // a reading older than this is not shown
const MIN_BACKOFF_MS = 60 * 1000;
const STOP_ID = /^[A-Za-z0-9_.:-]{1,40}$/;
const ROUTE_ID = /^[A-Za-z0-9_.:-]{1,40}$/;
const USER_AGENT = "disc-golf-scoreboard (personal LED board)";

/* Line badges for subway routes (3 letters fit the board's badge); buses use their number. */
const SUBWAY_BADGE = { Red: "RED", Orange: "OR", Blue: "BL", Mattapan: "MAT", "Green-B": "GLB", "Green-C": "GLC", "Green-D": "GLD", "Green-E": "GLE" };

function base(env) {
  return env.DEV === "1" && env.MBTA_API_BASE ? env.MBTA_API_BASE.replace(/\/+$/, "") : API;
}

/* The stops he picked, cleaned (settings.js calls this): at most MAX_STOPS, known shapes only. */
export function cleanStops(input) {
  if (!Array.isArray(input)) return [];
  const seen = new Set(), out = [];
  for (const s of input) {
    if (!s || typeof s.id !== "string" || !STOP_ID.test(s.id) || seen.has(s.id)) continue;
    seen.add(s.id);
    const stop = { id: s.id, name: String(s.name || s.id).slice(0, 60) };
    if (Array.isArray(s.routes)) {
      const routes = [...new Set(s.routes.filter((r) => typeof r === "string" && ROUTE_ID.test(r)))].slice(0, 20);
      if (routes.length) stop.routes = routes;
    }
    if (Array.isArray(s.directions)) {
      const dirs = [...new Set(s.directions.filter((d) => d === 0 || d === 1))];
      if (dirs.length === 1) stop.directions = dirs;  // both directions: no filter
    }
    out.push(stop);
    if (out.length === MAX_STOPS) break;
  }
  return out;
}

function stopsKey(stops) {
  return stops.map((s) => [s.id, (s.routes || []).join("+"), (s.directions || []).join("+")].join("/")).join(",");
}

function hexColor(hex, fallback) {
  return /^[0-9a-fA-F]{6}$/.test(hex || "") ? [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) : fallback;
}

/* A route's badge: RED, OR, BL, GLB..., or the bus number (cut to 3 characters for the board). */
export function badgeFor(route) {
  const a = (route && route.attributes) || {};
  if (SUBWAY_BADGE[route.id]) return SUBWAY_BADGE[route.id];
  return forFont(a.short_name || a.abbreviation || route.id || "?").toUpperCase().slice(0, 3);
}

/*
 * The MBTA's answer as arrivals: { at (ms), dep (ms, departure), route, badge, color, textColor, headsign, bus, boarding,
 * stop, direction }, soonest first, hidden ones dropped, his route and direction choices kept.
 */
export function mapPredictions(body, stops, now) {
  const included = new Map();
  for (const x of (body && body.included) || []) included.set(x.type + ":" + x.id, x);
  const rel = (p, name) => {
    const d = p.relationships && p.relationships[name] && p.relationships[name].data;
    return d ? included.get(d.type + ":" + d.id) || { id: d.id, attributes: {} } : null;
  };
  const relId = (p, name) => {
    const d = p.relationships && p.relationships[name] && p.relationships[name].data;
    return d ? d.id : null;
  };
  /* The stop he picked that this prediction belongs to (a station id covers its platforms). */
  const stopOf = (stopId, parentId) => stops.find((s) => s.id === stopId || s.id === parentId) || (stops.length === 1 ? stops[0] : null);
  const out = [];
  for (const p of (body && body.data) || []) {
    const a = p.attributes || {};
    if (a.schedule_relationship === "SKIPPED" || a.schedule_relationship === "CANCELLED") continue;
    const dep = a.departure_time ? Date.parse(a.departure_time) : null;
    const arr = a.arrival_time ? Date.parse(a.arrival_time) : null;
    if (dep === null || !Number.isFinite(dep) || dep < now) continue;  // ends here, or already gone
    const route = rel(p, "route") || { id: "?", attributes: {} };
    const stopId = relId(p, "stop");
    const stopRes = stopId ? included.get("stop:" + stopId) : null;
    const parentId = stopRes && stopRes.relationships && stopRes.relationships.parent_station && stopRes.relationships.parent_station.data
      ? stopRes.relationships.parent_station.data.id : null;
    const stop = stopOf(stopId, parentId);
    if (!stop) continue;
    if (stop.routes && !stop.routes.includes(route.id)) continue;
    if (stop.directions && !stop.directions.includes(a.direction_id)) continue;
    const at = arr !== null && Number.isFinite(arr) ? arr : dep;
    const ra = route.attributes || {};
    const bus = ra.type === 3;
    const trip = rel(p, "trip");
    const vehicle = rel(p, "vehicle");
    const va = (vehicle && vehicle.attributes) || {};
    const vStop = vehicle ? relId(vehicle, "stop") : null;
    /* Boarding (subway): the train is stopped at this platform, and due within 90 s or already arrived. */
    const boarding = !bus && va.current_status === "STOPPED_AT" && vStop !== null && vStop === stopId &&
      (at - now <= 90 * 1000 || (arr !== null && arr < now && dep > now));
    out.push({
      at, dep, route: route.id, badge: badgeFor(route),
      color: hexColor(ra.color, [120, 120, 120]), textColor: hexColor(ra.text_color, [255, 255, 255]),
      headsign: forFont((trip && trip.attributes && trip.attributes.headsign) || ra.long_name || route.id),
      bus, boarding, stop: stop.id, direction: a.direction_id === 1 ? 1 : 0
    });
  }
  out.sort((x, y) => x.at - y.at || x.route.localeCompare(y.route));
  return out.slice(0, MAX_ARRIVALS * 2);  // a few spare, so some are left as the first ones pass
}

function predictionsUrl(env, stops) {
  const q = new URLSearchParams({
    "filter[stop]": stops.map((s) => s.id).join(","),
    include: "route,trip,vehicle,stop",
    sort: "departure_time",
    "fields[prediction]": "arrival_time,departure_time,direction_id,schedule_relationship,status",
    "fields[route]": "type,short_name,long_name,color,text_color",
    "fields[trip]": "headsign",
    "fields[vehicle]": "current_status",
    "fields[stop]": "name"
  });
  return base(env) + "/predictions?" + q.toString();
}

/* Read the predictions for his stops now (unless the MBTA asked us to wait). */
export async function poll(env, stops, now = Date.now()) {
  stops = cleanStops(stops);
  const key = stopsKey(stops);
  const saved = await getValue(env, "mbta_now");
  if (!stops.length) {
    if (saved) await putValue(env, "mbta_now", null);
    return null;
  }
  const backoff = await getValue(env, "mbta_backoff");
  if (backoff && now < backoff.until) return saved;
  const headers = { accept: "application/vnd.api+json", "accept-encoding": "gzip", "user-agent": USER_AGENT };
  if (env.MBTA_API_KEY) headers["x-api-key"] = env.MBTA_API_KEY;
  const same = saved && saved.key === key && saved.lastModified;
  if (same) headers["if-modified-since"] = saved.lastModified;
  const res = await fetch(predictionsUrl(env, stops), { headers });
  if (res.status === 304 && same) {
    const kept = { ...saved, at: now, arrivals: saved.arrivals.filter((x) => x.dep >= now) };
    await putValue(env, "mbta_now", kept);
    return kept;
  }
  if (res.status === 429) {
    const reset = Number(res.headers.get("x-ratelimit-reset"));
    const until = Number.isFinite(reset) && reset > 0 ? Math.max(reset * 1000, now + MIN_BACKOFF_MS) : now + MIN_BACKOFF_MS;
    await putValue(env, "mbta_backoff", { until, why: "rate" });
    throw new Error("MBTA asked to wait (429)");
  }
  if (!res.ok) throw new Error("MBTA answered " + res.status);
  const body = await res.json();
  const reading = { key, at: now, lastModified: res.headers.get("last-modified") || null, arrivals: mapPredictions(body, stops, now) };
  await putValue(env, "mbta_now", reading);
  if (backoff) await putValue(env, "mbta_backoff", null);
  return reading;
}

/* A check-in's or the mirror's reading: the saved one while it is fresh, else a new one (shared). */
export async function pollIfOld(env, stops, now = Date.now(), olderThan = FRESH_MS) {
  const saved = await getValue(env, "mbta_now");
  if (saved && saved.key === stopsKey(cleanStops(stops)) && now - saved.at >= 0 && now - saved.at < olderThan) return saved;
  return poll(env, stops, now);
}

/*
 * What goes to the board: { arrivals: [{ in, out (seconds after serverTime: arrival, departure),
 * badge, color, textColor, headsign, bus, boarding }] } soonest first, at most MAX_ARRIVALS; none
 * when the reading is for other stops or too old. The board drops one once its departure has
 * passed. An empty list means nothing is coming: the board shows its idle screen.
 */
export async function forBoard(env, stops, now = Date.now()) {
  const saved = await getValue(env, "mbta_now");
  const fresh = saved && saved.key === stopsKey(cleanStops(stops)) && now - saved.at < STALE_MS;
  const arrivals = !fresh ? [] : saved.arrivals
    .filter((x) => x.dep >= now)
    .slice(0, MAX_ARRIVALS)
    .map((x) => ({ in: Math.round((x.at - now) / 1000), out: Math.round((x.dep - now) / 1000), badge: x.badge, color: x.color, textColor: x.textColor,
      headsign: x.headsign, bus: x.bus, boarding: x.boarding }));
  return { arrivals, readAt: fresh ? new Date(saved.at).toISOString() : null };
}

/* For the phone page (step 3): whether the key is stored, when it last read, whether it is waiting. */
export async function status(env, now = Date.now()) {
  const saved = await getValue(env, "mbta_now");
  const backoff = await getValue(env, "mbta_backoff");
  return {
    key: Boolean(env.MBTA_API_KEY),
    readAt: saved ? new Date(saved.at).toISOString() : null,
    waitingUntil: backoff && now < backoff.until ? new Date(backoff.until).toISOString() : null
  };
}
