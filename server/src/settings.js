/*
 * The friend's settings: what they can change on the phone settings page.
 * cleanSettings() is the only way settings get saved, so bad input never reaches the board.
 */

/* Seconds per page: any whole number in this range (the phone suggests a few). */
export const PAGE_SECONDS = [5, 8, 10, 15, 20, 30];
export const PAGE_SECONDS_RANGE = [3, 120];
/* Quiet hours set to Dim: his brightness for them, in this range (percent). */
export const DIM_RANGE = [5, 50];
/*
 * "events": scores, one page per event and division with its leader (default).
 * "highlights": split panels, one featured player at a time with the rest listed.
 * "list": one mixed list of all active players.
 */
export const LAYOUTS = ["events", "highlights", "list"];
const MAX_FAVORITES = 30;
import { COOLDOWNS, BETWEEN_CHOICES, AFTER_CHOICES, BETWEEN_EVENT_CHOICES } from "./phases.js";
import { cleanFollow, cleanOrder, cleanOne } from "./mbta.js";

/* Tag colors: ten that look distinct on the LED panels. No two tags share one, so at most ten tags. */
export const TAG_COLORS = [
  { id: "green", name: "Green", hex: "#22c55e" },
  { id: "blue", name: "Blue", hex: "#3b82f6" },
  { id: "amber", name: "Amber", hex: "#ffc400" },
  { id: "red", name: "Red", hex: "#ff3b30" },
  { id: "purple", name: "Purple", hex: "#a855f7" },
  { id: "cyan", name: "Cyan", hex: "#22d3ee" },
  { id: "orange", name: "Orange", hex: "#ff8c1a" },
  { id: "pink", name: "Pink", hex: "#f472b6" },
  { id: "lime", name: "Lime", hex: "#a3e635" },
  { id: "white", name: "White", hex: "#e5e7eb" }
];
const MAX_TAGS = TAG_COLORS.length;

/* What the board shows, one at a time: scores (Disc Golf tab rules), an idle screen all the time,
   what he plays on Spotify (idle screen when nothing plays; spotify.js), the next MBTA arrivals at
   his stops (idle screen when nothing is coming; mbta.js), or nothing. */
export const BOARD_STATES = ["golf", "idle", "spotify", "transit", "clock"];
/* The board is on or off with its own switch (settings.power); an old saved state "off" becomes power off. */
/* Clock state: the styles the board draws (screens.js drawClock). */
export const CLOCK_STYLES = ["digits", "analog", "words", "binary", "sun", "edge", "corner"];
/* Where sunrise and sunset are worked out for the sun clock: Boston (the MBTA area). */
export const CLOCK_PLACE = { lat: 42.3601, lon: -71.0589 };

/* Idle screens (Idle tab): the disc flying into a basket with the next event, or Conway's Game of Life with a clock. */
export const IDLE_SCREENS = ["basket", "life"];

/* Game of Life color (Idle tab, default red): live cells in rgb, dead cells dark (js/life.js). */
export const LIFE_COLORS = [
  { id: "red", name: "Red", rgb: [255, 0, 0], hex: "#ff2a1a" },
  { id: "orange", name: "Orange", rgb: [255, 90, 0], hex: "#ff7a1a" },
  { id: "yellow", name: "Yellow", rgb: [255, 190, 0], hex: "#ffc400" },
  { id: "green", name: "Green", rgb: [0, 255, 40], hex: "#22c55e" },
  { id: "cyan", name: "Cyan", rgb: [0, 220, 255], hex: "#22d3ee" },
  { id: "blue", name: "Blue", rgb: [0, 70, 255], hex: "#3b82f6" },
  { id: "purple", name: "Purple", rgb: [170, 0, 255], hex: "#a855f7" },
  { id: "pink", name: "Pink", rgb: [255, 30, 140], hex: "#f472b6" },
  { id: "white", name: "White", rgb: [255, 255, 255], hex: "#e5e7eb" }
];

/* His own tags for grouping players (one per player), in his order. These three to start. */
export const DEFAULT_TAGS = [
  { id: "close", name: "Close friends", color: "green" },
  { id: "friends", name: "Friends", color: "blue" },
  { id: "pros", name: "Other pros", color: "amber" }
];
const DIM_BRIGHTNESS = 10;

export function defaultSettings(roster) {
  return {
    /* Saved players; "active" ones are the ones the board shows. "tag" is one of the tag ids. */
    favorites: (roster || []).map((p) => ({ id: p.id, name: p.name, active: true, tag: DEFAULT_TAGS[0].id })),
    tags: DEFAULT_TAGS.map((t) => ({ ...t })),
    brightness: 70,
    pageSeconds: 8,
    layout: "events",
    /* Disc golf tab: what shows around the rounds (see phases.js). Cooldowns in minutes keep the round layout with the finished scores. */
    cooldownRound: 15,
    betweenRounds: "results",
    cooldownEvent: 30,
    afterEvent: "results",
    /* Between events (nothing live or just finished): show another board screen, or nothing. */
    betweenEvents: { on: true, show: "idle" },
    state: "golf",
    power: true,  // the switch at the top of the phone page
    idleScreen: "basket",
    lifeColor: "red",
    clockStyle: "digits",
    spotifyCover: true,  // album cover on the Spotify screen (Spotify tab)
    /* Transit state: his MBTA rows, in his order (mbta.js cleanFollow), the row order on the board, whether each row shows its next two departures, and whether live times carry the live icon. */
    transit: { follow: [], order: "fixed", two: false, liveIcon: true, one: { on: false, key: null, view: "strip", list: [] } },
    /* Demo mode: the board shows made-up sample rounds instead of real scores (for the off-season and showing it off). */
    demo: false,
    quiet: { enabled: false, start: "23:00", end: "07:00", mode: "dim", dim: DIM_BRIGHTNESS },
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

  if (Array.isArray(input.tags)) {
    const seen = new Set();
    const tags = input.tags
      .map((t) => ({ id: cleanText(t && t.id, 20), name: cleanText(t && t.name, 24), color: cleanText(t && t.color, 12) }))
      .filter((t) => /^[a-z0-9-]{1,20}$/.test(t.id) && t.name && !seen.has(t.id) && seen.add(t.id))
      .slice(0, MAX_TAGS);
    if (tags.length) out.tags = tags;  // at least one tag always stays
  }
  if (Array.isArray(input.favorites)) {
    const seen = new Set();
    out.favorites = input.favorites
      .map((f) => ({ id: cleanText(f && f.id, 12), name: cleanText(f && f.name, 40), active: !(f && f.active === false), tag: cleanText(f && f.tag, 20) }))
      .filter((f) => /^[A-Za-z0-9]{1,12}$/.test(f.id) && !seen.has(f.id) && seen.add(f.id))
      .slice(0, MAX_FAVORITES);
  }
  /* Every player has exactly one tag that exists; anyone else goes to the first tag. */
  if (!Array.isArray(out.tags) || !out.tags.length) out.tags = DEFAULT_TAGS.map((t) => ({ ...t }));
  /* Every tag has its own color: a missing, unknown or taken color becomes the first free one. */
  const used = new Set();
  const colorIds = TAG_COLORS.map((c) => c.id);
  out.tags = out.tags.map((t) => {
    const fallback = (DEFAULT_TAGS.find((d) => d.id === t.id) || {}).color;
    let color = colorIds.includes(t.color) && !used.has(t.color) ? t.color
      : fallback && !used.has(fallback) && !out.tags.some((o) => o !== t && o.color === fallback) ? fallback
      : colorIds.find((c) => !used.has(c) && !out.tags.some((o) => o !== t && o.color === c));
    if (!color) color = colorIds.find((c) => !used.has(c));
    used.add(color);
    return { ...t, color };
  });
  const tagIds = new Set(out.tags.map((t) => t.id));
  out.favorites = out.favorites.map((f) => ({ ...f, tag: tagIds.has(f.tag) ? f.tag : out.tags[0].id }));
  if ("brightness" in input) out.brightness = clampInt(input.brightness, 10, 100, base.brightness);
  if ("pageSeconds" in input) out.pageSeconds = clampInt(input.pageSeconds, PAGE_SECONDS_RANGE[0], PAGE_SECONDS_RANGE[1], base.pageSeconds);
  if ("layout" in input && LAYOUTS.includes(input.layout)) out.layout = input.layout;
  if ("cooldownRound" in input && COOLDOWNS.includes(Number(input.cooldownRound))) out.cooldownRound = Number(input.cooldownRound);
  if ("cooldownEvent" in input && COOLDOWNS.includes(Number(input.cooldownEvent))) out.cooldownEvent = Number(input.cooldownEvent);
  if ("betweenRounds" in input && BETWEEN_CHOICES.includes(input.betweenRounds)) out.betweenRounds = input.betweenRounds;
  if ("afterEvent" in input && AFTER_CHOICES.includes(input.afterEvent)) out.afterEvent = input.afterEvent;
  const be = out.betweenEvents && typeof out.betweenEvents === "object" ? out.betweenEvents : {};
  const bi = input.betweenEvents && typeof input.betweenEvents === "object" ? input.betweenEvents : {};
  out.betweenEvents = { on: "on" in bi ? bi.on !== false : be.on !== false,
    show: BETWEEN_EVENT_CHOICES.includes(bi.show) ? bi.show : BETWEEN_EVENT_CHOICES.includes(be.show) ? be.show : "idle" };
  if ("demo" in input) out.demo = input.demo === true;
  if ("state" in input && BOARD_STATES.includes(input.state)) out.state = input.state;
  if ("power" in input) out.power = input.power !== false;
  /* The old Off board state is the power switch now. */
  if (input.state === "off" || out.state === "off") { out.power = false; out.state = BOARD_STATES.includes(base.state) ? base.state : "golf"; }
  if (out.power !== false) out.power = true;
  if ("idleScreen" in input && IDLE_SCREENS.includes(input.idleScreen)) out.idleScreen = input.idleScreen;
  if ("lifeColor" in input && LIFE_COLORS.some((c) => c.id === input.lifeColor)) out.lifeColor = input.lifeColor;
  if ("clockStyle" in input && CLOCK_STYLES.includes(input.clockStyle)) out.clockStyle = input.clockStyle;
  if (!CLOCK_STYLES.includes(out.clockStyle)) out.clockStyle = "digits";
  if ("spotifyCover" in input) out.spotifyCover = input.spotifyCover !== false;
  /* Transit: older settings kept stops without directions; they start empty. */
  const t = out.transit && typeof out.transit === "object" ? out.transit : {};
  const ti = input.transit && typeof input.transit === "object" ? input.transit : {};
  out.transit = { follow: cleanFollow("follow" in ti ? ti.follow : t.follow), order: cleanOrder("order" in ti ? ti.order : t.order),
    two: "two" in ti ? ti.two === true : t.two === true,
    liveIcon: "liveIcon" in ti ? ti.liveIcon !== false : t.liveIcon !== false };
  out.transit.one = cleanOne({ ...(t.one || {}), ...(ti.one && typeof ti.one === "object" ? ti.one : {}) });
  if (input.quiet && typeof input.quiet === "object") {
    const q = input.quiet;
    if ("enabled" in q) out.quiet.enabled = Boolean(q.enabled);
    if ("start" in q) out.quiet.start = cleanTime(q.start, base.quiet.start);
    if ("end" in q) out.quiet.end = cleanTime(q.end, base.quiet.end);
    if ("mode" in q && (q.mode === "dim" || q.mode === "off")) out.quiet.mode = q.mode;
    if ("dim" in q) out.quiet.dim = clampInt(q.dim, DIM_RANGE[0], DIM_RANGE[1], base.quiet.dim || DIM_BRIGHTNESS);
  }
  if (!out.quiet || typeof out.quiet !== "object") out.quiet = { enabled: false, start: "23:00", end: "07:00", mode: "dim" };
  out.quiet.dim = clampInt(out.quiet.dim, DIM_RANGE[0], DIM_RANGE[1], DIM_BRIGHTNESS);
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

export function utcOffset(timeZone, now) {
  try {
    const p = {};
    new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
      .formatToParts(now).forEach((x) => { p[x.type] = Number(x.value); });
    const local = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    return Math.round((local - Math.floor(now.getTime() / 60000) * 60000) / 60000);
  } catch (e) {
    return 0;
  }
}

/*
 * Sunrise and sunset in minutes after local midnight (NOAA's general solar position formulas,
 * accurate to a minute or two), or null in polar day or night. offset: minutes from UTC.
 */
export function sunTimes(year, month, day, lat, lon, offset) {
  const rad = Math.PI / 180;
  const doy = Math.round((Date.UTC(year, month - 1, day) - Date.UTC(year, 0, 0)) / 86400000);
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const g = (2 * Math.PI / (leap ? 366 : 365)) * (doy - 1);
  const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g)
    - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const c = Math.cos(90.833 * rad) / (Math.cos(lat * rad) * Math.cos(decl)) - Math.tan(lat * rad) * Math.tan(decl);
  if (c < -1 || c > 1) return null;
  const ha = Math.acos(c) / rad;
  const at = (m) => Math.round(((m + offset) % 1440 + 1440) % 1440);
  return { rise: at(720 - 4 * (lon + ha) - eq), set: at(720 - 4 * (lon - ha) - eq) };
}

/* The clock state's part of the reply: the style, his date and weekday, today's sunrise and sunset. */
export function clockFor(settings, now, offset) {
  const local = new Date(now.getTime() + offset * 60000);
  const y = local.getUTCFullYear(), m = local.getUTCMonth() + 1, d = local.getUTCDate();
  const sun = sunTimes(y, m, d, CLOCK_PLACE.lat, CLOCK_PLACE.lon, offset);
  return { style: CLOCK_STYLES.includes(settings.clockStyle) ? settings.clockStyle : "digits",
    date: y + "-" + String(m).padStart(2, "0") + "-" + String(d).padStart(2, "0"), wd: local.getUTCDay(),
    rise: sun ? sun.rise : null, set: sun ? sun.set : null };
}

/*
 * What the board should do right now. The board just follows this. shows: the board state on
 * screen now (in Disc golf it can be another between rounds or events, or "dark"; index.js).
 */
export function displayFor(settings, now, shows) {
  const quiet = isQuietNow(settings, now);
  const state = shows || settings.state || "golf";
  let brightness = settings.brightness;
  if (quiet && settings.quiet.mode === "dim") brightness = Math.min(brightness, settings.quiet.dim || DIM_BRIGHTNESS);
  const offset = utcOffset(settings.timeZone, now);
  return {
    on: settings.power !== false && state !== "dark" && !(quiet && settings.quiet.mode === "off"),
    state: state === "dark" ? settings.state || "golf" : state,
    chosen: settings.state || "golf",
    power: settings.power !== false,
    brightness: brightness / 100,
    pageSeconds: settings.pageSeconds,
    layout: settings.layout,
    idle: settings.idleScreen || "basket",
    lifeColor: (LIFE_COLORS.find((c) => c.id === settings.lifeColor) || LIFE_COLORS[0]).rgb,
    /* Minutes from UTC in his time zone right now, for the clock on the Game of Life screen. */
    utcOffset: offset,
    ...(state === "clock" ? { clock: clockFor(settings, now, offset) } : {}),
    quiet
  };
}
