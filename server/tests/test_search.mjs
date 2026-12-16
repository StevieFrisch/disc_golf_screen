/*
 * Player search over PDGA's REST API (server/src/sources/pdga.js), against a fake PDGA and a
 * fake database: reading what was typed, logging in once and reusing the session, logging in
 * again when PDGA rejects it, holding off after a refused login, and what the phone gets back.
 * Run from the repo root:  node server/tests/test_search.mjs
 */
import * as pdga from "../src/sources/pdga.js";

let failures = 0;
let count = 0;
function check(name, fn) {
  count++;
  return Promise.resolve()
    .then(fn)
    .then(() => console.log("PASS  " + name))
    .catch((err) => { failures++; console.log("FAIL  " + name + "\n      " + (err && err.message)); });
}
function eq(a, b, what) {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((what || "value") + ": wanted " + JSON.stringify(b) + ", got " + JSON.stringify(a));
}

/* A D1 stand-in for store.js (prepare/bind/first/run). */
function fakeDb() {
  const rows = new Map();
  return {
    rows,
    prepare(sql) {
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

const PLAYERS = [
  { first_name: "Paul", last_name: "McBeth", pdga_number: "27523", membership_status: "current", classification: "P", city: "Huntington Beach", state_prov: "CA", country: "US", rating: "1040" },
  { first_name: "Paula", last_name: "McBeth", pdga_number: "99001", membership_status: "expired", classification: "A", rating: null },
  { first_name: "Pat", last_name: "McBeth", pdga_number: "99002", membership_status: "current", classification: "A", city: null, state_prov: null, country: null, rating: "910" },
  { first_name: "Ann", last_name: "Smith", pdga_number: "5" },
  { first_name: "Mary Ann", last_name: "Smith", pdga_number: "6", membership_status: "current" }
];

/* Fake PDGA: login, players (exact, case-insensitive matches), with switches for failures. */
function fakePdga(opts = {}) {
  const log = [];
  let sessions = 0;
  const valid = new Set();
  const fake = async (url, init = {}) => {
    const u = new URL(url);
    const headers = init.headers || {};
    log.push({ path: u.pathname, query: Object.fromEntries(u.searchParams), method: init.method || "GET", headers, body: init.body || null });
    if (u.pathname === "/services/json/user/login") {
      if (opts.loginStatus) return new Response("{}", { status: opts.loginStatus });
      const b = JSON.parse(init.body);
      if (!((b.username === "owner" && b.password === "pw") || (b.username === "owner2" && b.password === "Secret-Pass-77"))) return new Response(JSON.stringify(["Wrong username or password."]), { status: 401 });
      sessions++;
      const sid = "sid" + sessions + "-" + b.username;
      valid.add(sid);
      return new Response(JSON.stringify({ sessid: sid, session_name: "SSESSabc", token: "t5_" + sessions, user: {} }), { status: 200 });
    }
    if (u.pathname === "/services/json/players") {
      const cookie = headers.cookie || "";
      const sid = cookie.split("=")[1];
      if (cookie.split("=")[0] !== "SSESSabc" || !valid.has(sid)) return new Response(JSON.stringify(["Access denied"]), { status: 403 });
      if (opts.rateLimited) return new Response(JSON.stringify({ status: 4, errmsg: "Rate limit exceeded." }), { status: 429 });
      const q = Object.fromEntries(u.searchParams);
      const lc = (x) => String(x || "").toLowerCase();
      let list;
      if (q.pdga_number) list = PLAYERS.filter((p) => p.pdga_number === q.pdga_number);
      else list = PLAYERS.filter((p) => (!q.last_name || lc(p.last_name) === lc(q.last_name)) && (!q.first_name || lc(p.first_name) === lc(q.first_name)));
      if (opts.many) list = Array.from({ length: 30 }, (_, i) => ({ first_name: "Joe", last_name: "Doe", pdga_number: String(1000 + i), membership_status: "current", rating: String(800 + i) }));
      list = list.slice(0, Number(q.limit || 10));
      if (!list.length) return new Response(JSON.stringify({ status: 1, players: [] }), { status: q.pdga_number ? 404 : 200 });
      return new Response(JSON.stringify({ sessid: sid, status: 0, players: list }), { status: 200 });
    }
    return new Response("not found", { status: 404 });
  };
  fake.log = log;
  fake.expire = () => valid.clear();
  return fake;
}

function setup(opts) {
  const env = { DB: fakeDb(), PDGA_USERNAME: "owner", PDGA_PASSWORD: "pw" };
  const fake = fakePdga(opts);
  globalThis.fetch = fake;
  return { env, fake };
}

const T0 = Date.UTC(2026, 11, 15, 20, 0, 0);

await check("what he types becomes PDGA queries", () => {
  eq(pdga.searchTries("27523"), [{ pdga_number: "27523" }]);
  eq(pdga.searchTries(" #27523 "), [{ pdga_number: "27523" }]);
  eq(pdga.searchTries("mcbeth"), [{ last_name: "mcbeth" }, { first_name: "mcbeth" }]);
  eq(pdga.searchTries("Paul  McBeth"), [{ first_name: "Paul", last_name: "McBeth" }, { first_name: "McBeth", last_name: "Paul" }]);
  eq(pdga.searchTries("McBeth, Paul"), [{ first_name: "Paul", last_name: "McBeth" }]);
  eq(pdga.searchTries("Mary Ann Smith"), [{ first_name: "Mary", last_name: "Ann Smith" }, { first_name: "Mary Ann", last_name: "Smith" }]);
  eq(pdga.searchTries("José Núñez-O'Brien"), [{ first_name: "José", last_name: "Núñez-O'Brien" }, { first_name: "Núñez-O'Brien", last_name: "José" }]);
  for (const bad of ["", "   ", "a<b", "x;drop", "1234567890", ", Paul", "x".repeat(61)]) eq(pdga.searchTries(bad), null, JSON.stringify(bad));
});

await check("no login stored: search is not offered", () => {
  eq(pdga.restReady({}), false);
  eq(pdga.restReady({ PDGA_USERNAME: "owner" }), false);
  eq(pdga.restReady({ PDGA_USERNAME: "owner", PDGA_PASSWORD: "pw" }), true);
});

await check("finds players, best known first, only what the phone shows", async () => {
  const { env } = setup();
  const r = await pdga.searchPlayers(env, "McBeth", T0);
  eq(r.players.map((p) => p.id), ["27523", "99002", "99001"], "order (current members by rating, then expired)");
  eq(r.players[0], { id: "27523", name: "Paul McBeth", place: "Huntington Beach, CA, US", rating: 1040, classification: "Pro", current: true, expires: null });
  eq(r.players[1].place, null, "private location stays empty");
  eq(r.players[2].current, false);
  eq(r.more, false);
});

await check("logs in once and reuses the session", async () => {
  const { env, fake } = setup();
  await pdga.searchPlayers(env, "Paul McBeth", T0);
  await pdga.searchPlayers(env, "27523", T0 + 1000);
  await pdga.searchPlayers(env, "McBeth", T0 + 2000);
  eq(fake.log.filter((x) => x.path.endsWith("/user/login")).length, 1, "logins");
  const call = fake.log.find((x) => x.path.endsWith("/players"));
  eq(call.headers.cookie, "SSESSabc=sid1-owner", "cookie");
  eq(call.headers["x-csrf-token"], "t5_1", "token header");
  if (!/disc-golf-scoreboard/.test(call.headers["user-agent"])) throw new Error("no User-Agent");
  const login = fake.log.find((x) => x.path.endsWith("/user/login"));
  eq(login.method, "POST");
  for (const x of fake.log) if (/pw/.test(x.path + JSON.stringify(x.query))) throw new Error("password in a URL");
});

await check("logs in again when PDGA rejects the session", async () => {
  const { env, fake } = setup();
  await pdga.searchPlayers(env, "McBeth", T0);
  fake.expire();
  const r = await pdga.searchPlayers(env, "McBeth", T0 + 60000);
  eq(r.players.length, 3);
  eq(fake.log.filter((x) => x.path.endsWith("/user/login")).length, 2, "logins");
});

await check("a refused login is not retried for 10 minutes", async () => {
  const { env, fake } = setup();
  env.PDGA_PASSWORD = "wrong";
  for (const t of [0, 1000, 5 * 60000]) {
    try { await pdga.searchPlayers(env, "McBeth", T0 + t); throw new Error("no error"); } catch (err) { eq(err.kind, "login", "kind"); }
  }
  eq(fake.log.filter((x) => x.path.endsWith("/user/login")).length, 1, "logins in 10 minutes");
  env.PDGA_PASSWORD = "pw";
  const r = await pdga.searchPlayers(env, "McBeth", T0 + 10 * 60000 + 1);
  eq(r.players.length, 3, "works again after he fixes it");
  eq(fake.log.filter((x) => x.path.endsWith("/user/login")).length, 2, "logins");
});

await check("a changed login is used at once, without waiting for PDGA to reject the old session", async () => {
  const { env, fake } = setup();
  await pdga.searchPlayers(env, "McBeth", T0);
  env.PDGA_USERNAME = "owner2";
  env.PDGA_PASSWORD = "Secret-Pass-77";
  await pdga.searchPlayers(env, "McBeth", T0 + 1000);
  const logins = fake.log.filter((x) => x.path.endsWith("/user/login"));
  eq(logins.length, 2, "logins");
  eq(JSON.parse(logins[1].body).username, "owner2", "second login");
  const last = fake.log.filter((x) => x.path.endsWith("/players")).pop();
  eq(last.headers.cookie, "SSESSabc=sid2-owner2", "new session used");
  await pdga.searchPlayers(env, "McBeth", T0 + 2000);
  eq(fake.log.filter((x) => x.path.endsWith("/user/login")).length, 2, "then reused");
});

await check("after a refused login, a corrected login is tried at once", async () => {
  const { env, fake } = setup();
  env.PDGA_PASSWORD = "wrong";
  try { await pdga.searchPlayers(env, "McBeth", T0); } catch (err) { eq(err.kind, "login"); }
  env.PDGA_USERNAME = "owner2";
  env.PDGA_PASSWORD = "Secret-Pass-77";
  eq((await pdga.searchPlayers(env, "McBeth", T0 + 1000)).players.length, 3, "works right away");
  eq(fake.log.filter((x) => x.path.endsWith("/user/login")).length, 2, "logins");
});

await check("the password is never saved, only a fingerprint", async () => {
  const { env } = setup();
  env.PDGA_USERNAME = "owner2";
  env.PDGA_PASSWORD = "Secret-Pass-77";
  await pdga.searchPlayers(env, "McBeth", T0);
  const saved = [...env.DB.rows.values()].join(" ");
  if (/Secret-Pass-77/.test(saved)) throw new Error("password saved");
  const who = JSON.parse(env.DB.rows.get("pdga_rest_session")).who;
  if (!/^[0-9a-f]{24}$/.test(who)) throw new Error("no fingerprint: " + who);
});

await check("PDGA busy or down gives a clear kind of error, and keeps the session", async () => {
  let { env, fake } = setup({ rateLimited: true });
  try { await pdga.searchPlayers(env, "McBeth", T0); throw new Error("no error"); } catch (err) { eq(err.kind, "busy"); }
  ({ env } = setup({ loginStatus: 503 }));
  try { await pdga.searchPlayers(env, "McBeth", T0); throw new Error("no error"); } catch (err) { eq(err.kind, "down"); }
  try { await pdga.searchPlayers(env, "McBeth", T0 + 1000); throw new Error("no error"); } catch (err) { eq(err.kind, "down", "a PDGA outage is not a wrong password"); }
});

await check("tries the other reading of a name when the first finds nobody", async () => {
  const { env, fake } = setup();
  eq((await pdga.searchPlayers(env, "Mary Ann Smith", T0)).players.map((p) => p.id), ["6"]);
  eq((await pdga.searchPlayers(env, "McBeth Paul", T0)).players.map((p) => p.id), ["27523"]);
  eq((await pdga.searchPlayers(env, "Paul", T0)).players.map((p) => p.id), ["27523"], "a single first name");
  const before = fake.log.length;
  eq((await pdga.searchPlayers(env, "Nobody Here", T0)).players, []);
  eq(fake.log.length - before, 2, "at most two requests per search");
  const before2 = fake.log.length;
  await pdga.searchPlayers(env, "Ann Smith", T0);
  eq(fake.log.length - before2, 1, "stops once someone is found");
});

await check("at most 20 players, and says when there are more", async () => {
  const { env, fake } = setup({ many: true });
  const r = await pdga.searchPlayers(env, "Doe", T0);
  eq(r.players.length, 20);
  eq(r.more, true);
  eq(fake.log.find((x) => x.path.endsWith("/players")).query.limit, "21", "asks for one extra to know");
});

await check("a number search and the name for the add card", async () => {
  const { env } = setup();
  eq((await pdga.searchPlayers(env, "27523", T0)).players.map((p) => p.name), ["Paul McBeth"]);
  eq((await pdga.searchPlayers(env, "424242", T0)).players, [], "unknown number (PDGA answers 404)");
  eq((await pdga.restName(env, "27523", T0)).name, "Paul McBeth");
  eq(await pdga.restName(env, "424242", T0), null);
});

await check("results are not stored, only the session", async () => {
  const { env } = setup();
  await pdga.searchPlayers(env, "McBeth", T0);
  eq([...env.DB.rows.keys()].sort(), ["pdga_rest_login_failed", "pdga_rest_session"]);
  if (/McBeth/.test([...env.DB.rows.values()].join(" "))) throw new Error("a result was saved");
});

console.log(count + " search rules: " + (failures ? failures + " FAILED" : "all passed"));
process.exit(failures ? 1 : 0);
