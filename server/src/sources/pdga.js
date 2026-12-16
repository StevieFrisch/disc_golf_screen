/*
 * PDGA data source: real live scores for the friend's favorite players.
 *
 * Called by the server's every-minute job with the current settings. It works out which
 * events the favorites are playing, polls only what is needed, and returns a snapshot in
 * the same shape as js/data-source.js. All progress is saved in the database
 * (key "pdga_state"), because a Worker forgets everything between runs.
 *
 * PDGA rules this follows (from PDGA's email and the Live API docs):
 * - Live scores at most every 60 s, and only while a round is underway. Before tee-off and
 *   after everyone has finished, only a light check every 10 minutes (with ETag, so an
 *   unchanged answer is a cheap 304). After an event's last day, no polling at all.
 * - One request per division, shared by every favorite in that division. Full standings are
 *   loaded once per round (one request per event for all needed divisions), then only the
 *   changes since the last update (the "delta" endpoint).
 * - If-None-Match with the ETag, and a descriptive User-Agent.
 * - Player privacy: only names, places and scores are used.
 *
 * Settings (env): PDGA_PLAYER_EVENTS_URL (private, with {pdga} for the PDGA number; never
 * commit it), PDGA_USER_AGENT (optional).
 * Local testing only (needs DEV=1): PDGA_REST_BASE=<url> sends the player search to a fake PDGA.
 * PDGA_TEST_EVENT=<TournID> treats that one event as live
 * for every favorite, whatever its dates, and skips the player events lookups. Use it with a
 * finished event to try the whole flow without waiting for a live round.
 */
import { getValue, putValue } from "../store.js";

export const name = "pdga";
export const roster = null;

const LIVE_BASE = "https://www.pdga.com/apps/tournament/live-api";
const DEFAULT_USER_AGENT = "disc-golf-scoreboard/0.1 (personal LED scoreboard; PDGA Developer Program)";

const MINUTE = 60 * 1000;
const PLAYER_EVENTS_EVERY = 180 * MINUTE;  // which events each player on the board is in
const PLAYER_EVENTS_OFF_EVERY = 24 * 60 * MINUTE;  // saved players switched off the board: once a day
const PLAYER_LOOKUPS_PER_RUN = 5;
const EVENT_INFO_EVERY = 10 * MINUTE;      // event name, rounds, time zone
const LIVE_EVERY = MINUTE - 5000;          // PDGA: at most every 60 s (a little slack for timer jitter)
const QUIET_EVERY = 10 * MINUTE;           // no round underway: check now and then for a start
const FULL_RELOAD_EVERY = 30 * MINUTE;     // safety net while live: reload full standings

const ROUND_LABELS = { 11: "SF", 12: "F", 13: "PO" };
const DNF_SCORES = [888, 999];
const PALETTE = [
  [70, 130, 255], [255, 140, 30], [60, 200, 90], [200, 120, 255],
  [120, 200, 255], [255, 210, 60], [255, 110, 170], [150, 220, 120]
];

/* ---------- small helpers ---------- */

function num(v) {
  const n = Number(v);
  return v === null || v === "" || !Number.isFinite(n) ? null : n;
}

function dayIn(timeZone, now) {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch (e) {
    return now.toISOString().slice(0, 10);
  }
}

function colorFor(tournId) {
  let h = 0;
  for (const c of String(tournId)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length].slice();
}

/* Live API answers are wrapped as { data, hash }; errors come back as data = []. */
function unwrap(body) {
  return body && typeof body === "object" && "data" in body ? body.data : body;
}

/* ---------- mapping PDGA fields to the board's snapshot (pure, tested offline) ---------- */

/* Which events a player is in, from the private player events endpoint. */
export function parsePlayerEvents(list) {
  return (Array.isArray(list) ? list : [])
    .map((x) => x && x.liveResult)
    .filter(Boolean)
    .map((r) => {
      const t = r.tournament || {};
      return {
        tournId: String(r.tournId || t.tournId || ""),
        division: r.division || null,
        name: t.officialName || null,
        tier: t.tier || null,
        start: String(t.startDate || "").slice(0, 10),
        end: String(t.endDate || t.startDate || "").slice(0, 10)
      };
    })
    .filter((e) => /^\d+$/.test(e.tournId) && e.division && /^\d{4}-\d{2}-\d{2}$/.test(e.start));
}

/* The player's name and division from the same player events answer, or null if it lists no events. */
export function parsePlayerInfo(list) {
  const rows = (Array.isArray(list) ? list : []).map((x) => x && x.liveResult).filter(Boolean);
  const r = rows.find((x) => x.firstName || x.lastName);
  if (!r) return null;
  const name = [r.firstName, r.lastName].map((s) => String(s || "").trim()).filter(Boolean).join(" ");
  return name ? { name: name.slice(0, 40), division: r.division || null } : null;
}

/* Event details from /live_results_fetch_event. */
export function parseEventInfo(d) {
  if (!d || typeof d !== "object" || Array.isArray(d)) return null;
  const rounds = Object.values(d.RoundsList || {})
    .map((r) => num(r && r.Number))
    .filter((n) => n && n !== 13)
    .sort((a, b) => a - b);
  const divisionRounds = {};
  (d.Divisions || []).forEach((x) => { if (x && x.Division) divisionRounds[x.Division] = num(x.LatestRound); });
  return {
    name: d.SimpleName || d.Name || null,
    timeZone: d.TimeZone || "UTC",
    start: d.StartDate || null,
    end: d.EndDate || null,
    rounds,
    divisionRounds,
    latestRound: num(d.LatestRound)
  };
}

/* How a round shows on the board: R2/3, or a label for semis, finals and playoff. */
export function roundDisplay(rounds, n) {
  if (!n) return {};
  if (ROUND_LABELS[n]) return { round: rounds.length || 1, totalRounds: rounds.length || 1, roundLabel: ROUND_LABELS[n] };
  const i = rounds.indexOf(n);
  return { round: i === -1 ? n : i + 1, totalRounds: rounds.length || n };
}

/* Fields kept for each favorite (and merged with deltas). */
const ROW_FIELDS = ["ResultID", "PDGANum", "Name", "ShortName", "Division", "Round", "RunningPlace", "Tied",
  "ToPar", "RoundtoPar", "Played", "Completed", "RoundStarted", "RoundScore", "UpdateDate", "Scores", "Pars", "Rounds"];

export function keepRow(r) {
  const out = {};
  ROW_FIELDS.forEach((k) => { if (k in r) out[k] = r[k]; });
  /* HoleScores is trimmed to the layout length; Scores and Pars are padded to 36 slots. */
  if (Array.isArray(r.HoleScores) && r.HoleScores.length) out.HoleCount = r.HoleScores.length;
  return out;
}

/* "3,4,,," -> [3, 4, null, null], cut to n holes. */
export function parseSlots(str, n) {
  const parts = typeof str === "string" ? str.split(",") : [];
  const out = [];
  for (let i = 0; i < n; i++) out.push(num(parts[i] === undefined ? null : parts[i].trim()));
  return out;
}

/*
 * Which hole was scored most recently: the one that went from empty to filled between two
 * looks at the same player in the same round. If several filled at once (a missed minute),
 * the highest one. Keeps the old answer when nothing new was filled.
 */
export function noteLastHole(before, after) {
  const n = after.HoleCount || before.HoleCount || 18;
  const was = parseSlots(before.Scores, n), now = parseSlots(after.Scores, n);
  let last = null;
  now.forEach((v, i) => { if (v != null && was[i] == null) last = i + 1; });
  after.LastHole = last || before.LastHole || null;
  if (!after.HoleCount && before.HoleCount) after.HoleCount = before.HoleCount;
  return after;
}

/*
 * Round results for the results page. The live feed only carries the current round's score to
 * par, so the server writes each round down as it finishes (`seen`: round number -> to par, per
 * player). A round it never saw (the server started mid-event, or a player added late) comes
 * from the row's `Rounds` stroke totals minus that round's par (`roundPars`, learned from any
 * finished row; another round's par if unknown). When exactly one round is still unknown, the
 * event total settles it.
 */
export function noteRound(seen, roundPars, r) {
  const round = num(r.Round), toPar = num(r.RoundtoPar), strokes = num(r.RoundScore);
  if (!round || num(r.Completed) !== 1 || toPar == null || DNF_SCORES.includes(strokes)) return;
  seen[round] = toPar;
  if (strokes != null) roundPars[round] = strokes - toPar;
}

export function roundsFor(r, seen, roundList, roundPars) {
  const current = num(r.Round);
  if (!current) return [];
  const list = roundList && roundList.length ? roundList.filter((n) => n <= current) : Array.from({ length: current }, (_, i) => i + 1);
  const finished = list.filter((n) => n < current || (n === current && num(r.Completed) === 1));
  const totals = typeof r.Rounds === "string" ? r.Rounds.split(",").map((v) => num(v.trim())) : [];
  const anyPar = Object.values(roundPars || {}).find((v) => v != null);
  const out = finished.map((n) => {
    if (seen && seen[n] != null) return seen[n];
    const strokes = totals[n - 1];
    const par = roundPars && roundPars[n] != null ? roundPars[n] : anyPar;
    return strokes && !DNF_SCORES.includes(strokes) && par != null ? strokes - par : null;
  });
  const unknown = out.filter((v) => v == null).length;
  const total = num(r.ToPar);
  if (unknown === 1 && total != null) {
    const inProgress = num(r.Completed) === 1 ? 0 : num(r.RoundtoPar) || 0;
    out[out.indexOf(null)] = total - inProgress - out.reduce((s, v) => s + (v || 0), 0);
  }
  return out;
}

/* One stored score row -> one snapshot player. */
export function mapRow(r, tournId) {
  const dnf = DNF_SCORES.includes(num(r.RoundScore));
  const played = num(r.Played) || 0;
  let status = "notStarted";
  if (dnf) status = "dnf";
  else if (num(r.Completed) === 1) status = "finished";
  else if (num(r.RoundStarted) === 1 || played > 0) status = "playing";
  const holeCount = r.HoleCount || 18;
  const holes = typeof r.Scores === "string" ? parseSlots(r.Scores, holeCount) : null;
  let lastHole = r.LastHole || null;
  if (holes && !lastHole) holes.forEach((v, i) => { if (v != null) lastHole = i + 1; });
  return {
    id: String(r.PDGANum),
    name: r.Name || "",
    holes: holes || undefined,
    pars: holes && typeof r.Pars === "string" ? parseSlots(r.Pars, holeCount) : undefined,
    lastHole: lastHole || undefined,
    boardName: r.ShortName || undefined,
    eventId: String(tournId),
    division: r.Division || undefined,
    place: num(r.RunningPlace),
    tied: Boolean(r.Tied),
    toPar: num(r.ToPar),
    roundToPar: status === "notStarted" ? null : num(r.RoundtoPar),
    thru: played,
    status
  };
}

/* Score rows from a division block, or several blocks when the division is split into pools. */
function blockRows(block) {
  const blocks = Array.isArray(block) ? block : [block];
  return blocks.flatMap((b) => (b && Array.isArray(b.scores) ? b.scores : []));
}

function newestUpdate(rows, current) {
  let newest = current || "";
  rows.forEach((r) => { if (r && typeof r.UpdateDate === "string" && r.UpdateDate > newest) newest = r.UpdateDate; });
  return newest || null;
}

/*
 * Has this player finished the round, or are they not in it at all? Players who missed a
 * cut stay in the standings with no tee time, no card and nothing played; they never get
 * Completed = 1, so without this the round would never look over.
 */
function doneWithRound(r) {
  if (num(r.Completed) === 1 || DNF_SCORES.includes(num(r.RoundScore))) return 1;
  const started = num(r.RoundStarted) === 1 || (num(r.Played) || 0) > 0;
  const assigned = (typeof r.TeeTime === "string" && r.TeeTime !== "") || r.CardNum != null || (r.TeeStart != null && r.TeeStart !== "");
  return !started && !assigned ? 1 : 0;
}

/* Bump when the saved division shape changes, so older saved data is reloaded once. 2: leader + hole scores. */
const DIVISION_VERSION = 2;

/* Full standings for one division -> what we keep: favorites' rows, the leader, and who has finished. */
export function divisionFromFull(rows, favoriteIds) {
  const done = {};
  const favorites = {};
  let round = null;
  let leader = null;
  rows.forEach((r) => {
    if (!r || r.ResultID == null) return;
    done[r.ResultID] = doneWithRound(r);
    if (round == null) round = num(r.Round);
    if (favoriteIds.has(String(r.PDGANum))) favorites[r.ResultID] = keepRow(r);
    const place = num(r.RunningPlace);
    if (place && (!leader || place < num(leader.RunningPlace))) leader = r;
  });
  return {
    v: DIVISION_VERSION,
    round,
    done,
    favorites,
    leader: leader ? keepRow(leader) : null,
    started: rows.some((r) => num(r.RoundStarted) === 1 || (num(r.Played) || 0) > 0),
    newest: newestUpdate(rows, null)
  };
}

/* Merges delta rows (from /live_results_fetch_updated_round_scores) into a division. */
export function applyDelta(div, rows) {
  (Array.isArray(rows) ? rows : []).forEach((r) => {
    if (!r || r.ResultID == null) return;
    if ("Completed" in r) {
      const was = div.done[r.ResultID];
      const now = num(r.Completed) === 1 || DNF_SCORES.includes(num(r.RoundScore)) ? 1 : 0;
      /* A player marked "not in this round" stays so unless the delta shows them playing. */
      div.done[r.ResultID] = now === 1 || (num(r.Played) || 0) > 0 || was === undefined ? now : was;
    }
    if ("Played" in r && (num(r.Played) || 0) > 0) div.started = true;
    [div.favorites[r.ResultID], div.leader && div.leader.ResultID === r.ResultID ? div.leader : null].forEach((kept) => {
      if (!kept) return;
      const before = { Scores: kept.Scores, LastHole: kept.LastHole, HoleCount: kept.HoleCount };
      ROW_FIELDS.forEach((k) => { if (k in r) kept[k] = r[k]; });
      if ("Scores" in r) noteLastHole(before, kept);
      if ((num(kept.Played) || 0) > 0) kept.RoundStarted = 1;
    });
  });
  /*
   * Lead changed hands? Take the new leader from the delta when it carries the name (or is a
   * favorite we already keep); otherwise reload the full standings on the next run.
   */
  if (div.leader && num(div.leader.RunningPlace) !== 1) {
    const top = (Array.isArray(rows) ? rows : []).find((r) => r && num(r.RunningPlace) === 1);
    const fav = top && div.favorites[top.ResultID];
    if (fav) div.leader = { ...fav };
    else if (top && top.Name && "ToPar" in top) div.leader = keepRow(top);
    else div.leaderStale = true;
  }
  div.newest = newestUpdate(rows, div.newest);
  return div;
}

function roundOver(div) {
  const ids = Object.keys(div.done);
  return ids.length > 0 && ids.every((id) => div.done[id] === 1);
}

/* ---------- talking to PDGA ---------- */

let requestsThisRun = 0;

async function getJson(env, url, etag, what) {
  requestsThisRun++;
  const headers = { "user-agent": env.PDGA_USER_AGENT || DEFAULT_USER_AGENT, accept: "application/json" };
  if (etag) headers["if-none-match"] = etag;
  const res = await fetch(url, { headers });
  if (res.status === 304) return { notModified: true, etag };
  if (!res.ok) throw new Error("PDGA " + what + " returned HTTP " + res.status);
  return { body: await res.json(), etag: res.headers.get("etag") };
}

function live(path, params) {
  const q = new URLSearchParams(params);
  return LIVE_BASE + "/" + path + "?" + q.toString();
}

/* One player events request; returns the saved entry (events, name, division). Throws on failure. */
async function fetchPlayer(env, id, entry, now) {
  const template = env.PDGA_PLAYER_EVENTS_URL;
  if (!template || !template.includes("{pdga}")) throw new Error("PDGA_PLAYER_EVENTS_URL is not set");
  const res = await getJson(env, template.replace("{pdga}", encodeURIComponent(id)), entry && entry.etag, "player events");
  if (res.notModified && entry) return { ...entry, checkedAt: now };
  const info = parsePlayerInfo(res.body);
  return {
    checkedAt: now,
    etag: res.etag || null,
    events: parsePlayerEvents(res.body),
    /* Keep a name seen before if this answer lists no events (and so no name). */
    name: info ? info.name : (entry && entry.name) || null,
    division: info ? info.division : (entry && entry.division) || null
  };
}

/* Players on the board every 3 hours; saved players switched off the board once a day. */
async function lookUpPlayers(env, state, favorites, now, log) {
  const due = favorites
    .filter((f) => /^\d+$/.test(f.id))
    .map((f) => ({ id: f.id, entry: state.players[f.id], every: f.active === false ? PLAYER_EVENTS_OFF_EVERY : PLAYER_EVENTS_EVERY }))
    .filter((x) => !x.entry || now - x.entry.checkedAt >= x.every)
    .sort((a, b) => (a.entry ? a.entry.checkedAt : 0) - (b.entry ? b.entry.checkedAt : 0))
    .slice(0, PLAYER_LOOKUPS_PER_RUN);
  for (const { id, entry, every } of due) {
    try {
      state.players[id] = await fetchPlayer(env, id, entry, now);
    } catch (err) {
      log.push(err.message);
      if (entry) entry.checkedAt = now - every + 15 * MINUTE;  // retry in 15 minutes
      if (/not set/.test(err.message)) return;
    }
  }
}

/*
 * The phone's "Look up" for one PDGA number: one request, saved like a scheduled lookup so the
 * every-minute job does not repeat it. Returns { found, name, division, events }.
 */
export async function lookUpOne(env, id) {
  const now = Date.now();
  const state = (await getValue(env, "pdga_state")) || emptyState();
  if (!state.players) state.players = {};
  requestsThisRun = 0;
  const entry = await fetchPlayer(env, id, null, now);
  state.players[id] = entry;
  await putValue(env, "pdga_state", state);
  return { found: Boolean(entry.name), name: entry.name, division: entry.division, events: entry.events };
}

/* ---------- PDGA REST API: player search for the phone ---------- */
/*
 * https://api.pdga.com/services/json (PDGA Developer Program, owner cleared with PDGA 2026-12-15).
 * Needs the owner's PDGA login as Cloudflare secrets PDGA_USERNAME and PDGA_PASSWORD (he stores
 * them himself with `wrangler secret put`; never in the repo). One session is kept in D1
 * ("pdga_rest_session") and reused; a new login only when PDGA rejects it or the login secrets
 * changed (the session carries a SHA-256 fingerprint of username and password, never the
 * password itself). After a failed login no new try for LOGIN_RETRY_AFTER with the same login,
 * so a wrong password can never hammer his account; a changed login is tried at once.
 * PDGA limit: 70 requests every 10 s per IP; the phone is held far below that (index.js).
 * Search results are shown, never stored.
 */
const REST_BASE = "https://api.pdga.com/services/json";

/* Local testing only (needs DEV=1): PDGA_REST_BASE points the search at a fake PDGA. */
function restBase(env) {
  return env.DEV === "1" && env.PDGA_REST_BASE ? env.PDGA_REST_BASE : REST_BASE;
}
const LOGIN_RETRY_AFTER = 10 * MINUTE;
export const SEARCH_LIMIT = 20;

export function restReady(env) {
  return Boolean(env.PDGA_USERNAME && env.PDGA_PASSWORD);
}

/*
 * What the phone typed, as PDGA queries to try in order (the second only if the first finds
 * nobody): a number; "Last" (then as a first name); "First Last" (then "Last First");
 * "First Middle Last" (then "First Middle" + "Last"); "Last, First". null if unusable.
 */
export function searchTries(text) {
  const first = searchParams(text);
  if (!first) return null;
  const t = String(text).trim().replace(/\s+/g, " ");
  const words = t.split(" ");
  if (first.pdga_number || t.includes(",")) return [first];
  if (words.length === 1) return [first, { first_name: words[0] }];
  if (words.length === 2) return [first, { first_name: words[1], last_name: words[0] }];
  return [first, { first_name: words.slice(0, -1).join(" "), last_name: words[words.length - 1] }];
}

function searchParams(text) {
  const t = String(text || "").trim().replace(/\s+/g, " ");
  if (/^#?\d{1,9}$/.test(t)) return { pdga_number: t.replace("#", "") };
  if (!t || t.length > 60 || /[^\p{L}\p{M}' .,-]/u.test(t)) return null;
  const comma = t.indexOf(",");
  if (comma !== -1) {
    const last = t.slice(0, comma).trim(), first = t.slice(comma + 1).trim();
    if (!last) return null;
    return first ? { first_name: first, last_name: last } : { last_name: last };
  }
  const words = t.split(" ");
  if (words.length === 1) return { last_name: words[0] };
  return { first_name: words[0], last_name: words.slice(1).join(" ") };
}

/* One player from PDGA's answer, only what the phone shows. */
export function mapRestPlayer(p) {
  const name = [p.first_name, p.last_name].map((x) => String(x || "").trim()).filter(Boolean).join(" ");
  const place = [p.city, p.state_prov, p.country].map((x) => String(x || "").trim()).filter(Boolean).join(", ");
  const expires = p.membership_expiration_date || null;
  return {
    id: String(p.pdga_number || "").trim(),
    name,
    place: place || null,
    rating: num(p.rating),
    classification: p.classification === "P" ? "Pro" : p.classification === "A" ? "Am" : null,
    current: /current/i.test(String(p.membership_status || "")),
    expires
  };
}

/* Fingerprint of the stored login, so a changed secret is noticed. Not reversible. */
async function loginPrint(env) {
  const bytes = new TextEncoder().encode("pdga-login\n" + env.PDGA_USERNAME + "\n" + env.PDGA_PASSWORD);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash.slice(0, 12), (b) => b.toString(16).padStart(2, "0")).join("");
}

class RestError extends Error {
  constructor(message, kind) {
    super(message);
    this.kind = kind;  // "login", "busy", "bad", "down"
  }
}

async function restLogin(env, now, who) {
  const failed = await getValue(env, "pdga_rest_login_failed");
  if (failed && failed.who === who && now - failed.at < LOGIN_RETRY_AFTER) throw new RestError("PDGA login failed recently", "login");
  const res = await fetch(restBase(env) + "/user/login", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json", "user-agent": env.PDGA_USER_AGENT || DEFAULT_USER_AGENT },
    body: JSON.stringify({ username: env.PDGA_USERNAME, password: env.PDGA_PASSWORD })
  });
  if (res.status === 429) throw new RestError("PDGA rate limit", "busy");
  let body = null;
  try { body = await res.json(); } catch (e) { /* not JSON */ }
  if (!res.ok || !body || !body.session_name || !body.sessid) {
    if (res.status >= 500) throw new RestError("PDGA login returned HTTP " + res.status, "down");
    await putValue(env, "pdga_rest_login_failed", { at: now, status: res.status, who });
    throw new RestError("PDGA login was refused (HTTP " + res.status + ")", "login");
  }
  const session = { session_name: body.session_name, sessid: body.sessid, token: body.token || null, at: now, who };
  await putValue(env, "pdga_rest_session", session);
  await putValue(env, "pdga_rest_login_failed", null);
  return session;
}

/* GET a REST service with the saved session; logs in (once more) when there is none or it was rejected. */
async function restGet(env, path, params, now) {
  const who = await loginPrint(env);
  let session = await getValue(env, "pdga_rest_session");
  if (session && session.who !== who) session = null;  // the login secrets changed: log in with the new ones
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!session) session = await restLogin(env, now, who);
    const headers = {
      accept: "application/json",
      "user-agent": env.PDGA_USER_AGENT || DEFAULT_USER_AGENT,
      cookie: session.session_name + "=" + session.sessid
    };
    if (session.token) headers["x-csrf-token"] = session.token;
    const res = await fetch(restBase(env) + path + "?" + new URLSearchParams(params).toString(), { headers });
    if (res.status === 401 || res.status === 403) {
      await putValue(env, "pdga_rest_session", null);
      session = null;
      continue;
    }
    if (res.status === 429) throw new RestError("PDGA rate limit", "busy");
    if (res.status === 404) return { players: [] };  // nothing matched
    if (res.status === 400) throw new RestError("PDGA did not accept the search", "bad");
    if (!res.ok) throw new RestError("PDGA search returned HTTP " + res.status, "down");
    return res.json();
  }
  throw new RestError("PDGA kept rejecting the session", "login");
}

/*
 * The phone's search: up to SEARCH_LIMIT players for a name or number, best known first
 * (current members, then by rating). One request, or two when the first reading of the name
 * finds nobody (see searchTries). Returns { players, more }.
 */
export async function searchPlayers(env, text, now = Date.now()) {
  const tries = searchTries(text);
  if (!tries) throw new RestError("Type a name or a PDGA number.", "bad");
  let list = [];
  for (const params of tries) {
    const body = await restGet(env, "/players", { ...params, limit: SEARCH_LIMIT + 1 }, now);
    list = Array.isArray(body && body.players) ? body.players : [];
    if (list.length) break;
  }
  const players = list.map(mapRestPlayer).filter((p) => /^\d+$/.test(p.id) && p.name);
  players.sort((a, b) => (b.current - a.current) || ((b.rating || 0) - (a.rating || 0)) || a.name.localeCompare(b.name));
  return { players: players.slice(0, SEARCH_LIMIT), more: players.length > SEARCH_LIMIT };
}

/* PDGA's name for one number (for the add card when the player has no recent events), or null. */
export async function restName(env, id, now = Date.now()) {
  const body = await restGet(env, "/players", { pdga_number: id }, now);
  const p = Array.isArray(body && body.players) ? body.players.map(mapRestPlayer).find((x) => x.id === String(id)) : null;
  return p && p.name ? p : null;
}

/* What the phone shows about each saved player: PDGA's name and their events, from the lookups. */
export async function playerInfo(env) {
  const state = (await getValue(env, "pdga_state")) || emptyState();
  const out = {};
  Object.entries(state.players || {}).forEach(([id, p]) => {
    out[id] = { name: p.name || null, division: p.division || null, events: p.events || [], checkedAt: p.checkedAt || null };
  });
  return out;
}

async function refreshEventInfo(env, state, tournId, now, log) {
  const ev = state.events[tournId] || (state.events[tournId] = {});
  if (ev.info && now - (ev.checkedAt || 0) < EVENT_INFO_EVERY) return ev.info;
  try {
    const res = await getJson(env, live("live_results_fetch_event", { TournID: tournId }), ev.etag, "event");
    ev.checkedAt = now;
    if (!res.notModified) {
      const info = parseEventInfo(unwrap(res.body));
      if (info) { ev.info = info; ev.etag = res.etag || null; }
    }
  } catch (err) {
    log.push(err.message);
  }
  return ev.info || null;
}

/* Brings one event's divisions up to date, using as few requests as possible. */
async function refreshStandings(env, state, tournId, divisions, info, favoriteIds, now, log) {
  const key = (d) => tournId + ":" + d;
  const needFull = [];
  const needDelta = [];
  let onlyQuietChecks = true;  // the ETag shortcut is only safe when nothing about the request changed

  divisions.forEach((d) => {
    const div = state.divisions[key(d)];
    const wantRound = info.divisionRounds[d] || info.latestRound;
    if (!div || (wantRound && div.round !== wantRound) || div.favoritesKey !== [...favoriteIds].sort().join(",") ||
        div.leaderStale || div.v !== DIVISION_VERSION) {  /* saved by older code: reload once */
      needFull.push(d);
      onlyQuietChecks = false;
      return;
    }
    const underway = div.started && !roundOver(div);
    if (underway) {
      if (now - div.loadedAt >= FULL_RELOAD_EVERY) { needFull.push(d); onlyQuietChecks = false; }
      else if (now - div.polledAt >= LIVE_EVERY) needDelta.push(d);
    } else if (now - div.polledAt >= QUIET_EVERY) {
      needFull.push(d);
    }
  });

  if (needFull.length) {
    const etagKey = tournId + ":" + needFull.slice().sort().join(",");
    const etag = state.fullEtags[etagKey];
    try {
      const res = await getJson(env, live("live_results_fetch", { TournID: tournId, Divisions: needFull.join(",") }),
        etag && onlyQuietChecks ? etag : null, "standings");
      if (res.notModified) {
        needFull.forEach((d) => { state.divisions[key(d)].polledAt = now; });
      } else {
        const data = unwrap(res.body);
        state.fullEtags[etagKey] = res.etag || null;
        needFull.forEach((d) => {
          const block = data && !Array.isArray(data) ? data[d] : null;
          if (!block) return;
          const div = divisionFromFull(blockRows(block), favoriteIds);
          /* Keep track of each favorite's last hole across full reloads within a round. */
          const old = state.divisions[key(d)];
          if (old && old.round === div.round) {
            Object.keys(div.favorites).forEach((id) => { if (old.favorites[id]) noteLastHole(old.favorites[id], div.favorites[id]); });
          }
          div.loadedAt = now;
          div.polledAt = now;
          div.favoritesKey = [...favoriteIds].sort().join(",");
          state.divisions[key(d)] = div;
        });
      }
    } catch (err) {
      log.push(err.message);
    }
  }

  for (const d of needDelta) {
    const div = state.divisions[key(d)];
    try {
      const params = { TournID: tournId, Division: d, Round: div.round };
      if (div.newest) params.UpdatedAfter = div.newest.slice(0, 19);
      const res = await getJson(env, live("live_results_fetch_updated_round_scores", params), null, "score updates");
      div.polledAt = now;
      if (!res.notModified) applyDelta(div, unwrap(res.body));
    } catch (err) {
      log.push(err.message);
    }
  }
}

/* ---------- the source ---------- */

function emptyState() {
  return { players: {}, events: {}, divisions: {}, fullEtags: {} };
}

/* Called every minute. Returns the snapshot for the board. */
export async function refresh(env, settings) {
  const now = Date.now();
  const nowDate = new Date(now);
  const state = (await getValue(env, "pdga_state")) || emptyState();
  ["players", "events", "divisions", "fullEtags"].forEach((k) => { if (!state[k]) state[k] = {}; });
  const log = [];
  requestsThisRun = 0;
  /* Only players on the board are polled for scores. Every saved player is looked up (to know
     their name and events), the ones switched off only once a day. */
  const saved = (settings && settings.favorites) || [];
  const favorites = saved.filter((f) => f.active !== false);
  const favoriteIds = new Set(favorites.map((f) => f.id));

  const testEvent = env.DEV === "1" && /^\d+$/.test(env.PDGA_TEST_EVENT || "") ? env.PDGA_TEST_EVENT : null;
  if (!testEvent) await lookUpPlayers(env, state, saved, now, log);
  /* Forget lookups for players he removed (a Look up not added yet is kept for an hour). */
  const savedIds = new Set(saved.map((f) => f.id));
  Object.keys(state.players).forEach((id) => {
    if (!savedIds.has(id) && now - (state.players[id].checkedAt || 0) > 60 * MINUTE) delete state.players[id];
  });

  /* Which events matter, and which divisions at each. */
  const byEvent = {};
  if (testEvent) {
    const info = await refreshEventInfo(env, state, testEvent, now, log);
    if (info) byEvent[testEvent] = {
      stub: { tournId: testEvent, name: info.name, start: "0000-00-00", end: "9999-12-31" },
      divisions: new Set(Object.keys(info.divisionRounds))
    };
  }
  if (!testEvent) favorites.forEach((f) => {
    const entry = state.players[f.id];
    (entry ? entry.events : []).forEach((e) => {
      const ev = byEvent[e.tournId] || (byEvent[e.tournId] = { stub: e, divisions: new Set() });
      ev.divisions.add(e.division);
    });
  });

  const events = [];
  const players = [];
  for (const [tournId, { stub, divisions }] of Object.entries(byEvent)) {
    const tz = (state.events[tournId] && state.events[tournId].info && state.events[tournId].info.timeZone) || "UTC";
    const today = dayIn(tz, nowDate);
    if (today < stub.start) {
      events.push({ id: tournId, name: stub.name || "Event " + tournId, status: "upcoming", startDate: stub.start, color: colorFor(tournId) });
      continue;
    }
    if (stub.end && today > stub.end) continue;  // finished: stop polling it

    const info = await refreshEventInfo(env, state, tournId, now, log);
    if (!info) continue;
    await refreshStandings(env, state, tournId, [...divisions], info, favoriteIds, now, log);

    let round = null;
    let allOver = true;
    const leaders = {};
    const evState = state.events[tournId];
    const seen = evState.seenRounds || (evState.seenRounds = {});
    const roundPars = evState.roundPars || (evState.roundPars = {});
    const withRounds = (r) => {
      const id = String(r.PDGANum);
      noteRound(seen[id] || (seen[id] = {}), roundPars, r);
      return { ...mapRow(r, tournId), rounds: roundsFor(r, seen[id], info.rounds, roundPars) };
    };
    [...divisions].forEach((d) => {
      const div = state.divisions[tournId + ":" + d];
      if (!div) { allOver = false; return; }
      if (round == null) round = div.round;
      if (!roundOver(div)) allOver = false;
      Object.values(div.favorites).forEach((r) => players.push(withRounds(r)));
      if (div.leader) leaders[d] = withRounds(div.leader);
    });
    const last = info.rounds.length ? info.rounds[info.rounds.length - 1] : null;
    events.push({
      id: tournId,
      name: info.name || stub.name || "Event " + tournId,
      status: "live",
      /* The last round is over for every division followed: final results (see phases.js). */
      finished: Boolean(round && last && round === last && allOver) || undefined,
      color: colorFor(tournId),
      leaders,
      ...roundDisplay(info.rounds, round || info.latestRound)
    });
  }

  /* Forget events nobody follows any more. */
  Object.keys(state.events).forEach((id) => { if (!byEvent[id]) delete state.events[id]; });
  Object.keys(state.divisions).forEach((k) => { if (!byEvent[k.split(":")[0]]) delete state.divisions[k]; });

  state.lastRun = { at: nowDate.toISOString(), requests: requestsThisRun, problems: log.slice(0, 5) };
  await putValue(env, "pdga_state", state);
  if (log.length) console.warn("pdga:", log.join("; "));

  return { updatedAt: nowDate.toISOString(), events, players };
}
