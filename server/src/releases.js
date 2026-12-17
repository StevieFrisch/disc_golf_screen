/*
 * Cloud updates for the board (design: BOARD-UPDATES.md).
 *
 * The owner publishes a release from the laptop (board/tools/publish.py) with PUBLISH_TOKEN.
 * The server keeps every release in D1 and offers one to the board in its check-in reply:
 * the newest, or an older one the owner sent it back to. The board downloads the files with
 * its own token, and reports what happened ("installed:7", "failed:7:crash ...") at the next
 * check-in. Patch notes show releases the board has installed and runs.
 *
 * D1 keys: releases (list, without file contents), release_file:<n>:<name> (base64),
 * release_offer ({version, mode, at}), update_log (last events from the board),
 * release_installed ({version: first install time}, for the patch notes).
 */
import { getValue, putValue } from "./store.js";

const MAX_FILES = 30;
const MAX_FILE_BYTES = 200 * 1024;
const LOG_LENGTH = 30;

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function sha256(bytes) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...d].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function fromBase64(text) {
  const bin = atob(text);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function cleanText(v, n) {
  return typeof v === "string" ? v.replace(/[\u0000-\u0009\u000b-\u001f]/g, "").trim().slice(0, n) : "";
}

export async function listReleases(env) {
  return (await getValue(env, "releases")) || [];
}

/* Publish: { mode, title, notes, files: { "app.py": base64, ... } }. Returns the new release. */
export async function publish(env, body) {
  const mode = body && body.mode === "idle" ? "idle" : body && body.mode === "now" ? "now" : null;
  if (!mode) throw new Error('mode must be "now" or "idle"');
  const files = body && body.files && typeof body.files === "object" ? body.files : null;
  const names = files ? Object.keys(files) : [];
  if (!names.includes("app.py")) throw new Error("a release needs app.py");
  if (names.length > MAX_FILES) throw new Error("too many files");
  const list = await listReleases(env);
  const version = list.reduce((m, r) => Math.max(m, r.version), 0) + 1;
  const meta = [];
  for (const name of names.sort()) {
    if (!/^[A-Za-z0-9_]{1,40}\.py$/.test(name) || name === "updater.py") throw new Error("bad file name: " + name);
    let bytes;
    try { bytes = fromBase64(String(files[name])); } catch { throw new Error("not base64: " + name); }
    if (bytes.length > MAX_FILE_BYTES) throw new Error("file too big: " + name);
    meta.push({ name, size: bytes.length, sha256: await sha256(bytes), crc32: crc32(bytes) });
    await putValue(env, "release_file:" + version + ":" + name, String(files[name]));
  }
  const release = {
    version,
    mode,
    title: cleanText(body.title, 80),
    notes: cleanText(body.notes, 1000),
    publishedAt: new Date().toISOString(),
    files: meta
  };
  await putValue(env, "releases", [...list, release]);
  await putValue(env, "release_offer", { version, mode, at: release.publishedAt });
  return release;
}

/* Send the board back to (or forward to) a release that exists. */
export async function offer(env, version, mode) {
  const list = await listReleases(env);
  const r = list.find((x) => x.version === Number(version));
  if (!r) throw new Error("no release " + version);
  const m = mode === "now" || mode === "idle" ? mode : r.mode;
  const o = { version: r.version, mode: m, at: new Date().toISOString() };
  await putValue(env, "release_offer", o);
  return o;
}

/* The "update" part of the board's check-in reply, or null. */
export async function updateForBoard(env) {
  const o = await getValue(env, "release_offer");
  if (!o) return null;
  const r = (await listReleases(env)).find((x) => x.version === o.version);
  if (!r) return null;
  return { version: r.version, mode: o.mode, files: r.files };
}

/* One file for the board: Uint8Array or null. */
export async function releaseFile(env, version, name) {
  if (!/^\d{1,6}$/.test(String(version)) || !/^[A-Za-z0-9_]{1,40}\.py$/.test(String(name))) return null;
  const b64 = await getValue(env, "release_file:" + version + ":" + name);
  return b64 ? fromBase64(b64) : null;
}

/* Record what the board reported at a check-in (rel = release running, upd = an event). */
export async function noteBoardReport(env, rel, upd, now) {
  if (!upd) return;
  const m = /^(installed|failed|error):(\d{1,6})(?::(.{0,80}))?$/.exec(upd);
  if (!m) return;
  const log = (await getValue(env, "update_log")) || [];
  const last = log[log.length - 1];
  if (last && last.event === m[1] && last.version === Number(m[2]) && last.detail === (m[3] || null)) return;  // sent again until cleared
  log.push({ at: now.toISOString(), event: m[1], version: Number(m[2]), detail: m[3] || null, running: rel });
  await putValue(env, "update_log", log.slice(-LOG_LENGTH));
  if (m[1] === "installed") {
    const installed = (await getValue(env, "release_installed")) || {};
    if (!installed[m[2]]) {
      installed[m[2]] = now.toISOString();
      await putValue(env, "release_installed", installed);
    }
  }
}

/* For the mirror's debug panel: what is offered, what runs, what happened. */
export async function updateStatus(env, boardStatus) {
  const [o, log, list] = await Promise.all([getValue(env, "release_offer"), getValue(env, "update_log"), listReleases(env)]);
  const rel = boardStatus && boardStatus.rel != null ? boardStatus.rel : null;
  const events = log || [];
  const failed = new Set(events.filter((e) => e.event === "failed").map((e) => e.version));
  let state = "none";
  if (o) {
    if (rel === o.version) state = "installed";
    else if (failed.has(o.version)) state = "failed";
    else if (rel == null) state = "unknown";
    else state = o.mode === "idle" ? "waiting (installs when no round is being played)" : "waiting (installs at the next check-in)";
  }
  const offered = o ? list.find((r) => r.version === o.version) : null;
  return {
    running: rel,
    offer: o ? { ...o, title: offered ? offered.title : "" } : null,
    state,
    latest: list.length ? list[list.length - 1].version : null,
    log: events.slice(-5).reverse()
  };
}

/* Patch notes for the phone: installed releases with notes, up to the one the board runs. */
/* The release the board runs, for the top of the phone page: its number, patch notes title and when
   it was installed (null when it came over USB or before installs were recorded). Null if unknown. */
export async function runningRelease(env, boardStatus) {
  const rel = boardStatus && boardStatus.rel != null ? boardStatus.rel : null;
  if (rel == null) return null;
  const [stored, list] = await Promise.all([getValue(env, "release_installed"), listReleases(env)]);
  const r = list.find((x) => x.version === rel);
  return { version: rel, title: r && r.title ? r.title : "", installedAt: (stored || {})[rel] || null };
}

export async function patchNotes(env, boardStatus) {
  const [stored, list] = await Promise.all([getValue(env, "release_installed"), listReleases(env)]);
  const installed = stored || {};
  const rel = boardStatus && boardStatus.rel != null ? boardStatus.rel : null;
  return list
    .filter((r) => installed[r.version] && (r.title || r.notes) && (rel == null || r.version <= rel))
    .map((r) => ({ version: r.version, title: r.title, notes: r.notes, date: installed[r.version] }))
    .reverse();
}
