/*
 * Spotify "now playing" (server/src/spotify.js) against a fake Spotify and a fake database:
 * the sign-in and its one-time state, token renewal (a new refresh token replaces the old one),
 * the end of a sign-in, what is playing (songs, podcasts, nothing), waiting after a 429, sign out,
 * and that no token or secret ever reaches the phone or a URL.
 * Run from the repo root:  node server/tests/test_spotify.mjs
 */
import * as spotify from "../src/spotify.js";
import * as art from "../src/spotify-art.js";
import { readFileSync } from "fs";

const FIXTURES = new URL("./fixtures/", import.meta.url);
const jpeg = (name) => new Uint8Array(readFileSync(new URL(name, FIXTURES)));
const COVERS = { "/image/cov64": jpeg("cover-64.jpg"), "/image/noisy": jpeg("cover-noisy-64.jpg"), "/image/wide": jpeg("cover-wide.jpg"), "/image/broken": new Uint8Array([1, 2, 3, 4]) };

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

const SONG = {
  is_playing: true, progress_ms: 61000,
  item: { type: "track", name: "Everybody Wants to Rule the World", duration_ms: 251000,
    artists: [{ name: "Tears for Fears" }], album: { name: "Songs from the Big Chair", images: [{ url: "https://i.scdn.co/x" }] }, popularity: 80,
    external_urls: { spotify: "https://open.spotify.com/track/abc123" } }
};
const EPISODE = { is_playing: false, progress_ms: 5000, item: { type: "episode", name: "Putting Tips", duration_ms: 1800000, show: { name: "Disc Talk" } } };

/* Fake Spotify: accounts (authorize, token) and the API (me, currently-playing). */
function fakeSpotify(opts = {}) {
  const log = [];
  let n = 0;
  const live = new Set();
  const state = { refresh: "r0", playing: SONG };
  const fake = async (url, init = {}) => {
    const u = new URL(url);
    const headers = init.headers || {};
    log.push({ host: u.hostname, path: u.pathname, query: Object.fromEntries(u.searchParams), method: init.method || "GET", headers, body: init.body || "" });
    if (u.hostname === "i.scdn.co") {
      const bytes = COVERS[u.pathname];
      return bytes ? new Response(bytes, { status: 200, headers: { "content-type": "image/jpeg" } }) : new Response("", { status: 404 });
    }
    if (u.pathname === "/api/token") {
      if (headers.authorization !== "Basic " + btoa("cid:csecret")) return new Response(JSON.stringify({ error: "invalid_client" }), { status: 400 });
      const f = new URLSearchParams(init.body);
      if (opts.tokenStatus) return new Response("{}", { status: opts.tokenStatus, headers: { "retry-after": "120" } });
      if (f.get("grant_type") === "authorization_code") {
        if (f.get("code") !== "good-code" || f.get("redirect_uri") !== "https://board.example/spotify/callback") return new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 });
      } else if (f.get("grant_type") === "refresh_token") {
        if (opts.ended || f.get("refresh_token") !== state.refresh) return new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 });
      }
      n++;
      const access = "a" + n;
      live.add(access);
      const body = { access_token: access, token_type: "Bearer", expires_in: 3600 };
      if (f.get("grant_type") === "authorization_code" || opts.rotate) { state.refresh = "r" + n; body.refresh_token = state.refresh; }
      return new Response(JSON.stringify(body), { status: 200 });
    }
    const token = (headers.authorization || "").replace("Bearer ", "");
    if (!live.has(token)) return new Response("{}", { status: 401 });
    if (u.pathname === "/v1/me") return new Response(JSON.stringify({ display_name: "Krish", id: "krish123" }), { status: 200 });
    if (u.pathname === "/v1/me/player/currently-playing") {
      if (opts.rateLimited) return new Response("{}", { status: 429, headers: { "retry-after": "300" } });
      if (!state.playing) return new Response(null, { status: 204 });
      return new Response(JSON.stringify(state.playing), { status: 200 });
    }
    return new Response("{}", { status: 404 });
  };
  fake.log = log;
  fake.state = state;
  fake.expireAccess = () => live.clear();
  return fake;
}

const REDIRECT = "https://board.example/spotify/callback";
const T0 = Date.UTC(2026, 11, 16, 1, 0, 0);
const env0 = () => ({ DB: fakeDb(), SPOTIFY_CLIENT_ID: "cid", SPOTIFY_CLIENT_SECRET: "csecret", DEV: "1", SPOTIFY_ACCOUNTS_BASE: "https://accounts.test", SPOTIFY_API_BASE: "https://api.test/v1" });

async function signIn(env, fake, now = T0) {
  const to = new URL(await spotify.startSignIn(env, REDIRECT, now));
  const st = to.searchParams.get("state");
  const back = new URL(REDIRECT + "?code=good-code&state=" + st);
  return spotify.finishSignIn(env, back, REDIRECT, now + 5000);
}

await check("not offered until the app's Client ID and secret are stored", async () => {
  eq(spotify.ready({}), false);
  eq(spotify.ready({ SPOTIFY_CLIENT_ID: "cid" }), false);
  eq(spotify.ready({ SPOTIFY_CLIENT_ID: "cid", SPOTIFY_CLIENT_SECRET: "x" }), true);
  const env = { DB: fakeDb() };
  eq(await spotify.poll(env, T0), null, "no calls");
});

await check("sign-in: sends the phone to Spotify with a one-time state and the smallest scope", async () => {
  const env = env0();
  globalThis.fetch = fakeSpotify();
  const to = new URL(await spotify.startSignIn(env, REDIRECT, T0));
  eq(to.origin + to.pathname, "https://accounts.test/authorize");
  eq(to.searchParams.get("client_id"), "cid");
  eq(to.searchParams.get("response_type"), "code");
  eq(to.searchParams.get("redirect_uri"), REDIRECT);
  eq(to.searchParams.get("scope"), "user-read-currently-playing");
  if (!/^[0-9a-f]{48}$/.test(to.searchParams.get("state"))) throw new Error("weak state");
  if (to.toString().includes("csecret")) throw new Error("secret in the address");
});

await check("sign-in: finishes, keeps his name, tokens stay on the server", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeSpotify());
  eq(await signIn(env, fake), { ok: true });
  const st = await spotify.status(env, T0 + 10000);
  eq([st.signedIn, st.name, st.signedInAt, st.endsAt], [true, "Krish", new Date(T0 + 5000).toISOString(), new Date(T0 + 5000 + 180 * 86400000).toISOString()]);
  if (/"a\d|"r\d/.test(JSON.stringify(st))) throw new Error("a token reached the phone");
  const tokenCall = fake.log.find((x) => x.path === "/api/token");
  eq(tokenCall.method, "POST");
  if (tokenCall.body.includes("csecret") || JSON.stringify(tokenCall.query).includes("csecret")) throw new Error("secret outside the Authorization header");
});

await check("sign-in: refuses a wrong, reused or old state, and a cancelled sign-in", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeSpotify());
  const st = new URL(await spotify.startSignIn(env, REDIRECT, T0)).searchParams.get("state");
  eq((await spotify.finishSignIn(env, new URL(REDIRECT + "?code=good-code&state=forged"), REDIRECT, T0)).ok, false, "forged");
  eq((await spotify.finishSignIn(env, new URL(REDIRECT + "?code=good-code&state=" + st), REDIRECT, T0 + 11 * 60000)).ok, false, "too old");
  const st2 = new URL(await spotify.startSignIn(env, REDIRECT, T0)).searchParams.get("state");
  eq((await spotify.finishSignIn(env, new URL(REDIRECT + "?code=good-code&state=" + st2), REDIRECT, T0)).ok, true, "good");
  eq((await spotify.finishSignIn(env, new URL(REDIRECT + "?code=good-code&state=" + st2), REDIRECT, T0)).ok, false, "used twice");
  const st3 = new URL(await spotify.startSignIn(env, REDIRECT, T0)).searchParams.get("state");
  const cancelled = await spotify.finishSignIn(env, new URL(REDIRECT + "?error=access_denied&state=" + st3), REDIRECT, T0);
  eq([cancelled.ok, cancelled.reason], [false, "Sign-in was cancelled on Spotify."]);
  eq(fake.log.filter((x) => x.path === "/api/token").length, 1, "only the good one reached Spotify");
});

await check("what is playing: a song, only what the screen shows", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeSpotify());
  await signIn(env, fake);
  const got = await spotify.poll(env, T0 + 60000);
  eq(got.item, { kind: "track", title: "Everybody Wants to Rule the World", artists: ["Tears for Fears"], album: "Songs from the Big Chair", durationMs: 251000,
    url: "https://open.spotify.com/track/abc123", cover: null, progressMs: 61000, playing: true });
  const board = await spotify.forBoard(env, T0 + 70000);
  const { url, cover, ...forBoard } = got.item;
  eq(board, { item: forBoard, readAt: new Date(T0 + 60000).toISOString() }, "the board gets no link");
  if (/popularity|images|scdn/.test(JSON.stringify([...env.DB.rows.values()]))) throw new Error("kept more than the screen needs");
});

await check("what is playing: a podcast, paused; nothing playing", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeSpotify());
  await signIn(env, fake);
  fake.state.playing = EPISODE;
  eq((await spotify.poll(env, T0 + 60000)).item, { kind: "episode", title: "Putting Tips", artists: ["Disc Talk"], album: null, durationMs: 1800000, url: null, cover: null, progressMs: 5000, playing: false });
  fake.state.playing = null;
  eq((await spotify.poll(env, T0 + 120000)).item, null);
  eq((await spotify.forBoard(env, T0 + 130000)).item, null);
});

await check("an old reading is not shown (board would show its idle screen)", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeSpotify());
  await signIn(env, fake);
  await spotify.poll(env, T0 + 60000);
  eq((await spotify.forBoard(env, T0 + 60000 + 6 * 60000)).item, null);
});

await check("access token: reused, renewed before it runs out, and on a 401", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeSpotify());
  await signIn(env, fake);
  await spotify.poll(env, T0 + 60000);
  await spotify.poll(env, T0 + 120000);
  eq(fake.log.filter((x) => x.path === "/api/token").length, 1, "one token for the first hour");
  await spotify.poll(env, T0 + 3600000);
  eq(fake.log.filter((x) => x.path === "/api/token").length, 2, "renewed near the hour");
  fake.expireAccess();
  eq((await spotify.poll(env, T0 + 3700000)).item.title, "Everybody Wants to Rule the World", "after a 401");
  eq(fake.log.filter((x) => x.path === "/api/token").length, 3);
});

await check("a new refresh token from Spotify replaces the old one", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeSpotify({ rotate: true }));
  await signIn(env, fake);
  fake.expireAccess();
  await spotify.poll(env, T0 + 60000);
  fake.expireAccess();
  const got = await spotify.poll(env, T0 + 120000);
  if (!got || !got.item) throw new Error("the second renewal used the old refresh token");
});

await check("the end of a sign-in (180 days, or access removed): no more calls, phone says so", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeSpotify({ ended: true }));
  await signIn(env, fake);
  fake.expireAccess();
  eq(await spotify.poll(env, T0 + 60000), null);
  const st = await spotify.status(env, T0 + 61000);
  eq([st.signedIn, st.ended, st.name], [false, true, "Krish"]);
  const before = fake.log.length;
  eq(await spotify.poll(env, T0 + 120000), null);
  eq(fake.log.length, before, "no calls after the end");
  if (/"r\d/.test(JSON.stringify([...env.DB.rows.values()]))) throw new Error("the old refresh token was kept");
});

await check("a 429 stops every call until Retry-After has passed", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeSpotify({ rateLimited: true }));
  await signIn(env, fake);
  eq(await spotify.poll(env, T0 + 60000), null);
  const before = fake.log.length;
  eq(await spotify.poll(env, T0 + 120000), null);
  eq(await spotify.poll(env, T0 + 300000), null);
  eq(fake.log.length, before, "no calls while waiting");
  eq((await spotify.status(env, T0 + 120000)).waitingUntil, new Date(T0 + 60000 + 300000).toISOString());
  await spotify.poll(env, T0 + 60000 + 300001);
  if (fake.log.length === before) throw new Error("did not ask again after waiting");
});

await check("sign out forgets the tokens and what was playing", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeSpotify());
  await signIn(env, fake);
  await spotify.poll(env, T0 + 60000);
  await spotify.signOut(env);
  eq([...env.DB.rows.entries()].filter(([, v]) => v !== "null").map(([k]) => k), [], "all Spotify keys empty");
  eq((await spotify.status(env, T0)).signedIn, false);
  const before = fake.log.length;
  eq(await spotify.poll(env, T0 + 120000), null);
  eq(fake.log.length, before, "no calls when signed out");
});

await check("the board gets plain letters (its font), the full text stays for the phone", async () => {
  eq(spotify.forFont("Beyoncé"), "Beyonce");
  eq(spotify.forFont("Sigur Rós – Ágætis byrjun"), "Sigur Ros - Agaetis byrjun");
  eq(spotify.forFont("Don’t Stop “Believin’”… [Live]"), "Don't Stop \"Believin'\"... [Live]", "the font has \" [ ] { } since 2026-12-17");
  eq(spotify.forFont("Money $$$ @ 50% off * {x} | <y> ~ ^ ` \\"), "Money $$$ @ 50% off * {x} | <y> ~ ^ ` \\", "every keyboard character stays");
  eq(spotify.forFont("Love ♥ Song 🎵🔥"), "Love <3 Song", "hearts spelled, emoji left out");
  eq(spotify.forFont("½ Way™ ² → ★"), "1/2 WayTM 2 -> *");
  eq(spotify.forFont("Ｆｕｌｌ ﬁne © 2024 £5 €3"), "Full fine (C) 2024 GBP5 EUR3");
  eq(spotify.forFont("👍🏽"), "", "only emoji: nothing");
  eq(spotify.forFont("Straße  Ørsted\u00a0Łódź"), "Strasse Orsted Lodz");
  eq(spotify.forFont("東京"), "東京", "no spelling for it: the board shows ?");
  const env = env0();
  const fake = (globalThis.fetch = fakeSpotify());
  await signIn(env, fake);
  fake.state.playing = { ...SONG, item: { ...SONG.item, name: "Café", artists: [{ name: "Beyoncé" }], album: { name: "Ægæan" } } };
  await spotify.poll(env, T0 + 60000);
  const board = (await spotify.forBoard(env, T0 + 61000)).item;
  eq([board.title, board.artists, board.album], ["Cafe", ["Beyonce"], "AEgaean"]);
  eq(JSON.parse(env.DB.rows.get("spotify_now")).item.title, "Café", "saved as Spotify sent it");
});

await check("the board's title leaves out featured artists' credits; the phone keeps them", async () => {
  const w = spotify.withoutFeatured;
  eq(w("Rein Me In (with Olivia Dean)", ["Sam Fender", "Olivia Dean"]), "Rein Me In");
  eq(w("Song (feat. Someone Else)", ["Main"]), "Song", "feat. always goes");
  eq(w("Song [ft. A & B]", ["Main"]), "Song");
  eq(w("Song (Featuring Ann)", ["Main"]), "Song");
  eq(w("Under Pressure (with David Bowie) - Remastered", ["Queen", "David Bowie"]), "Under Pressure - Remastered");
  eq(w("Stay (With Me)", ["Sam Smith"]), "Stay (With Me)", "with someone who is not an artist stays");
  eq(w("Dance (with Beyoncé)", ["Beyonce"]), "Dance", "accents do not matter");
  eq(w("(feat. Only A Credit)", ["X"]), "(feat. Only A Credit)", "never an empty title");
  eq(w("Plain Title", ["X"]), "Plain Title");
  const env = env0();
  const fake = (globalThis.fetch = fakeSpotify());
  await signIn(env, fake);
  fake.state.playing = { ...SONG, item: { ...SONG.item, name: "Rein Me In (with Olivia Dean)", artists: [{ name: "Sam Fender" }, { name: "Olivia Dean" }] } };
  await spotify.poll(env, T0 + 60000);
  eq((await spotify.forBoard(env, T0 + 61000)).item.title, "Rein Me In");
  eq(JSON.parse(env.DB.rows.get("spotify_now")).item.title, "Rein Me In (with Olivia Dean)", "kept in full for the phone");
});

await check("the phone gets the song in full with its link, only while fresh and signed in", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeSpotify());
  await signIn(env, fake);
  fake.state.playing = { ...SONG, item: { ...SONG.item, name: "Café", external_urls: { spotify: "javascript:alert(1)" } } };
  await spotify.poll(env, T0 + 60000);
  const st = await spotify.status(env, T0 + 61000);
  eq([st.now.item.title, st.now.item.url, st.now.readAt], ["Café", null, new Date(T0 + 60000).toISOString()], "only open.spotify.com links");
  eq((await spotify.status(env, T0 + 60000 + 6 * 60000)).now, null, "old");
  await spotify.signOut(env);
  eq((await spotify.status(env, T0 + 61000)).now, null, "signed out");
});

await check("only a sign-in started on the phone page may go back to it", async () => {
  const env = env0();
  globalThis.fetch = fakeSpotify();
  const forged = await spotify.finishSignIn(env, new URL(REDIRECT + "?error=access_denied&state=forged"), REDIRECT, T0);
  eq([forged.ok, forged.back], [false, undefined]);
  const st = new URL(await spotify.startSignIn(env, REDIRECT, T0)).searchParams.get("state");
  const cancelled = await spotify.finishSignIn(env, new URL(REDIRECT + "?error=access_denied&state=" + st), REDIRECT, T0);
  eq([cancelled.ok, cancelled.back], [false, "cancelled"]);
  const st2 = new URL(await spotify.startSignIn(env, REDIRECT, T0)).searchParams.get("state");
  const bad = await spotify.finishSignIn(env, new URL(REDIRECT + "?code=wrong&state=" + st2), REDIRECT, T0);
  eq([bad.ok, bad.back], [false, "failed"]);
});

await check("another Spotify app stored while signed in: the old sign-in ends at once, without asking Spotify", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeSpotify());
  await signIn(env, fake);
  await spotify.poll(env, T0 + 60000);
  env.SPOTIFY_CLIENT_ID = "cid2";  // the owner stored the friend's app
  env.SPOTIFY_CLIENT_SECRET = "csecret2";
  const before = fake.log.length;
  const st = await spotify.status(env, T0 + 61000);
  eq([st.signedIn, st.ended, st.endedWhy, st.name], [false, true, "app", "Krish"]);
  eq(await spotify.poll(env, T0 + 120000), null);
  eq(fake.log.length, before, "no calls with the old sign-in");
  if (/"r\d|"a\d/.test(JSON.stringify([...env.DB.rows.values()]))) throw new Error("old tokens kept");
  eq((await spotify.forBoard(env, T0 + 121000)).item, null, "nothing on the board");
});

await check("a sign-in from before fingerprints gets the current app's, so a later swap is still noticed", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeSpotify());
  await signIn(env, fake);
  const old = JSON.parse(env.DB.rows.get("spotify_auth"));
  delete old.app;
  env.DB.rows.set("spotify_auth", JSON.stringify(old));
  eq((await spotify.status(env, T0 + 61000)).signedIn, true, "kept");
  if (!JSON.parse(env.DB.rows.get("spotify_auth")).app) throw new Error("not stamped");
  env.SPOTIFY_CLIENT_ID = "cid2";
  eq((await spotify.status(env, T0 + 62000)).endedWhy, "app");
});

await check("a new secret for the same app keeps the sign-in", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeSpotify());
  await signIn(env, fake);
  env.SPOTIFY_CLIENT_SECRET = "rotated";
  eq((await spotify.status(env, T0 + 61000)).signedIn, true);
});

await check("a refused Client ID or secret waits 10 minutes, tells the phone, and recovers once fixed", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeSpotify());
  await signIn(env, fake);
  fake.expireAccess();
  env.SPOTIFY_CLIENT_SECRET = "typo";
  eq(await spotify.poll(env, T0 + 60000), null);
  const st = await spotify.status(env, T0 + 61000);
  eq([st.signedIn, st.waitingWhy, st.waitingUntil], [true, "client", new Date(T0 + 60000 + 600000).toISOString()]);
  const before = fake.log.length;
  eq(await spotify.poll(env, T0 + 300000), null);
  eq(fake.log.length, before, "no calls while waiting");
  env.SPOTIFY_CLIENT_SECRET = "csecret";
  const got = await spotify.poll(env, T0 + 60000 + 600001);
  if (!got || !got.item) throw new Error("did not recover after the fix");
});

await check("check-ins and the mirror share one Spotify read every 4 seconds", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeSpotify());
  await signIn(env, fake);
  const reads = () => fake.log.filter((x) => x.path === "/v1/me/player/currently-playing").length;
  await spotify.pollIfOld(env, T0 + 60000);
  await spotify.pollIfOld(env, T0 + 61000);
  await spotify.pollIfOld(env, T0 + 63999);
  eq(reads(), 1, "within 4 s");
  await spotify.pollIfOld(env, T0 + 64000);
  eq(reads(), 2, "after 4 s");
  await spotify.pollIfOld(env, T0 + 70000, 30000);
  eq(reads(), 2, "the every-minute fallback waits 30 s");
});

await check("the board never gets a reading time later than the reply's", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeSpotify());
  await signIn(env, fake);
  await spotify.poll(env, T0 + 60050);
  eq((await spotify.forBoard(env, T0 + 60000)).readAt, new Date(T0 + 60000).toISOString());
});

/* ---------- album cover ---------- */

const withCover = (path, sizes = [640, 300, 64]) => ({ ...SONG, item: { ...SONG.item,
  album: { name: "Songs from the Big Chair", images: sizes.map((n, i) => ({ url: "https://i.scdn.co" + (i === sizes.length - 1 ? path : path + "big" + n), width: n, height: n })) } } });
const coverLoads = (fake) => fake.log.filter((x) => x.host === "i.scdn.co").map((x) => x.path);

await check("cover: 48 x 48, at most 200 colors, panel colors only, the same every time", async () => {
  for (const name of ["cover-64.jpg", "cover-noisy-64.jpg"]) {
    const a = art.makeArt(jpeg(name)), b = art.makeArt(jpeg(name));
    eq(JSON.stringify(a) === JSON.stringify(b), true, "same twice");
    const index = Uint8Array.from(atob(a.pixels), (c) => c.charCodeAt(0));
    eq([a.size, index.length], [48, 2304]);
    if (a.palette.length > 200 || a.palette.length < 2) throw new Error("palette " + a.palette.length);
    for (const c of a.palette) for (const v of c) if (art.cut5(v) !== v) throw new Error("not a panel color: " + c);
    for (const i of index) if (i >= a.palette.length) throw new Error("index past the palette");
  }
  eq(art.makeArt(jpeg("cover-noisy-64.jpg")).palette.length, 200, "many colors merged to 200");
});

await check("cover: a picture that is not square is fitted inside, never cropped", async () => {
  const a = art.makeArt(jpeg("cover-wide.jpg"));
  const index = Uint8Array.from(atob(a.pixels), (c) => c.charCodeAt(0));
  const rgb = (x, y) => a.palette[index[y * 48 + x]];
  eq([rgb(0, 0), rgb(47, 11), rgb(0, 36)], [[0, 0, 0], [0, 0, 0], [0, 0, 0]], "black above and below");
  if (rgb(0, 12).join() === "0,0,0" || rgb(47, 35).join() === "0,0,0") throw new Error("the picture's own corners are missing");
});

await check("cover: picks the smallest size of at least 48 pixels, only from Spotify's image host", async () => {
  const im = (u, n) => ({ url: "https://i.scdn.co/image/" + u, width: n, height: n });
  eq(art.pickImage([im("a", 640), im("b", 300), im("c", 64)]), "https://i.scdn.co/image/c");
  eq(art.pickImage([im("a", 640), im("b", 32)]), "https://i.scdn.co/image/a");
  eq(art.pickImage([im("a", 40), im("b", 32)]), "https://i.scdn.co/image/a", "all small: the biggest");
  eq(art.pickImage([{ url: "https://evil.example/image/x", width: 64, height: 64 }, { url: "http://i.scdn.co/image/y", width: 64, height: 64 }]), null);
  eq(art.pickImage(undefined), null);
});

await check("cover: made once per album, named to the board by a short id, never by its address", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeSpotify());
  await signIn(env, fake);
  fake.state.playing = withCover("/image/cov64");
  await spotify.poll(env, T0 + 60000);
  await spotify.poll(env, T0 + 65000);
  await spotify.poll(env, T0 + 70000);
  eq(coverLoads(fake), ["/image/cov64"], "downloaded once, the 64 px one");
  const board = (await spotify.forBoard(env, T0 + 70000)).item;
  if (!/^[0-9a-f]{12}\.medium$/.test(board.art)) throw new Error("art id " + board.art);
  if (JSON.stringify(board).includes("scdn")) throw new Error("cover address sent to the board");
  const made = await spotify.art(env, board.art);
  eq([made.size, made.id], [48, board.art]);
  eq(await spotify.art(env, "someotherid0"), null, "only the current cover");
  eq((await spotify.forBoard(env, T0 + 70000, false)).item.art, undefined, "Show cover off");
  const phone = (await spotify.status(env, T0 + 70000)).now.item;
  eq([phone.art, phone.cover, phone.coverId], [board.art, undefined, undefined]);
  fake.state.playing = withCover("/image/noisy");
  await spotify.poll(env, T0 + 75000);
  eq(coverLoads(fake), ["/image/cov64", "/image/noisy"], "next album");
  const next = (await spotify.forBoard(env, T0 + 75000)).item.art;
  if (next === board.art) throw new Error("same id for another album");
  eq(await spotify.art(env, board.art), null, "the old cover is gone");
});

await check("cover: a broken or missing picture gives no cover, tried again after 10 minutes", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeSpotify());
  await signIn(env, fake);
  fake.state.playing = withCover("/image/broken");
  await spotify.poll(env, T0 + 60000);
  eq((await spotify.forBoard(env, T0 + 60000)).item.art, undefined);
  await spotify.poll(env, T0 + 65000);
  eq(coverLoads(fake).length, 1, "not again at once");
  await spotify.poll(env, T0 + 60000 + 600001);
  eq(coverLoads(fake).length, 2, "again after 10 minutes");
  fake.state.playing = withCover("/image/missing");
  await spotify.poll(env, T0 + 60000 + 700000);
  eq((await spotify.forBoard(env, T0 + 60000 + 700000)).item.art, undefined, "404");
  fake.state.playing = withCover("/image/cov64", [30]);  // only a tiny one: still used
  await spotify.poll(env, T0 + 60000 + 800000);
  if (!(await spotify.forBoard(env, T0 + 60000 + 800000)).item.art) throw new Error("small cover not used");
});

await check("cover: sign out and the end of a sign-in delete it", async () => {
  const env = env0();
  const fake = (globalThis.fetch = fakeSpotify());
  await signIn(env, fake);
  fake.state.playing = withCover("/image/cov64");
  await spotify.poll(env, T0 + 60000);
  const id = (await spotify.forBoard(env, T0 + 60000)).item.art;
  await spotify.signOut(env);
  eq(await spotify.art(env, id), null);
  eq(env.DB.rows.get("spotify_art"), "null");
});

await check("cover color correction (2026-12-17): off as before, stronger is darker in between, a new id per choice", async () => {
  const lut = (look) => Array.from(art.curve(look));
  eq(lut("off"), Array.from({ length: 256 }, (_, v) => v), "off changes nothing");
  for (const look of art.COVER_LOOKS) {
    const t = lut(look);
    eq([t[0], t[255]], [0, 255], look + ": black stays black, full stays full");
    for (let v = 1; v < 256; v++) if (t[v] < t[v - 1]) throw new Error(look + " goes down at " + v);
  }
  eq([lut("off")[128], lut("low")[128], lut("medium")[128], lut("high")[128]], [128, 85, 56, 37], "half value: weaker light the stronger the correction");
  eq(art.coverLook("nonsense"), "medium");
  const mean = (a) => { const index = Uint8Array.from(atob(a.pixels), (c) => c.charCodeAt(0)); let s = 0; for (const i of index) s += a.palette[i][0] + a.palette[i][1] + a.palette[i][2]; return s / index.length; };
  const b = jpeg("cover-64.jpg"), m = art.COVER_LOOKS.map((look) => mean(art.makeArt(b, 48, look)));
  for (let i = 1; i < m.length; i++) if (!(m[i] < m[i - 1])) throw new Error("not darker: " + m.join(", "));
  const env = env0();
  const fake = (globalThis.fetch = fakeSpotify());
  await signIn(env, fake);
  fake.state.playing = withCover("/image/cov64");
  await spotify.poll(env, T0 + 60000);
  const ids = [];
  for (const look of art.COVER_LOOKS) {
    const id = (await spotify.forBoard(env, T0 + 60000, true, look)).item.art;
    eq(id.endsWith("." + look), true, id);
    const made = await spotify.art(env, id);
    eq(made.id, id);
    eq(JSON.stringify({ size: made.size, palette: made.palette, pixels: made.pixels }), JSON.stringify(art.makeArt(b, 48, look)), look + " same as made straight from the picture");
    ids.push(id);
  }
  eq(new Set(ids).size, 4, "a new id for each choice, so the board downloads it again");
  eq(await spotify.art(env, ids[0].split(".")[0] + ".purple"), null, "unknown correction");
  eq((await spotify.status(env, T0 + 60000, "high")).now.item.art, ids[3]);
  eq(coverLoads(fake).length, 1, "one download from Spotify for all four");
  // a cover stored before the correction (no shrunk picture) is not offered, and made again at the next read
  const old = JSON.parse(env.DB.rows.get("spotify_art"));
  delete old.shrunk; old.palette = [[0, 0, 0]]; old.pixels = "AA==";
  env.DB.rows.set("spotify_art", JSON.stringify(old));
  eq((await spotify.forBoard(env, T0 + 61000)).item.art, undefined, "old cover: not offered");
  await spotify.poll(env, T0 + 65000);
  eq((await spotify.forBoard(env, T0 + 65000)).item.art, ids[2], "made again with the shrunk picture");
  eq(coverLoads(fake).length, 2);
});

console.log(count + " Spotify rules: " + (failures ? failures + " FAILED" : "all passed"));
process.exit(failures ? 1 : 0);
