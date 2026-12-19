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
 * "big": Big scores, the same pages in bigger text with 4 rows (owner, 2026-12-18: on trial; it may
 *        replace "events" later). Boards before version 24 show Scores instead.
 * "highlights": split panels, one featured player at a time with the rest listed.
 * "list": one mixed list of all active players.
 */
export const LAYOUTS = ["events", "big", "highlights", "list"];
const MAX_FAVORITES = 30;
import { cleanPalette, cleanColorTest } from "./palette.js";
import { COOLDOWNS, BETWEEN_CHOICES, AFTER_CHOICES, BETWEEN_EVENT_CHOICES, AFTER_KEEP_HOURS } from "./phases.js";
import { cleanFollow, cleanOrder, cleanOne } from "./mbta.js";
import { LAYOUTS as WEATHER_LAYOUTS, MODES as WEATHER_MODES, cleanPlace } from "./weather.js";
import { forFont } from "./spotify.js";
import { COVER_LOOKS, COVER_LOOK_DEFAULT } from "./spotify-art.js";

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
export const BOARD_STATES = ["golf", "idle", "spotify", "transit", "clock", "weather"];
/* The board is on or off with its own switch (settings.power); an old saved state "off" becomes power off. */
/* Clock state: the styles the board draws (screens.js drawClock). */
export const PANEL_DEPTHS = [4, 5, 6];  // bits a color on the panels: 16, 32 or 64 shades
export const CLOCK_STYLES = ["digits", "analog", "words", "binary", "sun", "edge", "corner", "world"];
/* World clock (owner, 2026-12-17): up to 4 cities he picks; the board's layout follows how many. */
export const WORLD_MAX = 4;
export const WORLD_LABEL_MAX = 14;
/* Where sunrise and sunset are worked out for the sun clock: Boston (the MBTA area). */
export const CLOCK_PLACE = { lat: 42.3601, lon: -71.0589 };

/* Idle animations (Idle tab): Conway's Game of Life (js/life.js) and eight more with a clock in each (js/idles.js). */
/* Idle animations he can pick. The basket screen ("basket": no live rounds, next event) is not one of them any
   more (owner, 2026-12-16): it is the "nextup" choice between events, sent to the board as display.idle "basket". */
export const IDLE_SCREENS = ["life", "night", "rain", "warp", "fish", "fire", "snake", "maze", "ants"];
/* Shuffle the idle animations (owner, 2026-12-16): change every so many minutes between the ones he picks. */
export const SHUFFLE_MINUTES = [1, 240];

function mix(x) {
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}
/* The picks in a shuffled order for one round through them all. */
function shuffleRound(pick, round) {
  const out = pick.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = mix((round * 31 + i) >>> 0) % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
/*
 * The idle animation on screen now. Shuffle goes through all his picks in a random order, then
 * another random order, never the same one twice in a row; the same everywhere for the same time.
 */
export function idleNow(settings, now) {
  const sh = settings.idleShuffle || {};
  const pick = (sh.pick || []).filter((id) => IDLE_SCREENS.includes(id));
  if (!sh.on || !pick.length) return IDLE_SCREENS.includes(settings.idleScreen) ? settings.idleScreen : IDLE_SCREENS[0];
  if (pick.length === 1) return pick[0];
  const e = Math.floor(now / ((sh.minutes || 10) * 60000));
  if (pick.length === 2) return pick[e % 2];
  const n = pick.length, round = Math.floor(e / n), pos = e % n;
  const order = shuffleRound(pick, round);
  if (round > 0 && order[0] === shuffleRound(pick, round - 1)[n - 1]) [order[0], order[1]] = [order[1], order[0]];
  return order[pos];
}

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
    afterKeep: { on: true, hours: 24 },
    /* Between events (nothing live or just finished): show another board screen, or nothing. */
    betweenEvents: { on: true, show: "nextup" },
    state: "golf",
    power: true,  // the switch at the top of the phone page
    idleScreen: "life",
    idleShuffle: { on: false, minutes: 10, pick: IDLE_SCREENS.slice() },
    lifeColor: "red",
    clockStyle: "digits",
    /* World clock: [{ name, region, label (what the board shows), tz (IANA), lat, lon }], at most WORLD_MAX. */
    worldClock: { cities: [] },
    spotifyCover: true,  // album cover on the Spotify screen (Spotify tab)
    coverColors: COVER_LOOK_DEFAULT,  // the cover's color correction for the LEDs (spotify-art.js COVER_GAMMA; owner, 2026-12-17)
    /* Panel test (owner, 2026-12-18: the album cover shimmers): shades per color as the panels' bit depth
       (PANEL_DEPTHS; 5 = 32 shades, as before) and Wi-Fi power saving (on, as before). The board applies both live. */
    panel: { depth: 5, save: true },
    /* Transit state: his MBTA rows, in his order (mbta.js cleanFollow), the row order on the board, whether each row shows its next two departures, and whether live times carry the live icon. */
    transit: { follow: [], order: "fixed", two: false, liveIcon: true, one: { on: false, key: null, view: "strip", list: [] } },
    /* Weather (feature 6): his place, the disc golf course, the layouts he switched on, the place name on the board. */
    weather: { home: null, golf: null, layouts: WEATHER_LAYOUTS.slice(), showPlace: true, mode: "shuffle", single: "now", wetExtra: { on: false, layout: "precip" } },
    /* Demo mode: the board shows made-up sample rounds instead of real scores (for the off-season and showing it off). */
    demo: false,
    quiet: { enabled: false, start: "23:00", end: "07:00", mode: "dim", dim: DIM_BRIGHTNESS },
    timeZone: "America/New_York",
    /* Colors page (palette.js): his pick per color family (1 to 4), and the board's color test. */
    palette: {},
    colorTest: { on: false, family: "white", until: null }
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
export function cleanSettings(input, current, now = Date.now()) {
  const base = current;
  const out = JSON.parse(JSON.stringify(base));
  out.palette = cleanPalette(base.palette);
  out.colorTest = cleanColorTest(null, base.colorTest, now);
  if (!input || typeof input !== "object") return out;
  if (input.palette && typeof input.palette === "object") out.palette = cleanPalette({ ...out.palette, ...input.palette });
  if ("colorTest" in input) out.colorTest = cleanColorTest(input.colorTest, out.colorTest, now);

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
  const ak = out.afterKeep && typeof out.afterKeep === "object" ? out.afterKeep : { on: true, hours: 24 };
  const ai = input.afterKeep && typeof input.afterKeep === "object" ? input.afterKeep : {};
  out.afterKeep = { on: "on" in ai ? ai.on !== false : ak.on !== false,
    hours: clampInt("hours" in ai ? ai.hours : ak.hours, AFTER_KEEP_HOURS[0], AFTER_KEEP_HOURS[1], 24) };
  const be = out.betweenEvents && typeof out.betweenEvents === "object" ? out.betweenEvents : {};
  const bi = input.betweenEvents && typeof input.betweenEvents === "object" ? input.betweenEvents : {};
  out.betweenEvents = { on: "on" in bi ? bi.on !== false : be.on !== false,
    show: BETWEEN_EVENT_CHOICES.includes(bi.show) ? bi.show : BETWEEN_EVENT_CHOICES.includes(be.show) ? be.show : "nextup" };
  /* Settings from before the basket screen left the idle animations: whoever showed it between events keeps it there. */
  if (input.idleScreen === "basket" && out.betweenEvents.show === "idle") out.betweenEvents.show = "nextup";
  if (!IDLE_SCREENS.includes(out.idleScreen)) out.idleScreen = IDLE_SCREENS[0];
  if ("demo" in input) out.demo = input.demo === true;
  if ("state" in input && BOARD_STATES.includes(input.state)) out.state = input.state;
  if ("power" in input) out.power = input.power !== false;
  /* The old Off board state is the power switch now. */
  if (input.state === "off" || out.state === "off") { out.power = false; out.state = BOARD_STATES.includes(base.state) ? base.state : "golf"; }
  if (out.power !== false) out.power = true;
  if ("idleScreen" in input && IDLE_SCREENS.includes(input.idleScreen)) out.idleScreen = input.idleScreen;
  const sh = out.idleShuffle && typeof out.idleShuffle === "object" ? out.idleShuffle : {};
  const si = input.idleShuffle && typeof input.idleShuffle === "object" ? input.idleShuffle : {};
  const pickIn = Array.isArray(si.pick) ? si.pick : Array.isArray(sh.pick) ? sh.pick : IDLE_SCREENS;
  out.idleShuffle = {
    on: "on" in si ? si.on === true : sh.on === true,
    minutes: clampInt("minutes" in si ? si.minutes : sh.minutes, SHUFFLE_MINUTES[0], SHUFFLE_MINUTES[1], 10),
    pick: IDLE_SCREENS.filter((id) => pickIn.includes(id))   // in the page's order, each once
  };
  if ("lifeColor" in input && LIFE_COLORS.some((c) => c.id === input.lifeColor)) out.lifeColor = input.lifeColor;
  if ("clockStyle" in input && CLOCK_STYLES.includes(input.clockStyle)) out.clockStyle = input.clockStyle;
  if (!CLOCK_STYLES.includes(out.clockStyle)) out.clockStyle = "digits";
  const worldIn = input.worldClock && typeof input.worldClock === "object" && Array.isArray(input.worldClock.cities) ? input.worldClock.cities
    : out.worldClock && Array.isArray(out.worldClock.cities) ? out.worldClock.cities : [];
  out.worldClock = { cities: cleanWorldCities(worldIn) };
  if ("spotifyCover" in input) out.spotifyCover = input.spotifyCover !== false;
  if ("coverColors" in input && COVER_LOOKS.includes(input.coverColors)) out.coverColors = input.coverColors;
  const pb = out.panel && typeof out.panel === "object" ? out.panel : {};
  const pi = input.panel && typeof input.panel === "object" ? input.panel : {};
  out.panel = {
    depth: PANEL_DEPTHS.includes(pi.depth) ? pi.depth : PANEL_DEPTHS.includes(pb.depth) ? pb.depth : 5,
    save: typeof pi.save === "boolean" ? pi.save : pb.save !== false
  };
  if (!COVER_LOOKS.includes(out.coverColors)) out.coverColors = COVER_LOOK_DEFAULT;
  const wb = out.weather && typeof out.weather === "object" ? out.weather : {};
  const wi = input.weather && typeof input.weather === "object" ? input.weather : {};
  out.weather = {
    home: "home" in wi ? cleanPlace(wi.home) : cleanPlace(wb.home),
    golf: "golf" in wi ? cleanPlace(wi.golf) : cleanPlace(wb.golf),
    layouts: WEATHER_LAYOUTS.filter((l) => (Array.isArray(wi.layouts) ? wi.layouts : Array.isArray(wb.layouts) ? wb.layouts : WEATHER_LAYOUTS).includes(l)),
    showPlace: "showPlace" in wi ? wi.showPlace !== false : wb.showPlace !== false,
    /* Shuffle through his layouts, or one layout (plus one more while it rains or snows this hour). */
    mode: WEATHER_MODES.includes(wi.mode) ? wi.mode : WEATHER_MODES.includes(wb.mode) ? wb.mode : "shuffle",
    single: WEATHER_LAYOUTS.includes(wi.single) ? wi.single : WEATHER_LAYOUTS.includes(wb.single) ? wb.single : "now"
  };
  const xb = wb.wetExtra && typeof wb.wetExtra === "object" ? wb.wetExtra : {};
  const xi = wi.wetExtra && typeof wi.wetExtra === "object" ? wi.wetExtra : {};
  out.weather.wetExtra = { on: "on" in xi ? xi.on === true : xb.on === true,
    layout: WEATHER_LAYOUTS.includes(xi.layout) ? xi.layout : WEATHER_LAYOUTS.includes(xb.layout) ? xb.layout : "precip" };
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

/* A time zone the runtime knows (an IANA name like "Europe/London"). */
export function validZone(tz) {
  if (typeof tz !== "string" || !tz || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch (e) {
    return false;
  }
}

/* The world clock's cities: at most WORLD_MAX with a known time zone and a place; the label (what the
   board shows) is his, up to WORLD_LABEL_MAX characters, or the city's name. */
export function cleanWorldCities(list) {
  const out = [];
  for (const c of Array.isArray(list) ? list : []) {
    if (out.length >= WORLD_MAX) break;
    if (!c || typeof c !== "object" || !validZone(c.tz)) continue;
    const place = cleanPlace({ name: c.name, region: c.region, lat: c.lat, lon: c.lon });
    if (!place) continue;
    const label = cleanText(c.label, WORLD_LABEL_MAX) || place.name.slice(0, WORLD_LABEL_MAX);
    out.push({ name: place.name, region: place.region, label, tz: c.tz, lat: place.lat, lon: place.lon });
  }
  return out;
}

function ymd(date) {
  return date.getUTCFullYear() + "-" + String(date.getUTCMonth() + 1).padStart(2, "0") + "-" + String(date.getUTCDate()).padStart(2, "0");
}
const MONTHS3 = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/* One world clock city for the board: its label (board font), minutes from UTC now (daylight saving
   included), and its sunrise and sunset in minutes after its own midnight (polar day: 0 and 1440,
   polar night: 0 and 0). The board works out the time, the day and day or night from these. */
export function worldCity(c, now) {
  const offset = utcOffset(c.tz, now);
  const local = new Date(now.getTime() + offset * 60000);
  const m = local.getUTCMonth() + 1;
  const sun = sunTimes(local.getUTCFullYear(), m, local.getUTCDate(), c.lat, c.lon, offset);
  const polarDay = (c.lat > 0) === (m >= 4 && m <= 9);
  return { label: forFont(String(c.label || c.name)).toUpperCase().slice(0, WORLD_LABEL_MAX) || "?", offset,
    rise: sun ? sun.rise : 0, set: sun ? sun.set : (polarDay ? 1440 : 0) };
}

/* The clock state's part of the reply: the style, his date and weekday, today's sunrise and sunset;
   for the world clock also its cities and the dates two days either side of his (days[2] is today),
   since a city can be a day ahead or behind. No cities: the digits clock. */
export function clockFor(settings, now, offset) {
  const local = new Date(now.getTime() + offset * 60000);
  const y = local.getUTCFullYear(), m = local.getUTCMonth() + 1, d = local.getUTCDate();
  const sun = sunTimes(y, m, d, CLOCK_PLACE.lat, CLOCK_PLACE.lon, offset);
  let style = CLOCK_STYLES.includes(settings.clockStyle) ? settings.clockStyle : "digits";
  const cities = (settings.worldClock && Array.isArray(settings.worldClock.cities)) ? settings.worldClock.cities : [];
  if (style === "world" && !cities.length) style = "digits";
  const out = { style, date: ymd(local), wd: local.getUTCDay(), rise: sun ? sun.rise : null, set: sun ? sun.set : null };
  if (style === "world") {
    out.world = cities.slice(0, WORLD_MAX).map((c) => worldCity(c, now));
    out.days = [-2, -1, 0, 1, 2].map((k) => { const t = new Date(Date.UTC(y, m - 1, d + k)); return MONTHS3[t.getUTCMonth()] + " " + t.getUTCDate(); });
  }
  return out;
}

/*
 * What the board should do right now. The board just follows this. shows: the board state on
 * screen now (in Disc golf it can be another between rounds or events, or "dark"; index.js).
 */
export function displayFor(settings, now, shows) {
  const quiet = isQuietNow(settings, now);
  /* The next-up screen is the board's idle state drawn with its basket screen. */
  const nextUp = shows === "nextup";
  const state = nextUp ? "idle" : shows || settings.state || "golf";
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
    idle: nextUp ? "basket" : idleNow(settings, now.getTime()),
    lifeColor: (LIFE_COLORS.find((c) => c.id === settings.lifeColor) || LIFE_COLORS[0]).rgb,
    /* Minutes from UTC in his time zone right now, for the clock on the Game of Life screen. */
    utcOffset: offset,
    ...(state === "clock" ? { clock: clockFor(settings, now, offset) } : {}),
    /* Panel test: the board's bit depth and Wi-Fi power saving (board version 23 applies them). */
    panel: { depth: settings.panel && PANEL_DEPTHS.includes(settings.panel.depth) ? settings.panel.depth : 5, save: !(settings.panel && settings.panel.save === false) },
    quiet
  };
}
