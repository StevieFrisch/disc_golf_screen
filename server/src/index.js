/*
 * Disc golf scoreboard server (Cloudflare Worker).
 *
 * Routes
 *   GET  /api/board                  the board's check-in. Header: Authorization: Bearer <BOARD_TOKEN>.
 *                                    Optional query: fw (board software version), rssi (Wi-Fi signal),
 *                                    page and age (page on screen, ms shown; for the live mirror).
 *                                    Returns { v, serverTime, source, display, snapshot }, plus spotify in the
 *                                    Spotify state and transit (next MBTA arrivals, mbta.js) in the Transit state.
 *   GET  /s/<SETTINGS_TOKEN>         phone settings page (the secret link)
 *   GET  /s/<SETTINGS_TOKEN>/api/settings   settings, board status, source info
 *   PUT  /s/<SETTINGS_TOKEN>/api/settings   save settings (JSON body, partial is fine)
 *   GET  /s/<SETTINGS_TOKEN>/api/lookup?pdga=<number>   look up a player by PDGA number (name, now or next event)
 *   GET  /s/<SETTINGS_TOKEN>/api/search?q=<name or number>   find players (PDGA REST API, needs PDGA_USERNAME/PASSWORD)
 *   GET  /s/<SETTINGS_TOKEN>/api/view       live mirror: the board's reply plus where it last said it was
 *   GET  /s/<SETTINGS_TOKEN>/board          full-size live mirror of the real board, with a debug panel
 *   GET  /s/<SETTINGS_TOKEN>/js/<file>      font.js, display.js, screens.js, life.js, mirror.js (js/board-mirror.js) for the mirror and thumbs.js for the thumbnails (as text)
 *   GET  /s/<SETTINGS_TOKEN>/spotify/signin    starts the Spotify sign-in (needs SPOTIFY_CLIENT_ID/SECRET)
 *   GET  /s/<SETTINGS_TOKEN>/api/mbta/near?lat=&lon=   MBTA stops near a place (rounded to ~100 m, not stored)
 *   GET  /s/<SETTINGS_TOKEN>/api/mbta/find?q=   a subway station by name, or a stop by the number on its sign
 *   GET  /s/<SETTINGS_TOKEN>/api/mbta/stop?id=  the lines at one stop and where each direction goes
 *   GET  /s/<SETTINGS_TOKEN>/api/weather/search?q=   places for the weather (ZIP code or town, US; not stored)
 *   GET  /s/<SETTINGS_TOKEN>/api/clock/search?q=     cities for the world clock (any country, with time zone; not stored)
 *   GET  /spotify/setup                  public setup steps for the Spotify app (no secrets; holds the callback address)
 *   GET  /spotify/callback               Spotify sends the phone back here (fixed address, checked by a one-time state)
 *   POST /s/<SETTINGS_TOKEN>/api/spotify/signout   forget the Spotify sign-in and what was playing
 *   GET  /api/board/art?id=<id>          the album cover the board's reply names (board token); also
 *                                    /s/<SETTINGS_TOKEN>/api/art?id=<id> for the mirror
 *   GET  /api/board/file?v=<n>&name=<file>   one file of a board release (cloud updates), board token
 *   POST /admin/releases             publish a board release (board/tools/publish.py). Header:
 *                                    Authorization: Bearer <PUBLISH_TOKEN>. Body: {mode, title, notes, files}
 *   POST /admin/offer                {version, mode}: send the board to an existing release (going back)
 *   GET  /admin/status               releases, what is offered, what the board runs and reported
 *   POST /dev/tick, POST /dev/scenario?id=  local development only (DEV=1)
 *
 * Scheduled every minute: refresh() gets new scores from the data source and saves them.
 *
 * Secrets (never in the repo): SETTINGS_TOKEN, BOARD_TOKEN, PUBLISH_TOKEN (the owner's, for board
 * releases; without it the /admin routes do not exist). Local copies live in .dev.vars.
 */
import settingsHtml from "./settings.html";
import * as spotify from "./spotify.js";
import * as mbta from "./mbta.js";
import * as weather from "./weather.js";
import { getValue, putValue, deleteValue, withCache, prefetch } from "./store.js";
import * as soakTest from "./soak.js";
import * as palette from "./palette.js";
import { nextCheckinAt, routineCheckin } from "./timing.js";
import { COVER_LOOKS } from "./spotify-art.js";
import { defaultSettings, cleanSettings, displayFor, PAGE_SECONDS, PAGE_SECONDS_RANGE, DIM_RANGE, LAYOUTS, TAG_COLORS, BOARD_STATES, IDLE_SCREENS, LIFE_COLORS, CLOCK_STYLES, SHUFFLE_MINUTES, PANEL_DEPTHS } from "./settings.js";
import * as sample from "./sources/sample.js";
import * as pdga from "./sources/pdga.js";
import fontJs from "../../js/font.js";
import displayJs from "../../js/display.js";
import screensJs from "../../js/screens.js";
import lifeJs from "../../js/life.js";
import idlesJs from "../../js/idles.js";
import wxiconsJs from "../../js/wxicons.js";
import mirrorJs from "../../js/board-mirror.js";
import thumbsJs from "../../js/thumbs.js";
import mirrorHtml from "./mirror.html";
import spotifySetupHtml from "./spotify-setup.html";
import * as releases from "./releases.js";
import { notePhase, boardView, golfShows, COOLDOWNS, BETWEEN_CHOICES, BETWEEN_EVENT_CHOICES, AFTER_KEEP_HOURS } from "./phases.js";

/* Served to the phone page at /s/<token>/js/<name> for the live mirror. */
const MIRROR_JS = { "font.js": fontJs, "display.js": displayJs, "screens.js": screensJs, "life.js": lifeJs, "idles.js": idlesJs, "wxicons.js": wxiconsJs, "mirror.js": mirrorJs, "thumbs.js": thumbsJs };

const TEXT_HEADERS = { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" };
const PAGE_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
  "x-robots-tag": "noindex"
};

const ONLINE_SECONDS = 180;

function sourceFor(env) {
  return env.DATA_SOURCE === "pdga" ? pdga : sample;
}

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra }
  });
}

/* The board API is token-protected and uses no cookies, so any origin may call it
   (the simulator runs on its own local address). */
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization",
  "access-control-allow-methods": "GET, OPTIONS"
};

function sameSecret(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function loadSettings(env) {
  const saved = await getValue(env, "settings");
  const defaults = defaultSettings(sourceFor(env).roster);
  return saved ? cleanSettings(saved, defaults) : defaults;
}

/* Demo mode swaps the real source for the made-up sample rounds. */
function activeSource(env, settings) {
  return settings.demo ? sample : sourceFor(env);
}

async function refresh(env, settings) {
  settings = settings || (await loadSettings(env));
  const source = activeSource(env, settings);
  const now = Date.now();
  let snapshot = { ...(await source.refresh(env, settings)), source: source.name };
  let memo = notePhase(await getValue(env, "phase_memo"), onBoard(snapshot, settings), settings.timeZone, now);
  /* Demo never runs out: once every sample event has finished and its final results have shown
     for a while, start the sample rounds again. */
  if (settings.demo && !snapshot.events.some((e) => e.status === "live") &&
      now - memo.lastPlayingAt > ((settings.cooldownEvent || 0) + DEMO_FINAL_MINUTES) * 60 * 1000) {
    await sample.setScenario(env, sample.scenarios[0].id);
    snapshot = { ...(await sample.refresh(env, settings)), source: source.name };
    memo = notePhase(memo, onBoard(snapshot, settings), settings.timeZone, now);
  }
  await putValue(env, "snapshot", snapshot);
  await putValue(env, "phase_memo", memo);
  return snapshot;
}

/* How long the demo shows its final results before the sample rounds start again. */
const DEMO_FINAL_MINUTES = 10;

/* The saved snapshot, or a fresh one if it came from the other source (demo was just switched). */
async function currentSnapshot(env, settings) {
  const saved = await getValue(env, "snapshot");
  if (saved && saved.source === activeSource(env, settings).name) return saved;
  return refresh(env, settings);
}

/* Only the friend's active players go to the board (saved but inactive ones stay off it).
   In demo mode the board shows every made-up sample player. */
function onBoardTest(settings) {
  if (settings.demo) return () => true;
  const ids = new Set(settings.favorites.filter((f) => f.active !== false).map((f) => f.id));
  return (p) => ids.has(p.id);
}

function onBoard(snapshot, settings) {
  return { ...snapshot, players: snapshot.players.filter(onBoardTest(settings)) };
}

/*
 * What the board shows now: the board state, then the round, cooldown, between or after phase
 * (phases.js). `shows` is the board state on screen: his state, or in Disc golf what he chose for
 * between rounds and between events (another state, or "dark").
 */
function forBoard(snapshot, settings, memo, now) {
  /* Idle state: no rounds, so the board shows its idle screen (upcoming events stay for NEXT UP). */
  /* Spotify state: no rounds either; the board shows what he plays (reply.spotify), else its idle screen. */
  /* Transit state: the same, with the next MBTA arrivals at his stops (reply.transit). Clock state: the same; the board draws display.clock. */
  const noRounds = (phase, shows) => ({ phase, shows, layout: settings.layout, until: null,
    snapshot: { updatedAt: snapshot.updatedAt, events: snapshot.events.filter((e) => e.status === "upcoming"), players: [] } });
  if (settings.state !== "golf") return noRounds(settings.state, settings.state);
  const view = boardView(onBoard(snapshot, settings), settings, memo, now.getTime(), onBoardTest(settings));
  const shows = golfShows(settings, view.phase);
  return shows === "golf" ? { ...view, shows } : { ...noRounds(view.phase, shows), until: view.until };
}

/* The board state on screen now (see forBoard), for deciding what to read from Spotify and the MBTA. */
async function showsNow(env, settings) {
  if (settings.state !== "golf") return settings.state;
  return forBoard(await currentSnapshot(env, settings), settings, await getValue(env, "phase_memo"), new Date()).shows;
}

function boardStatus(status, now) {
  if (!status) return { state: "never", lastSeen: null };
  const age = (now - Date.parse(status.lastSeen)) / 1000;
  /* nextIn: seconds until the board's next check-in (0 when it is due now; null if unknown). */
  const nextAt = status.nextAt ? Date.parse(status.nextAt) : NaN;
  const nextIn = Number.isFinite(nextAt) ? Math.max(0, Math.round((nextAt - now) / 1000)) : null;
  return { ...status, state: age <= ONLINE_SECONDS ? "online" : "offline", secondsAgo: Math.round(age), nextIn };
}

/* What a check-in reads, in one query at its start (2026-12-17: the reads one after another took most of
   the 0.45 s the board waited for the server; each check-in pauses the board's drawing). */
function checkinKeys(now) {
  return ["settings", "soak", "snapshot", "phase_memo", "board_status", "board_boots", "release_offer", "releases", "update_log",
    "spotify_now", "spotify_auth", "spotify_backoff", "mbta_now", "mbta_backoff", "mbta_sched", "mbta_line", "mbta_trains",
    "mbta_stations", "weather_failed", soakTest.healthKey(now.getTime())];
}

async function handleBoard(request, env, url, ctx) {
  const auth = request.headers.get("authorization") || "";
  if (!sameSecret(auth.replace(/^Bearer\s+/i, ""), env.BOARD_TOKEN)) {
    return json({ error: "unauthorized" }, 401, CORS);
  }
  const now = new Date();
  await prefetch(env, checkinKeys(now));
  /* Writes that the reply does not need (the restart list, the health log, the board's status) go after
     the reply, so the board is not kept waiting for them. */
  const later = [];
  /* An overnight soak test (soak.js) puts its screen in place of his choice, for the board and the mirror only. */
  const settings = soakTest.settingsFor(await loadSettings(env), await getValue(env, "soak"), now.getTime());
  const snapshot = await currentSnapshot(env, settings);

  /* What the board reports about itself; page and age let the phone's live mirror follow it. */
  const rssi = Number(url.searchParams.get("rssi"));
  const age = Number(url.searchParams.get("age"));
  const rel = url.searchParams.has("rel") && /^\d{1,6}$/.test(url.searchParams.get("rel")) ? Number(url.searchParams.get("rel")) : null;
  await releases.noteBoardReport(env, rel, (url.searchParams.get("upd") || "").slice(0, 100), now);
  /* Why the chip last started (rr) and the seconds since (upt), from board version 17; the last 20
     restarts are kept in board_boots for the debug views. */
  const fw = (url.searchParams.get("fw") || "").slice(0, 20) || null;
  const uptRaw = Number(url.searchParams.get("upt"));
  const upt = url.searchParams.has("upt") && Number.isFinite(uptRaw) ? Math.max(0, Math.round(uptRaw)) : null;
  const rr = (url.searchParams.get("rr") || "").replace(/[^A-Z_?]/g, "").slice(0, 20) || null;
  /* A restart is a start time more than 20 s away from the last one (uptime alone misses two starts
     that each checked in once at 0 s, found on the real board). */
  const bootAt = upt !== null ? new Date(now.getTime() - upt * 1000).toISOString() : null;
  if (bootAt) {
    const before = await getValue(env, "board_status");
    const prev = before && before.bootAt ? Date.parse(before.bootAt) : NaN;
    if (!Number.isFinite(prev) || Math.abs(Date.parse(bootAt) - prev) > 20000) {
      const boots = (await getValue(env, "board_boots")) || [];
      boots.push({ at: bootAt, rr, rel, fw });
      later.push(putValue(env, "board_boots", boots.slice(-20)));
    }
  }
  const status = {
    rel,
    lastSeen: now.toISOString(),
    fw,
    rr,
    upt,
    bootAt,
    rssi: Number.isFinite(rssi) && url.searchParams.has("rssi") ? rssi : null,
    net: /^[1-9]$/.test(url.searchParams.get("net") || "") ? Number(url.searchParams.get("net")) : null,
    page: (url.searchParams.get("page") || "").slice(0, 120) || null,
    pageAge: Number.isFinite(age) && url.searchParams.has("age") ? Math.max(0, Math.round(age)) : null,
    /* Panel test (board version 23): the bit depth running and Wi-Fi power saving (1 on, 0 off, -1 the board cannot tell). */
    panel: /^[1-6]$/.test(url.searchParams.get("pd") || "") ? { depth: Number(url.searchParams.get("pd")),
      save: ["1", "0", "-1"].includes(url.searchParams.get("ps")) ? Number(url.searchParams.get("ps")) : null } : null
  };
  later.push(noteHealth(env, url, now, { rel, rr, upt, rssi: Number.isFinite(rssi) && url.searchParams.has("rssi") ? rssi : null, soak: settings._soak || null }));

  /* Spotify state: a fresh reading for this check-in (a failed read still answers the board). */
  await pollSpotify(env, settings).catch((err) => console.warn("spotify failed:", err.message));
  /* Transit state: the same for the MBTA arrivals. */
  await pollTransit(env, settings).catch((err) => console.warn("mbta failed:", err.message));
  /* Weather state: the forecast, at most every 10 minutes. */
  await pollWeather(env, settings).catch((err) => console.warn("weather failed:", err.message));
  const reply = await boardReply(env, settings, snapshot, now);
  const update = await releases.updateForBoard(env);
  if (update) reply.update = update;
  /* Saved once the reply is known: when the board will check in next, for the phone (board version 5 on). */
  later.push(putValue(env, "board_status", { ...status, nextAt: new Date(nextCheckinAt(reply, now.getTime())).toISOString() }));
  const writes = Promise.all(later).catch((err) => console.error("check-in writes failed:", err.message));
  if (ctx && ctx.waitUntil) ctx.waitUntil(writes);
  else await writes;  // no ctx (tests): finish them first
  return json(reply, 200, CORS);
}


/* What he plays on Spotify, read only while the board shows it (Spotify state, board on). */
async function pollSpotify(env, settings, olderThan = spotify.FRESH_MS) {
  settings = settings || (await loadSettings(env));
  if (!spotify.ready(env) || (await showsNow(env, settings)) !== "spotify") return null;
  if (!displayFor(settings, new Date()).on) return null;
  return spotify.pollIfOld(env, Date.now(), olderThan);
}

/* The next MBTA arrivals at his stops, read only while the board shows them (Transit state, board on). */
async function pollTransit(env, settings, olderThan = mbta.FRESH_MS) {
  settings = settings || (await loadSettings(env));
  if (!mbta.boardFollow(settings.transit).length || (await showsNow(env, settings)) !== "transit") return null;
  if (!displayFor(settings, new Date()).on) return null;
  return mbta.pollIfOld(env, mbta.boardFollow(settings.transit), Date.now(), olderThan, settings.transit.one);
}

/* The forecast for his place (and the course), read only while the board shows the weather (board on). */
async function pollWeather(env, settings, olderThan = weather.READ_EVERY_MS) {
  settings = settings || (await loadSettings(env));
  if (!weather.placesFor(settings.weather).length || (await showsNow(env, settings)) !== "weather") return null;
  if (!displayFor(settings, new Date()).on) return null;
  for (const place of weather.placesFor(settings.weather)) await weather.pollIfOld(env, place, Date.now(), olderThan);
  return true;
}

/* Spotify sends the phone back here after the sign-in. Only a sign-in started on the phone page is accepted. */
async function handleSpotifyCallback(request, env, url) {
  if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });
  if (!spotify.ready(env)) return new Response("Not found", { status: 404 });
  const done = await spotify.finishSignIn(env, url, url.origin + "/spotify/callback");
  /* Only a sign-in that started on the phone page goes back to it (the settings link is never shown otherwise). */
  if (!done.ok && !done.back) {
    return new Response("Spotify sign-in did not finish. " + done.reason + "\n", { status: 400, headers: TEXT_HEADERS });
  }
  if (!done.ok) {
    return new Response(null, { status: 302, headers: { location: "/s/" + env.SETTINGS_TOKEN + "?spotify=" + done.back + "#spotify", "cache-control": "no-store", "referrer-policy": "no-referrer" } });
  }
  const settings = await loadSettings(env);
  await pollSpotify(env, settings).catch((err) => console.warn("spotify failed:", err.message));
  return new Response(null, { status: 302, headers: { location: "/s/" + env.SETTINGS_TOKEN + "?spotify=signed-in#spotify", "cache-control": "no-store", "referrer-policy": "no-referrer" } });
}

function boardAuthorized(request, env) {
  const auth = request.headers.get("authorization") || "";
  return sameSecret(auth.replace(/^Bearer\s+/i, ""), env.BOARD_TOKEN);
}

/* The current album cover (spotify-art.js), only by the id the board's reply gives. */
async function handleArt(env, url) {
  const cover = await spotify.art(env, (url.searchParams.get("id") || "").slice(0, 40));
  if (!cover) return json({ error: "not found" }, 404);
  return json(cover, 200, { "cache-control": "no-store" });
}

async function handleBoardFile(request, env, url) {
  if (!boardAuthorized(request, env)) return json({ error: "unauthorized" }, 401);
  const bytes = await releases.releaseFile(env, url.searchParams.get("v"), url.searchParams.get("name"));
  if (!bytes) return json({ error: "not found" }, 404);
  return new Response(bytes, { headers: { "content-type": "application/octet-stream", "cache-control": "no-store" } });
}

/* The owner's routes for board releases (board/tools/publish.py). Hidden without PUBLISH_TOKEN. */
async function handleAdmin(request, env, url) {
  const auth = request.headers.get("authorization") || "";
  if (!env.PUBLISH_TOKEN || !sameSecret(auth.replace(/^Bearer\s+/i, ""), env.PUBLISH_TOKEN)) {
    return new Response("Not found", { status: 404 });
  }
  const now = new Date();
  const status = async () => {
    const board = boardStatus(await getValue(env, "board_status"), now);
    return {
      board: { state: board.state, lastSeen: board.lastSeen, fw: board.fw || null, rel: board.rel != null ? board.rel : null,
        rr: board.rr || null, upt: typeof board.upt === "number" ? board.upt : null, net: board.net || null },
      boots: ((await getValue(env, "board_boots")) || []).slice(-10),
      updates: await releases.updateStatus(env, board),
      releases: (await releases.listReleases(env)).map((r) => ({ version: r.version, mode: r.mode, title: r.title, publishedAt: r.publishedAt, files: r.files.length }))
    };
  };
  try {
    if (url.pathname === "/admin/releases" && request.method === "POST") {
      const r = await releases.publish(env, await request.json());
      return json({ ok: true, version: r.version, files: r.files.length, status: await status() });
    }
    if (url.pathname === "/admin/offer" && request.method === "POST") {
      const body = await request.json();
      const o = await releases.offer(env, body && body.version, body && body.mode);
      return json({ ok: true, offer: o, status: await status() });
    }
    if (url.pathname === "/admin/status" && request.method === "GET") return json(await status());
    if (url.pathname === "/admin/soak" && request.method === "POST") {
      const s = soakTest.makeSoak(await request.json(), now.getTime());
      if (s) await putValue(env, "soak", s); else await deleteValue(env, "soak");
      return json({ ok: true, soak: s, screens: soakTest.SOAK_SCREENS.map((x) => x[0]) });
    }
    if (url.pathname === "/admin/health" && request.method === "GET") {
      const hours = Math.max(1, Math.min(48, Number(url.searchParams.get("hours")) || 12));
      const entries = [];
      for (let t = now.getTime() - hours * 3600000; t <= now.getTime() + 600000; t += 600000) {
        const list = await getValue(env, soakTest.healthKey(t));
        if (Array.isArray(list)) entries.push(...list);
      }
      return json({ soak: await getValue(env, "soak"), boots: (await getValue(env, "board_boots")) || [], updates: await releases.updateStatus(env, boardStatus(await getValue(env, "board_status"), now)), entries });
    }
  } catch (err) {
    return json({ error: err.message }, 400);
  }
  return new Response("Not found", { status: 404 });
}

/* The board's reply; the phone's live mirror gets the same. */
async function boardReply(env, settings, snapshot, now) {
  const view = forBoard(snapshot, settings, await getValue(env, "phase_memo"), now);
  const shows = view.shows;
  const extra = shows === "spotify" ? { spotify: await spotify.forBoard(env, now.getTime(), settings.spotifyCover !== false, settings.coverColors) }
    : shows === "transit" ? { transit: { ...((settings.transit.one.on && (await mbta.forBoardOne(env, settings.transit.one, now.getTime())))
      || (await mbta.forBoard(env, settings.transit.follow, settings.transit.order, now.getTime()))), two: settings.transit.two === true, liveIcon: settings.transit.liveIcon !== false } }
    : shows === "weather" ? { weather: await weather.forBoard(env, settings.weather, now.getTime()) } : {};
  const display = { ...displayFor(settings, now, shows), layout: view.layout, phase: view.phase, phaseUntil: view.until };
  /* Showing Spotify: check in every few seconds, so a new song or a pause shows soon (boards from version 5). */
  if (shows === "spotify" && display.on && (await spotify.signedIn(env, now.getTime()))) display.checkinSeconds = spotify.FAST_CHECKIN_SECONDS;
  /* Showing MBTA arrivals: check in a little more often than once a minute, so the minutes stay right. */
  if (shows === "transit" && display.on && mbta.boardFollow(settings.transit).length) display.checkinSeconds = mbta.CHECKIN_SECONDS;
  /* Color test from the phone's Colors page (palette.js): over everything, at his normal brightness
     (not quiet hours), and quick check-ins so a tap on the phone shows on the board in seconds. */
  const colorTest = palette.colorTestFor(settings, now.getTime());
  if (colorTest) {
    Object.assign(display, { on: true, state: "colortest", colorTest, brightness: settings.brightness / 100,
      checkinSeconds: palette.COLOR_TEST_CHECKIN_SECONDS });
  }
  /* Screens that hold still check in at least every 10 s; screens that move keep their old rate (timing.js). */
  const rate = routineCheckin(display, extra);
  if (rate !== undefined) display.checkinSeconds = rate;
  return {
    ...extra,
    v: 1,
    serverTime: now.toISOString(),
    source: activeSource(env, settings).name,
    demo: settings.demo,
    /* layout: the round layout, or "results" between and after rounds. phase and phaseUntil are for the mirror. */
    display,
    snapshot: view.snapshot
  };
}

/*
 * For each saved player: the name to show (PDGA's once a lookup has found it, else the typed one)
 * and the event they are playing now or next. From the real source's lookups plus the board data.
 */
const LOOKUPS_PER_HOUR = 30;
const SEARCHES_PER_HOUR = 60;  // name searches (PDGA REST API), counted apart from lookups
const MBTA_LOOKUPS_PER_HOUR = 120;  // the phone's stop finding (MBTA), counted apart
const WEATHER_SEARCHES_PER_HOUR = 60;  // the phone's place search for the weather, counted apart
const CLOCK_SEARCHES_PER_HOUR = 60;    // the phone's city search for the world clock, counted apart

function todayUtc(now) {
  return now.toISOString().slice(0, 10);
}

/* "Playing now" and "next" from a player's events (PDGA lookups) and the live board data. */
export function nowAndNext(id, events, snapshot, today) {
  const live = {};
  ((snapshot && snapshot.events) || []).forEach((e) => { if (e.status === "live") live[e.id] = e; });
  const onBoard = ((snapshot && snapshot.players) || []).find((p) => String(p.id) === String(id) && live[p.eventId]);
  let now = null;
  if (onBoard) {
    const ev = live[onBoard.eventId];
    now = { event: ev.name, round: ev.roundLabel || (ev.round ? "round " + ev.round : null), status: onBoard.status || null };
  } else {
    const e = (events || []).find((x) => x.start <= today && (x.end || x.start) >= today);
    if (e) now = { event: e.name, round: null, status: null };
  }
  const upcoming = (events || []).filter((x) => x.start > today).sort((a, b) => a.start.localeCompare(b.start))[0];
  return { now, next: upcoming ? { event: upcoming.name, start: upcoming.start } : null };
}

async function playersPayload(env, settings, now) {
  const real = sourceFor(env);
  const info = real.playerInfo ? await real.playerInfo(env) : {};
  const snapshot = await getValue(env, "snapshot");
  const today = todayUtc(now);
  return settings.favorites.map((f) => {
    const i = info[f.id] || {};
    return {
      id: f.id,
      name: i.name || f.name || "Player " + f.id,
      fromPdga: Boolean(i.name),
      division: i.division || null,
      looked: Boolean(i.checkedAt),
      ...nowAndNext(f.id, i.events, snapshot && snapshot.source === real.name ? snapshot : null, today)
    };
  });
}

/* At most LOOKUPS_PER_HOUR phone lookups (and SEARCHES_PER_HOUR searches), so a stuck page can never flood PDGA. */
async function allowLookup(env, now, key = "lookup_count", limit = LOOKUPS_PER_HOUR) {
  const hour = now.toISOString().slice(0, 13);
  const used = (await getValue(env, key)) || {};
  const count = used.hour === hour ? used.count : 0;
  if (count >= limit) return false;
  await putValue(env, key, { hour, count: count + 1 });
  return true;
}

const SEARCH_ERRORS = {
  login: "The PDGA login stored on the server did not work. Check it, then try again in 10 minutes.",
  busy: "PDGA is busy. Try again in a minute.",
  bad: "Type a name or a PDGA number.",
  down: "PDGA did not answer. Try again in a minute."
};

/* The phone's player search by name or number (PDGA REST API). Results are not stored. */
async function handleSearch(env, url) {
  const text = (url.searchParams.get("q") || "").trim();
  if (sourceFor(env) !== pdga || !pdga.restReady(env)) return json({ error: "Searching by name needs the PDGA login on the server." }, 400);
  if (!pdga.searchTries(text)) return json({ error: "Type a name (like Paul McBeth) or a PDGA number." }, 400);
  const now = new Date();
  if (!(await allowLookup(env, now, "search_count", SEARCHES_PER_HOUR))) return json({ error: "Too many searches this hour. Try again later." }, 429);
  try {
    return json(await pdga.searchPlayers(env, text, now.getTime()));
  } catch (err) {
    console.warn("search failed:", err.message);
    return json({ error: SEARCH_ERRORS[err.kind] || SEARCH_ERRORS.down }, err.kind === "bad" ? 400 : err.kind === "busy" ? 429 : 502);
  }
}

const MBTA_ERRORS = {
  outside: "That place is outside the MBTA area.",
  busy: "The MBTA is busy. Try again in a minute.",
  bad: "That is not a stop.",
  down: "The MBTA did not answer. Try again in a minute.",
  several: "That address is in more than one town. Add the town, like 12 Elm St, Somerville.",
  geo: "The address lookup did not answer. Try again in a minute, or search by station name or stop number."
};

/* The phone's Transit tab: stops near a place or an address, a station by name or a stop by number, one stop's directions. Nothing is stored. */
async function handleMbta(env, url, what) {
  const now = new Date();
  if (!(await allowLookup(env, now, "mbta_lookup_count", MBTA_LOOKUPS_PER_HOUR))) return json({ error: "Too many stop searches this hour. Try again later." }, 429);
  try {
    if (what === "near") return json(await mbta.nearby(env, url.searchParams.get("lat"), url.searchParams.get("lon"), now.getTime()));
    if (what === "find") {
      const q = (url.searchParams.get("q") || "").trim();
      if (!q) return json({ error: "Type a station name, a bus stop number or an address." }, 400);
      return json(await mbta.find(env, q, now.getTime()));
    }
    const stop = await mbta.stopLines(env, url.searchParams.get("id") || "", now.getTime());
    return stop ? json(stop) : json({ error: "No stop with that number." }, 404);
  } catch (err) {
    console.warn("mbta lookup failed:", err.message);
    return json({ error: MBTA_ERRORS[err.kind] || MBTA_ERRORS.down }, err.kind === "outside" || err.kind === "bad" || err.kind === "several" ? 400 : err.kind === "busy" ? 429 : 502);
  }
}

async function handleLookup(env, url) {
  const id = (url.searchParams.get("pdga") || "").trim();
  if (!/^\d{1,9}$/.test(id)) return json({ error: "Enter the player's PDGA number (digits only)." }, 400);
  const source = sourceFor(env);
  if (!source.lookUpOne) return json({ error: "Looking up players needs the PDGA connection." }, 400);
  const now = new Date();
  if (!(await allowLookup(env, now))) return json({ error: "Too many lookups this hour. Try again later." }, 429);
  try {
    const found = await source.lookUpOne(env, id);
    /* No recent events, so no name from the Live API: ask the REST API for it when the login is there. */
    if (!found.found && source.restReady && source.restReady(env)) {
      try {
        const p = await source.restName(env, id, now.getTime());
        if (p) { found.found = true; found.name = p.name; }
      } catch (err) {
        console.warn("name lookup failed:", err.message);
      }
    }
    return json({ id, found: found.found, name: found.name, division: found.division, ...nowAndNext(id, found.events, null, todayUtc(now)) });
  } catch (err) {
    console.warn("lookup failed:", err.message);
    return json({ error: "PDGA did not answer. Try again in a minute." }, 502);
  }
}

/* The server's own version, for the top of the phone page: Cloudflare's version id (first 8
   characters) and when it was deployed ([version_metadata] in wrangler.toml). Null where missing. */
function serverVersion(env) {
  const m = env.CF_VERSION_METADATA;
  if (!m || !m.id) return null;
  return { id: String(m.id).slice(0, 8), deployedAt: m.timestamp || null };
}

async function settingsPayload(env) {
  const now = new Date();
  const source = sourceFor(env);
  const settings = await loadSettings(env);
  const reply = await boardReply(env, settings, await currentSnapshot(env, settings), now);
  const rawStatus = await getValue(env, "board_status");
  return {
    settings,
    status: boardStatus(rawStatus, now),
    /* Top of the phone page: the release the board runs and when it was installed, and the server's version. */
    versions: { board: await releases.runningRelease(env, rawStatus), server: serverVersion(env) },
    source: source.name,
    showing: activeSource(env, settings).name,
    players: await playersPayload(env, settings, now),
    patchNotes: await releases.patchNotes(env, rawStatus),
    roster: source.roster,
    nameSearch: source === pdga && pdga.restReady(env),
    spotify: await spotify.status(env, now.getTime(), settings.coverColors),
    /* MBTA: the rows as the board has them (Transit state only), with full destinations. */
    transit: { ...(await mbta.status(env, now.getTime())),
      ...(reply.display.state === "transit" || settings.state === "transit" ? await mbta.forPhone(env, mbta.boardFollow(settings.transit), settings.transit.order, now.getTime()) : { rows: [], readAt: null }),
      two: settings.transit.two === true, liveIcon: settings.transit.liveIcon !== false },
    /* Weather: his places and the latest readings (the phone shows them; the board gets its own summary). */
    weather: await weather.forPhone(env, settings.weather, now.getTime()),
    /* Spotify can be chosen once the server has the Spotify app's ID and secret (spotifyReady). */
    spotifyReady: spotify.ready(env),
    options: { pageSeconds: PAGE_SECONDS, pageSecondsRange: PAGE_SECONDS_RANGE, dimRange: DIM_RANGE, layouts: LAYOUTS, tagColors: TAG_COLORS, states: BOARD_STATES,
      betweenRounds: BETWEEN_CHOICES, betweenEvents: BETWEEN_EVENT_CHOICES, afterKeepHours: AFTER_KEEP_HOURS,
      clockStyles: CLOCK_STYLES, coverColors: COVER_LOOKS, panelDepths: PANEL_DEPTHS, cooldowns: COOLDOWNS, idleScreens: IDLE_SCREENS, shuffleMinutes: SHUFFLE_MINUTES, lifeColors: LIFE_COLORS,
      weatherLayouts: weather.LAYOUTS, paletteFamilies: palette.PALETTE_FAMILIES, colorTestMinutes: palette.COLOR_TEST_MINUTES },
    display: reply.display
  };
}

async function handleSettings(request, env, url, token) {
  /* Reading (the page, its settings, the mirror's view): one cache for the request, like a check-in. */
  if (request.method === "GET") env = withCache(env);
  if (!sameSecret(token, env.SETTINGS_TOKEN)) return new Response("Not found", { status: 404 });
  const rest = url.pathname.slice(("/s/" + token).length);

  if (rest === "" || rest === "/") {
    if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });
    return new Response(settingsHtml, { headers: PAGE_HEADERS });
  }

  /* Full-size live mirror of the real board, with what it received. */
  if (rest === "/board") {
    if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });
    return new Response(mirrorHtml, { headers: PAGE_HEADERS });
  }

  if (rest === "/api/settings") {
    if (request.method === "GET") return json(await settingsPayload(env));
    if (request.method === "PUT") {
      let input;
      try {
        input = await request.json();
      } catch (e) {
        return json({ error: "Settings must be JSON." }, 400);
      }
      const before = await loadSettings(env);
      const saved = cleanSettings(input, before);
      await putValue(env, "settings", saved);
      /* Switched to Spotify (as the state, or for between rounds or events): read what is playing now, not at the next minute. */
      const choices = (s) => [s.state, s.betweenRounds, s.betweenEvents.on, s.betweenEvents.show, s.power, s.afterKeep.on, s.afterKeep.hours, s.afterEvent].join(",");
      const changed = choices(saved) !== choices(before);
      if (changed) await pollSpotify(env, saved).catch((err) => console.warn("spotify failed:", err.message));
      /* Switched to Transit or followed other directions: read the departures now (not for a new order, star or combination). */
      const dirsOf = (t) => mbta.allDirs(mbta.boardFollow(t)).map((d) => d.stop + "|" + d.route + "|" + d.dir).sort().join(",");
      if (changed || dirsOf(saved.transit) !== dirsOf(before.transit)) {
        await pollTransit(env, saved, 0).catch((err) => console.warn("mbta failed:", err.message));
      }
      /* Weather shown, or a new place or layouts: read the forecast now if it is old (not just once a minute). */
      const placesOf = (s) => weather.placesFor(s.weather).map((p) => p.lat + "," + p.lon).join("|");
      if (changed || placesOf(saved) !== placesOf(before)) {
        await pollWeather(env, saved, placesOf(saved) !== placesOf(before) ? 0 : weather.READ_EVERY_MS).catch((err) => console.warn("weather failed:", err.message));
      }
      /* Switching demo mode changes the data source: get fresh scores now, not at the next minute. */
      if (saved.demo !== before.demo) await refresh(env, saved);
      return json(await settingsPayload(env));
    }
    return json({ error: "Method not allowed" }, 405);
  }

  if (rest === "/spotify/signin") {
    if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });
    if (!spotify.ready(env)) return new Response("Spotify is not set up on the server yet (SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET).", { status: 400, headers: TEXT_HEADERS });
    return Response.redirect(await spotify.startSignIn(env, url.origin + "/spotify/callback"), 302);
  }

  if (rest === "/api/spotify/signout") {
    if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
    await spotify.signOut(env);
    return json(await settingsPayload(env));
  }

  if (rest === "/api/search") {
    if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
    return handleSearch(env, url);
  }

  if (rest === "/api/mbta/near" || rest === "/api/mbta/find" || rest === "/api/mbta/stop") {
    if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
    return handleMbta(env, url, rest.slice("/api/mbta/".length));
  }

  if (rest === "/api/weather/search") {
    if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
    const now = new Date();
    if (!(await allowLookup(env, now, "weather_search_count", WEATHER_SEARCHES_PER_HOUR))) return json({ error: "Too many place searches this hour. Try again later." }, 429);
    const q = (url.searchParams.get("q") || "").trim();
    if (q.length < 2) return json({ error: "Type a ZIP code or a town." }, 400);
    try {
      return json(await weather.search(env, q));
    } catch (err) {
      console.warn("weather search failed:", err.message);
      return json({ error: "The place search did not answer. Try again in a minute." }, err.kind === "busy" ? 429 : 502);
    }
  }

  if (rest === "/api/clock/search") {
    if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
    const now = new Date();
    if (!(await allowLookup(env, now, "clock_search_count", CLOCK_SEARCHES_PER_HOUR))) return json({ error: "Too many city searches this hour. Try again later." }, 429);
    const q = (url.searchParams.get("q") || "").trim();
    if (q.length < 2) return json({ error: "Type a city." }, 400);
    try {
      return json(await weather.searchWorld(env, q));
    } catch (err) {
      console.warn("city search failed:", err.message);
      return json({ error: "The city search did not answer. Try again in a minute." }, err.kind === "busy" ? 429 : 502);
    }
  }

  if (rest === "/api/lookup") {
    if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
    return handleLookup(env, url);
  }

  /* Live mirror: what the board gets at its next check-in, plus where the board last said it was. */
  if (rest === "/api/art") {
    if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
    return await handleArt(env, url);
  }

  if (rest === "/api/view") {
    if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
    const now = new Date();
    const settings = soakTest.settingsFor(await loadSettings(env), await getValue(env, "soak"), now.getTime());
    const snapshot = await currentSnapshot(env, settings);
    const status = boardStatus(await getValue(env, "board_status"), now);
    await pollSpotify(env, settings).catch((err) => console.warn("spotify failed:", err.message));
    await pollTransit(env, settings).catch((err) => console.warn("mbta failed:", err.message));
    await pollWeather(env, settings).catch((err) => console.warn("weather failed:", err.message));
    return json({
      ...(await boardReply(env, settings, snapshot, now)),
      status,
      boots: ((await getValue(env, "board_boots")) || []).slice(-10),
      soak: settings._soak || null,
      updates: await releases.updateStatus(env, status)
    });
  }

  /* The board's own drawing code, so the phone draws exactly what the board shows. */
  const asset = rest.match(/^\/js\/([a-z-]+\.js)$/);
  if (asset && MIRROR_JS[asset[1]]) {
    return new Response(MIRROR_JS[asset[1]], {
      headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-cache" }
    });
  }
  return new Response("Not found", { status: 404 });
}

async function handleDev(request, env, url) {
  if (env.DEV !== "1" || request.method !== "POST") return new Response("Not found", { status: 404 });
  if (url.pathname === "/dev/tick") {
    const snapshot = await refresh(env);
    return json({ ok: true, updatedAt: snapshot.updatedAt }, 200, CORS);
  }
  if (url.pathname === "/dev/scenario" && sourceFor(env) === sample) {
    const id = url.searchParams.get("id");
    if (!sample.scenarios.some((s) => s.id === id)) return json({ error: "Unknown scenario" }, 400, CORS);
    await sample.setScenario(env, id);
    await refresh(env);
    return json({ ok: true, scenario: id }, 200, CORS);
  }
  return new Response("Not found", { status: 404 });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      if (url.pathname === "/api/board") {
        if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
        if (request.method !== "GET") return json({ error: "Method not allowed" }, 405, CORS);
        return await handleBoard(request, withCache(env), url, ctx);
      }
      if (url.pathname === "/api/board/art") {
        if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
        if (!boardAuthorized(request, env)) return json({ error: "unauthorized" }, 401);
        return await handleArt(env, url);
      }
      if (url.pathname === "/api/board/file") {
        if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
        return await handleBoardFile(request, env, url);
      }
      if (url.pathname.startsWith("/admin/")) return await handleAdmin(request, env, url);
      if (url.pathname === "/spotify/callback") return await handleSpotifyCallback(request, env, url);
      if (url.pathname === "/spotify/setup") {
        if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });
        return new Response(spotifySetupHtml.replace("{{CALLBACK}}", url.origin + "/spotify/callback"), { headers: PAGE_HEADERS });
      }
      const m = url.pathname.match(/^\/s\/([^/]+)/);
      if (m) return await handleSettings(request, env, url, m[1]);
      if (url.pathname.startsWith("/dev/")) {
        if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...CORS, "access-control-allow-methods": "POST, OPTIONS" } });
        return await handleDev(request, env, url);
      }
      if (url.pathname === "/") return new Response("Disc golf scoreboard server.", { headers: { "content-type": "text/plain" } });
      return new Response("Not found", { status: 404 });
    } catch (err) {
      console.error(err);
      return json({ error: "Server error" }, 500);
    }
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(refresh(env).catch((err) => console.error("refresh failed:", err.message)));
    /* Fallback when nobody checks in: the board and the mirror keep the reading fresher. */
    ctx.waitUntil(pollSpotify(env, null, 30000).catch((err) => console.error("spotify failed:", err.message)));
    ctx.waitUntil(pollTransit(env, null, 45000).catch((err) => console.error("mbta failed:", err.message)));
    ctx.waitUntil(pollWeather(env, null).catch((err) => console.error("weather failed:", err.message)));
    ctx.waitUntil(soakUpdates(env).catch((err) => console.error("soak update failed:", err.message)));
  }
};

/* During a soak test with ota: [a, b], offer the other release every otaMinutes (an install test). */
async function soakUpdates(env) {
  const soak = await getValue(env, "soak");
  const offered = await getValue(env, "release_offer");
  const next = soakTest.nextOffer(soak, offered ? offered.version : null, Date.now());
  if (next === null) return;
  await releases.offer(env, next, "now");
  await putValue(env, "soak", { ...soak, lastOta: new Date().toISOString() });
}

/* One health report per check-in, in 10-minute buckets kept 48 hours (soak.js, publish.py --health). */
async function noteHealth(env, url, now, base) {
  const num = (k) => {
    const v = Number(url.searchParams.get(k));
    return url.searchParams.has(k) && url.searchParams.get(k) !== "" && Number.isFinite(v) ? Math.round(v) : null;
  };
  const entry = { at: now.toISOString(), ...base, net: num("net"), page: (url.searchParams.get("page") || "").slice(0, 40) || null,
    mem: num("mem"), tmp: num("tmp"), ck: num("ck"), dr: num("dr"), fmax: num("fmax"), slow: num("slow"), fl: num("fl"),
    /* Where the last check-in's time went (board release 25 on): until the answer, reading it, a new connection (1). */
    ckw: num("ckw"), ckr: num("ckr"), ckn: num("ckn"),
    /* Panel test (board version 23): bit depth and Wi-Fi power saving at that check-in. */
    pd: num("pd"), ps: num("ps") };
  const key = soakTest.healthKey(now.getTime());
  const list = (await getValue(env, key)) || [];
  if (!list.length) await deleteValue(env, soakTest.oldHealthKey(now.getTime()));
  list.push(entry);
  await putValue(env, key, list.slice(-400));
}
