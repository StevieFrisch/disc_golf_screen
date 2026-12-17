/*
 * Overnight soak test (owner, 2026-12-17): for a set number of hours the server walks the real board
 * through every screen, a few minutes each, and can alternate two identical releases so the board
 * installs an update every hour. The board's health reports (memory, temperature, timings, late
 * frames) are kept by index.js in D1 "health:<10-minute bucket>"; publish.py --health sums them up.
 *
 * Stored in D1 "soak": { start, until (ISO), minutes (per screen), ota: [a, b] or null,
 * otaMinutes, lastOta (ISO) }. Set with POST /admin/soak (publish.py --overnight).
 * Only the board's reply and the mirror see the soak screens; the phone page keeps his own settings,
 * and quiet hours still set the brightness.
 */
import { LAYOUTS as GOLF_LAYOUTS, CLOCK_STYLES, IDLE_SCREENS } from "./settings.js";
import { LAYOUTS as WEATHER_LAYOUTS } from "./weather.js";

/* [label, settings patch] for every screen, in the order they are shown. */
export const SOAK_SCREENS = [].concat(
  GOLF_LAYOUTS.map((l) => ["golf:" + l, { state: "golf", layout: l }]),
  CLOCK_STYLES.map((s) => ["clock:" + s, { state: "clock", clockStyle: s }]),
  WEATHER_LAYOUTS.map((l) => ["weather:" + l, { state: "weather", weather: { mode: "single", single: l, wetExtra: { on: false, layout: "precip" } } }]),
  IDLE_SCREENS.map((n) => ["idle:" + n, { state: "idle", idleScreen: n, idleShuffle: { on: false } }]),
  [["transit", { state: "transit" }], ["spotify", { state: "spotify" }]]
);

export function active(soak, nowMs) {
  return Boolean(soak && soak.start && soak.until && nowMs >= Date.parse(soak.start) && nowMs < Date.parse(soak.until));
}

/* The screen on now: { index, label, patch }, or null when no soak test runs. */
export function screenNow(soak, nowMs) {
  if (!active(soak, nowMs)) return null;
  const each = Math.max(1, Math.min(60, Number(soak.minutes) || 3)) * 60000;
  const index = Math.floor((nowMs - Date.parse(soak.start)) / each) % SOAK_SCREENS.length;
  return { index, label: SOAK_SCREENS[index][0], patch: SOAK_SCREENS[index][1] };
}

/* His settings with the soak screen put in (a copy; his saved settings are not touched), or the
   same object when no soak test runs. The copy carries _soak = the screen's label. */
export function settingsFor(settings, soak, nowMs) {
  const now = screenNow(soak, nowMs);
  if (!now) return settings;
  const out = { ...settings, power: true, _soak: now.label };
  for (const [k, v] of Object.entries(now.patch)) {
    out[k] = v && typeof v === "object" && !Array.isArray(v) && settings[k] && typeof settings[k] === "object"
      ? { ...settings[k], ...v } : v;
  }
  return out;
}

/* The next release to offer for the update test, or null when it is not time yet. */
export function nextOffer(soak, offeredVersion, nowMs) {
  if (!active(soak, nowMs) || !Array.isArray(soak.ota) || soak.ota.length !== 2) return null;
  const every = Math.max(10, Number(soak.otaMinutes) || 60) * 60000;
  if (soak.lastOta && nowMs - Date.parse(soak.lastOta) < every) return null;
  return offeredVersion === soak.ota[0] ? soak.ota[1] : soak.ota[0];
}

/* What POST /admin/soak stores (hours 0: stop). */
export function makeSoak(body, nowMs) {
  const hours = Number(body && body.hours);
  if (!Number.isFinite(hours) || hours <= 0) return null;
  const ota = Array.isArray(body.ota) && body.ota.length === 2 && body.ota.every((v) => Number.isInteger(v) && v > 0) ? body.ota : null;
  const start = new Date(nowMs).toISOString();
  return {
    start,
    until: new Date(nowMs + Math.min(24, hours) * 3600000).toISOString(),
    minutes: Math.max(1, Math.min(60, Number(body.minutes) || 3)),
    ota,
    otaMinutes: Math.max(10, Number(body.otaMinutes) || 60),
    lastOta: start
  };
}

/* The 10-minute bucket a health report goes in, and the one from 48 hours before (to delete). */
export function healthKey(nowMs) {
  const iso = new Date(nowMs).toISOString();
  return "health:" + iso.slice(0, 15);
}
export function oldHealthKey(nowMs) {
  return healthKey(nowMs - 48 * 3600000);
}
