/*
 * Board colors (owner, 2026-12-17): a color panel for picking the board's palette by eye on the
 * real LEDs, which show dim colors much brighter than a screen does.
 *
 * Each family: id, group ("core" or "mbta"), name, what it is used for, and 4 shades (up to
 * MAX_SHADES: Spotify green, the Red Line and the Green Line have 8, owner 2026-12-17). Shade 1 is the color the
 * board uses now (for the MBTA lines: the route color as the board's badges show it, scaled to full
 * strength); the others are alternatives (deeper, softer, warmer or cooler).
 *
 * Built in 2026-12-17 (his first round of picks): each picked shade became shade 1 and the color
 * before it shade 2, the rest after; js/screens.js, board/lib/screens.py, js/wxicons.js and
 * mbta.js BOARD_LINE_COLORS draw with them. His picks were cleared after that.
 *
 * While the color test is on (settings.colorTest, from the phone's Colors page), the board shows one
 * family's 4 shades side by side: the reply's display.state is "colortest" and display.colorTest
 * carries the family and its shades, so the board needs no list of its own. The test turns itself
 * off COLOR_TEST_MINUTES after it was turned on or last changed. His picks are kept in
 * settings.palette (family id -> shade 1 to 4); they change the board once built into a release.
 */

export const COLOR_TEST_MINUTES = 30;
export const COLOR_TEST_CHECKIN_SECONDS = 5;
export const MAX_SHADES = 8;  // the board fits 8 in 16-pixel columns

export const PALETTE_FAMILIES = [
  { id: "white", group: "core", name: "White", uses: "Names, scores, titles",
    shades: [[235, 235, 235], [255, 255, 255], [200, 200, 200], [255, 238, 215]] },
  { id: "warm", group: "core", name: "Warm white", uses: "Big clock digits, the train's lamp",
    shades: [[255, 190, 120], [255, 214, 160], [255, 230, 200], [255, 170, 80]] },
  { id: "gray", group: "core", name: "Gray", uses: "Labels, dim text, times",
    shades: [[120, 120, 120], [90, 90, 90], [64, 64, 64], [150, 150, 150]] },
  { id: "line", group: "core", name: "Dark gray", uses: "Lines, par holes, holes not played",
    shades: [[60, 60, 60], [40, 40, 40], [25, 25, 25], [85, 85, 85]] },
  { id: "green", group: "core", name: "Green", uses: "Under par, birdies, good news",
    shades: [[40, 200, 0], [70, 230, 90], [0, 230, 40], [0, 170, 70]] },
  /* 8 shades (owner, 2026-12-17: more greens), among them Spotify's brand green (#1DB954), pure
     green (his pick), the main Green, a deeper green. */
  { id: "spotify", group: "core", name: "Spotify green", uses: "Now playing",
    shades: [[0, 255, 0], [30, 215, 96], [0, 200, 60], [30, 160, 50], [60, 255, 120], [29, 185, 84], [40, 200, 0], [0, 140, 20]] },
  { id: "red", group: "core", name: "Red", uses: "Over par, bogeys, failed updates",
    shades: [[255, 0, 0], [255, 60, 60], [255, 30, 10], [210, 20, 50]] },
  { id: "darkred", group: "core", name: "Dark red", uses: "Double bogey or worse",
    shades: [[180, 20, 0], [150, 30, 30], [110, 0, 0], [80, 8, 8]] },
  { id: "amber", group: "core", name: "Amber", uses: "Leaders, headers, soon",
    shades: [[255, 140, 0], [255, 176, 0], [255, 200, 40], [255, 110, 10]] },
  { id: "blue", group: "core", name: "Blue", uses: "Eagles, rain, wind",
    shades: [[0, 110, 255], [80, 170, 255], [40, 70, 255], [110, 210, 255]] },
  { id: "yellow", group: "core", name: "Yellow", uses: "Sun, lightning",
    shades: [[230, 160, 0], [255, 190, 30], [255, 220, 0], [255, 250, 60]] },
  { id: "pink", group: "core", name: "Pink", uses: "The flying disc",
    shades: [[255, 40, 90], [255, 70, 170], [255, 0, 140], [200, 60, 255]] },
  /* 8 shades (owner, 2026-12-17: more Red Line options), among them pure red (his pick, as for the
     main Red), a slightly dimmer pure red, a red-orange, a crimson. */
  { id: "mbta-red", group: "mbta", name: "Red Line", uses: "Red Line and Mattapan badges",
    shades: [[255, 0, 0], [218, 41, 28], [255, 20, 10], [255, 50, 40], [180, 20, 10], [200, 0, 0], [255, 30, 0], [255, 0, 40]] },
  { id: "mbta-orange", group: "mbta", name: "Orange Line", uses: "Orange Line badges",
    shades: [[255, 100, 0], [237, 139, 0], [255, 120, 0], [255, 150, 40]] },
  /* 8 shades (owner, 2026-12-17: more Green Line options), among them pure green (his pick), the
     main Green, a deeper green nearer the MBTA's own, a lime. */
  { id: "mbta-green", group: "mbta", name: "Green Line", uses: "Green Line badges",
    shades: [[0, 255, 0], [0, 200, 92], [0, 220, 40], [0, 255, 90], [30, 180, 30], [40, 200, 0], [0, 150, 30], [80, 255, 0]] },
  { id: "mbta-blue", group: "mbta", name: "Blue Line", uses: "Blue Line badges",
    shades: [[0, 73, 200], [0, 90, 255], [30, 60, 255], [0, 130, 255]] },
  { id: "mbta-cr", group: "mbta", name: "Commuter Rail", uses: "Commuter Rail badges",
    shades: [[180, 0, 200], [200, 60, 168], [230, 60, 230], [150, 40, 255]] },
  { id: "mbta-silver", group: "mbta", name: "Silver Line", uses: "Silver Line badges",
    shades: [[174, 190, 200], [150, 150, 150], [200, 210, 220], [110, 120, 130]] },
  { id: "mbta-bus", group: "mbta", name: "Bus", uses: "Bus route numbers",
    shades: [[255, 220, 0], [255, 199, 44], [255, 180, 0], [255, 230, 80]] }
];

const IDS = PALETTE_FAMILIES.map((f) => f.id);

/* His picks: { family id: 1 to its number of shades }; anything else is dropped. */
export function cleanPalette(p) {
  const out = {};
  if (!p || typeof p !== "object") return out;
  for (const f of PALETTE_FAMILIES) {
    const n = Number(p[f.id]);
    if (Number.isInteger(n) && n >= 1 && n <= f.shades.length) out[f.id] = n;
  }
  return out;
}

/*
 * The color test switch: { on, family, until (ms) }. Turning it on, or showing another family,
 * starts the COLOR_TEST_MINUTES again; turning it off clears it.
 */
export function cleanColorTest(input, current, now) {
  const cur = current && typeof current === "object" ? current : {};
  const out = { on: cur.on === true, family: IDS.includes(cur.family) ? cur.family : IDS[0], until: Number.isFinite(cur.until) ? cur.until : null };
  if (!input || typeof input !== "object") return out;
  const family = IDS.includes(input.family) ? input.family : out.family;
  const on = "on" in input ? input.on === true : out.on;
  if (!on) return { on: false, family, until: null };
  const fresh = !out.on || !(out.until > now) || family !== out.family || input.on === true;
  return { on: true, family, until: fresh ? now + COLOR_TEST_MINUTES * 60000 : out.until };
}

/* What the board shows while the test is on (null when it is off or ran out). */
export function colorTestFor(settings, now) {
  const t = settings && settings.colorTest;
  if (!t || t.on !== true || !(t.until > now)) return null;
  const i = Math.max(0, IDS.indexOf(t.family));
  const f = PALETTE_FAMILIES[i];
  const picked = (settings.palette || {})[f.id] || 0;
  return { id: f.id, name: f.name, shades: f.shades.map((c) => c.slice()), picked, n: i + 1, count: PALETTE_FAMILIES.length };
}
