/*
 * MBTA next departures (server/src/mbta.js) against a fake MBTA and a fake database: cleaning the
 * directions he follows, turning predictions and the timetable into departures (the MBTA's display
 * rules: which time, what is hidden, boarding), one request for all of them, If-Modified-Since,
 * one shared reading, waiting after a 429, one row per direction for the board (live, else
 * scheduled), finding stops and their directions, and that the API key never leaves the server.
 * The fixture mbta-predictions-downtown-crossing.json is a real MBTA answer (Data: MassDOT),
 * trimmed to 10 predictions.
 * Run from the repo root:  node server/tests/test_mbta.mjs
 */
import * as mbta from "../src/mbta.js";
import { cleanSettings, defaultSettings, BOARD_STATES } from "../src/settings.js";
import { readFileSync } from "fs";

const REAL = JSON.parse(readFileSync(new URL("./fixtures/mbta-predictions-downtown-crossing.json", import.meta.url), "utf8"));

let failures = 0;
let count = 0;
async function check(name, fn) {
  count++;
  try {
    await fn();
    console.log("PASS  " + name);
  } catch (err) {
    failures++;
    console.log("FAIL  " + name + "\n      " + (err && err.message));
  }
}
function eq(a, b, what) {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((what || "value") + ": wanted " + JSON.stringify(b) + ", got " + JSON.stringify(a));
}

function fakeDb() {
  const rows = new Map();
  return {
    rows,
    prepare() {
      return {
        bind(...args) {
          return {
            first: async () => (rows.has(args[0]) ? { value: rows.get(args[0]) } : null),
            run: async () => { rows.set(args[0], args[1]); }
          };
        }
      };
    }
  };
}
const KEY = "test-mbta-key-0000";
const env0 = (extra = {}) => ({ DB: fakeDb(), DEV: "1", MBTA_API_BASE: "http://fake-mbta.test", MBTA_API_KEY: KEY, ...extra });

const T0 = Date.parse("2026-12-16T08:00:00-05:00");
const iso = (ms) => new Date(ms).toISOString();

/* A made-up MBTA answer: predictions with their routes, trips, vehicles and stops. */
function answer(preds) {
  const included = [
    { type: "route", id: "Red", attributes: { type: 1, short_name: "", long_name: "Red Line", color: "DA291C", text_color: "FFFFFF" } },
    { type: "route", id: "Orange", attributes: { type: 1, short_name: "", long_name: "Orange Line", color: "ED8B00", text_color: "FFFFFF" } },
    { type: "route", id: "Green-B", attributes: { type: 0, short_name: "B", long_name: "Green Line B", color: "00843D", text_color: "FFFFFF" } },
    { type: "route", id: "39", attributes: { type: 3, short_name: "39", long_name: "Forest Hills - Back Bay", color: "FFC72C", text_color: "000000" } },
    { type: "route", id: "741", attributes: { type: 3, short_name: "SL1", long_name: "Logan Airport - South Station", color: "7C878E", text_color: "FFFFFF" } },
    { type: "stop", id: "70077", attributes: { name: "Downtown Crossing" }, relationships: { parent_station: { data: { type: "stop", id: "place-dwnxg" } } } },
    { type: "stop", id: "70078", attributes: { name: "Downtown Crossing" }, relationships: { parent_station: { data: { type: "stop", id: "place-dwnxg" } } } },
    { type: "stop", id: "1234", attributes: { name: "Washington St @ Temple Pl" }, relationships: { parent_station: { data: null } } }
  ];
  const data = preds.map((p, i) => {
    const trip = "trip-" + i, vehicle = p.vehicle ? "veh-" + i : null;
    included.push({ type: "trip", id: trip, attributes: { headsign: p.headsign || "Alewife" } });
    if (vehicle) included.push({ type: "vehicle", id: vehicle, attributes: { current_status: p.vehicle[0] }, relationships: { stop: { data: { type: "stop", id: p.vehicle[1] } } } });
    return {
      type: "prediction", id: "p" + i,
      attributes: { arrival_time: p.arr == null ? null : iso(p.arr), departure_time: p.dep == null ? null : iso(p.dep),
        direction_id: p.dir || 0, schedule_relationship: p.rel || null, status: null },
      relationships: { route: { data: { type: "route", id: p.route || "Red" } }, stop: { data: { type: "stop", id: p.stop || "70077" } },
        trip: { data: { type: "trip", id: trip } }, vehicle: { data: vehicle ? { type: "vehicle", id: vehicle } : null } }
    };
  });
  return { data, included };
}

/* Fake MBTA: answers /predictions from state.body; honors If-Modified-Since; can answer 429. */
function fakeMbta() {
  const state = { body: answer([]), lastModified: "Wed, 16 Dec 2026 13:00:00 GMT", status: 200, reset: null, paths: {} };
  const log = [];
  const fake = async (url, init = {}) => {
    const u = new URL(url);
    log.push({ host: u.host, path: u.pathname, query: Object.fromEntries(u.searchParams), headers: init.headers || {} });
    if (state.status === 429) return new Response("{}", { status: 429, headers: state.reset ? { "x-ratelimit-reset": String(state.reset) } : {} });
    if (u.pathname !== "/predictions") {
      const body = state.paths[u.pathname] && state.paths[u.pathname](u.searchParams);
      return body ? new Response(JSON.stringify(body), { status: 200 }) : new Response(JSON.stringify({ errors: [{ status: "404" }] }), { status: 404 });
    }
    if (state.status === 429) return new Response("{}", { status: 429, headers: state.reset ? { "x-ratelimit-reset": String(state.reset) } : {} });
    if ((init.headers || {})["if-modified-since"] === state.lastModified) return new Response(null, { status: 304 });
    return new Response(JSON.stringify(state.body), { status: 200, headers: { "content-type": "application/vnd.api+json", "last-modified": state.lastModified } });
  };
  fake.state = state;
  fake.log = log;
  return fake;
}

/* What he follows: one direction of one line at one stop. */
const fol = (stop, route, dir, extra = {}) => ({ stop, stopName: stop === "1234" ? "Temple Pl" : "Downtown Crossing", route, dir, badge: route.slice(0, 3).toUpperCase(),
  color: [1, 2, 3], textColor: [255, 255, 255], to: "Somewhere", ...extra });
const RED0 = fol("place-dwnxg", "Red", 0, { badge: "RED", to: "Ashmont/Braintree" }), RED1 = fol("place-dwnxg", "Red", 1, { badge: "RED", to: "Alewife" });
const OR1 = fol("place-dwnxg", "Orange", 1, { badge: "OR" }), B39 = fol("1234", "39", 1, { badge: "39", bus: true });
const DTX = [RED0, RED1];
const S = 1000;

/* A made-up timetable answer (the shape of /schedules). */
function timetable(rows) {
  const included = [
    { type: "stop", id: "70077", attributes: { name: "Downtown Crossing" }, relationships: { parent_station: { data: { type: "stop", id: "place-dwnxg" } } } },
    { type: "stop", id: "1234", attributes: { name: "Washington St @ Temple Pl" }, relationships: { parent_station: { data: null } } }
  ];
  const data = rows.map((r, i) => {
    included.push({ type: "trip", id: "st-" + i, attributes: { headsign: r.headsign || "Timetable" } });
    return { type: "schedule", id: "s" + i, attributes: { arrival_time: r.arr == null ? null : iso(r.arr), departure_time: r.dep == null ? null : iso(r.dep),
      direction_id: r.dir || 0, pickup_type: r.pickup || 0 },
      relationships: { route: { data: { type: "route", id: r.route || "Red" } }, stop: { data: { type: "stop", id: r.stop || "70077" } }, trip: { data: { type: "trip", id: "st-" + i } } } };
  });
  return { data, included };
}
const predictionCalls = (fake) => fake.log.filter((x) => x.path === "/predictions");

/* ---------- settings ---------- */

await check("following: rows of directions; at most 10 directions in all, each once; at most 6 starred rows; order kept; old flat entries read as rows", async () => {
  const many = Array.from({ length: 14 }, (_, i) => fol("stop" + i, "Red", i % 2, { star: true }));
  const got = mbta.cleanFollow([...many.slice(0, 2), many[0], fol("bad id", "Red", 0), fol("x", "Red", 2), ...many.slice(2)]);
  eq(got.length, 10);
  eq(got.map((r) => r.dirs[0].stop), many.slice(0, 10).map((f) => f.stop));
  eq(got.filter((r) => r.star).length, 6);
  eq(got[0], { star: true, dirs: [{ stop: "stop0", stopName: "Downtown Crossing", route: "Red", dir: 0, badge: "RED", color: [1, 2, 3], textColor: [255, 255, 255], to: "Somewhere", bus: false }] });
  const rows = mbta.cleanFollow([{ star: true, dirs: [fol("a", "77", 0), fol("a", "96", 0), fol("a", "77", 0)] }, { dirs: [fol("a", "96", 0)] }, { dirs: [] },
    { star: true, dirs: Array.from({ length: 12 }, (_, i) => fol("b" + i, "Red", 0)) }]);
  eq(rows.map((r) => [r.star, r.dirs.map((d) => d.stop + d.route)]), [[true, ["a77", "a96"]], [true, ["b0Red", "b1Red", "b2Red", "b3Red", "b4Red", "b5Red", "b6Red", "b7Red"]]],
    "repeats and empty rows dropped, 10 directions in all");
  eq(mbta.cleanFollow([fol("a", "Red", 0, { badge: "Café", color: [300, 0, 0], textColor: "white" })])[0].dirs[0].badge, "CAF");
  eq(mbta.cleanFollow([fol("a", "Red", 0, { color: [300, 0, 0] })])[0].dirs[0].color, [120, 120, 120]);
  eq(mbta.cleanFollow("nope"), []);
  eq([mbta.cleanOrder("soonest"), mbta.cleanOrder("sideways"), mbta.cleanOrder()], ["soonest", "fixed", "fixed"]);
});
await check("settings: Transit is a board state; following and the row order are cleaned and kept; old stops start empty", async () => {
  eq(BOARD_STATES.includes("transit"), true);
  const d = defaultSettings();
  eq(d.transit, { follow: [], order: "fixed", two: false, liveIcon: true, one: { on: false, key: null, view: "strip", list: [] } });
  const s = cleanSettings({ state: "transit", transit: { follow: [RED1, fol("bad id", "Red", 0)], order: "soonest" } }, d);
  eq([s.state, s.transit.follow.map((r) => r.dirs[0].to), s.transit.order], ["transit", ["Alewife"], "soonest"]);
  eq(cleanSettings({ layout: "events" }, s).transit, s.transit, "other changes keep them");
  eq(cleanSettings({ transit: { order: "fixed" } }, s).transit.follow.length, 1, "changing the order keeps what he follows");
  eq(cleanSettings({ transit: { follow: [] } }, s).transit, { follow: [], order: "soonest", two: false, liveIcon: true, one: { on: false, key: null, view: "strip", list: [] } }, "all removed, order kept");
  eq(cleanSettings({}, { ...d, transit: { stops: [{ id: "place-portr", name: "Porter" }] } }).transit, { follow: [], order: "fixed", two: false, liveIcon: true, one: { on: false, key: null, view: "strip", list: [] } }, "older stops");
  const off = cleanSettings({ transit: { liveIcon: false } }, s);
  eq([off.transit.liveIcon, cleanSettings({ transit: { two: true } }, off).transit.liveIcon, cleanSettings({ transit: { liveIcon: "no" } }, off).transit.liveIcon], [false, false, true],
    "the live icon: off only when false, kept when other transit settings change");
  const two = cleanSettings({ transit: { two: true } }, s);
  eq([two.transit.two, two.transit.order, two.transit.follow.length], [true, "soonest", 1], "the next two departures, the rest kept");
  eq(cleanSettings({ transit: { order: "fixed" } }, two).transit.two, true, "kept when other transit settings change");
  eq(cleanSettings({ transit: { two: "yes" } }, two).transit.two, false, "only true turns it on");
});

/* ---------- predictions to departures ---------- */

await check("arrival time, else departure time; sorted soonest first; each tied to the direction he follows", async () => {
  const body = answer([
    { route: "Orange", dir: 1, arr: T0 + 300 * S, dep: T0 + 340 * S, headsign: "Oak Grove" },
    { route: "Red", dir: 0, arr: null, dep: T0 + 120 * S, headsign: "Ashmont" },  // first stop of its trip: departure only
    { route: "Red", dir: 1, arr: T0 + 200 * S, dep: T0 + 230 * S, headsign: "Alewife", stop: "70078" },
    { route: "39", dir: 1, arr: T0 + 60 * S, dep: T0 + 60 * S, headsign: "Back Bay", stop: "1234" }
  ]);
  const got = mbta.mapPredictions(body, mbta.cleanFollow([RED0, RED1, OR1, B39]), T0);
  eq(got.map((x) => [x.f, Math.round((x.at - T0) / S), x.headsign, x.live]),
    [["1234|39|1", 60, "Back Bay", true], ["place-dwnxg|Red|0", 120, "Ashmont", true], ["place-dwnxg|Red|1", 200, "Alewife", true],
     ["place-dwnxg|Orange|1", 300, "Oak Grove", true]]);
});

await check("hidden: no departure (the trip ends here), departure passed, skipped or cancelled", async () => {
  const body = answer([
    { arr: T0 + 60 * S, dep: null, headsign: "ends here" },
    { arr: T0 - 120 * S, dep: T0 - 5 * S, headsign: "gone" },
    { arr: T0 + 90 * S, dep: T0 + 100 * S, rel: "SKIPPED", headsign: "skipped" },
    { arr: null, dep: null, rel: "CANCELLED", headsign: "cancelled" },
    { arr: T0 - 20 * S, dep: T0 + 25 * S, headsign: "at the platform" },
    { arr: T0 + 240 * S, dep: T0 + 260 * S, headsign: "kept" }
  ]);
  eq(mbta.mapPredictions(body, DTX, T0).map((x) => x.headsign), ["at the platform", "kept"]);
});

await check("only the directions he follows: other lines, other directions and other stops are left out", async () => {
  const body = answer([
    { route: "Red", dir: 0, arr: T0 + 60 * S, dep: T0 + 70 * S, headsign: "Ashmont" },
    { route: "Red", dir: 1, arr: T0 + 80 * S, dep: T0 + 90 * S, headsign: "Alewife" },
    { route: "Orange", dir: 1, arr: T0 + 100 * S, dep: T0 + 110 * S, headsign: "Oak Grove" },
    { route: "39", dir: 1, arr: T0 + 120 * S, dep: T0 + 120 * S, headsign: "Back Bay", stop: "1234" },
    { route: "39", dir: 0, arr: T0 + 125 * S, dep: T0 + 125 * S, headsign: "Forest Hills", stop: "1234" },
    { route: "741", dir: 0, arr: T0 + 130 * S, dep: T0 + 130 * S, headsign: "Airport", stop: "1234" },
    { route: "Red", dir: 1, arr: T0 + 140 * S, dep: T0 + 150 * S, headsign: "Somewhere else", stop: "9999" }
  ]);
  eq(mbta.mapPredictions(body, mbta.cleanFollow([RED1, B39]), T0).map((x) => x.headsign), ["Alewife", "Back Bay"]);
  eq(mbta.mapPredictions(body, mbta.cleanFollow([B39]), T0).map((x) => x.headsign), ["Back Bay"], "even with one stop followed");
});

await check("boarding: a subway train stopped at this platform, due within 90 s or already in", async () => {
  const body = answer([
    { route: "Red", arr: T0 + 60 * S, dep: T0 + 100 * S, vehicle: ["STOPPED_AT", "70077"], headsign: "stopped here, soon" },
    { route: "Red", arr: T0 - 10 * S, dep: T0 + 20 * S, vehicle: ["STOPPED_AT", "70077"], headsign: "stopped here, in" },
    { route: "Red", arr: T0 + 200 * S, dep: T0 + 240 * S, vehicle: ["STOPPED_AT", "70077"], headsign: "stopped here, not due" },
    { route: "Red", arr: T0 + 30 * S, dep: T0 + 60 * S, vehicle: ["STOPPED_AT", "70061"], headsign: "stopped elsewhere" },
    { route: "Red", arr: T0 + 20 * S, dep: T0 + 50 * S, vehicle: ["INCOMING_AT", "70077"], headsign: "incoming" },
    { route: "39", dir: 1, arr: T0 + 10 * S, dep: T0 + 10 * S, vehicle: ["STOPPED_AT", "1234"], headsign: "bus", stop: "1234" }
  ]);
  const got = mbta.mapPredictions(body, mbta.cleanFollow([RED0, B39]), T0);
  eq(Object.fromEntries(got.map((x) => [x.headsign, x.boarding])),
    { "stopped here, in": true, bus: false, incoming: false, "stopped elsewhere": false, "stopped here, soon": true, "stopped here, not due": false });
});

await check("a real MBTA answer (Downtown Crossing): every prediction in a followed direction, soonest first", async () => {
  const first = Math.min(...REAL.data.map((p) => Date.parse(p.attributes.arrival_time || p.attributes.departure_time)));
  const all = mbta.cleanFollow([RED0, RED1, fol("place-dwnxg", "Orange", 0), OR1]);
  const got = mbta.mapPredictions(REAL, all, first - 60 * S);
  eq(got.length, REAL.data.filter((p) => p.attributes.departure_time).length);
  eq(got.every((x, i) => i === 0 || got[i - 1].at <= x.at), true, "sorted");
  for (const x of got) if (!x.headsign || x.headsign === "Red" || x.headsign === "Orange") throw new Error("no headsign: " + JSON.stringify(x));
});

await check("headsigns and badges in the board's font: accents dropped; commuter rail is CR", async () => {
  const body = answer([{ route: "Red", arr: T0 + 60 * S, dep: T0 + 70 * S, headsign: "Ashmont – Mattapan Café" }]);
  eq(mbta.mapPredictions(body, DTX, T0)[0].headsign, "Ashmont - Mattapan Cafe");
  eq(mbta.badgeFor({ id: "Mattapan", attributes: { short_name: "" } }), "MAT");
  eq(mbta.badgeFor({ id: "7xx", attributes: { short_name: "441/442" } }), "441");
  eq(mbta.badgeFor({ id: "CR-Fitchburg", attributes: { type: 2, short_name: "" } }), "CR");
});

await check("the timetable: departures with live false; no boarding here and past ones left out", async () => {
  const body = timetable([
    { dir: 1, arr: T0 + 600 * S, dep: T0 + 600 * S, headsign: "Alewife" },
    { dir: 1, arr: T0 - 60 * S, dep: T0 - 60 * S, headsign: "gone" },
    { dir: 1, arr: T0 + 900 * S, dep: T0 + 900 * S, pickup: 1, headsign: "drop off only" },
    { dir: 0, arr: T0 + 300 * S, dep: T0 + 300 * S, headsign: "Ashmont" }
  ]);
  eq(mbta.mapSchedules(body, mbta.cleanFollow([RED1]), T0).map((x) => [x.headsign, x.live, x.boarding]), [["Alewife", false, false]]);
});

await check("the timetable's service day: Boston time, and before 3 AM the day before (hours past 24)", async () => {
  eq(mbta.serviceClock(Date.parse("2026-12-16T08:05:00-05:00")), { date: "2026-12-16", min: "08:05", max: "11:05" });
  eq(mbta.serviceClock(Date.parse("2026-12-17T01:30:00-05:00")), { date: "2026-12-16", min: "25:30", max: "28:30" });
  eq(mbta.serviceClock(Date.parse("2026-07-04T23:10:00-04:00")), { date: "2026-07-04", min: "23:10", max: "26:10" });
});

/* ---------- reading the MBTA ---------- */

await check("one request for all his stops and lines, with the key and a user agent; nothing without any", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeMbta());
  fake.state.body = answer([{ arr: T0 + 60 * S, dep: T0 + 70 * S }]);
  await mbta.poll(env, [RED0, RED1, B39], T0);
  const calls = predictionCalls(fake);
  eq(calls.length, 1);
  const q = calls[0].query;
  eq([calls[0].host, q["filter[stop]"], q["filter[route]"], q.include], ["fake-mbta.test", "place-dwnxg,1234", "Red,39", "route,trip,vehicle,stop"]);
  eq([calls[0].headers["x-api-key"], /scoreboard/.test(calls[0].headers["user-agent"])], [KEY, true]);
  const n = fake.log.length;
  await mbta.poll(env, [], T0 + 60 * S);
  eq(fake.log.length, n, "nothing followed: no request");
  eq(env.DB.rows.get("mbta_now"), "null", "nothing followed: the reading is dropped");
});

await check("the timetable is read with the predictions, then only every 10 minutes or when what he follows changes", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeMbta());
  fake.state.paths["/schedules"] = () => timetable([{ dir: 1, arr: T0 + 600 * S, dep: T0 + 600 * S }]);
  await mbta.poll(env, DTX, T0);
  const sched = () => fake.log.filter((x) => x.path === "/schedules");
  eq(sched().length, 1);
  const q = sched()[0].query;
  eq([q["filter[stop]"], q["filter[route]"], q["filter[date]"], q["filter[min_time]"], q["filter[max_time]"]], ["place-dwnxg", "Red", "2026-12-16", "08:00", "11:00"]);
  await mbta.poll(env, DTX, T0 + 5 * 60 * S);
  eq(sched().length, 1);
  await mbta.poll(env, DTX, T0 + 10 * 60 * S);
  eq(sched().length, 2);
  await mbta.poll(env, [RED1], T0 + 10 * 60 * S + S);
  eq(sched().length, 3, "following changed");
  delete fake.state.paths["/schedules"];
  const r = await mbta.poll(env, DTX, T0 + 30 * 60 * S);
  eq(Boolean(r), true, "a failed timetable read does not stop the predictions");
});

await check("without a key: no key header (the MBTA allows 20 requests a minute by IP)", async () => {
  const env = env0({ MBTA_API_KEY: undefined });
  const fake = (globalThis.fetch = fakeMbta());
  await mbta.poll(env, DTX, T0);
  eq(fake.log.some((x) => "x-api-key" in x.headers), false);
});

await check("the real MBTA unless DEV=1", async () => {
  const fake = (globalThis.fetch = fakeMbta());
  await mbta.poll(env0({ DEV: undefined }), DTX, T0).catch(() => {});
  eq(fake.log[0].host, "api-v3.mbta.com");
});

await check("If-Modified-Since: a 304 keeps the departures (minus departed ones); a new direction asks afresh", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeMbta());
  fake.state.body = answer([{ arr: T0 + 10 * S, dep: T0 + 30 * S, headsign: "A" }, { arr: T0 + 300 * S, dep: T0 + 330 * S, headsign: "B" }]);
  await mbta.poll(env, DTX, T0);
  const again = await mbta.poll(env, DTX, T0 + 60 * S);
  eq(predictionCalls(fake)[1].headers["if-modified-since"], fake.state.lastModified);
  eq(again.arrivals.map((x) => x.headsign), ["B"], "A has left");
  eq(again.at, T0 + 60 * S);
  await mbta.poll(env, [...DTX, B39], T0 + 90 * S);
  eq("if-modified-since" in predictionCalls(fake)[2].headers, false);
});

await check("one shared reading: check-ins within 20 s use it; stars and order do not need a new one", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeMbta());
  await mbta.pollIfOld(env, DTX, T0);
  await mbta.pollIfOld(env, DTX, T0 + 5 * S);
  await mbta.pollIfOld(env, [RED1, { ...RED0, star: true }], T0 + 19 * S);
  eq(predictionCalls(fake).length, 1);
  await mbta.pollIfOld(env, DTX, T0 + 20 * S);
  eq(predictionCalls(fake).length, 2);
  await mbta.pollIfOld(env, [B39], T0 + 21 * S);
  eq(predictionCalls(fake).length, 3, "other directions: read now");
});

await check("429: no calls until the limit resets, at least a minute", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeMbta());
  fake.state.status = 429;
  fake.state.reset = Math.round((T0 + 30 * S) / 1000);
  let threw = false;
  await mbta.poll(env, DTX, T0).catch(() => { threw = true; });
  eq(threw, true);
  fake.state.status = 200;
  await mbta.poll(env, DTX, T0 + 45 * S);
  eq(fake.log.length, 1, "still waiting at 45 s");
  eq((await mbta.status(env, T0 + 45 * S)).waitingUntil, iso(T0 + 60 * S));
  await mbta.poll(env, DTX, T0 + 61 * S);
  eq(predictionCalls(fake).length, 2);
  eq((await mbta.status(env, T0 + 61 * S)).waitingUntil, null);
});

/* ---------- what the board gets ---------- */

await check("board: one row per followed row in his order, its next 3 departures as seconds from the reply's time", async () => {
  const env = env0();
  globalThis.fetch = fakeMbta();
  globalThis.fetch.state.body = answer([
    { route: "Red", dir: 0, arr: T0 + 20 * S, dep: T0 + 50 * S, headsign: "Ashmont" },
    { route: "Red", dir: 0, arr: T0 + 400 * S, dep: T0 + 430 * S, headsign: "Braintree" },
    { route: "Red", dir: 0, arr: T0 + 800 * S, dep: T0 + 830 * S, headsign: "Ashmont" },
    { route: "Red", dir: 0, arr: T0 + 1200 * S, dep: T0 + 1230 * S, headsign: "Ashmont" },
    { route: "39", dir: 1, arr: T0 + 300 * S, dep: T0 + 300 * S, headsign: "Back Bay", stop: "1234" }
  ]);
  const follow = [{ dirs: [B39] }, { star: true, dirs: [RED0] }, { dirs: [RED1] }];
  await mbta.poll(env, follow, T0);
  const b = await mbta.forBoard(env, follow, "soonest", T0 + 40 * S);
  eq(b.order, "soonest");
  eq(b.rows.map((r) => [r.badge, r.star, r.bus]), [["39", false, true], ["RED", true, false], ["RED", false, false]]);
  const red = { badge: "RED", color: [1, 2, 3], textColor: [255, 255, 255], bus: false };
  eq(b.rows[1].next, [{ in: -20, out: 10, headsign: "Ashmont", live: true, boarding: false, ...red }, { in: 360, out: 390, headsign: "Braintree", live: true, boarding: false, ...red },
    { in: 760, out: 790, headsign: "Ashmont", live: true, boarding: false, ...red }]);
  eq(b.rows[2].next, [], "nothing coming toward Alewife");
  eq(b.readAt, iso(T0));
  eq((await mbta.forBoard(env, follow, "fixed", T0 + 60 * S)).rows[1].next[0].headsign, "Braintree", "the first train has left");
});

await check("a starred row keeps its star only while its next departure leaves within 20 minutes", async () => {
  const env = env0();
  globalThis.fetch = fakeMbta();
  globalThis.fetch.state.body = answer([
    { route: "Red", dir: 0, arr: T0 + 1250 * S, dep: T0 + 1260 * S, headsign: "Ashmont" },
    { route: "Red", dir: 1, arr: T0 + 100 * S, dep: T0 + 110 * S, headsign: "Alewife" }
  ]);
  const follow = [{ star: true, dirs: [RED0] }, { star: true, dirs: [RED1] }, { star: true, dirs: [B39] }];
  await mbta.poll(env, follow, T0);
  eq((await mbta.forBoard(env, follow, "fixed", T0)).rows.map((r) => r.star), [false, true, false], "21 min away and nothing coming lose it");
  eq((await mbta.forBoard(env, follow, "fixed", T0 + 60 * S)).rows.map((r) => r.star), [true, true, false], "20 min away keeps it");
  eq((await mbta.forPhone(env, follow, "fixed", T0)).rows.map((r) => r.star), [false, true, false], "the phone the same");
});

await check("a combined row: the next departures of all its directions, each with its own line; live and timetable mixed per direction", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeMbta());
  const B77 = fol("1234", "39", 0, { badge: "77", bus: true }), B96 = fol("1234", "741", 0, { badge: "96", bus: true });
  fake.state.body = answer([
    { route: "39", dir: 0, arr: T0 + 300 * S, dep: T0 + 300 * S, headsign: "Harvard via 77", stop: "1234" },
    { route: "39", dir: 0, arr: T0 + 900 * S, dep: T0 + 900 * S, headsign: "Harvard via 77", stop: "1234" }
  ]);
  fake.state.paths["/schedules"] = () => timetable([{ route: "741", dir: 0, arr: T0 + 120 * S, dep: T0 + 120 * S, headsign: "Harvard via 96", stop: "1234" },
    { route: "741", dir: 0, arr: T0 + 2000 * S, dep: T0 + 2000 * S, headsign: "Harvard via 96", stop: "1234" }]);
  const follow = [{ dirs: [B77, B96] }];
  await mbta.poll(env, follow, T0);
  const b = await mbta.forBoard(env, follow, "fixed", T0);
  eq(b.rows.length, 1);
  eq(b.rows[0].next.map((x) => [x.badge, x.in, x.live]), [["96", 120, false], ["77", 300, true], ["77", 900, true]]);
  const p = await mbta.forPhone(env, follow, "fixed", T0);
  eq(p.rows[0].dirs.map((d) => d.badge), ["77", "96"]);
  eq([p.rows[0].next[0].badge, p.rows[0].next[0].stop], ["96", "Temple Pl"]);
});

await check("a new order, star or combination does not count as following new directions", async () => {
  const a = [{ dirs: [RED0] }, { dirs: [RED1] }], b = [{ star: true, dirs: [RED1, RED0] }];
  const env = env0();
  const fake = (globalThis.fetch = fakeMbta());
  await mbta.pollIfOld(env, a, T0);
  await mbta.pollIfOld(env, b, T0 + 5 * S);
  eq(predictionCalls(fake).length, 1);
});
await check("board: the timetable fills a direction with no live prediction, as scheduled; never mixed with live ones", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeMbta());
  fake.state.body = answer([{ route: "Red", dir: 0, arr: T0 + 120 * S, dep: T0 + 130 * S, headsign: "Ashmont" }]);
  fake.state.paths["/schedules"] = () => timetable([
    { dir: 0, arr: T0 + 60 * S, dep: T0 + 60 * S, headsign: "Timetable Ashmont" },
    { dir: 1, arr: T0 + 2040 * S, dep: T0 + 2040 * S, headsign: "Alewife" },
    { dir: 1, arr: T0 + 5640 * S, dep: T0 + 5640 * S, headsign: "Alewife" }
  ]);
  await mbta.poll(env, DTX, T0);
  const b = await mbta.forBoard(env, DTX, "fixed", T0);
  eq(b.rows[0].next.map((x) => [x.headsign, x.live]), [["Ashmont", true]], "live predictions only");
  eq(b.rows[1].next.map((x) => [x.in, x.live]), [[2040, false], [5640, false]]);
});

await check("board: nothing for other directions or a reading over 10 minutes old", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeMbta());
  fake.state.body = answer([{ arr: T0 + 60 * S, dep: T0 + 70 * S }]);
  fake.state.paths["/schedules"] = () => timetable([{ dir: 1, arr: T0 + 900 * S, dep: T0 + 900 * S }]);
  await mbta.poll(env, DTX, T0);
  eq((await mbta.forBoard(env, [B39], "fixed", T0)).rows, [{ badge: "39", color: [1, 2, 3], textColor: [255, 255, 255], bus: true, star: false, next: [] }]);
  eq((await mbta.forBoard(env, DTX, "fixed", T0 + 11 * 60 * S)).rows.map((r) => r.next), [[], []]);
  eq((await mbta.forBoard(env, [], "fixed", T0)).rows, []);
});

await check("the key never reaches the board, the phone or the saved readings", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeMbta());
  fake.state.body = answer([{ arr: T0 + 60 * S, dep: T0 + 70 * S }]);
  fake.state.paths["/schedules"] = () => timetable([{ dir: 1, arr: T0 + 900 * S, dep: T0 + 900 * S }]);
  await mbta.poll(env, DTX, T0);
  const out = JSON.stringify([await mbta.forBoard(env, DTX, "fixed", T0), await mbta.forPhone(env, DTX, "fixed", T0), await mbta.status(env, T0), [...env.DB.rows.values()]]);
  eq(out.includes(KEY), false);
  eq((await mbta.status(env, T0)).key, true);
});

/* ---------- finding stops (phone) ---------- */

const platform = (id, name, parent, lat, lon, vt = 1) => ({ type: "stop", id, attributes: { name, latitude: lat, longitude: lon, platform_name: null, vehicle_type: vt },
  relationships: { parent_station: { data: parent ? { type: "stop", id: parent } : null } } });
const station = (id, name) => ({ type: "stop", id, attributes: { name, latitude: 0, longitude: 0 } });
function stopsFake(fake) {
  fake.state.paths["/stops"] = (q) => q.get("filter[latitude]") ? {
    data: [platform("70077", "Downtown Crossing", "place-dwnxg", 42.3555, -71.0605), platform("70078", "Downtown Crossing", "place-dwnxg", 42.3556, -71.0603),
      platform("16538", "Chauncy St @ Summer St", null, 42.3540, -71.0590, 3), platform("70075", "Park Street", "place-pktrm", 42.3564, -71.0624)],
    included: [station("place-dwnxg", "Downtown Crossing"), station("place-pktrm", "Park Street")]
  } : {
    data: [platform("70077", "Downtown Crossing", "place-dwnxg", 0, 0), platform("70075", "Park Street", "place-pktrm", 0, 0), platform("70061", "Alewife", "place-alfcl", 0, 0)],
    included: [station("place-dwnxg", "Downtown Crossing"), station("place-pktrm", "Park Street"), station("place-alfcl", "Alewife"), station("place-sstat", "South Station")]
  };
  fake.state.paths["/stops/16538"] = () => ({ data: { type: "stop", id: "16538", attributes: { name: "Chauncy St @ Summer St", vehicle_type: 3 } } });
  fake.state.paths["/stops/place-dwnxg"] = () => ({ data: { type: "stop", id: "place-dwnxg", attributes: { name: "Downtown Crossing" } } });
  const route = (id, type, short, long, color, text, dests, names) => ({ type: "route", id, attributes: { type, short_name: short, long_name: long, color, text_color: text,
    direction_destinations: dests, direction_names: names || null, sort_order: { Red: 10010, Orange: 10020, "CR-Foxboro": 20010, "39": 50390 }[id] } });
  const pattern = (route, dir, typicality) => ({ type: "route_pattern", id: route + "-" + dir + "-" + typicality, attributes: { direction_id: dir, typicality },
    relationships: { route: { data: { type: "route", id: route } } } });
  fake.state.paths["/route_patterns"] = (q) => q.get("filter[stop]") === "place-dwnxg" ? {
    data: [pattern("39", 1, 1), pattern("Red", 0, 1), pattern("Red", 0, 1), pattern("Red", 1, 1), pattern("CR-Foxboro", 1, 3), pattern("Orange", 0, 1),
      pattern("Orange", 1, 4), pattern("Shuttle-Red", 0, 5), pattern("Ferry", 0, 1)],
    included: [route("Red", 1, "", "Red Line", "DA291C", "FFFFFF", ["Ashmont/Braintree", "Alewife"]), route("Orange", 1, "", "Orange Line", "ED8B00", "FFFFFF", ["Forest Hills", "Oak Grove"]),
      route("CR-Foxboro", 2, "", "Foxboro Line", "80276C", "FFFFFF", ["Foxboro", "South Station"]), route("39", 3, "39", "Forest Hills - Back Bay", "FFC72C", "000000", null, ["Outbound", "Inbound"]),
      route("Shuttle-Red", 3, "", "Shuttle", "FFC72C", "000000", ["A", "B"]), route("Ferry", 4, "", "Ferry", "008EAA", "FFFFFF", ["A", "B"])]
  } : { data: [] };
}

await check("near me: platforms grouped into their station, bus stops apart, nearest first; the place rounded to about 100 m", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeMbta());
  stopsFake(fake);
  const r = await mbta.nearby(env, "42.35554321", "-71.06034567", T0);
  eq(r.places.map((p) => [p.id, p.name, p.kind]), [["place-dwnxg", "Downtown Crossing", "station"], ["place-pktrm", "Park Street", "station"], ["16538", "Chauncy St @ Summer St", "stop"]]);
  eq(r.places.map((p) => p.distance), [7, 194, 204], "meters from the place given");
  eq(r.places[2].detail, "Bus stop 16538");
  eq([fake.log[0].query["filter[latitude]"], fake.log[0].query["filter[longitude]"]], ["42.356", "-71.06"], "only rounded coordinates leave the server");
  eq(JSON.stringify([...env.DB.rows]).includes("42.35"), false, "the place is not stored");
});

await check("near me: outside the MBTA area is refused without asking the MBTA", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeMbta());
  let kind = null;
  await mbta.nearby(env, "40.7128", "-74.0060", T0).catch((e) => { kind = e.kind; });
  await mbta.nearby(env, "nope", "1", T0).catch(() => {});
  eq([kind, fake.log.length], ["outside", 0]);
});

await check("find: a station by the start of each word; the station list fetched once a day", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeMbta());
  stopsFake(fake);
  eq((await mbta.find(env, "park st", T0)).places.map((p) => p.id), ["place-pktrm"]);
  eq((await mbta.find(env, "  STATION south ", T0 + S)).places.map((p) => p.name), ["South Station"]);
  eq((await mbta.find(env, "downtown x", T0 + 2 * S)).places, []);
  eq((await mbta.find(env, "Alewife", T0 + 3 * S)).places[0].kind, "station");
  eq(fake.log.length, 1, "one request for the station list");
  await mbta.find(env, "park", T0 + 25 * 3600 * S);
  eq(fake.log.length, 2, "fetched again after a day");
});

await check("find: a bus stop by the number on its sign; an unknown number finds nothing", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeMbta());
  stopsFake(fake);
  eq((await mbta.find(env, "16538", T0)).places, [{ id: "16538", name: "Chauncy St @ Summer St", kind: "stop", detail: "Bus stop 16538", distance: null }]);
  eq((await mbta.find(env, "99999", T0)).places, []);
});

await check("a stop's directions: the ones that serve it (no detours, shuttles or ferries), subway, then commuter rail, then buses", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeMbta());
  stopsFake(fake);
  const s = await mbta.stopLines(env, "place-dwnxg", T0);
  eq(s.name, "Downtown Crossing");
  eq(s.directions.map((d) => [d.route, d.dir, d.badge, d.name, d.to, d.bus]), [
    ["Red", 0, "RED", "Red Line", "Ashmont/Braintree", false], ["Red", 1, "RED", "Red Line", "Alewife", false], ["Orange", 0, "OR", "Orange Line", "Forest Hills", false],
    ["CR-Foxboro", 1, "CR", "Foxboro Line", "South Station", false], ["39", 1, "39", "Bus 39", "Inbound", true]]);
  eq(s.directions[3].color, [128, 39, 108]);
  eq(await mbta.stopLines(env, "70999", T0), null, "no such stop");
  let kind = null;
  await mbta.stopLines(env, "bad id!", T0).catch((e) => { kind = e.kind; });
  eq(kind, "bad");
});

await check("finding stops waits too while the MBTA asks us to (429)", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeMbta());
  stopsFake(fake);
  fake.state.status = 429;
  let kind = null;
  await mbta.find(env, "16538", T0).catch((e) => { kind = e.kind; });
  fake.state.status = 200;
  await mbta.find(env, "16538", T0 + 30 * S).catch((e) => { kind = kind + "," + e.kind; });
  eq([kind, fake.log.length], ["busy,busy", 1]);
});

/* A fake Census geocoder: the addresses it knows, each with its matches. */
function censusFake(fake, known) {
  fake.state.paths["/geocoder/locations/onelineaddress"] = (q) => {
    if (fake.state.censusDown) return null;
    const m = known[q.get("address").toLowerCase()] || [];
    return { result: { addressMatches: m.map(([addr, lat, lon]) => ({ matchedAddress: addr, coordinates: { x: lon, y: lat } })) } };
  };
}
const censusCalls = (fake) => fake.log.filter((x) => x.path === "/geocoder/locations/onelineaddress").map((x) => x.query.address);

await check("address: stops nearest to it, with the address as matched; only the rounded place goes to the MBTA; nothing stored", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeMbta());
  stopsFake(fake);
  censusFake(fake, { "1 summer st, boston": [["1 SUMMER ST, BOSTON, MA, 02110", 42.35554321, -71.06034567]] });
  const r = await mbta.find(env, "1 Summer St, Boston", T0);
  eq(r.from, "1 SUMMER ST, BOSTON, MA, 02110");
  eq(r.places.map((p) => [p.id, p.distance]), [["place-dwnxg", 7], ["place-pktrm", 194], ["16538", 204]]);
  eq(fake.log[0].host, "geocoding.geo.census.gov");
  const stopsAsk = fake.log.find((x) => x.path === "/stops").query;
  eq([stopsAsk["filter[latitude]"], stopsAsk["filter[longitude]"]], ["42.356", "-71.06"]);
  eq(JSON.stringify([...env.DB.rows]).toLowerCase().includes("summer"), false, "the address is not stored");
  eq("x-api-key" in fake.log[0].headers, false, "the MBTA key never goes to the address lookup");
});

await check("address: ', MA' added when nothing matches without it; several towns ask for the town; Massachusetts addresses only", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeMbta());
  stopsFake(fake);
  censusFake(fake, {
    "12 elm st somerville, ma": [["12 ELM ST, SOMERVILLE, MA, 02143", 42.3876, -71.1197]],
    "100 main st, ma": [["100 MAIN ST, ACTON, MA", 42.48, -71.43], ["100 MAIN ST, CHARLESTOWN, MA", 42.375, -71.065]],
    "5 main st, keene, nh": [["5 MAIN ST, KEENE, NH", 42.93, -72.28]]
  });
  eq((await mbta.find(env, "12 Elm St Somerville", T0)).from, "12 ELM ST, SOMERVILLE, MA, 02143");
  eq(censusCalls(fake), ["12 Elm St Somerville", "12 Elm St Somerville, MA"]);
  let kind = null;
  await mbta.find(env, "100 Main St", T0).catch((e) => { kind = e.kind; });
  eq(kind, "several");
  const nh = await mbta.find(env, "5 Main St, Keene, NH", T0);
  eq([nh.from, nh.places], [undefined, []], "New Hampshire: no address match, and no station either");
});

await check("address: no match falls back to station names; a lookup that fails says so", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeMbta());
  stopsFake(fake);
  censusFake(fake, {});
  fake.state.paths["/stops"] = () => ({ data: [platform("RT128", "Route 128", "place-NEC-2173", 0, 0)], included: [station("place-NEC-2173", "Route 128")] });
  const r = await mbta.find(env, "route 128", T0);
  eq([r.from, r.places.map((p) => p.name)], [undefined, ["Route 128"]]);
  eq(censusCalls(fake).length, 2);
  fake.state.censusDown = true;
  let kind = null;
  await mbta.find(env, "1 Summer St, Boston", T0).catch((e) => { kind = e.kind; });
  eq(kind, "geo");
  const n = fake.log.length;
  await mbta.find(env, "Park Street", T0);
  eq(censusCalls(fake).length, 3, "a station name without a number is not looked up as an address");
  await mbta.find(env, "16538", T0);
  eq(fake.log.slice(n).some((x) => x.path.startsWith("/geocoder")), false, "a stop number is not an address");
});

await check("phone: full destinations and stop names; the board gets the font's version", async () => {
  const env = env0();
  globalThis.fetch = fakeMbta();
  globalThis.fetch.state.body = answer([{ route: "Red", arr: T0 + 60 * S, dep: T0 + 70 * S, headsign: "Ashmont – Café" }]);
  await mbta.poll(env, DTX, T0);
  const p = await mbta.forPhone(env, DTX, "soonest", T0);
  eq([p.order, p.rows[0].next[0].headsign, p.rows[0].next[0].stop, p.rows[0].dirs[0].to, p.rows[0].next[0].in], ["soonest", "Ashmont – Café", "Downtown Crossing", "Ashmont/Braintree", 60]);
  eq((await mbta.forBoard(env, DTX, "fixed", T0)).rows[0].next[0].headsign, "Ashmont - Cafe");
  eq((await mbta.forPhone(env, [B39], "fixed", T0)).rows[0].next, [], "other directions");
});
/* ---------- one train ---------- */

const PORTER = fol("place-portr", "Red", 0, { badge: "RED", stopName: "Porter", to: "Ashmont/Braintree" });
const RED_STOPS = [["70061", "place-alfcl", "Alewife", 42.396, -71.1407], ["70063", "place-davis", "Davis", 42.3967, -71.1218], ["70065", "place-portr", "Porter", 42.3884, -71.1191],
  ["70067", "place-harsq", "Harvard", 42.3734, -71.1190], ["70069", "place-cntsq", "Central", 42.3655, -71.1038], ["70071", "place-knncl", "Kendall/MIT", 42.3625, -71.0862],
  ["70073", "place-chmnl", "Charles/MGH", 42.3612, -71.0706], ["70075", "place-pktrm", "Park Street", 42.3564, -71.0624], ["70077", "place-dwnxg", "Downtown Crossing", 42.3555, -71.0602]];
function linePatterns(stops) {
  const trip = (id, list) => ({ type: "trip", id, attributes: { headsign: "x" }, relationships: { stops: { data: list.map((x) => ({ type: "stop", id: x[0] })) } } });
  return {
    data: [{ type: "route_pattern", id: "Red-9-0", attributes: { typicality: 3 }, relationships: { representative_trip: { data: { type: "trip", id: "odd" } } } },
      { type: "route_pattern", id: "Red-1-0", attributes: { typicality: 1 }, relationships: { representative_trip: { data: { type: "trip", id: "main" } } } }],
    included: [trip("odd", stops.slice(2, 4)), trip("main", stops),
      ...stops.map((x) => ({ type: "stop", id: x[0], attributes: { name: x[2], latitude: x[3], longitude: x[4] }, relationships: { parent_station: { data: { type: "stop", id: x[1] } } } }))]
  };
}
const vehicles = (list) => ({ data: list.map(([id, stop, status, lat, lon]) => ({ type: "vehicle", id, attributes: { current_status: status, latitude: lat, longitude: lon },
  relationships: { stop: { data: { type: "stop", id: stop } } } })) });

await check("one train: its own list (apart from his rows), the one shown from it (else the first); strip or platform", async () => {
  const s = cleanSettings({ state: "transit", transit: { follow: [{ dirs: [RED1] }], one: { on: true, list: [PORTER, RED1, PORTER, fol("bad id", "Red", 0)], key: "place-dwnxg|Red|1", view: "platform" } } }, defaultSettings());
  eq([s.transit.one.on, s.transit.one.key, s.transit.one.view, s.transit.one.list.map((d) => d.to)], [true, "place-dwnxg|Red|1", "platform", ["Ashmont/Braintree", "Alewife"]], "each once, bad ones dropped");
  eq(s.transit.follow.length, 1, "his rows are their own list");
  eq(cleanSettings({ transit: { one: { key: "nope|Red|0", view: "map" } } }, s).transit.one.key, "place-portr|Red|0", "unknown: the first");
  eq(cleanSettings({ transit: { one: { view: "map" } } }, s).transit.one.view, "strip");
  eq(cleanSettings({ transit: { follow: [] } }, s).transit.one.list.length, 2, "removing his rows keeps the train list");
  eq(cleanSettings({ transit: { one: { list: [] } } }, s).transit.one, { on: true, key: null, view: "platform", list: [] }, "empty list: still on (he adds trains), nothing chosen");
  eq(mbta.boardFollow(cleanSettings({ transit: { one: { list: [] } } }, s).transit).length, 1, "and the board shows his rows until he adds one");
  eq(cleanSettings({ transit: { one: { on: false } } }, s).transit.one.key, "place-dwnxg|Red|1", "off keeps the choice");
  eq(cleanSettings({}, { ...defaultSettings(), transit: { follow: [], one: { on: true, key: "x|Red|0", view: "strip" } } }).transit.one, { on: true, key: null, view: "strip", list: [] }, "older settings: an empty list");
  eq(cleanSettings({ transit: { one: { list: Array.from({ length: 12 }, (_, n) => fol("s" + n, "Red", 0)) } } }, s).transit.one.list.length, mbta.MAX_ONE);
  eq(mbta.boardFollow(s.transit).map((r) => r.dirs.map((d) => d.to)), [["Alewife"]], "only the train shown is read");
  eq(mbta.boardFollow({ ...s.transit, one: { ...s.transit.one, on: false } }).length, 1, "off: his rows");
});

await check("one train: stations from the most typical pattern through his stop; a train placed between stations by its position", async () => {
  const stops = mbta.mapLine(linePatterns(RED_STOPS), PORTER);
  eq(stops.map((x) => mbta.stationCode(x.name)), ["ALE", "DAV", "POR", "HAR", "CEN", "KEN", "CHA", "PAR", "DOW"]);
  eq([mbta.stationCode("JFK/UMass"), mbta.stationCode("Kendall/MIT"), mbta.stationCode("")], ["JFK", "KEN", "?"]);
  eq(mbta.mapLine(linePatterns(RED_STOPS), fol("place-xyz", "Red", 0)), [], "not on the line");
  eq(mbta.trainPlace(stops, { stop: "70065", status: "STOPPED_AT" }), 2);
  eq(mbta.trainPlace(stops, { stop: "70063", status: "IN_TRANSIT_TO", lat: 42.39635, lon: -71.13125 }).toFixed(2), "0.50", "halfway");
  eq(mbta.trainPlace(stops, { stop: "70065", status: "INCOMING_AT", lat: 42.3884, lon: -71.1191 }), 1.95, "at most 0.95 of the way");
  eq(mbta.trainPlace(stops, { stop: "70065", status: "INCOMING_AT", lat: NaN, lon: NaN }), 1.5, "no position: halfway");
  eq(mbta.trainPlace(stops, { stop: "99999", status: "STOPPED_AT" }), null, "another branch");
});

await check("one train: the board gets its direction as the single row, 7 stations with his, its trains moving toward him; line read once a day", async () => {
  const env = env0(), fake = (globalThis.fetch = fakeMbta());
  fake.state.paths["/route_patterns"] = () => linePatterns(RED_STOPS);
  fake.state.paths["/vehicles"] = () => vehicles([["v1", "70063", "IN_TRANSIT_TO", 42.39635, -71.13125], ["v2", "70069", "STOPPED_AT", 0, 0], ["v3", "70077", "STOPPED_AT", 0, 0],
    ["v4", "70061", "STOPPED_AT", 0, 0], ["v5", "elsewhere", "STOPPED_AT", 0, 0]]);
  fake.state.body = answer([{ route: "Red", dir: 0, stop: "70065", arr: T0 + 120 * S, dep: T0 + 140 * S, headsign: "Braintree", vehicle: ["IN_TRANSIT_TO", "70063"] },
    { route: "Red", dir: 0, stop: "70065", arr: T0 + 500 * S, dep: T0 + 520 * S, headsign: "Ashmont" }]);
  fake.state.body.included.push({ type: "stop", id: "70065", attributes: { name: "Porter" }, relationships: { parent_station: { data: { type: "stop", id: "place-portr" } } } });
  const one = { on: true, key: "place-portr|Red|0", view: "strip", list: [PORTER] }, follow = mbta.boardFollow({ follow: [{ dirs: [RED1] }], one });
  fake.state.body.data[0].relationships.vehicle.data.id = "v1";
  fake.state.body.included.find((x) => x.type === "vehicle").id = "v1";
  await mbta.poll(env, follow, T0, one);
  eq(fake.log.map((x) => x.path).sort(), ["/predictions", "/route_patterns", "/schedules", "/vehicles"]);
  eq([fake.log.find((x) => x.path === "/vehicles").query["filter[route]"], fake.log.find((x) => x.path === "/vehicles").query["filter[direction_id]"]], ["Red", "0"]);
  const b = await mbta.forBoardOne(env, one, T0 + 20 * S);
  eq(b.rows.length, 1);
  eq([b.rows[0].badge, b.rows[0].next.map((x) => x.in), b.rows[0].next.map((x) => x.trip)], ["RED", [100, 480], ["trip-0", "trip-1"]]);
  eq(b.one.flip, undefined, "going south: left to right");
  eq([b.one.view, b.one.stop, b.one.to, b.one.stations, b.one.here, b.one.more], ["strip", "PORTER", "ASHMONT/BRAINTREE",
    ["ALE", "DAV", "POR", "HAR", "CEN", "KEN", "CHA"], 2, { before: false, after: true }]);
  eq(b.one.trains, [{ p: 0, go: null, mine: false }, { p: 50, go: 100, mine: true }, { p: 400, go: null, mine: false }], "v3 beyond the strip, v5 elsewhere");
  await mbta.poll(env, follow, T0 + 30 * S, one);
  eq(fake.log.filter((x) => x.path === "/route_patterns").length, 1, "the line once a day");
  eq(fake.log.filter((x) => x.path === "/vehicles").length, 2, "trains with every reading");
  await mbta.poll(env, follow, T0 + 60 * S, { ...one, on: false });
  eq(fake.log.filter((x) => x.path === "/vehicles").length, 2, "none when one train is off");
  eq(await mbta.forBoardOne(env, { ...one, on: false }, T0), null);
  const empty = env0();
  globalThis.fetch = fakeMbta();
  eq((await mbta.forBoardOne(empty, one, T0)).one.stations, [], "not read yet: no stations");
  const north = { ...one, key: "place-portr|Red|1", list: [{ ...PORTER, dir: 1, to: "Alewife" }] };
  fake.state.paths["/route_patterns"] = () => linePatterns(RED_STOPS.slice().reverse());
  globalThis.fetch = fake;
  await mbta.poll(env, mbta.boardFollow({ follow: [], one: north }), T0 + 90 * S, north);
  const n = await mbta.forBoardOne(env, north, T0 + 90 * S);
  eq([n.one.flip, n.one.stations, n.one.here], [true, ["CHA", "KEN", "CEN", "HAR", "POR", "DAV", "ALE"], 4], "going north: drawn right to left");
});

await check("a subway train still standing at the platform after its departure time stays listed (boarding) until it has left", async () => {
  const body = answer([
    { route: "Red", dir: 0, arr: T0 - 60 * S, dep: T0 - 10 * S, headsign: "Ashmont", vehicle: ["STOPPED_AT", "70077"] },
    { route: "Red", dir: 0, arr: T0 - 90 * S, dep: T0 - 20 * S, headsign: "Braintree", vehicle: ["IN_TRANSIT_TO", "70080"] },
    { route: "39", dir: 1, stop: "1234", arr: T0 - 30 * S, dep: T0 - 5 * S, headsign: "Back Bay", vehicle: ["STOPPED_AT", "1234"] }
  ]);
  const got = mbta.mapPredictions(body, [RED0, B39], T0);
  eq(got.map((x) => [x.headsign, x.boarding, x.dep - T0, x.at - T0]), [["Ashmont", true, 60 * S, -60 * S]], "held a minute; the one that left and the bus are gone");
});

await check("an arriving train stays arriving when the next reading says it is a little later (no ARR back to 1 MIN); a real delay shows", async () => {
  const x = (trip, atS, extra = {}) => ({ f: "a|Red|0", at: T0 + atS * S, dep: T0 + atS * S + 20 * S, headsign: "Ashmont", boarding: false, live: true, trip, ...extra });
  const before = [x("t1", 25), x("t2", 50), x("t3", 20), x("t4", 28, { live: false }), x("t5", 10)];
  const now = [x("t1", 41), x("t2", 70), x("t3", 140), x("t4", 45, { live: false }), x("t5", 5), x("t6", 30)];
  const got = mbta.keepArriving(now, before, T0);
  eq(got.map((y) => [y.trip, (y.at - T0) / S]), [["t5", 5], ["t1", 25], ["t6", 30], ["t4", 45], ["t2", 70], ["t3", 140]],
    "t1 keeps 25 s; t2 was not arriving; t3 is really delayed; timetable ones and earlier times are left alone");
  eq(mbta.keepArriving(now, [], T0).length, 6);
  /* Through poll: the second reading says 41 s but the first said 25 s, 20 s ago: the board still gets ARR. */
  const env = env0(), fake = (globalThis.fetch = fakeMbta());
  fake.state.body = answer([{ route: "Red", dir: 0, arr: T0 + 45 * S, dep: T0 + 70 * S, headsign: "Ashmont" }]);
  await mbta.poll(env, [RED0], T0);
  fake.state.lastModified = "Wed, 16 Dec 2026 13:00:20 GMT";
  fake.state.body = answer([{ route: "Red", dir: 0, arr: T0 + 61 * S, dep: T0 + 80 * S, headsign: "Ashmont" }]);
  await mbta.poll(env, [RED0], T0 + 20 * S);
  const b = await mbta.forBoard(env, [RED0], "fixed", T0 + 20 * S);
  eq(b.rows[0].next[0].in, 25, "kept from the first reading (45 s then, 25 s now), not 41");
});

await check("one train: short names, never the word station: Mass Ave, the part before @, no via tail", async () => {
  eq([mbta.shortName("Massachusetts Ave @ Porter Red Line Sta", true), mbta.shortName("Harvard Station", false), mbta.shortName("Harvard Station via Massachusetts Avenue", false),
    mbta.shortName("Porter", true), mbta.shortName("Ashmont/Braintree", false), mbta.shortName("North Station", false), mbta.shortName("South Station", true),
    mbta.shortName("Washington Street @ Temple Pl", true), mbta.shortName("Station", false), mbta.shortName("Statler Park", false),
    mbta.shortName("Massachusetts Ave opp Beech St", true), mbta.shortName("Massachusetts Ave before Mt Auburn St", true)],
    ["MASS AVE", "HARVARD", "HARVARD", "PORTER", "ASHMONT/BRAINTREE", "NORTH", "SOUTH", "WASHINGTON ST", "STATION", "STATLER PARK", "MASS AVE", "MASS AVE"]);
});

console.log(count + " MBTA rules: " + (failures ? failures + " FAILED" : "all passed"));
process.exit(failures ? 1 : 0);
