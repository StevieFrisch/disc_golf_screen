/*
 * MBTA next departures (PHONE-FEATURES.md, feature 4). Every MBTA call lives here.
 *
 * Data: the MBTA V3 API (api-v3.mbta.com), public, under the MassDOT Developers License Agreement:
 * the phone page credits MassDOT as the provider; no MBTA or MassDOT logos; nothing that suggests
 * the board is official. MBTA_API_KEY (a free key, stored by the owner as a Cloudflare secret) is
 * optional: with it 1,000 requests a minute, without it 20 a minute by IP address. This makes
 * about 3 a minute, plus one timetable read every 10 minutes.
 *
 * Settings: settings.transit.follow, his rows in his order: each { star, dirs: [{ stop, stopName,
 * route, dir (0 or 1), badge, color, textColor, to, bus }] }. A row usually has one direction; he
 * can combine several into one row (the 77 and the 96 from the same stop to Harvard): the row then
 * shows whichever leaves next. Up to MAX_FOLLOW directions in all; a stop id may be a station (it
 * covers its platforms). Up to MAX_STARS rows have a star: when more than 6 rows have something
 * coming, starred ones get a row first, then the soonest of the rest. A starred row whose next
 * departure is more than 20 minutes away is sent without its star, so a sooner row can take its place. settings.transit.order is
 * "fixed" (his order) or "soonest" (soonest on top). Older settings (one direction per entry, with
 * its own star) are read as one-direction rows.
 *
 * Each followed direction is one row on the board with its next departure. Live: the MBTA's
 * real-time predictions, one request for all his stops and lines:
 *   /predictions?filter[stop]=..&filter[route]=..&include=route,trip,vehicle,stop
 * with If-Modified-Since (a 304 does not count against the limit). When a direction has no
 * prediction at all (commuter rail before it leaves its terminal, late buses), the timetable's
 * next departure is used and shown as scheduled (dimmer, no live icon). The timetable for the next
 * SCHED_WINDOW_H hours is read every SCHED_MS (D1 "mbta_sched").
 * Read only while the board state is Transit and the board is on: when the board checks in or the
 * phone's mirror asks, if the last reading is FRESH_MS old or more (one shared reading), and by the
 * every-minute job as a fallback. A 429 answer stops all calls until the limit resets.
 *
 * Kept in D1 "mbta_now" (overwritten each time): when it was read, for which directions, the
 * answer's Last-Modified, and the departures with absolute times. The board gets them as seconds
 * after the reply's serverTime (forBoard), so it counts down by itself between check-ins.
 *
 * What is shown follows the MBTA's real-time display guidelines: the time is the arrival time, or
 * the departure time when there is none; a prediction without a departure time (the trip ends
 * here) or whose departure has passed is hidden; skipped and cancelled stops are hidden. The board
 * shows "ARR" (subway) or "NOW" (bus) at 30 s or less, and "BRD" while a subway train is stopped
 * at the platform ("boarding", decided here from the vehicle).
 *
 * Finding stops (the phone's Transit tab): stops near a place (the phone's location, rounded to
 * about 100 m and never stored), a station by name (the MBTA has no name search, so the list of
 * stations is kept in D1 "mbta_stations" for a day), a bus stop by the number on its sign, or
 * stops near a street address; then the directions that serve one stop (its route patterns), with
 * where each goes. Not stored.
 *
 * Addresses: the US Census Bureau's free geocoder (no key, US government data, no credit needed)
 * turns the typed address into a place, here on the server, never from the phone. Street
 * addresses in Massachusetts only (no landmarks); ", MA" is added when no match comes without it; an address that
 * matches several towns asks for the town. The address and its place are not stored, and only the
 * place rounded to about 100 m goes to the MBTA.
 *
 * One train (settings.transit.one = { on, list, key, view }): instead of his rows, the board follows
 * one direction from his one-train list (its own list, apart from his rows: up to MAX_ONE
 * directions; key "stop|route|dir" picks one, else the first) with a fun view: "strip" (the line as
 * a strip of 7 stations with its trains moving along it; flip when the train goes north, so it moves
 * right to left) or "platform" (a train pulling into his platform). While it is on, only that
 * direction is read (boardFollow).
 * A subway train still standing at his platform after its departure time is kept (boarding, its
 * departure HOLD_MS ahead) until the MBTA shows it has left. Then each reading also asks where that direction's trains are:
 *   /vehicles?filter[route]=..&filter[direction_id]=..   (one more request per reading, D1 "mbta_trains")
 * and, once a day, the order of its stations (D1 "mbta_line"):
 *   /route_patterns?filter[route]=..&filter[direction_id]=..&filter[stop]=..&include=representative_trip.stops
 * A train between two stations is placed by projecting its position on the line between them.
 *
 * Local testing only (needs DEV=1): MBTA_API_BASE points at a fake MBTA.
 */
import { getValue, putValue } from "./store.js";
import { forFont } from "./spotify.js";

const API = "https://api-v3.mbta.com";
export const MAX_FOLLOW = 10;
export const MAX_STARS = 6;
/* A starred row keeps its priority only while its next departure leaves within this many seconds;
   further out it can give its place to a sooner unstarred row (owner, 2026-12-16). */
export const STAR_WITHIN_S = 20 * 60;
const starNow = (row, next, now) => row.star && next.length > 0 && secs(next[0].dep, now) <= STAR_WITHIN_S;
export const NEXT_PER_ROW = 3;           // departures sent per row, so the board moves on as one leaves
export const FRESH_MS = 20 * 1000;       // a check-in reads the MBTA again when the reading is this old
export const CHECKIN_SECONDS = 20;       // how often the board checks in while it shows Transit
export const ORDERS = ["fixed", "soonest"];
export const VIEWS = ["strip", "platform"];  // one-train views: the line with its trains, or the platform
const LINE_MS = 24 * 60 * 60 * 1000;     // a line's stations are read again after a day
const WINDOW = 7;                         // stations on the line strip
const BEFORE = 4;                         // of which at most this many come before his stop
export const MAX_ONE = 10;                // directions on his one-train list
const HOLD_MS = 60 * 1000;                // a train still standing at the platform after its departure time stays this much longer
const STALE_MS = 10 * 60 * 1000;         // a reading older than this is not shown
const SCHED_MS = 10 * 60 * 1000;
const SCHED_WINDOW_H = 3;
const MIN_BACKOFF_MS = 60 * 1000;
const STOP_ID = /^[A-Za-z0-9_.:-]{1,40}$/;
const ROUTE_ID = /^[A-Za-z0-9_.:-]{1,60}$/;
const USER_AGENT = "disc-golf-scoreboard (personal LED board)";
const ROUTE_TYPES = [0, 1, 2, 3];        // light rail, subway, commuter rail, bus

/* Line badges for subway routes (3 letters fit the board's badge); commuter rail is CR; buses use their number. */
const SUBWAY_BADGE = { Red: "RED", Orange: "OR", Blue: "BL", Mattapan: "MAT", "Green-B": "GLB", "Green-C": "GLC", "Green-D": "GLD", "Green-E": "GLE" };

function base(env) {
  return env.DEV === "1" && env.MBTA_API_BASE ? env.MBTA_API_BASE.replace(/\/+$/, "") : API;
}

const color3 = (c, fallback) => Array.isArray(c) && c.length === 3 && c.every((v) => Number.isInteger(v) && v >= 0 && v <= 255) ? c.slice() : fallback;

function cleanDir(f) {
  if (!f || typeof f.stop !== "string" || !STOP_ID.test(f.stop) || typeof f.route !== "string" || !ROUTE_ID.test(f.route)) return null;
  if (f.dir !== 0 && f.dir !== 1) return null;
  return {
    stop: f.stop, stopName: String(f.stopName || f.stop).slice(0, 60), route: f.route, dir: f.dir,
    badge: forFont(String(f.badge || "?")).toUpperCase().slice(0, 3) || "?",
    color: color3(f.color, [120, 120, 120]), textColor: color3(f.textColor, [255, 255, 255]),
    to: String(f.to || "").slice(0, 60), bus: f.bus === true
  };
}

/* His rows, cleaned (settings.js calls this): at most MAX_FOLLOW directions in all, each once; at most MAX_STARS starred rows. */
export function cleanFollow(input) {
  if (!Array.isArray(input)) return [];
  const seen = new Set(), out = [];
  let stars = 0, count = 0;
  for (const item of input) {
    if (!item || typeof item !== "object") continue;
    const dirs = [];
    for (const d of Array.isArray(item.dirs) ? item.dirs : [item]) {
      const c = cleanDir(d);
      if (!c || seen.has(keyOf(c)) || count >= MAX_FOLLOW) continue;
      seen.add(keyOf(c));
      dirs.push(c);
      count++;
    }
    if (!dirs.length) continue;
    const star = item.star === true && stars < MAX_STARS;
    if (star) stars++;
    out.push({ star, dirs });
  }
  return out;
}

/* Every direction in his rows (or in a plain list of directions). */
export function allDirs(follow) {
  return (follow || []).flatMap((r) => (r && Array.isArray(r.dirs) ? r.dirs : [r]));
}

export function cleanOrder(v) { return ORDERS.includes(v) ? v : "fixed"; }

/* The one-train choice: its own list of directions (older settings without one start empty), the one shown, the view. */
export function cleanOne(v) {
  v = v && typeof v === "object" ? v : {};
  const list = [], seen = new Set();
  for (const d of Array.isArray(v.list) ? v.list : []) {
    const c = cleanDir(d);
    if (!c || seen.has(keyOf(c)) || list.length >= MAX_ONE) continue;
    seen.add(keyOf(c));
    list.push(c);
  }
  const keys = list.map(keyOf);
  return { on: v.on === true, key: keys.includes(v.key) ? v.key : keys[0] || null, view: VIEWS.includes(v.view) ? v.view : "strip", list };
}
const oneDir = (one) => (one && one.on && Array.isArray(one.list) ? one.list.map(cleanDir).filter(Boolean).find((d) => keyOf(d) === one.key) || null : null);

/* What is read for the board: the one train while it is on, else his rows. */
export function boardFollow(transit) {
  const d = transit ? oneDir(transit.one) : null;
  return d ? [{ star: false, dirs: [d] }] : (transit && transit.follow) || [];
}

const keyOf = (f) => f.stop + "|" + f.route + "|" + f.dir;
function followKey(follow) { return [...new Set(allDirs(follow).map(keyOf))].sort().join(","); }

function hexColor(hex, fallback) {
  return /^[0-9a-fA-F]{6}$/.test(hex || "") ? [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) : fallback;
}

/* A route's badge: RED, OR, BL, GLB..., CR, or the bus number (cut to 3 characters for the board). */
export function badgeFor(route) {
  const a = (route && route.attributes) || {};
  if (SUBWAY_BADGE[route.id]) return SUBWAY_BADGE[route.id];
  if (a.type === 2 || /^CR-/.test(route.id || "")) return "CR";
  return forFont(a.short_name || a.abbreviation || route.id || "?").toUpperCase().slice(0, 3);
}

function indexIncluded(body) {
  const included = new Map();
  for (const x of (body && body.included) || []) included.set(x.type + ":" + x.id, x);
  const relId = (p, name) => {
    const d = p.relationships && p.relationships[name] && p.relationships[name].data;
    return d ? d.id : null;
  };
  const rel = (p, name) => {
    const d = p.relationships && p.relationships[name] && p.relationships[name].data;
    return d ? included.get(d.type + ":" + d.id) || { id: d.id, attributes: {} } : null;
  };
  /* The followed direction a prediction or timetable entry belongs to (a station id covers its platforms). */
  const followOf = (p, follow) => {
    const a = p.attributes || {}, stopId = relId(p, "stop"), routeId = relId(p, "route");
    const stopRes = stopId ? included.get("stop:" + stopId) : null;
    const parentId = stopRes && stopRes.relationships && stopRes.relationships.parent_station && stopRes.relationships.parent_station.data
      ? stopRes.relationships.parent_station.data.id : null;
    return follow.find((f) => (f.stop === stopId || (parentId !== null && f.stop === parentId)) && f.route === routeId && f.dir === a.direction_id) || null;
  };
  return { included, rel, relId, followOf };
}

function times(a, now) {
  const dep = a.departure_time ? Date.parse(a.departure_time) : null;
  const arr = a.arrival_time ? Date.parse(a.arrival_time) : null;
  if (dep === null || !Number.isFinite(dep) || dep < now) return null;  // ends here, or already gone
  return { dep, arr, at: arr !== null && Number.isFinite(arr) ? arr : dep };
}

/*
 * The MBTA's predictions as departures: { f (stop|route|dir), at (ms), dep (ms), headsign, fullHead, boarding, live: true },
 * soonest first, hidden ones dropped, only for directions he follows.
 */
export function mapPredictions(body, follow, now) {
  follow = allDirs(follow);
  const { rel, relId, followOf } = indexIncluded(body);
  const out = [];
  for (const p of (body && body.data) || []) {
    const a = p.attributes || {};
    if (a.schedule_relationship === "SKIPPED" || a.schedule_relationship === "CANCELLED") continue;
    const f = followOf(p, follow);
    if (!f) continue;
    const route = rel(p, "route") || { id: "?", attributes: {} };
    const bus = (route.attributes || {}).type === 3;
    const trip = rel(p, "trip");
    const vehicle = rel(p, "vehicle");
    const va = (vehicle && vehicle.attributes) || {};
    const vStop = vehicle ? relId(vehicle, "stop") : null;
    const stopId = relId(p, "stop");
    const standing = !bus && va.current_status === "STOPPED_AT" && vStop !== null && vStop === stopId;
    let t = times(a, now), held = false;
    if (!t) {
      /* Past its departure time but still standing at the platform: it has not left yet. */
      const dep = a.departure_time ? Date.parse(a.departure_time) : NaN;
      if (!standing || !Number.isFinite(dep)) continue;
      const arr = a.arrival_time ? Date.parse(a.arrival_time) : null;
      t = { dep: now + HOLD_MS, arr, at: arr !== null && Number.isFinite(arr) ? Math.min(arr, now) : now };
      held = true;
    }
    /* Boarding (subway): the train is stopped at this platform, and due within 90 s or already arrived. */
    const boarding = held || (standing && (t.at - now <= 90 * 1000 || (t.arr !== null && t.arr < now && t.dep > now)));
    const head = (trip && trip.attributes && trip.attributes.headsign) || f.to || route.id;
    out.push({ f: keyOf(f), at: t.at, dep: t.dep, headsign: forFont(head), fullHead: String(head).slice(0, 80), boarding, live: true, v: vehicle ? vehicle.id : null, trip: trip ? trip.id : null });
  }
  out.sort((x, y) => x.at - y.at || x.f.localeCompare(y.f));
  return out;
}

/*
 * An arriving train stays arriving. As a train nears the platform it slows, and the MBTA's predicted
 * arrival slips later (about 1 s every 5 s), while the board counts down at full speed between
 * readings: it reached ARR, then the next reading put it back to "1 MIN" (4 times in 6 minutes of
 * real Red Line data at Porter, Harvard and Downtown Crossing). So a trip whose earlier arrival is
 * already within 30 s keeps that earlier time when a new reading says it is later, unless the new
 * time is more than 90 s away (a real delay shows again). With this, 0 roll-backs on the same data.
 */
export function keepArriving(list, before, now) {
  const prev = new Map();
  for (const x of before || []) if (x.live && x.trip) prev.set(x.f + "#" + x.trip, x.at);
  const out = list.map((x) => {
    const p = x.live && x.trip ? prev.get(x.f + "#" + x.trip) : undefined;
    return p !== undefined && p - now <= 30000 && x.at - now <= 90000 && p < x.at ? { ...x, at: p } : x;
  });
  out.sort((x, y) => x.at - y.at || x.f.localeCompare(y.f));
  return out;
}

/* The timetable as departures (live: false), the same shape. */
export function mapSchedules(body, follow, now) {
  follow = allDirs(follow);
  const { rel, followOf } = indexIncluded(body);
  const out = [];
  for (const p of (body && body.data) || []) {
    const a = p.attributes || {};
    if (a.pickup_type === 1) continue;  // no boarding here
    const t = times(a, now);
    if (!t) continue;
    const f = followOf(p, follow);
    if (!f) continue;
    const trip = rel(p, "trip");
    const head = (trip && trip.attributes && trip.attributes.headsign) || f.to || f.route;
    out.push({ f: keyOf(f), at: t.at, dep: t.dep, headsign: forFont(head), fullHead: String(head).slice(0, 80), boarding: false, live: false, trip: trip ? trip.id : null });
  }
  out.sort((x, y) => x.at - y.at || x.f.localeCompare(y.f));
  return out;
}

const ids = (follow, field) => [...new Set(allDirs(follow).map((f) => f[field]))].join(",");

function predictionsUrl(env, follow) {
  const q = new URLSearchParams({
    "filter[stop]": ids(follow, "stop"),
    "filter[route]": ids(follow, "route"),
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

/* Boston's service day and clock for the timetable: before 3 AM counts as the day before (hours 24 to 26). */
export function serviceClock(now) {
  const part = (ms) => {
    const o = {};
    for (const x of new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(ms))) o[x.type] = x.value;
    return o;
  };
  const p = part(now);
  let hour = Number(p.hour) % 24, date = p.year + "-" + p.month + "-" + p.day;
  if (hour < 3) {
    const y = part(now - 24 * 3600 * 1000);
    date = y.year + "-" + y.month + "-" + y.day;
    hour += 24;
  }
  const two = (n) => String(n).padStart(2, "0");
  return { date, min: two(hour) + ":" + p.minute, max: two(hour + SCHED_WINDOW_H) + ":" + p.minute };
}

function schedulesUrl(env, follow, now) {
  const c = serviceClock(now);
  const q = new URLSearchParams({
    "filter[stop]": ids(follow, "stop"),
    "filter[route]": ids(follow, "route"),
    "filter[date]": c.date, "filter[min_time]": c.min, "filter[max_time]": c.max,
    include: "trip,stop",
    sort: "departure_time",
    "fields[schedule]": "arrival_time,departure_time,direction_id,pickup_type",
    "fields[trip]": "headsign",
    "fields[stop]": "name"
  });
  return base(env) + "/schedules?" + q.toString();
}

function headersFor(env) {
  const h = { accept: "application/vnd.api+json", "accept-encoding": "gzip", "user-agent": USER_AGENT };
  if (env.MBTA_API_KEY) h["x-api-key"] = env.MBTA_API_KEY;
  return h;
}

async function rateLimited(env, res, now) {
  const reset = Number(res.headers.get("x-ratelimit-reset"));
  const until = Number.isFinite(reset) && reset > 0 ? Math.max(reset * 1000, now + MIN_BACKOFF_MS) : now + MIN_BACKOFF_MS;
  await putValue(env, "mbta_backoff", { until, why: "rate" });
}

/* The timetable for the next hours, read again every SCHED_MS or when what he follows changes. */
async function pollSchedules(env, follow, key, now) {
  const saved = await getValue(env, "mbta_sched");
  if (saved && saved.key === key && now - saved.at >= 0 && now - saved.at < SCHED_MS) return saved;
  const res = await fetch(schedulesUrl(env, follow, now), { headers: headersFor(env) });
  if (res.status === 429) { await rateLimited(env, res, now); throw new Error("MBTA asked to wait (429)"); }
  if (!res.ok) throw new Error("MBTA timetable answered " + res.status);
  /* At most a few per direction: enough until the next reading. */
  const all = mapSchedules(await res.json(), follow, now), per = new Map(), list = [];
  for (const x of all) {
    const n = per.get(x.f) || 0;
    if (n < 6) { per.set(x.f, n + 1); list.push(x); }
  }
  const reading = { key, at: now, list };
  await putValue(env, "mbta_sched", reading);
  return reading;
}

/* The stations of one direction, in order (its most typical pattern through his stop), read once a day. */
export function mapLine(body, d) {
  const inc = new Map();
  for (const x of (body && body.included) || []) inc.set(x.type + ":" + x.id, x);
  const pats = ((body && body.data) || []).slice().sort((a, b) => ((a.attributes || {}).typicality || 9) - ((b.attributes || {}).typicality || 9));
  for (const p of pats) {
    const tr = p.relationships && p.relationships.representative_trip && p.relationships.representative_trip.data;
    const trip = tr ? inc.get("trip:" + tr.id) : null;
    const ss = trip && trip.relationships && trip.relationships.stops && trip.relationships.stops.data;
    if (!ss || !ss.length) continue;
    const stops = ss.map((s) => {
      const x = inc.get("stop:" + s.id) || { attributes: {}, relationships: {} };
      const a = x.attributes || {}, par = x.relationships && x.relationships.parent_station && x.relationships.parent_station.data;
      return { id: s.id, parent: par ? par.id : null, name: String(a.name || s.id), lat: Number(a.latitude), lon: Number(a.longitude) };
    });
    if (stops.some((s) => s.id === d.stop || s.parent === d.stop)) return stops;
  }
  return [];
}

/* Where that direction's trains are: { id, stop, status, lat, lon }. */
export function mapTrains(body) {
  return ((body && body.data) || []).map((v) => {
    const a = v.attributes || {}, s = v.relationships && v.relationships.stop && v.relationships.stop.data;
    return { id: v.id, stop: s ? s.id : null, status: a.current_status || "", lat: Number(a.latitude), lon: Number(a.longitude) };
  }).filter((t) => t.stop);
}

async function pollOne(env, d, now) {
  const k = keyOf(d);
  let line = await getValue(env, "mbta_line");
  if (!line || line.key !== k || !(now - line.at >= 0 && now - line.at < LINE_MS)) {
    const q = new URLSearchParams({ "filter[route]": d.route, "filter[direction_id]": String(d.dir), "filter[stop]": d.stop,
      include: "representative_trip.stops", "fields[route_pattern]": "typicality", "fields[trip]": "headsign", "fields[stop]": "name,latitude,longitude" });
    const res = await fetch(base(env) + "/route_patterns?" + q.toString(), { headers: headersFor(env) });
    if (res.status === 429) { await rateLimited(env, res, now); throw new Error("MBTA asked to wait (429)"); }
    if (!res.ok) throw new Error("MBTA line answered " + res.status);
    line = { key: k, at: now, stops: mapLine(await res.json(), d) };
    await putValue(env, "mbta_line", line);
  }
  const q = new URLSearchParams({ "filter[route]": d.route, "filter[direction_id]": String(d.dir), "fields[vehicle]": "current_status,latitude,longitude" });
  const res = await fetch(base(env) + "/vehicles?" + q.toString(), { headers: headersFor(env) });
  if (res.status === 429) { await rateLimited(env, res, now); throw new Error("MBTA asked to wait (429)"); }
  if (!res.ok) throw new Error("MBTA trains answered " + res.status);
  await putValue(env, "mbta_trains", { key: k, at: now, list: mapTrains(await res.json()) });
}

/* Read the predictions for what he follows now (unless the MBTA asked us to wait), and the timetable when it is due. */
export async function poll(env, follow, now = Date.now(), one = null) {
  follow = cleanFollow(follow);
  const key = followKey(follow);
  const saved = await getValue(env, "mbta_now");
  if (!follow.length) {
    if (saved) await putValue(env, "mbta_now", null);
    return null;
  }
  const backoff = await getValue(env, "mbta_backoff");
  if (backoff && now < backoff.until) return saved;
  const headers = headersFor(env);
  const same = saved && saved.key === key && saved.lastModified;
  if (same) headers["if-modified-since"] = saved.lastModified;
  const res = await fetch(predictionsUrl(env, follow), { headers });
  let reading;
  if (res.status === 304 && same) {
    reading = { ...saved, at: now, arrivals: saved.arrivals.filter((x) => x.dep >= now) };
  } else if (res.status === 429) {
    await rateLimited(env, res, now);
    throw new Error("MBTA asked to wait (429)");
  } else if (!res.ok) {
    throw new Error("MBTA answered " + res.status);
  } else {
    reading = { key, at: now, lastModified: res.headers.get("last-modified") || null,
      arrivals: keepArriving(mapPredictions(await res.json(), follow, now), saved && saved.key === key ? saved.arrivals : [], now) };
  }
  await putValue(env, "mbta_now", reading);
  if (backoff) await putValue(env, "mbta_backoff", null);
  await pollSchedules(env, follow, key, now).catch((err) => console.warn("mbta timetable failed:", err.message));
  const d = oneDir(one);
  if (d) await pollOne(env, d, now).catch((err) => console.warn("mbta trains failed:", err.message));
  return reading;
}

/* A check-in's or the mirror's reading: the saved one while it is fresh, else a new one (shared). */
export async function pollIfOld(env, follow, now = Date.now(), olderThan = FRESH_MS, one = null) {
  const saved = await getValue(env, "mbta_now");
  if (saved && saved.key === followKey(cleanFollow(follow)) && now - saved.at >= 0 && now - saved.at < olderThan) return saved;
  return poll(env, follow, now, one);
}

/*
 * His rows, in his order: each row's next NEXT_PER_ROW departures across its directions. A
 * direction gives its live predictions, or the timetable when it has no prediction at all.
 */
async function rows(env, follow, now, keyFollow = null) {
  follow = cleanFollow(follow);
  const key = followKey(keyFollow || follow);
  const saved = await getValue(env, "mbta_now");
  const fresh = saved && saved.key === key && now - saved.at < STALE_MS;
  const sched = await getValue(env, "mbta_sched");
  const timetable = fresh && sched && sched.key === key ? sched.list : [];
  const live = fresh ? saved.arrivals : [];
  return {
    readAt: fresh ? new Date(saved.at).toISOString() : null,
    rows: follow.map((row) => {
      const next = [];
      for (const d of row.dirs) {
        const k = keyOf(d), have = live.filter((x) => x.f === k && x.dep >= now);
        for (const x of have.length ? have : timetable.filter((x) => x.f === k && x.dep >= now)) next.push({ ...x, d });
      }
      next.sort((x, y) => x.at - y.at || x.f.localeCompare(y.f));
      return { row, next: next.slice(0, NEXT_PER_ROW) };
    })
  };
}

const secs = (ms, now) => Math.round((ms - now) / 1000);
const lineOf = (d) => ({ badge: d.badge, color: d.color, textColor: d.textColor, bus: d.bus });

/*
 * The board's line colors (owner, 2026-12-17, picked by eye on the LEDs on the phone's Colors page,
 * palette.js): the MBTA's own colors as he wants them on the board. Only the board's replies use
 * them; the phone keeps the MBTA's colors. The Blue Line and the Silver Line he kept as they were.
 */
export const BOARD_LINE_COLORS = {
  "218,41,28": [255, 0, 0],     // Red Line and Mattapan (#DA291C)
  "237,139,0": [255, 100, 0],   // Orange Line (#ED8B00)
  "0,132,61": [0, 255, 0],      // Green Line (#00843D)
  "128,39,108": [180, 0, 200],  // Commuter Rail (#80276C)
  "255,199,44": [255, 220, 0]   // Bus (#FFC72C)
};
export function boardColor(c) {
  const picked = Array.isArray(c) ? BOARD_LINE_COLORS[c.join(",")] : null;
  return picked ? picked.slice() : c;
}
const boardLineOf = (d) => ({ ...lineOf(d), color: boardColor(d.color) });

/*
 * What goes to the board: { order, rows: [{ badge, color, textColor, bus (its first direction's),
 * star, next: [{ in, out (seconds after serverTime: arrival, departure), headsign, live, boarding,
 * badge, color, textColor, bus (that departure's line) }] }] } in his order. The board picks at
 * most 6 rows with something coming (starred first, then the soonest) and drops a departure once it
 * has passed. No row with anything coming: the idle screen.
 */
export async function forBoard(env, follow, order, now = Date.now()) {
  const r = await rows(env, follow, now);
  return {
    order: cleanOrder(order), readAt: r.readAt,
    rows: r.rows.map(({ row, next }) => ({ ...boardLineOf(row.dirs[0]), star: starNow(row, next, now),
      next: next.map((x) => ({ in: secs(x.at, now), out: secs(x.dep, now), headsign: x.headsign, live: x.live, boarding: x.boarding, ...boardLineOf(x.d) })) }))
  };
}

/*
 * Short names for the one-train screens (owner: never the word "station"): the street of a bus
 * stop (the part before " @ ", " opp ", " before ", " after ", " at " or " near "), Massachusetts as MASS, Avenue as AVE, Street as ST, no "Station"/"Sta", and
 * for a destination no " via ..." tail. "Massachusetts Ave @ Porter Red Line Sta" MASS AVE,
 * "Harvard Station" HARVARD.
 */
export function shortName(name, isStop) {
  let s = forFont(String(name || "")).toUpperCase();
  if (isStop) s = s.split(/ (?:@|OPP|OPPOSITE|BEFORE|AFTER|AT|NEAR) /)[0];
  else s = s.split(" VIA ")[0];
  s = s.replace(/\bMASSACHUSETTS\b/g, "MASS").replace(/\bAVENUE\b/g, "AVE").replace(/\bSTREET\b/g, "ST")
    .replace(/\b(STATION|STA)\b\.?/g, "").replace(/\s+/g, " ").trim();
  return s || forFont(String(name || "")).toUpperCase();
}

/* Three letters for a station on the strip: "Kendall/MIT" KEN, "JFK/UMass" JFK. */
export function stationCode(name) {
  return forFont(String(name || "")).replace(/[^A-Za-z0-9]/g, "").slice(0, 3).toUpperCase() || "?";
}

/* Where a train is on the line, in stations from the first (1.5: halfway from the second to the third); null when not on it. */
export function trainPlace(stops, t) {
  const k = stops.findIndex((s) => s.id === t.stop);
  if (k < 0) return null;
  if (t.status === "STOPPED_AT" || k === 0) return k;
  const a = stops[k - 1], b = stops[k];
  const dx = b.lon - a.lon, dy = b.lat - a.lat, len = dx * dx + dy * dy;
  let f = len > 0 && Number.isFinite(t.lat) && Number.isFinite(t.lon) ? ((t.lon - a.lon) * dx + (t.lat - a.lat) * dy) / len : 0.5;
  f = Math.min(0.95, Math.max(0.05, Number.isFinite(f) ? f : 0.5));
  return k - 1 + f;
}

/*
 * The one-train part of the board's reply: { view, stop, to, stations: [codes], here (its index),
 * trains: [{ p (hundredths of a station from the first shown, may be below 0), go (seconds until it
 * is at his stop, or null), mine (the next departure's train) }] }. The departures are the reply's
 * single row. Without the stations (not read yet): no stations and no trains.
 */
async function oneFor(env, d, one, next, now) {
  const out = { view: one.view, stop: shortName(d.stopName, true), to: shortName(d.to || "", false), stations: [], here: 0, trains: [] };
  const k = keyOf(d);
  const line = await getValue(env, "mbta_line");
  if (!line || line.key !== k || !line.stops.length) return out;
  const stops = line.stops, here = stops.findIndex((s) => s.id === d.stop || s.parent === d.stop);
  if (here < 0) return out;
  const start = Math.max(0, Math.min(here - BEFORE, stops.length - WINDOW)), end = Math.min(stops.length, start + WINDOW);
  out.stations = stops.slice(start, end).map((s) => stationCode(s.name));
  out.here = here - start;
  out.more = { before: start > 0, after: end < stops.length };
  /* Going north (the last station shown is further north than the first): the board draws it right to left. */
  const a = stops[start], z = stops[end - 1];
  if (Number.isFinite(a.lat) && Number.isFinite(z.lat) && z.lat > a.lat) out.flip = true;
  const tr = await getValue(env, "mbta_trains");
  if (!tr || tr.key !== k || !(now - tr.at >= 0 && now - tr.at < STALE_MS)) return out;
  const first = next.find((x) => x.live && x.v);
  for (const t of tr.list) {
    const at = trainPlace(stops, t);
    if (at === null || at < start - 1.5 || at > end - 0.5) continue;
    const pred = t.id ? next.find((x) => x.live && x.v === t.id) : null;
    out.trains.push({ p: Math.round((at - start) * 100), go: pred && at < here ? Math.max(0, secs(pred.at, now)) : null, mine: Boolean(first && first.v === t.id) });
  }
  out.trains.sort((a, b) => a.p - b.p);
  return out;
}

/* The board's reply in one-train mode: his chosen direction as the single row, plus the view's part. */
export async function forBoardOne(env, one, now = Date.now()) {
  const d = oneDir(one);
  if (!d) return null;
  const r = await rows(env, [{ star: false, dirs: [d] }], now);
  const next = r.rows[0].next;
  return {
    order: "fixed", readAt: r.readAt,
    rows: [{ ...boardLineOf(d), star: false, next: next.map((x) => ({ in: secs(x.at, now), out: secs(x.dep, now), headsign: x.headsign, live: x.live, boarding: x.boarding,
      trip: x.trip ? String(x.trip).slice(0, 40) : null, ...boardLineOf(x.d) })) }],
    one: await oneFor(env, d, one, next, now)
  };
}

/* The phone's "Next departures": the same rows with their directions, full destinations and stop names. */
export async function forPhone(env, follow, order, now = Date.now()) {
  const r = await rows(env, follow, now);
  return {
    order: cleanOrder(order), readAt: r.readAt,
    rows: r.rows.map(({ row, next }) => ({ star: starNow(row, next, now),
      dirs: row.dirs.map((d) => ({ ...lineOf(d), to: d.to, stop: d.stopName })),
      next: next.map((x) => ({ in: secs(x.at, now), out: secs(x.dep, now), headsign: x.fullHead || x.headsign, live: x.live, boarding: x.boarding,
        ...lineOf(x.d), stop: x.d.stopName })) }))
  };
}

/* ---------- finding stops (phone) ---------- */

export const MBTA_AREA = { latMin: 41.0, latMax: 43.5, lonMin: -72.5, lonMax: -69.5 };
const NEAR_RADIUS = 0.006;   // degrees, about 400 to 650 m
const NEAR_MOST = 15;
const STATIONS_MS = 24 * 60 * 60 * 1000;

async function get(env, path, now) {
  const backoff = await getValue(env, "mbta_backoff");
  if (backoff && now < backoff.until) { const e = new Error("waiting"); e.kind = "busy"; throw e; }
  const headers = { accept: "application/vnd.api+json", "accept-encoding": "gzip", "user-agent": USER_AGENT };
  if (env.MBTA_API_KEY) headers["x-api-key"] = env.MBTA_API_KEY;
  const res = await fetch(base(env) + path, { headers });
  if (res.status === 404) return null;
  if (res.status === 429) {
    await putValue(env, "mbta_backoff", { until: now + MIN_BACKOFF_MS, why: "rate" });
    const e = new Error("429"); e.kind = "busy"; throw e;
  }
  if (!res.ok) { const e = new Error("MBTA answered " + res.status); e.kind = "down"; throw e; }
  return res.json();
}

function meters(lat1, lon1, lat2, lon2) {
  const k = Math.PI / 180, x = (lon2 - lon1) * k * Math.cos(((lat1 + lat2) / 2) * k), y = (lat2 - lat1) * k;
  return Math.round(Math.sqrt(x * x + y * y) * 6371000);
}

const KINDS = { 0: "Light rail", 1: "Subway", 2: "Commuter rail", 3: "Bus" };

const inArea = (lat, lon) => lat >= MBTA_AREA.latMin && lat <= MBTA_AREA.latMax && lon >= MBTA_AREA.lonMin && lon <= MBTA_AREA.lonMax;

/* Stops near a place: stations (their platforms grouped) and bus stops, nearest first. Distances
   are from the place given; only the place rounded to about 100 m goes to the MBTA. */
export async function nearby(env, lat, lon, now = Date.now()) {
  const exact = [Number(lat), Number(lon)];
  const rLat = Math.round(exact[0] * 1000) / 1000, rLon = Math.round(exact[1] * 1000) / 1000;
  if (!inArea(rLat, rLon)) { const e = new Error("outside"); e.kind = "outside"; throw e; }
  [lat, lon] = exact;
  const q = new URLSearchParams({ "filter[latitude]": String(rLat), "filter[longitude]": String(rLon), "filter[radius]": String(NEAR_RADIUS),
    "filter[route_type]": "0,1,2,3", include: "parent_station", "fields[stop]": "name,latitude,longitude,platform_name,vehicle_type" });
  const body = await get(env, "/stops?" + q.toString(), now);
  const parents = new Map(((body && body.included) || []).map((x) => [x.id, x]));
  const places = new Map();
  for (const s of (body && body.data) || []) {
    const a = s.attributes || {};
    const pd = s.relationships && s.relationships.parent_station && s.relationships.parent_station.data;
    const parent = pd ? parents.get(pd.id) : null;
    const id = parent ? parent.id : s.id;
    const d = meters(lat, lon, Number(a.latitude), Number(a.longitude));
    const kind = parent ? "station" : "stop";
    const was = places.get(id);
    if (!was || d < was.distance) {
      places.set(id, { id, name: String((parent ? parent.attributes.name : a.name) || id).slice(0, 60), kind,
        detail: parent ? "Station" : (KINDS[a.vehicle_type] || "Stop") + " stop " + s.id, distance: Number.isFinite(d) ? d : null });
    }
  }
  return { places: [...places.values()].sort((x, y) => (x.distance ?? 1e9) - (y.distance ?? 1e9)).slice(0, NEAR_MOST) };
}

/* Subway, light rail and commuter rail stations (kept a day): [{ id, name }]. */
async function stations(env, now) {
  const saved = await getValue(env, "mbta_stations");
  if (saved && now - saved.at < STATIONS_MS && Array.isArray(saved.list)) return saved.list;
  const body = await get(env, "/stops?" + new URLSearchParams({ "filter[route_type]": "0,1,2", include: "parent_station", "fields[stop]": "name" }).toString(), now);
  const seen = new Map();
  for (const p of (body && body.included) || []) if (p.type === "stop") seen.set(p.id, String((p.attributes && p.attributes.name) || p.id).slice(0, 60));
  const list = [...seen].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  if (list.length) await putValue(env, "mbta_stations", { at: now, list });
  return list;
}

const fold = (t) => String(t).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const CENSUS = "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress";

/* A street address as a place in the MBTA area: { address (as the Census matched it), lat, lon }, or null. */
export async function geocode(env, text) {
  const ask = async (t) => {
    const q = new URLSearchParams({ address: t, benchmark: "Public_AR_Current", format: "json" });
    let res;
    try {
      res = await fetch(CENSUS + "?" + q.toString(), { headers: { accept: "application/json", "user-agent": USER_AGENT }, signal: AbortSignal.timeout(10000) });
    } catch (err) { const e = new Error("address lookup: " + err.message); e.kind = "geo"; throw e; }
    if (!res.ok) { const e = new Error("address lookup answered " + res.status); e.kind = "geo"; throw e; }
    const body = await res.json();
    const seen = new Map();
    for (const m of (body && body.result && body.result.addressMatches) || []) {
      const lat = Number(m.coordinates && m.coordinates.y), lon = Number(m.coordinates && m.coordinates.x);
      /* Massachusetts addresses only (the MBTA area's box reaches into New Hampshire). */
      const inMa = /, MA(,|$)/.test(String(m.matchedAddress || "")) || (m.addressComponents && m.addressComponents.state === "MA");
      if (Number.isFinite(lat) && Number.isFinite(lon) && inArea(lat, lon) && inMa) seen.set(String(m.matchedAddress || t), { address: String(m.matchedAddress || t).slice(0, 100), lat, lon });
    }
    return [...seen.values()];
  };
  let found = await ask(text);
  if (!found.length && !/\b(ma|mass|massachusetts)\b/i.test(text)) found = await ask(text + ", MA");
  if (found.length > 1) { const e = new Error("several"); e.kind = "several"; throw e; }
  return found[0] || null;
}

/* Words and a number: maybe a street address ("12 Elm St, Somerville"). */
const looksLikeAddress = (t) => /\d/.test(t) && /[a-z]{2}/i.test(t);

/*
 * A bus stop by its number, stops near a street address, or a station by name (every word typed
 * must start a word of its name). An address answers { places, from: the matched address }.
 */
export async function find(env, text, now = Date.now()) {
  text = String(text || "").trim().slice(0, 100);
  if (/^\d{1,8}$/.test(text)) {
    const body = await get(env, "/stops/" + text + "?" + new URLSearchParams({ "fields[stop]": "name,vehicle_type,location_type" }).toString(), now);
    if (!body || !body.data) return { places: [] };
    const a = body.data.attributes || {};
    return { places: [{ id: body.data.id, name: String(a.name || text).slice(0, 60), kind: "stop", detail: (KINDS[a.vehicle_type] || "Stop") + " stop " + body.data.id, distance: null }] };
  }
  if (looksLikeAddress(text)) {
    const place = await geocode(env, text);
    if (place) return { ...(await nearby(env, place.lat, place.lon, now)), from: place.address };
  }
  const words = fold(text).split(" ").filter(Boolean);
  if (!words.length) return { places: [] };
  const list = await stations(env, now);
  const places = list.filter((s) => {
    const name = fold(s.name).split(" ");
    return words.every((w) => name.some((n) => n.startsWith(w)));
  }).slice(0, 10).map((s) => ({ id: s.id, name: s.name, kind: "station", detail: "Station", distance: null }));
  return { places };
}

/*
 * The directions that serve one stop: [{ route, dir, badge, color, textColor, name, to, bus }], from
 * its route patterns (typical ones only: no detours or shuttles), subway first, then commuter rail, then buses.
 */
export async function stopLines(env, id, now = Date.now()) {
  if (typeof id !== "string" || !STOP_ID.test(id)) { const e = new Error("bad"); e.kind = "bad"; throw e; }
  const stop = await get(env, "/stops/" + encodeURIComponent(id) + "?" + new URLSearchParams({ "fields[stop]": "name" }).toString(), now);
  if (!stop || !stop.data) return null;
  const body = await get(env, "/route_patterns?" + new URLSearchParams({ "filter[stop]": id, include: "route",
    "fields[route_pattern]": "direction_id,typicality",
    "fields[route]": "type,short_name,long_name,color,text_color,direction_destinations,direction_names,sort_order" }).toString(), now);
  const routes = new Map();
  for (const r of (body && body.included) || []) if (r.type === "route") routes.set(r.id, r);
  const seen = new Map();
  for (const p of (body && body.data) || []) {
    const a = p.attributes || {};
    const rd = p.relationships && p.relationships.route && p.relationships.route.data;
    const r = rd && routes.get(rd.id);
    if (!r || !(a.typicality >= 1 && a.typicality <= 3) || (a.direction_id !== 0 && a.direction_id !== 1)) continue;
    const ra = r.attributes || {};
    if (!ROUTE_TYPES.includes(ra.type)) continue;
    const k = r.id + "|" + a.direction_id;
    if (seen.has(k)) continue;
    const d = a.direction_id;
    seen.set(k, {
      route: r.id, dir: d, badge: badgeFor(r), color: hexColor(ra.color, [120, 120, 120]), textColor: hexColor(ra.text_color, [255, 255, 255]),
      name: ra.type === 3 ? ("Bus " + (ra.short_name || r.id)) : (ra.long_name || r.id),
      to: String((ra.direction_destinations && ra.direction_destinations[d]) || (ra.direction_names && ra.direction_names[d]) || (d ? "Inbound" : "Outbound")),
      bus: ra.type === 3, sort: [ra.type === 3 ? 2 : ra.type === 2 ? 1 : 0, Number(ra.sort_order) || 0, d]
    });
  }
  const list = [...seen.values()].sort((x, y) => x.sort[0] - y.sort[0] || x.sort[1] - y.sort[1] || x.sort[2] - y.sort[2])
    .map(({ sort, ...rest }) => rest);
  return { id: stop.data.id, name: String((stop.data.attributes && stop.data.attributes.name) || id).slice(0, 60), directions: list };
}

/* For the phone page: whether the key is stored, when it last read, whether it is waiting. */
export async function status(env, now = Date.now()) {
  const saved = await getValue(env, "mbta_now");
  const backoff = await getValue(env, "mbta_backoff");
  return {
    key: Boolean(env.MBTA_API_KEY),
    readAt: saved ? new Date(saved.at).toISOString() : null,
    waitingUntil: backoff && now < backoff.until ? new Date(backoff.until).toISOString() : null
  };
}
