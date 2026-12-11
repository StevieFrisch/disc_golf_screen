/*
 * The friend's settings: what they can change on the phone settings page.
 * cleanSettings() is the only way settings get saved, so bad input never reaches the board.
 */

export const PAGE_SECONDS = [5, 8, 10, 15, 20, 30];
/*
 * "events": scores, one page per event and division with its leader (default).
 * "highlights": split panels, one featured player at a time with the rest listed.
 * "list": one mixed list of all active players.
 */
export const LAYOUTS = ["events", "highlights", "list"];
const MAX_FAVORITES = 30;
const DIM_BRIGHTNESS = 10;

export function defaultSettings(roster) {
  return {
    /* Saved players; "active" ones are the ones the board shows (and the server looks up). */
    favorites: (roster || []).map((p) => ({ id: p.id, name: p.name, active: true })),
    brightness: 70,
    pageSeconds: 8,
    layout: "events",
    quiet: { enabled: false, start: "23:00", end: "07:00", mode: "dim" },
    timeZone: "America/New_York"
  };
}

function clampInt(v, min, max, fallback) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

function cleanTime(v, fallback) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v)) ? String(v) : fallback;
}

function validTimeZone(tz) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: String(tz) });
    return true;
  } catch (e) {
    return false;
  }
}

function cleanText(v, max) {
  return String(v == null ? "" : v).replace(/[\u0000-\u001f]/g, "").trim().slice(0, max);
}

/* Merges input over the current settings, keeping only valid values. */
export function cleanSettings(input, current) {
  const base = current;
  const out = JSON.parse(JSON.stringify(base));
  if (!input || typeof input !== "object") return out;

  if (Array.isArray(input.favorites)) {
    const seen = new Set();
    out.favorites = input.favorites
      .map((f) => ({ id: cleanText(f && f.id, 12), name: cleanText(f && f.name, 40), active: !(f && f.active === false) }))
      .filter((f) => /^[A-Za-z0-9]{1,12}$/.test(f.id) && !seen.has(f.id) && seen.add(f.id))
      .slice(0, MAX_FAVORITES);
  }
  if ("brightness" in input) out.brightness = clampInt(input.brightness, 10, 100, base.brightness);
  if ("pageSeconds" in input && PAGE_SECONDS.includes(Number(input.pageSeconds))) out.pageSeconds = Number(input.pageSeconds);
  if ("layout" in input && LAYOUTS.includes(input.layout)) out.layout = input.layout;
  if (input.quiet && typeof input.quiet === "object") {
    const q = input.quiet;
    if ("enabled" in q) out.quiet.enabled = Boolean(q.enabled);
    if ("start" in q) out.quiet.start = cleanTime(q.start, base.quiet.start);
    if ("end" in q) out.quiet.end = cleanTime(q.end, base.quiet.end);
    if ("mode" in q && (q.mode === "dim" || q.mode === "off")) out.quiet.mode = q.mode;
  }
  if ("timeZone" in input && validTimeZone(input.timeZone)) out.timeZone = String(input.timeZone);
  return out;
}

function minutesNow(timeZone, now) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).formatToParts(now);
  const get = (t) => Number(parts.find((p) => p.type === t).value);
  return get("hour") * 60 + get("minute");
}

function toMinutes(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

export function isQuietNow(settings, now) {
  const q = settings.quiet;
  if (!q.enabled) return false;
  const t = minutesNow(settings.timeZone, now);
  const start = toMinutes(q.start), end = toMinutes(q.end);
  if (start === end) return false;
  return start < end ? t >= start && t < end : t >= start || t < end;
}

/* What the board should do right now. The board just follows this. */
export function displayFor(settings, now) {
  const quiet = isQuietNow(settings, now);
  let brightness = settings.brightness;
  if (quiet && settings.quiet.mode === "dim") brightness = Math.min(brightness, DIM_BRIGHTNESS);
  return {
    on: !(quiet && settings.quiet.mode === "off"),
    brightness: brightness / 100,
    pageSeconds: settings.pageSeconds,
    layout: settings.layout,
    quiet
  };
}
