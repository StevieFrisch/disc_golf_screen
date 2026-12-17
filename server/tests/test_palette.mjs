/*
 * The Colors page (server/src/palette.js): the color families, his picks (settings.palette) and the
 * board's color test (settings.colorTest, display.colorTest).
 * Run from the repo root:  node server/tests/test_palette.mjs
 */
import { cleanSettings, defaultSettings } from "../src/settings.js";
import { PALETTE_FAMILIES, COLOR_TEST_MINUTES, MAX_SHADES, colorTestFor, cleanPalette } from "../src/palette.js";
import { boardColor } from "../src/mbta.js";
import fs from "fs";

let failures = 0, count = 0;
function check(name, fn) {
  count++;
  try {
    fn();
    console.log("PASS  " + name);
  } catch (err) {
    failures++;
    console.log("FAIL  " + name + "\n      " + (err && err.message));
  }
}
function eq(a, b, what) {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((what || "value") + ": wanted " + JSON.stringify(b) + ", got " + JSON.stringify(a));
}

const T0 = Date.parse("2026-12-17T17:00:00Z");
const MIN = 60000;

check("19 families (12 core, 7 MBTA lines), unique ids, 4 shades each (8 for Spotify green, the Red Line and the Green Line) of whole numbers 0 to 255", () => {
  eq(PALETTE_FAMILIES.length, 19);
  eq(PALETTE_FAMILIES.filter((f) => f.group === "core").length, 12, "core");
  eq(PALETTE_FAMILIES.filter((f) => f.group === "mbta").length, 7, "mbta");
  eq(new Set(PALETTE_FAMILIES.map((f) => f.id)).size, 19, "unique ids");
  for (const f of PALETTE_FAMILIES) {
    eq(f.shades.length, ["spotify", "mbta-red", "mbta-green"].includes(f.id) ? 8 : 4, f.id + " shades");
    eq(f.shades.length <= MAX_SHADES, true, f.id + " fits the board");
    for (const c of f.shades) eq(c.length === 3 && c.every((v) => Number.isInteger(v) && v >= 0 && v <= 255), true, f.id + " " + JSON.stringify(c));
    eq(Boolean(f.name && f.uses), true, f.id + " name and uses");
  }
});

check("shade 1 is the board's color today: the colors in js/screens.js, the MBTA lines as the board's badges show them", () => {
  const js = fs.readFileSync(new URL("../../js/screens.js", import.meta.url), "utf8");
  const has = (name, c) => { if (!js.includes(name + ": [" + c.join(", ") + "]")) throw new Error("js/screens.js has no " + name + ": " + JSON.stringify(c)); };
  const by = Object.fromEntries(PALETTE_FAMILIES.map((f) => [f.id, f.shades[0]]));
  has("text", by.white); has("dim", by.gray); has("under", by.green); has("over", by.red); has("amber", by.amber);
  has("disc", by.pink); has("double", by.darkred); has("eagle", by.blue); has("green", by.spotify); has("warm", by.warm); has("bolt", by.yellow);
  /* The board's badgeColor: full strength when a channel reaches 200, else scaled so the strongest is 200. */
  const badge = (c) => { const m = Math.max(...c); return m >= 200 ? c : c.map((v) => Math.floor(v * 200 / m)); };
  const official = { "mbta-red": [218, 41, 28], "mbta-orange": [237, 139, 0], "mbta-green": [0, 132, 61], "mbta-blue": [0, 61, 165],
    "mbta-cr": [128, 39, 108], "mbta-silver": [124, 135, 142], "mbta-bus": [255, 199, 44] };
  for (const [id, c] of Object.entries(official)) eq(by[id], badge(boardColor(c)), id);
});

check("the board gets his line colors; the Blue and Silver Lines and anything else pass through", () => {
  eq(boardColor([218, 41, 28]), [255, 0, 0], "Red Line");
  eq(boardColor([0, 132, 61]), [0, 255, 0], "Green Line");
  eq(boardColor([255, 199, 44]), [255, 220, 0], "Bus");
  eq(boardColor([0, 61, 165]), [0, 61, 165], "Blue Line kept");
  eq(boardColor([1, 2, 3]), [1, 2, 3], "unknown");
  eq(boardColor(null), null);
});

check("picks: 1 to 4 per known family, merged with the saved ones; 0 or nonsense removes or is dropped", () => {
  const d = defaultSettings();
  eq(d.palette, {});
  let s = cleanSettings({ palette: { green: 3, red: 1 } }, d, T0);
  eq(s.palette, { green: 3, red: 1 });
  s = cleanSettings({ palette: { green: 2 } }, s, T0);
  eq(s.palette, { green: 2, red: 1 }, "merged");
  s = cleanSettings({ palette: { red: 0, blue: 5, purple: 2, amber: "4" } }, s, T0);
  eq(s.palette, { green: 2, amber: 4 }, "0 removes, 5 and unknown ids dropped, \"4\" read as 4");
  eq(cleanPalette(null), {});
  eq(cleanSettings({ palette: { spotify: 7, green: 7 } }, d, T0).palette, { spotify: 7 }, "7 only where there are 7 or more shades");
});

check("the color test turns on for 30 minutes, another family starts the 30 minutes again, off clears it", () => {
  const d = defaultSettings();
  eq(d.colorTest, { on: false, family: "white", until: null });
  let s = cleanSettings({ colorTest: { on: true, family: "green" } }, d, T0);
  eq(s.colorTest, { on: true, family: "green", until: T0 + COLOR_TEST_MINUTES * MIN });
  s = cleanSettings({ colorTest: { family: "blue" } }, s, T0 + 10 * MIN);
  eq(s.colorTest, { on: true, family: "blue", until: T0 + 40 * MIN }, "another family");
  s = cleanSettings({ brightness: 50 }, s, T0 + 20 * MIN);
  eq(s.colorTest.until, T0 + 40 * MIN, "other settings leave it alone");
  s = cleanSettings({ colorTest: { family: "nonsense" } }, s, T0 + 21 * MIN);
  eq(s.colorTest.family, "blue", "unknown family ignored");
  s = cleanSettings({ colorTest: { on: false } }, s, T0 + 22 * MIN);
  eq(s.colorTest, { on: false, family: "blue", until: null });
});

check("the board gets the family, its shades, his pick and its number while on; nothing once it runs out", () => {
  let s = cleanSettings({ palette: { green: 3 }, colorTest: { on: true, family: "green" } }, defaultSettings(), T0);
  const t = colorTestFor(s, T0 + MIN);
  const i = PALETTE_FAMILIES.findIndex((f) => f.id === "green");
  eq(t, { id: "green", name: "Green", shades: PALETTE_FAMILIES[i].shades, picked: 3, n: i + 1, count: 19 });
  eq(colorTestFor(s, T0 + 30 * MIN), null, "ran out");
  eq(colorTestFor(cleanSettings({ colorTest: { on: false } }, s, T0), T0 + MIN), null, "off");
  s = cleanSettings({ colorTest: { family: "pink" } }, s, T0 + 5 * MIN);
  eq(colorTestFor(s, T0 + 6 * MIN).picked, 0, "no pick yet");
  s = cleanSettings({ colorTest: { family: "spotify" } }, s, T0 + 7 * MIN);
  eq(colorTestFor(s, T0 + 8 * MIN).shades.length, 8, "all of Spotify's 8 shades go to the board");
});

console.log(failures ? failures + " of " + count + " palette rules FAILED" : count + " palette rules: all passed");
process.exit(failures ? 1 : 0);
