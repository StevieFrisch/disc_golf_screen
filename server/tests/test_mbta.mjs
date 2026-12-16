/*
 * MBTA next arrivals (server/src/mbta.js) against a fake MBTA and a fake database: cleaning the
 * stops he picked, turning predictions into arrivals (the MBTA's display rules: which time, what is
 * hidden, boarding), one request for all stops, If-Modified-Since, one shared reading, waiting
 * after a 429, what the board gets, and that the API key never leaves the server.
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
  const state = { body: answer([]), lastModified: "Wed, 16 Dec 2026 13:00:00 GMT", status: 200, reset: null };
  const log = [];
  const fake = async (url, init = {}) => {
    const u = new URL(url);
    log.push({ host: u.host, path: u.pathname, query: Object.fromEntries(u.searchParams), headers: init.headers || {} });
    if (u.pathname !== "/predictions") return new Response("{}", { status: 404 });
    if (state.status === 429) return new Response("{}", { status: 429, headers: state.reset ? { "x-ratelimit-reset": String(state.reset) } : {} });
    if ((init.headers || {})["if-modified-since"] === state.lastModified) return new Response(null, { status: 304 });
    return new Response(JSON.stringify(state.body), { status: 200, headers: { "content-type": "application/vnd.api+json", "last-modified": state.lastModified } });
  };
  fake.state = state;
  fake.log = log;
  return fake;
}

const DTX = [{ id: "place-dwnxg", name: "Downtown Crossing" }];
const S = 1000;

/* ---------- settings ---------- */

await check("stops: at most 3, known ids only, no repeats; one direction kept, both means no filter", async () => {
  eq(mbta.cleanStops([{ id: "place-dwnxg", name: "Downtown Crossing", routes: ["Red", "Orange", "no spaces!"], directions: [1] },
    { id: "place-dwnxg" }, { id: "bad id" }, { id: "1234", directions: [0, 1] }, { id: "5" }, { id: "6" }]),
    [{ id: "place-dwnxg", name: "Downtown Crossing", routes: ["Red", "Orange"], directions: [1] }, { id: "1234", name: "1234" }, { id: "5", name: "5" }]);
  eq(mbta.cleanStops("nope"), []);
  eq(mbta.cleanStops([{ id: "x".repeat(41) }]), []);
});

await check("settings: Transit is a board state; stops are cleaned and kept", async () => {
  eq(BOARD_STATES.includes("transit"), true);
  const d = defaultSettings();
  eq(d.transit, { stops: [] });
  const s = cleanSettings({ state: "transit", transit: { stops: [{ id: "place-dwnxg", name: "Downtown Crossing" }, { id: "bad id" }] } }, d);
  eq([s.state, s.transit], ["transit", { stops: [{ id: "place-dwnxg", name: "Downtown Crossing" }] }]);
  eq(cleanSettings({ layout: "events" }, s).transit, s.transit, "other changes keep the stops");
  eq(cleanSettings({ transit: { stops: [] } }, s).transit, { stops: [] }, "all removed");
});

/* ---------- predictions to arrivals ---------- */

await check("arrival time, else departure time; sorted soonest first; badges, colors, headsigns", async () => {
  const body = answer([
    { route: "Orange", arr: T0 + 300 * S, dep: T0 + 340 * S, headsign: "Oak Grove" },
    { route: "Red", arr: null, dep: T0 + 120 * S, headsign: "Ashmont" },  // first stop of its trip: departure only
    { route: "Green-B", arr: T0 + 200 * S, dep: T0 + 230 * S, headsign: "Boston College", stop: "70078" },
    { route: "39", arr: T0 + 60 * S, dep: T0 + 60 * S, headsign: "Forest Hills via Copley Sq", stop: "1234" },
    { route: "741", arr: T0 + 500 * S, dep: T0 + 500 * S, headsign: "Logan Airport Terminals", stop: "1234" }
  ]);
  const got = mbta.mapPredictions(body, [...DTX, { id: "1234", name: "Temple Pl" }], T0);
  eq(got.map((x) => [x.badge, Math.round((x.at - T0) / S), x.headsign, x.bus]),
    [["39", 60, "Forest Hills via Copley Sq", true], ["RED", 120, "Ashmont", false], ["GLB", 200, "Boston College", false],
     ["OR", 300, "Oak Grove", false], ["SL1", 500, "Logan Airport Terminals", true]]);
  eq([got[1].color, got[1].textColor, got[0].color, got[0].textColor], [[218, 41, 28], [255, 255, 255], [255, 199, 44], [0, 0, 0]]);
  eq(got.map((x) => x.stop), ["1234", "place-dwnxg", "place-dwnxg", "place-dwnxg", "1234"], "platforms count for their station");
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

await check("his route and direction choices are kept per stop", async () => {
  const body = answer([
    { route: "Red", dir: 0, arr: T0 + 60 * S, dep: T0 + 70 * S, headsign: "Ashmont" },
    { route: "Red", dir: 1, arr: T0 + 80 * S, dep: T0 + 90 * S, headsign: "Alewife" },
    { route: "Orange", dir: 1, arr: T0 + 100 * S, dep: T0 + 110 * S, headsign: "Oak Grove" },
    { route: "39", dir: 1, arr: T0 + 120 * S, dep: T0 + 120 * S, headsign: "Back Bay", stop: "1234" },
    { route: "741", dir: 0, arr: T0 + 130 * S, dep: T0 + 130 * S, headsign: "Airport", stop: "1234" },
    { route: "Red", dir: 0, arr: T0 + 140 * S, dep: T0 + 150 * S, headsign: "Somewhere else", stop: "9999" }
  ]);
  const stops = mbta.cleanStops([{ id: "place-dwnxg", routes: ["Red"], directions: [1] }, { id: "1234", routes: ["39"] }]);
  eq(mbta.mapPredictions(body, stops, T0).map((x) => x.headsign), ["Alewife", "Back Bay"]);
});

await check("boarding: a subway train stopped at this platform, due within 90 s or already in", async () => {
  const body = answer([
    { route: "Red", arr: T0 + 60 * S, dep: T0 + 100 * S, vehicle: ["STOPPED_AT", "70077"], headsign: "stopped here, soon" },
    { route: "Red", arr: T0 - 10 * S, dep: T0 + 20 * S, vehicle: ["STOPPED_AT", "70077"], headsign: "stopped here, in" },
    { route: "Red", arr: T0 + 200 * S, dep: T0 + 240 * S, vehicle: ["STOPPED_AT", "70077"], headsign: "stopped here, not due" },
    { route: "Red", arr: T0 + 30 * S, dep: T0 + 60 * S, vehicle: ["STOPPED_AT", "70061"], headsign: "stopped elsewhere" },
    { route: "Red", arr: T0 + 20 * S, dep: T0 + 50 * S, vehicle: ["INCOMING_AT", "70077"], headsign: "incoming" },
    { route: "39", arr: T0 + 10 * S, dep: T0 + 10 * S, vehicle: ["STOPPED_AT", "1234"], headsign: "bus", stop: "1234" }
  ]);
  const got = mbta.mapPredictions(body, [...DTX, { id: "1234" }], T0);
  eq(Object.fromEntries(got.map((x) => [x.headsign, x.boarding])),
    { "stopped here, in": true, bus: false, incoming: false, "stopped elsewhere": false, "stopped here, soon": true, "stopped here, not due": false });
});

await check("a real MBTA answer (Downtown Crossing): every prediction shown, soonest first, RED and OR badges", async () => {
  const first = Math.min(...REAL.data.map((p) => Date.parse(p.attributes.arrival_time || p.attributes.departure_time)));
  const got = mbta.mapPredictions(REAL, DTX, first - 60 * S);
  eq(got.length, REAL.data.filter((p) => p.attributes.departure_time).length);
  eq(got.every((x, i) => i === 0 || got[i - 1].at <= x.at), true, "sorted");
  eq([...new Set(got.map((x) => x.badge))].sort(), ["OR", "RED"]);
  for (const x of got) if (!x.headsign || x.headsign === "Red" || x.headsign === "Orange") throw new Error("no headsign: " + JSON.stringify(x));
});

await check("headsigns and badges in the board's font: accents dropped", async () => {
  const body = answer([{ route: "Red", arr: T0 + 60 * S, dep: T0 + 70 * S, headsign: "Ashmont – Mattapan Café" }]);
  eq(mbta.mapPredictions(body, DTX, T0)[0].headsign, "Ashmont - Mattapan Cafe");
  eq(mbta.badgeFor({ id: "Mattapan", attributes: { short_name: "" } }), "MAT");
  eq(mbta.badgeFor({ id: "7xx", attributes: { short_name: "441/442" } }), "441");
});

/* ---------- reading the MBTA ---------- */

await check("one request for all his stops, with the key and a user agent; nothing without stops", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeMbta());
  fake.state.body = answer([{ arr: T0 + 60 * S, dep: T0 + 70 * S }]);
  await mbta.poll(env, [...DTX, { id: "1234" }], T0);
  eq(fake.log.length, 1);
  const q = fake.log[0].query;
  eq([fake.log[0].host, fake.log[0].path, q["filter[stop]"], q.include], ["fake-mbta.test", "/predictions", "place-dwnxg,1234", "route,trip,vehicle,stop"]);
  eq([fake.log[0].headers["x-api-key"], /scoreboard/.test(fake.log[0].headers["user-agent"])], [KEY, true]);
  await mbta.poll(env, [], T0 + 60 * S);
  eq(fake.log.length, 1, "no stops: no request");
  eq(env.DB.rows.get("mbta_now"), "null", "no stops: the reading is dropped");
});

await check("without a key: no key header (the MBTA allows 20 requests a minute by IP)", async () => {
  const env = env0({ MBTA_API_KEY: undefined });
  const fake = (globalThis.fetch = fakeMbta());
  await mbta.poll(env, DTX, T0);
  eq("x-api-key" in fake.log[0].headers, false);
});

await check("the real MBTA unless DEV=1", async () => {
  const fake = (globalThis.fetch = fakeMbta());
  await mbta.poll(env0({ DEV: undefined }), DTX, T0).catch(() => {});
  eq(fake.log[0].host, "api-v3.mbta.com");
});

await check("If-Modified-Since: a 304 keeps the arrivals (minus departed ones); new stops ask afresh", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeMbta());
  fake.state.body = answer([{ arr: T0 + 10 * S, dep: T0 + 30 * S, headsign: "A" }, { arr: T0 + 300 * S, dep: T0 + 330 * S, headsign: "B" }]);
  await mbta.poll(env, DTX, T0);
  const again = await mbta.poll(env, DTX, T0 + 60 * S);
  eq(fake.log[1].headers["if-modified-since"], fake.state.lastModified);
  eq(again.arrivals.map((x) => x.headsign), ["B"], "A has left");
  eq(again.at, T0 + 60 * S);
  await mbta.poll(env, [...DTX, { id: "1234" }], T0 + 90 * S);
  eq("if-modified-since" in fake.log[2].headers, false);
});

await check("one shared reading: check-ins within 20 s use it", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeMbta());
  await mbta.pollIfOld(env, DTX, T0);
  await mbta.pollIfOld(env, DTX, T0 + 5 * S);
  await mbta.pollIfOld(env, DTX, T0 + 19 * S);
  eq(fake.log.length, 1);
  await mbta.pollIfOld(env, DTX, T0 + 20 * S);
  eq(fake.log.length, 2);
  await mbta.pollIfOld(env, [{ id: "1234" }], T0 + 21 * S);
  eq(fake.log.length, 3, "other stops: read now");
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
  eq(fake.log.length, 2);
  eq((await mbta.status(env, T0 + 61 * S)).waitingUntil, null);
});

/* ---------- what the board gets ---------- */

await check("board: seconds until arrival and departure, from the reply's time; departed ones dropped", async () => {
  const env = env0();
  globalThis.fetch = fakeMbta();
  globalThis.fetch.state.body = answer([
    { route: "Red", arr: T0 + 20 * S, dep: T0 + 50 * S, headsign: "Ashmont" },
    { route: "39", arr: T0 + 300 * S, dep: T0 + 300 * S, headsign: "Back Bay", stop: "1234" }
  ]);
  await mbta.poll(env, [...DTX, { id: "1234" }], T0);
  const b = await mbta.forBoard(env, [...DTX, { id: "1234" }], T0 + 40 * S);
  eq(b.arrivals, [
    { in: -20, out: 10, badge: "RED", color: [218, 41, 28], textColor: [255, 255, 255], headsign: "Ashmont", bus: false, boarding: false },
    { in: 260, out: 260, badge: "39", color: [255, 199, 44], textColor: [0, 0, 0], headsign: "Back Bay", bus: true, boarding: false }]);
  eq(b.readAt, iso(T0));
  eq((await mbta.forBoard(env, [...DTX, { id: "1234" }], T0 + 60 * S)).arrivals.map((x) => x.badge), ["39"], "the train has left");
});

await check("board: at most 12; nothing for other stops or a reading over 10 minutes old", async () => {
  const env = env0();
  globalThis.fetch = fakeMbta();
  globalThis.fetch.state.body = answer(Array.from({ length: 30 }, (_, i) => ({ arr: T0 + (60 + i * 30) * S, dep: T0 + (70 + i * 30) * S })));
  await mbta.poll(env, DTX, T0);
  eq((await mbta.forBoard(env, DTX, T0)).arrivals.length, 12);
  eq((await mbta.forBoard(env, [{ id: "1234" }], T0)).arrivals, []);
  eq((await mbta.forBoard(env, DTX, T0 + 11 * 60 * S)).arrivals, []);
});

await check("the key never reaches the board, the phone or the saved reading", async () => {
  const env = env0();
  globalThis.fetch = fakeMbta();
  globalThis.fetch.state.body = answer([{ arr: T0 + 60 * S, dep: T0 + 70 * S }]);
  await mbta.poll(env, DTX, T0);
  const out = JSON.stringify([await mbta.forBoard(env, DTX, T0), await mbta.status(env, T0), [...env.DB.rows.values()]]);
  eq(out.includes(KEY), false);
  eq((await mbta.status(env, T0)).key, true);
});

console.log(count + " MBTA rules: " + (failures ? failures + " FAILED" : "all passed"));
process.exit(failures ? 1 : 0);
