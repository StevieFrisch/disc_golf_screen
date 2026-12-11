/*
 * Disc golf scoreboard server (Cloudflare Worker).
 *
 * Routes
 *   GET  /api/board                  the board's check-in. Header: Authorization: Bearer <BOARD_TOKEN>.
 *                                    Optional query: fw (board software version), rssi (Wi-Fi signal).
 *                                    Returns { v, serverTime, source, display, snapshot }.
 *   GET  /s/<SETTINGS_TOKEN>         phone settings page (the secret link)
 *   GET  /s/<SETTINGS_TOKEN>/api/settings   settings, board status, source info
 *   PUT  /s/<SETTINGS_TOKEN>/api/settings   save settings (JSON body, partial is fine)
 *   POST /dev/tick, POST /dev/scenario?id=  local development only (DEV=1)
 *
 * Scheduled every minute: refresh() gets new scores from the data source and saves them.
 *
 * Secrets (never in the repo): SETTINGS_TOKEN, BOARD_TOKEN. Local copies live in .dev.vars.
 */
import settingsHtml from "./settings.html";
import { getValue, putValue } from "./store.js";
import { defaultSettings, cleanSettings, displayFor, PAGE_SECONDS, LAYOUTS } from "./settings.js";
import * as sample from "./sources/sample.js";
import * as pdga from "./sources/pdga.js";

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

async function refresh(env) {
  const snapshot = await sourceFor(env).refresh(env, await loadSettings(env));
  await putValue(env, "snapshot", snapshot);
  return snapshot;
}

/* Only the friend's active players go to the board (saved but inactive ones stay off it). */
function forBoard(snapshot, settings) {
  const ids = new Set(settings.favorites.filter((f) => f.active !== false).map((f) => f.id));
  return {
    updatedAt: snapshot.updatedAt,
    events: snapshot.events,
    players: snapshot.players.filter((p) => ids.has(p.id))
  };
}

function boardStatus(status, now) {
  if (!status) return { state: "never", lastSeen: null };
  const age = (now - Date.parse(status.lastSeen)) / 1000;
  return { ...status, state: age <= ONLINE_SECONDS ? "online" : "offline", secondsAgo: Math.round(age) };
}

async function handleBoard(request, env, url) {
  const auth = request.headers.get("authorization") || "";
  if (!sameSecret(auth.replace(/^Bearer\s+/i, ""), env.BOARD_TOKEN)) {
    return json({ error: "unauthorized" }, 401, CORS);
  }
  const now = new Date();
  const settings = await loadSettings(env);
  const snapshot = (await getValue(env, "snapshot")) || (await refresh(env));

  const rssi = Number(url.searchParams.get("rssi"));
  await putValue(env, "board_status", {
    lastSeen: now.toISOString(),
    fw: (url.searchParams.get("fw") || "").slice(0, 20) || null,
    rssi: Number.isFinite(rssi) && url.searchParams.has("rssi") ? rssi : null
  });

  return json({
    v: 1,
    serverTime: now.toISOString(),
    source: sourceFor(env).name,
    display: displayFor(settings, now),
    snapshot: forBoard(snapshot, settings)
  }, 200, CORS);
}

async function settingsPayload(env) {
  const now = new Date();
  const source = sourceFor(env);
  const settings = await loadSettings(env);
  return {
    settings,
    status: boardStatus(await getValue(env, "board_status"), now),
    source: source.name,
    roster: source.roster,
    options: { pageSeconds: PAGE_SECONDS, layouts: LAYOUTS },
    display: displayFor(settings, now)
  };
}

async function handleSettings(request, env, url, token) {
  if (!sameSecret(token, env.SETTINGS_TOKEN)) return new Response("Not found", { status: 404 });
  const rest = url.pathname.slice(("/s/" + token).length);

  if (rest === "" || rest === "/") {
    if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });
    return new Response(settingsHtml, {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "referrer-policy": "no-referrer",
        "x-robots-tag": "noindex"
      }
    });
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
      const saved = cleanSettings(input, await loadSettings(env));
      await putValue(env, "settings", saved);
      return json(await settingsPayload(env));
    }
    return json({ error: "Method not allowed" }, 405);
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
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname === "/api/board") {
        if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
        if (request.method !== "GET") return json({ error: "Method not allowed" }, 405, CORS);
        return await handleBoard(request, env, url);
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
  }
};
