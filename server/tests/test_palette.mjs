/*
 * The Colors page (server/src/palette.js): the color families, his picks (settings.palette) and the
 * board's color test (settings.colorTest, display.colorTest).
 * Run from the repo root:  node server/tests/test_palette.mjs
 */
import { cleanSettings, defaultSettings } from "../src/settings.js";
import { PALETTE_FAMILIES, COLOR_TEST_MINUTES, colorTestFor, cleanPalette } from "../src/palette.js";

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

check("19 families (12 core, 7 MBTA lines), unique ids, 4 shades each of whole numbers 0 to 255", () => {
  eq(PALETTE_FAMILIES.length, 19);
  eq(PALETTE_FAMILIES.filter((f) => f.group === "core").length, 12, "core");
  eq(PALETTE_FAMILIES.filter((f) => f.group === "mbta").length, 7, "mbta");
  eq(new Set(PALETTE_FAMILIES.map((f) => f.id)).size, 19, "unique ids");
  for (const f of PALETTE_FAMILIES) {
    eq(f.shades.length, 4, f.id + " shades");
    for (const c of f.shades) eq(c.length === 3 && c.every((v) => Number.isInteger(v) && v >= 0 && v <= 255), true, f.id + " " + JSON.stringify(c));
    eq(Boolean(f.name && f.uses), true, f.id + " name and uses");
  }
});

check("shade 1 is the board's color today (core colors from js/screens.js, MBTA lines as the badges show them)", () => {
  const by = Object.fromEntries(PALETTE_FAMILIES.map((f) => [f.id, f.shades[0]]));
  eq([by.white, by.gray, by.green, by.red, by.amber, by.spotify, by.darkred, by.blue, by.pink],
    [[235, 235, 235], [120, 120, 120], [70, 230, 90], [255, 60, 60], [255, 176, 0], [30, 215, 96], [150, 30, 30], [80, 170, 255], [255, 70, 170]]);
  /* The board's badgeColor: full strength when a channel reaches 200, else scaled so the strongest is 200. */
  const badge = (c) => { const m = Math.max(...c); return m >= 200 ? c : c.map((v) => Math.floor(v * 200 / m)); };
  eq(by["mbta-blue"], badge([0, 61, 165]), "Blue Line 003DA5");
  eq(by["mbta-green"], badge([0, 132, 61]), "Green Line 00843D");
  eq(by["mbta-cr"], badge([128, 39, 108]), "Commuter Rail 80276C");
  eq(by["mbta-red"], badge([218, 41, 28]), "Red Line DA291C");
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
});

console.log(failures ? failures + " of " + count + " palette rules FAILED" : count + " palette rules: all passed");
process.exit(failures ? 1 : 0);
