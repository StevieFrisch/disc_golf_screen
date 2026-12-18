/*
 * Spotify "now playing" (PHONE-FEATURES.md, feature 3). Every Spotify call lives here.
 *
 * The friend registers a Spotify developer app (personal tier: its owner keeps Premium) and signs
 * in with that same account from the phone page. The owner stores the app's SPOTIFY_CLIENT_ID and
 * SPOTIFY_CLIENT_SECRET as Cloudflare secrets (never in the repo, never on the board).
 *
 * Sign-in (Authorization Code flow, the secret stays on this server):
 *   phone page -> /s/<token>/spotify/signin -> Spotify -> /spotify/callback (a fixed address, so the
 *   secret link never goes into Spotify's dashboard). A one-time "state" saved in D1 proves the
 *   sign-in started on the phone page; it lasts SIGNIN_MINUTES.
 * Tokens (D1 "spotify_auth"): the refresh token, its sign-in date, the current access token. Spotify
 * ends a sign-in 180 days after it was made, however often it is used; the phone page warns before.
 * A refresh may hand back a new refresh token, which replaces the old one. "invalid_grant" means
 * the sign-in is over: the tokens are dropped and he signs in again.
 * What is playing (D1 "spotify_now"): read only while the board state is Spotify and the board is
 * on: when the board checks in (every FAST_CHECKIN_SECONDS in that state) or the phone's mirror
 * asks, if the last reading is older than FRESH_MS; and by the every-minute job as a fallback. Overwritten each time, never kept as a history (Spotify's rules). A 429 answer
 * stops all calls until its Retry-After has passed.
 * Album cover (D1 "spotify_art", the current album only): downloaded and shrunk once per album by
 * spotify-art.js; the song sent to the board carries only an id ("art": the album's id and the color
 * correction, settings.coverColors), the board downloads it from /api/board/art when that id changes,
 * and the server applies the correction then. A cover that could not be made is tried again after
 * ART_RETRY_MS. Sign out deletes it too.
 * Sign out deletes the tokens and what was playing.
 * A sign-in belongs to the Spotify app it was made with: each one carries a fingerprint of the
 * app's Client ID ("app"). When the owner stores another app's values, the old sign-in ends at
 * once (nothing is sent to Spotify) and the phone asks for a new one, whatever order he did it in.
 * A refused Client ID or secret ("invalid_client") waits CLIENT_RETRY_MS before trying again and
 * the phone says so; the sign-in itself is kept, since a corrected secret makes it work again.
 *
 * Local testing only (needs DEV=1): SPOTIFY_ACCOUNTS_BASE, SPOTIFY_API_BASE and SPOTIFY_IMAGE_BASE
 * (album covers) point at a fake Spotify.
 */
import { getValue, putValue } from "./store.js";
import { pickImage, coverId, fetchArt, artFromShrunk, coverLook, COVER_LOOKS } from "./spotify-art.js";

const ACCOUNTS = "https://accounts.spotify.com";
const API = "https://api.spotify.com/v1";
export const SCOPE = "user-read-currently-playing";
const SIGNIN_MINUTES = 10;
export const SIGNIN_DAYS = 180;
const DAY = 24 * 60 * 60 * 1000;
const STALE_MS = 5 * 60 * 1000;      // what was playing, older than this, is not shown
const MIN_BACKOFF_MS = 60 * 1000;
const CLIENT_RETRY_MS = 10 * 60 * 1000;
const ART_RETRY_MS = 10 * 60 * 1000;
/* How often the board checks in while it shows Spotify, and how old a reading may be before a check-in asks Spotify again. */
export const FAST_CHECKIN_SECONDS = 5;
export const FRESH_MS = 4000;

/* Fingerprint of the Spotify app (its Client ID), so a sign-in made with another app is noticed. */
async function appPrint(env) {
  const bytes = new TextEncoder().encode("spotify-app\n" + (env.SPOTIFY_CLIENT_ID || ""));
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash.slice(0, 12), (x) => x.toString(16).padStart(2, "0")).join("");
}

async function endSignIn(env, auth, now, why) {
  const ended = { ended: true, why, endedAt: now, signedInAt: auth.signedInAt, name: auth.name };
  await putValue(env, "spotify_auth", ended);
  await putValue(env, "spotify_now", null);
  await putValue(env, "spotify_backoff", null);
  await putValue(env, "spotify_art", null);
  return ended;
}

/* The saved sign-in, ended first if it was made with a different Spotify app than the one stored now. */
async function loadAuth(env, now) {
  const auth = await getValue(env, "spotify_auth");
  if (!auth || !auth.refresh || !ready(env)) return auth;
  const print = await appPrint(env);
  if (!auth.app) {
    /* A sign-in from before fingerprints: it was made with the app stored now, so it gets that one. */
    const stamped = { ...auth, app: print };
    await putValue(env, "spotify_auth", stamped);
    return stamped;
  }
  if (auth.app !== print) return endSignIn(env, auth, now, "app");
  return auth;
}

function accounts(env) {
  return env.DEV === "1" && env.SPOTIFY_ACCOUNTS_BASE ? env.SPOTIFY_ACCOUNTS_BASE : ACCOUNTS;
}
function api(env) {
  return env.DEV === "1" && env.SPOTIFY_API_BASE ? env.SPOTIFY_API_BASE : API;
}

export function ready(env) {
  return Boolean(env.SPOTIFY_CLIENT_ID && env.SPOTIFY_CLIENT_SECRET);
}

function randomState() {
  const b = new Uint8Array(24);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

function basicAuth(env) {
  return "Basic " + btoa(env.SPOTIFY_CLIENT_ID + ":" + env.SPOTIFY_CLIENT_SECRET);
}

/* Step 1 of the sign-in: where to send the phone. */
export async function startSignIn(env, redirectUri, now = Date.now()) {
  const state = randomState();
  await putValue(env, "spotify_signin", { state, at: now });
  const q = new URLSearchParams({ client_id: env.SPOTIFY_CLIENT_ID, response_type: "code", redirect_uri: redirectUri, scope: SCOPE, state });
  return accounts(env) + "/authorize?" + q.toString();
}

/* POST to Spotify's token address. Returns { status, body }. */
async function tokenRequest(env, form) {
  const res = await fetch(accounts(env) + "/api/token", {
    method: "POST",
    headers: { authorization: basicAuth(env), "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams(form).toString()
  });
  let body = null;
  try { body = await res.json(); } catch (e) { /* not JSON */ }
  return { status: res.status, body, retryAfter: res.headers.get("retry-after") };
}

/*
 * Step 2: Spotify sent the phone back to /spotify/callback. Returns { ok: true } or
 * { ok: false, reason } (a sentence for the phone).
 */
export async function finishSignIn(env, url, redirectUri, now = Date.now()) {
  const started = await getValue(env, "spotify_signin");
  const state = url.searchParams.get("state") || "";
  if (!started || !state || started.state !== state || now - started.at > SIGNIN_MINUTES * 60 * 1000) {
    return { ok: false, reason: "This sign-in link is old or was not started from the settings page. Start again there." };
  }
  await putValue(env, "spotify_signin", null);  // one use only
  /* From here on the sign-in really started on the phone page: "back" lets the phone page say what happened. */
  if (url.searchParams.get("error")) {
    const cancelled = url.searchParams.get("error") === "access_denied";
    return { ok: false, back: cancelled ? "cancelled" : "failed", reason: cancelled ? "Sign-in was cancelled on Spotify." : "Spotify did not finish the sign-in." };
  }
  const code = url.searchParams.get("code");
  if (!code) return { ok: false, back: "failed", reason: "Spotify did not finish the sign-in." };
  const r = await tokenRequest(env, { grant_type: "authorization_code", code, redirect_uri: redirectUri });
  if (r.status !== 200 || !r.body || !r.body.access_token || !r.body.refresh_token) {
    return { ok: false, back: "failed", reason: "Spotify did not accept the sign-in (HTTP " + r.status + ")." };
  }
  const auth = {
    refresh: r.body.refresh_token,
    access: r.body.access_token,
    accessUntil: now + (Number(r.body.expires_in) || 3600) * 1000,
    signedInAt: now,
    name: null,
    app: await appPrint(env)
  };
  try {
    const me = await fetch(api(env) + "/me", { headers: { authorization: "Bearer " + auth.access, accept: "application/json" } });
    if (me.ok) {
      const body = await me.json();
      auth.name = String(body.display_name || body.id || "").slice(0, 60) || null;
    }
  } catch (e) { /* the name is only nice to have */ }
  await putValue(env, "spotify_auth", auth);
  await putValue(env, "spotify_now", null);
  await putValue(env, "spotify_backoff", null);
  return { ok: true };
}

/* Sign out: forget the tokens and what was playing (Spotify asks for deletion on disconnect). */
export async function signOut(env) {
  await putValue(env, "spotify_auth", null);
  await putValue(env, "spotify_now", null);
  await putValue(env, "spotify_signin", null);
  await putValue(env, "spotify_backoff", null);
  await putValue(env, "spotify_art", null);
}

/* A working access token, renewed when it is about to run out; null when signed out or the sign-in ended. */
async function accessToken(env, now, force) {
  const auth = await loadAuth(env, now);
  if (!auth || !auth.refresh) return null;
  if (!force && auth.access && now < auth.accessUntil - 60 * 1000) return auth.access;
  const r = await tokenRequest(env, { grant_type: "refresh_token", refresh_token: auth.refresh });
  if (r.status === 400 && r.body && r.body.error === "invalid_grant") {
    /* The 180 days are over, or he removed the app's access: keep only what the phone shows. */
    await endSignIn(env, auth, now, "spotify");
    return null;
  }
  if ((r.status === 400 || r.status === 401) && r.body && r.body.error === "invalid_client") {
    /* Spotify refused the app's Client ID or secret: wait, and tell the phone. */
    await putValue(env, "spotify_backoff", { until: now + CLIENT_RETRY_MS, why: "client" });
    return null;
  }
  if (r.status === 429) {
    await backOff(env, now, r);
    return null;
  }
  if (r.status !== 200 || !r.body || !r.body.access_token) throw new Error("Spotify token renewal returned HTTP " + r.status);
  const next = {
    ...auth,
    access: r.body.access_token,
    accessUntil: now + (Number(r.body.expires_in) || 3600) * 1000,
    /* "If it is included, store the new refresh token, because the old one stops working." */
    refresh: r.body.refresh_token || auth.refresh
  };
  await putValue(env, "spotify_auth", next);
  return next.access;
}

async function backOff(env, now, res) {
  const after = Number(res.headers ? res.headers.get("retry-after") : res.retryAfter);
  const wait = Math.max(MIN_BACKOFF_MS, Number.isFinite(after) ? after * 1000 : 0);
  await putValue(env, "spotify_backoff", { until: now + wait });
}

function spotifyUrl(u) {
  return typeof u === "string" && /^https:\/\/open\.spotify\.com\/[A-Za-z0-9_\/-]{1,200}$/.test(u) ? u : null;
}

/* What Spotify's currently-playing answer means for the board. Only what the screen shows. */
export function mapPlaying(body) {
  const item = body && body.item;
  if (!item || typeof item !== "object") return null;
  const episode = item.type === "episode";
  const artists = episode
    ? [item.show && item.show.name].filter(Boolean)
    : (Array.isArray(item.artists) ? item.artists : []).map((a) => a && a.name).filter(Boolean);
  return {
    kind: episode ? "episode" : "track",
    title: String(item.name || "").slice(0, 120),
    artists: artists.map((a) => String(a).slice(0, 80)).slice(0, 4),
    album: episode ? null : String((item.album && item.album.name) || "").slice(0, 120) || null,
    durationMs: Number(item.duration_ms) || 0,
    /* Spotify asks for a link back to the content: the phone shows it ("Open in Spotify"). */
    url: spotifyUrl(item.external_urls && item.external_urls.spotify),
    /* The cover to download (Spotify's image host only); never sent to the board or the phone. */
    cover: pickImage(episode ? (item.images || (item.show && item.show.images)) : item.album && item.album.images),
    progressMs: Math.max(0, Number(body.progress_ms) || 0),
    playing: Boolean(body.is_playing)
  };
}

/*
 * Ask Spotify what is playing and save it. Called by the every-minute job while the board shows
 * Spotify. Returns what was saved, or null when nothing was asked (signed out, waiting after a 429).
 */
export async function poll(env, now = Date.now()) {
  if (!ready(env)) return null;
  const backoff = await getValue(env, "spotify_backoff");
  if (backoff && now < backoff.until) return null;
  let token = await accessToken(env, now, false);
  if (!token) return null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(api(env) + "/me/player/currently-playing?additional_types=episode", { headers: { authorization: "Bearer " + token, accept: "application/json" } });
    if (res.status === 401 && attempt === 0) {
      token = await accessToken(env, now, true);
      if (!token) return null;
      continue;
    }
    if (res.status === 429) {
      await backOff(env, now, res);
      return null;
    }
    let saved;
    if (res.status === 204) saved = { at: now, item: null };
    else if (res.ok) {
      let body = null;
      try { body = await res.json(); } catch (e) { /* empty */ }
      saved = { at: now, item: mapPlaying(body) };
      if (saved.item && saved.item.cover) {
        saved.item.coverId = await coverId(saved.item.cover);
        await ensureArt(env, saved.item.cover, saved.item.coverId, now);
      }
    } else {
      throw new Error("Spotify currently-playing returned HTTP " + res.status);
    }
    await putValue(env, "spotify_now", saved);
    return saved;
  }
  return null;
}

const SPELL = { "ß": "ss", "æ": "ae", "Æ": "AE", "œ": "oe", "Œ": "OE", "ø": "o", "Ø": "O", "ł": "l", "Ł": "L", "đ": "d", "Đ": "D",
  "ð": "d", "Ð": "D", "þ": "th", "Þ": "TH", "ı": "i",
  /* quotes and dashes: the font has ' and " */
  "‘": "'", "’": "'", "‚": ",", "‛": "'", "′": "'", "‹": "'", "›": "'", "“": "\"", "”": "\"", "„": "\"", "‟": "\"", "″": "\"",
  "«": "\"", "»": "\"", "‐": "-", "‑": "-", "‒": "-", "–": "-", "—": "-", "―": "-", "−": "-",
  /* symbols spelled with what the font has (owner, 2026-12-17: "$" showed as "?"; the font now has
     every keyboard character) */
  "×": "x", "÷": "/", "±": "+/-", "⁄": "/", "·": "-", "•": "-", "©": "(C)", "®": "(R)", "℗": "(P)",
  "€": "EUR", "£": "GBP", "¥": "YEN", "¢": "c", "¿": "?", "¡": "!", "§": "S", "¶": "P",
  "→": "->", "←": "<-", "↑": "^", "↓": "v", "↔": "<->", "⇒": "=>", "⇐": "<=",
  "♥": "<3", "❤": "<3", "♡": "<3", "★": "*", "☆": "*", "✩": "*", "✪": "*", "✭": "*", "✮": "*", "✯": "*", "✰": "*",
  "✓": "v", "✔": "v", "✗": "x", "✘": "x", "\u00a0": " " };

/* Emoji and other pictures: left out on the board (they would show as "?"). */
function decorative(cp) {
  return (cp >= 0x1f000 && cp <= 0x1faff) || (cp >= 0x2600 && cp <= 0x27bf) || (cp >= 0x2b00 && cp <= 0x2bff) ||
    (cp >= 0x2190 && cp <= 0x21ff) || (cp >= 0xfe00 && cp <= 0xfe0f) || cp === 0x200d || (cp >= 0xe0020 && cp <= 0xe007f);
}

/*
 * Text for the board's font: letters without accents, other scripts' compatibility forms folded
 * (NFKD: full-width letters, ligatures, superscripts, fractions, "TM"), the symbols in SPELL spelled
 * out, emoji left out. What is left outside the font (other alphabets) shows as "?" on the board.
 * Used for Spotify, MBTA and weather text. The phone keeps the full text.
 */
export function forFont(text) {
  return String(text).normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7e]/gu, (c) => (c in SPELL ? SPELL[c] : decorative(c.codePointAt(0)) ? "" : c))
    .replace(/\s+/g, " ").trim();
}

/* Make the board's cover for this album, unless it is already made (or failed a moment ago). */
async function ensureArt(env, url, id, now) {
  const stored = await getValue(env, "spotify_art");
  if (stored && stored.id === id && (stored.failed ? now - stored.at < ART_RETRY_MS : stored.shrunk)) return;  // (covers made before the color correction kept no shrunk picture: made again)
  try {
    const imageBase = env.DEV === "1" && env.SPOTIFY_IMAGE_BASE ? env.SPOTIFY_IMAGE_BASE : null;
    await putValue(env, "spotify_art", { id, at: now, ...(await fetchArt(url, undefined, imageBase)) });
  } catch (err) {
    console.warn("spotify cover failed:", err.message);
    await putValue(env, "spotify_art", { id, at: now, failed: true });
  }
}

/* The board's cover by id ("<album's id>.<color correction>"), or null (another album now, or it could not be made). */
export async function art(env, id) {
  const [base, look] = String(id || "").split(".");
  const stored = await getValue(env, "spotify_art");
  if (!stored || stored.failed || !stored.shrunk || !base || stored.id !== base || !COVER_LOOKS.includes(look)) return null;
  try {
    return { id: base + "." + look, ...artFromShrunk(stored.shrunk, stored.size, look) };
  } catch (err) {
    return null;
  }
}

/*
 * Featured artists in a title (owner, 2026-12-17: "Rein Me In (with Olivia Dean)", and she is listed
 * as an artist): the board leaves out a "(feat. ...)", "(ft. ...)" or "(featuring ...)" credit in
 * round or square brackets, and a "(with ...)" one when a name in it is one of the song's artists
 * (so "Stay (With Me)" stays), so more titles fit. The phone keeps the full title.
 */
export function withoutFeatured(title, artists) {
  const plain = (s) => forFont(s).toLowerCase();
  const names = (artists || []).map(plain).filter(Boolean);
  const out = String(title || "").replace(/\s*[([]\s*(feat\.?|ft\.?|featuring|with)\s+([^)\]]*)[)\]]/gi, (all, word, who) => {
    if (word.toLowerCase() !== "with") return "";
    const w = plain(who);
    return names.some((n) => w.includes(n)) ? "" : all;
  }).replace(/\s+/g, " ").trim();
  return out || String(title || "");
}

function itemForBoard(item, cover, look) {
  const { url, cover: coverUrl, coverId: id, ...rest } = item;  // the board cannot open links
  const out = { ...rest, title: forFont(withoutFeatured(item.title, item.artists)), artists: item.artists.map(forFont),
    album: item.album == null ? null : forFont(item.album) };
  if (cover && id && cover.id === id && !cover.failed && cover.shrunk) out.art = id + "." + coverLook(look);  // a new correction: a new id, so the board downloads it again
  return out;
}

/* Ask Spotify only if the saved reading is older than olderThan ms (several askers, one read). */
export async function pollIfOld(env, now = Date.now(), olderThan = FRESH_MS) {
  const saved = await getValue(env, "spotify_now");
  if (saved && now - saved.at >= 0 && now - saved.at < olderThan) return saved;
  return poll(env, now);
}

export async function signedIn(env, now = Date.now()) {
  const auth = await loadAuth(env, now);
  return Boolean(auth && auth.refresh);
}

/* What goes to the board: the song (or null), with when it was read, so the board can move the progress bar. */
export async function forBoard(env, now = Date.now(), withCover = true, look = undefined) {
  const saved = await getValue(env, "spotify_now");
  if (!saved || !saved.item || now - saved.at > STALE_MS) return { item: null, readAt: saved ? new Date(saved.at).toISOString() : null };
  const cover = withCover ? await getValue(env, "spotify_art") : null;
  /* Never later than the reply's own time (the board subtracts the two). */
  return { item: itemForBoard(saved.item, cover, look), readAt: new Date(Math.min(saved.at, now)).toISOString() };
}

/* For the phone page: never a token. */
export async function status(env, now = Date.now(), look = undefined) {
  const auth = await loadAuth(env, now);
  const backoff = await getValue(env, "spotify_backoff");
  const out = { ready: ready(env), signedIn: false, ended: false, endedWhy: null, name: null, signedInAt: null, endsAt: null, waitingUntil: null, waitingWhy: null, now: null };
  if (auth && auth.refresh) {
    out.signedIn = true;
    out.name = auth.name || null;
    out.signedInAt = new Date(auth.signedInAt).toISOString();
    out.endsAt = new Date(auth.signedInAt + SIGNIN_DAYS * DAY).toISOString();
  } else if (auth && auth.ended) {
    out.ended = true;
    out.endedWhy = auth.why || "spotify";
    out.name = auth.name || null;
  }
  if (backoff && now < backoff.until) {
    out.waitingUntil = new Date(backoff.until).toISOString();
    out.waitingWhy = backoff.why || "busy";
  }
  /* What is playing, as Spotify wrote it (the phone shows the whole text), while it is fresh. */
  const saved = out.signedIn ? await getValue(env, "spotify_now") : null;
  if (saved && saved.item && now - saved.at <= STALE_MS) {
    const { cover, coverId: id, ...item } = saved.item;  // the phone gets the cover through /api/art, like the board
    const made = id ? await getValue(env, "spotify_art") : null;
    if (made && made.id === id && !made.failed && made.shrunk) item.art = id + "." + coverLook(look);
    out.now = { item, readAt: new Date(saved.at).toISOString() };
  } else if (saved && now - saved.at <= STALE_MS) {
    out.now = { item: null, readAt: new Date(saved.at).toISOString() };
  }
  return out;
}
