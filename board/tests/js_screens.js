/*
 * Builds test snapshots and draws them with the browser's own code (js/screens.js), for
 * test_screens.py. Prints JSON: a list of cases, each with its snapshot and, per screen,
 * the page key and RGB pixels (hex). Also short event names for a list of real-style names.
 * Run from the repo root:  node board/tests/js_screens.js
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const root = path.join(__dirname, "..", "..");
const ctx = { console };
ctx.globalThis = ctx;
vm.createContext(ctx);
for (const f of ["font.js", "display.js", "data-source.js", "wxicons.js", "screens.js"]) {
  vm.runInContext(fs.readFileSync(path.join(root, "js", f), "utf8"), ctx);
}
const { Framebuffer, FONT_3X5, Screens, ScoreSource } = vm.runInContext("({ Framebuffer, FONT_3X5, Screens, ScoreSource })", ctx);
const hex = (fb) => Buffer.from(fb.pixels).toString("hex");
const fresh = () => new Framebuffer(128, 64, FONT_3X5);

const LAYOUTS = ["events", "big", "highlights", "list", "results"];

function drawAll(snapshot, layout) {
  const pages = Screens.buildPages(snapshot, Screens.rowsPerPage(64), layout);
  const screens = [];
  if (!pages.length && layout === "events") {
    for (let frame = 0; frame < 80; frame++) {
      const fb = fresh();
      Screens.drawIdle(fb, snapshot, frame);
      screens.push({ key: "idle:" + frame, pixels: hex(fb) });
    }
  }
  pages.forEach((p, i) => {
    const fb = fresh();
    Screens.drawPage(fb, p, i, pages.length);
    screens.push({ key: p.key, pixels: hex(fb) });
  });
  return screens;
}

const ev = (o) => Object.assign({ status: "live", round: 2, totalRounds: 3, color: [60, 200, 90] }, o);
const pl = (o) => Object.assign({ division: "MPO", place: 5, tied: false, toPar: -3, roundToPar: -1, thru: 9, status: "playing" }, o);
const handmade = {
  "real-style names and leader": {
    events: [ev({ id: 96414, name: "DGPT+ Ledgestone Open presented by Discraft", round: 4, totalRounds: 4,
      leaders: { MPO: { id: 1, name: "Gannon Buhr", place: 1, toPar: -28, roundToPar: -9, thru: 18, status: "finished" },
                 FPO: { id: 50, name: "Kristin Tattar", place: 1, toPar: -21, roundToPar: -5, thru: 14, status: "playing" } } })],
    players: [
      pl({ id: 2, name: "Calvin Heimburg", eventId: "96414", place: 2, toPar: -25 }),
      pl({ id: 3, name: "Very Longlastnamewithoutend", eventId: 96414, place: 111, tied: true, toPar: 12, roundToPar: 7, thru: 0, status: "notStarted" }),
      pl({ id: 4, name: "Paul McBeth", eventId: 96414, place: 12, tied: true, toPar: 0, roundToPar: 0, status: "finished", thru: 18 }),
      pl({ id: 5, name: "Ricky Wysocki", eventId: 96414, place: null, toPar: null, roundToPar: null, status: "dnf" }),
      pl({ id: 6, name: "Eagle McMahon", eventId: 96414, place: 7, toPar: -10 }),
      pl({ id: 7, name: "Simon Lizotte", eventId: 96414, place: 7, toPar: -10, boardName: "S. LIZ" }),
      pl({ id: 50, name: "Kristin Tattar", eventId: 96414, division: "FPO", place: 1, toPar: -21 }),
      pl({ id: 51, name: "Ohn Scoggins", eventId: 96414, division: "FPO", place: 3, tied: true, toPar: -15 })
    ]
  },
  "finals label, no leader, odd names": {
    events: [ev({ id: "e1", name: "2026 PDGA Pro World Championships - Powered by Innova", roundLabel: "F", round: 12, color: [255, 120, 40] }),
             ev({ id: "e2", name: "Elite Series: Green Mountain Championship 2026", color: [80, 130, 255], round: 1, totalRounds: null })],
    players: [pl({ id: 9, name: "Pärnänen Äijö", eventId: "e1", division: "", place: 1 }),
              pl({ id: 10, name: "Cher", eventId: "e2", division: "MA40", place: 3 })]
  },
  "idle with upcoming": {
    events: [ev({ id: "x", name: "Done Event", status: "complete" }),
             ev({ id: "u2", name: "Thaw Out Throwdown", status: "upcoming", startDate: "2027-02-20" }),
             ev({ id: "u1", name: "DGPT Winter Chill Cup presented by Nobody At All Really", status: "upcoming", startDate: "2027-01-09" })],
    players: [pl({ id: 1, name: "A B", eventId: "x" })]
  },
  "idle without upcoming": { events: [], players: [] },
  "results: final, five and six rounds": {
    events: [ev({ id: "w", name: "DGPT+ Pro Worlds Championship presented by Somebody", status: "complete", round: 5, totalRounds: 5, color: [255, 140, 26],
                  leaders: { MPO: { id: "a", name: "Maximilian Featherstonehaugh", place: 1, toPar: -41, rounds: [-8, -9, -10, -7, -7], status: "finished" } } }),
             ev({ id: "s", name: "Six Round Classic", round: 6, totalRounds: 6, finished: true, color: [80, 130, 255], leaders: {} })],
    players: [
      pl({ id: "a", name: "Maximilian Featherstonehaugh", eventId: "w", place: 1, toPar: -41, rounds: [-8, -9, -10, -7, -7], status: "finished" }),
      pl({ id: "b", name: "Bo Li", eventId: "w", place: 12, tied: true, toPar: -20, rounds: [-4, null, -5, -3, -2], status: "finished" }),
      pl({ id: "c", name: "Cy Twombly", eventId: "w", place: null, toPar: null, rounds: [2, 3], status: "dnf" }),
      pl({ id: "d", name: "Dee Even", eventId: "w", place: 30, toPar: 0, rounds: [0, 0, 0, 0, 0], status: "finished" }),
      pl({ id: "e", name: "Ed Over", eventId: "w", place: 140, toPar: 24, rounds: [4, 5, 6, 4, 5], status: "finished" }),
      pl({ id: "f", name: "Fay Page", eventId: "w", place: 141, toPar: 25, rounds: [5, 5, 5, 5, 5], status: "finished" }),
      pl({ id: "g", name: "Gil Six", eventId: "s", division: "MA40", place: 2, toPar: -12, rounds: [-1, -2, -3, -1, -2, -3], status: "finished" }),
      pl({ id: "h", name: "Hal Six", eventId: "s", division: "MA40", place: 3, toPar: -11, rounds: [-2, -2, -2, -2, -2, -1], status: "finished" })
    ]
  },
  "results: between rounds": {
    events: [ev({ id: "b1", name: "Between Rounds Open", round: 3, totalRounds: 4, color: [60, 200, 90],
                  leaders: { FPO: { id: "x", name: "Lea Der", place: 1, tied: true, toPar: -15, rounds: [-8, -7], status: "notStarted" } } }),
             ev({ id: "b2", name: "No Rounds Yet", round: 1, totalRounds: 2, color: [200, 60, 60], leaders: {} })],
    players: [
      pl({ id: "y", name: "Yan Tie", eventId: "b1", division: "FPO", place: 1, tied: true, toPar: -15, rounds: [-5, -10], status: "notStarted" }),
      pl({ id: "z", name: "Zed One", eventId: "b1", division: "FPO", place: 9, toPar: -4, rounds: [-4], status: "notStarted", boardName: "Z. ONE" }),
      pl({ id: "q", name: "Que Early", eventId: "b2", division: "FPO", place: 4, toPar: -2, rounds: [], status: "playing" })
    ]
  },
  /* Big scores (2026-12-18): shared last names on a page (an initial; the leader one of them), 3-character
     scores side by side, a player who did not finish and one not started (no round score), a place over 100,
     a missing total, and a division with no known leader (4 favorites a page) spilling onto a second page. */
  "big scores: names and numbers": {
    events: [ev({ id: "g", name: "Granite Peak Invitational", shortName: "GRANITE PEAK INV", round: 3, totalRounds: 3, color: [255, 140, 30],
                  leaders: { MPO: { id: "k", name: "Kevin Shields", place: 1, toPar: -22, roundToPar: -10, thru: 11, status: "playing" } } }),
             ev({ id: "n", name: "No Leader Known Open", color: [80, 130, 255], leaders: {} })],
    players: [
      pl({ id: "k", name: "Kevin Shields", eventId: "g", place: 1, toPar: -22, roundToPar: -10, thru: 11 }),
      pl({ id: "b", name: "Bryan Shields", eventId: "g", place: 2, toPar: -21, roundToPar: -5, thru: 18, status: "finished" }),
      pl({ id: "s", name: "Sam Shields", eventId: "g", place: 104, toPar: 12, roundToPar: 12, thru: 16 }),
      pl({ id: "d", name: "Dee Enn Eff", eventId: "g", place: null, toPar: null, roundToPar: 3, status: "dnf" }),
      pl({ id: "1", name: "One Earlybird", eventId: "n", place: 3, toPar: -4, roundToPar: 0, thru: 0, status: "notStarted" }),
      pl({ id: "2", name: "Two Alexanderfeatherstone", eventId: "n", place: 8, tied: true, toPar: -10, roundToPar: -10, thru: 18, status: "finished" }),
      pl({ id: "3", name: "Three Even", eventId: "n", place: 20, tied: true, toPar: 0, roundToPar: 0, thru: 9 }),
      pl({ id: "4", name: "Four Over", eventId: "n", place: 61, tied: true, toPar: 4, roundToPar: 4, thru: 13 }),
      pl({ id: "5", name: "Five Pages", eventId: "n", place: 70, toPar: 6, roundToPar: 2, thru: 7 })
    ]
  },
  "hole by hole": {
    events: [ev({ id: "h", name: "Hole Results Open", code: "HRO", round: 1, totalRounds: 2, color: [200, 120, 255] }),
             ev({ id: "k", name: "Big Course 27", color: [255, 140, 30], round: 3, totalRounds: 4 })],
    players: [
      pl({ id: 21, name: "Ace Maker", eventId: "h", place: 1, toPar: -6, roundToPar: -6, thru: 5, lastHole: 5,
           pars: [3, 4, 3, 5, 3, 3, 4, 3, 3, 4, 3, 3, 5, 3, 4, 3, 3, 4], holes: [2, 4, 3, 4, 1, null, null, null, null, null, null, null, null, null, null, null, null, null] }),
      pl({ id: 22, name: "Albert Tross", eventId: "h", place: 2, toPar: -3, roundToPar: -3, thru: 4, lastHole: 4,
           pars: [3, 4, 3, 5], holes: [3, 4, 3, 2] }),
      pl({ id: 23, name: "Tripp Lebogey", eventId: "h", place: 40, tied: true, toPar: 4, roundToPar: 4, thru: 3, lastHole: 3,
           pars: [3, 4, 3], holes: [4, 5, 6] }),
      pl({ id: 24, name: "Quintuple Way", eventId: "h", place: 41, toPar: 5, roundToPar: 5, thru: 1, lastHole: 1, pars: [3], holes: [8] }),
      pl({ id: 25, name: "Long Course", eventId: "k", division: "MA1", place: 3, toPar: -2, roundToPar: 1, thru: 27, status: "finished", lastHole: 27,
           pars: Array(27).fill(3), holes: Array(27).fill(3).map((v, i) => i % 9 === 0 ? 2 : i % 7 === 0 ? 4 : 3) }),
      pl({ id: 26, name: "Not Yet", eventId: "k", division: "MA1", place: null, toPar: null, roundToPar: null, thru: 0, status: "notStarted",
           pars: Array(27).fill(3), holes: Array(27).fill(null) }),
      pl({ id: 27, name: "Past The End", eventId: "k", division: "MA1", place: 9, toPar: 1, roundToPar: 1, thru: 2, lastHole: 30, pars: [3, 3], holes: [4, 3] }),
      pl({ id: 28, name: "Bartholomew Wolfeschlegelstein", eventId: "h", place: 12, toPar: 0, roundToPar: 0, thru: 8 }),
      pl({ id: 29, name: "Shorty", eventId: "h", place: 13, toPar: 1, roundToPar: 1, thru: 8, boardName: "J. Shorty" })
    ]
  }
};

const cases = [];
for (const [name, snap] of Object.entries(handmade)) cases.push({ name, snapshot: snap });

(async () => {
  /* The sample rounds move forward on each fetch: sample whole tournaments, every 25th fetch. */
  for (const scenario of ["multi", "single", "idle"]) {
    ScoreSource.setScenario(scenario);
    for (let n = 0; n < 400; n++) {
      const snap = await ScoreSource.fetchSnapshot();
      if (n % 25 === 0) cases.push({ name: scenario + " sample, fetch " + n, snapshot: JSON.parse(JSON.stringify(snap)) });
    }
  }
  for (const c of cases) {
    c.layouts = {};
    for (const layout of LAYOUTS) c.layouts[layout] = drawAll(c.snapshot, layout);
  }
  const loading = fresh();
  Screens.drawLoading(loading);
  const names = ["DGPT+ Ledgestone Open", "DGPT - Ledgestone Open", "PDGA Champions Cup 2026", "2026 European Open presented by Discmania",
    "Elite Series: Jonesboro Open", "Disc Golf Pro Tour Championship - Powered by Prodigy", "The Open at Austin pres. by X",
    "Waco Annual Charity Open p/b Dynamic", "PDGA", "  Spaced   Out  Open  ", "Open 12024", "DGPT+Ledgestone", "Pro Tour: PDGA: 2025 Something",
    "sponsored by everyone", "Cedar Ridge Open", ""];
  /* Spotify "now playing": titles that fit at 2x or not, wrapping and cutting, missing parts, positions. */
  const song = { kind: "track", title: "Dreams", artists: ["Fleetwood Mac"], album: "Rumours", durationMs: 257000, progressMs: 134000, playing: true };
  const spotifyList = [
    ["short title", song, 134000],
    ["15 letters fit at 2x", { ...song, title: "ABCDEFGHIJKLMNO" }, 0],
    ["16 letters scroll at 2x", { ...song, title: "ABCDEFGHIJKLMNOP" }, 1000],
    ["long title", { ...song, title: "Everybody Wants to Rule the World", artists: ["Tears for Fears"], album: "Songs from the Big Chair" }, 61000],
    ["long title, very", { ...song, title: "This Is a Very Long Song Title That Goes On and On Well Past Two Whole Lines of Text" }, 30000],
    ["long single word", { ...song, title: "Supercalifragilisticexpialidociouslyextraordinarilylong" }, 30000],
    ["double spaces, lower case", { ...song, title: "  hello   there  world  is  long enough " }, 30000],
    ["every keyboard sign", { ...song, title: "$ Money $ @ 50% {Live} <3", artists: ["A$AP Rocky", "*NSYNC"], album: "~ ^ ` \\ | ; > [x] = \"_\"" }, 30000],
    ["empty title", { ...song, title: "" }, 30000],
    ["many artists", { ...song, artists: ["Simon & Garfunkel", "Crosby, Stills, Nash & Young", "Someone Else Entirely"] }, 30000],
    ["no artists, no album", { ...song, artists: [], album: null }, 30000],
    ["paused", { ...song, playing: false, title: "Here Comes the Sun", artists: ["The Beatles"], album: "Abbey Road" }, 95000],
    ["paused at the start", { ...song, playing: false }, 0],
    ["past the end", song, 999999],
    ["no length", { ...song, durationMs: 0 }, 5000],
    ["podcast over an hour", { kind: "episode", title: "Putting Tips", artists: ["Disc Talk"], album: null, durationMs: 4 * 3600000 + 5000, progressMs: 0, playing: true }, 3 * 3600000 + 61000],
    ["accents and symbols", { ...song, title: "Café Déjà Vu!", artists: ["Beyoncé", "Sigur Rós"], album: "Ægæan; [Live] 100% ~" }, 12345],
    ["negative position", song, -500],
    ["long title scrolls at 2x", { ...song, title: "Everybody Wants to Rule the World Tonight and Again" }, 30000],
    ["31 letters scroll at 2x", { ...song, title: "ABCDEFGHIJKLMNOP QRSTUVWXYZABCD" }, 30000],
    ["very long title scrolls at 2x", { ...song, title: "Everybody Wants to Rule the World (Remastered 2014 Version with Extra Words)" }, 30000],
    ["long time", { ...song, durationMs: 3 * 3600000 }, 2 * 3600000 + 59 * 60000 + 59000],
    ["two 2x lines, standing still", { ...song, title: "Here Comes the Sun" }, 30000],
    ["two 2x lines, both full", { ...song, title: "ABCDEFGHIJKLMNO ABCDEFGHIJKLMNO" }, 30000],
    ["just too long for two lines: scrolls", { ...song, title: "ABCDEFGHIJKLMNO ABCDEFGHIJKLMNOP" }, 30000],
    ["one word too long: scrolls", { ...song, title: "Supercalifragilistic Day" }, 30000],
    ["two 2x lines, no artists or album", { ...song, title: "Here Comes the Sun", artists: [], album: "" }, 30000],
    ["take on me (two lines beside a cover)", { ...song, title: "Take On Me" }, 30000]
  ];
  /* A made-up 48 x 48 cover: 180 colors in bands and a circle (drawing test only; the server makes real ones). */
  const art = { size: 48, palette: [], index: [] };
  for (let i = 0; i < 180; i++) art.palette.push([(i * 37) % 256, (i * 91) % 256, (i * 53 + 40) % 256]);
  for (let y = 0; y < 48; y++) for (let x = 0; x < 48; x++) {
    const d = (x - 30) * (x - 30) + (y - 20) * (y - 20);
    art.index.push(d < 120 ? 179 : (y * 3 + (x >> 3)) % 179);
  }
  const moments = [0, 1999, 2000, 2550, 4321, 9000, 61000];
  const spotifyCases = [];
  for (const [name, sp, pos] of spotifyList) {
    for (const withArt of [false, true]) {
      for (const at of name.startsWith("long") || name === "many artists" ? moments : [pos]) {
        const fb = fresh();
        Screens.drawSpotify(fb, sp, at, withArt ? art : null);
        spotifyCases.push({ name: name + (withArt ? ", cover" : "") + (at !== pos ? " at " + at : ""), sp, pos: at, art: withArt ? art : null, pixels: hex(fb) });
      }
    }
  }
  /* Positions within and across seconds, without a cover (the turning record that changed every 225 ms was removed 2026-12-17). */
  for (const at of [0, 224, 999, 1000, 1800, 123456]) {
    const fb = fresh();
    Screens.drawSpotify(fb, song, at, null);
    spotifyCases.push({ name: "no cover at " + at, sp: song, pos: at, art: null, pixels: hex(fb) });
  }
  const scrolls = [[100, 74, 0], [100, 74, 2000], [100, 74, 2550], [100, 74, 4700], [100, 74, 6700], [74, 74, 5000], [300, 124, 123456.7], [80, 74, -5]]
    .map(([tw, aw, p]) => ({ tw, aw, p, want: Screens.spotifyScroll(tw, aw, p) }));
  const positions = [[song, 0, 30000], [song, 0, 999999], [{ ...song, playing: false }, 0, 30000], [{ ...song, durationMs: 0 }, 0, 30000], [song, 5000, 1000]]
    .map(([sp, readAt, now]) => ({ sp, readAt, now, want: Screens.spotifyPosition(sp, readAt, now) }));
  /* MBTA next arrivals (layout A): labels at every edge, rows, names cut to fit, odd data. */
  const RED = { badge: "RED", color: [218, 41, 28], textColor: [255, 255, 255] }, OR = { badge: "OR", color: [237, 139, 0], textColor: [255, 255, 255] };
  const BUS = { badge: "39", color: [255, 199, 44], textColor: [0, 0, 0], bus: true }, GLB = { badge: "GLB", color: [0, 132, 61], textColor: [255, 255, 255] };
  const CR = { badge: "CR", color: [128, 39, 108], textColor: [255, 255, 255] }, B77 = { badge: "77", color: [255, 199, 44], textColor: [0, 0, 0], bus: true };
  const nx = (sIn, sOut, headsign, live, extra) => ({ in: sIn, out: sOut, headsign, live, boarding: false, ...extra });
  const row = (kind, star, next) => ({ ...kind, bus: Boolean(kind.bus), star, next });
  const busyRows = [
    row(RED, false, [nx(14, 54, "Alewife", true), nx(374, 414, "Alewife", true)]),
    row(RED, true, [nx(40, 80, "Braintree", true, { boarding: true }), nx(300, 340, "Ashmont", true)]),
    row(BUS, false, [nx(89, 89, "Forest Hills via Huntington Ave", true), nx(700, 700, "Forest Hills", false)]),
    row(CR, true, [nx(2040, 2040, "Wachusett", false)]),
    row(OR, false, [nx(189, 229, "Forest Hills", true)]),
    row(GLB, false, [nx(150, 180, "Boston College", true)]),
    row(B77, true, [nx(600, 600, "Harvard Station", false)]),
    row(CR, false, [nx(2520, 2520, "North Station", true)]),
    row(OR, false, []),
    row(B77, false, [nx(-30, -5, "Gone already", true)])];
  const busy = { order: "fixed", rows: busyRows };
  const soon = { order: "soonest", rows: busyRows };
  const few = { order: "fixed", rows: busyRows.slice(0, 4) };
  const fewSoon = { order: "soonest", rows: busyRows.slice(0, 4) };
  const odd = { rows: [
    row({ badge: "SL1", color: [124, 135, 142], textColor: [255, 255, 255], bus: true }, false, [nx(25, 25, "Logan Airport Terminals A B C E", true)]),
    row({ badge: "4412", color: null, textColor: null, bus: true }, "yes", [nx(3600 + 300, 3600 + 300, "Hour and five", true)]),
    row({ badge: "", bus: false }, false, [nx(7200, 7230, "", false)]),
    row(RED, false, [nx(-40, 20, "In, not boarding", true)]),
    row(RED, false, [nx(-40, -1, "Left already", true), nx(60, 100, "The next one", false)]),
    row(OR, false, [nx(5 * 3600, 5 * 3600, "Long wait: five hours exactly, a long name", false)]),
    row(OR, false, null)] };
  /* A combined row: each departure carries its own line. */
  const combined = { order: "fixed", rows: [
    row(B77, false, [nx(-10, -2, "Gone", true), { ...nx(120, 120, "Harvard Station", true), badge: "96", color: [255, 199, 44], textColor: [0, 0, 0], bus: true },
      { ...nx(400, 400, "Harvard Station", false), badge: "77", color: [255, 199, 44], textColor: [0, 0, 0], bus: true }]),
    row(RED, false, [{ ...nx(20, 20, "Mixed", true), badge: "77", color: [255, 199, 44], textColor: [0, 0, 0], bus: true }])] };
  const transitCases = [];
  const tcase = (name, t, el, clock) => { const fb = fresh(); Screens.drawTransit(fb, t, el, clock); transitCases.push({ name, t, el, clock, pixels: hex(fb) }); };
  for (const el of [0, 9999, 14000, 14001, 24000, 54000, 54001, 59000, 60000, 89000, 120000, 400000, 1000000]) {
    tcase("busy at " + el, busy, el, "7:42 AM");
    tcase("busy, soonest on top, at " + el, soon, el, "7:42 AM");
  }
  for (const el of [0, 60000, 500000]) { tcase("four at " + el, few, el, "8:00 AM"); tcase("four, soonest, at " + el, fewSoon, el, "8:00 AM"); }
  for (const el of [0, 15000, 125000]) tcase("combined at " + el, combined, el, "9:00 AM");
  for (const el of [0, 9999, 14001, 54001, 60000, 400000, 1000000]) {
    tcase("two at " + el, { ...busy, two: true }, el, "7:42 AM");
    tcase("two, soonest, at " + el, { ...soon, two: true }, el, "7:42 AM");
  }
  tcase("two, combined", { ...combined, two: true }, 0, "9:00 AM");
  tcase("two, odd data", { ...odd, two: true }, 0, "");
  tcase("two, hours", { two: true, rows: [row(CR, false, [nx(3000, 3000, "Wachusett", true), nx(6900, 6900, "Wachusett", false)]),
    row(RED, false, [nx(20, 50, "Alewife", true, { boarding: true }), nx(400, 440, "Alewife", true)]), row(BUS, false, [nx(10, 10, "Forest Hills via Huntington Ave", false), nx(70, 70, "x", true)])] }, 0, "");
  for (const el of [0, 14001, 60000]) {
    tcase("no icon at " + el, { ...busy, liveIcon: false }, el, "7:42 AM");
    tcase("no icon, two, at " + el, { ...busy, liveIcon: false, two: true }, el, "7:42 AM");
  }
  tcase("icon asked for", { ...busy, liveIcon: true }, 0, "7:42 AM");
  tcase("no icon, combined", { ...combined, liveIcon: false }, 0, "9:00 AM");
  /* One train: the line strip and the platform, through a whole arrival. */
  const oneBase = { stop: "PORTER", to: "ASHMONT/BRAINTREE", stations: ["ALE", "DAV", "POR", "HAR", "CEN", "KEN", "CHA"], here: 2, more: { before: false, after: true } };
  const one = (view, kind, next, trains, extra) => ({ order: "fixed", rows: [row(kind, false, next)], one: { ...oneBase, view, trains: trains || [], ...extra } });
  const arrNext = [nx(40, 60, "Braintree", true), nx(400, 420, "Ashmont", true), nx(900, 920, "Braintree", false)];
  const arrTrains = [{ p: -120, go: null, mine: false }, { p: 160, go: 40, mine: true }, { p: 437, go: null, mine: false }, { p: 600, go: 999, mine: false }];
  for (let el = 0; el <= 70000; el += el < 25000 ? 5000 : 1000) {
    tcase("one, strip at " + el, one("strip", RED, arrNext, arrTrains), el, "");
    tcase("one, platform at " + el, one("platform", RED, arrNext), el, "");
  }
  for (const el of [0, 300000, 1000000]) tcase("one, platform waiting at " + el, one("platform", OR, [nx(130, 150, "Oak Grove", true), nx(700, 720, "Oak Grove", false)]), el, "");
  tcase("one, platform boarding", one("platform", RED, [nx(-5, 15, "Braintree", true, { boarding: true }), nx(500, 520, "Ashmont", true)]), 0, "");
  tcase("one, strip boarding", one("strip", RED, [nx(-5, 15, "Braintree", true, { boarding: true })], [{ p: 200, go: 0, mine: true }]), 0, "11:42 AM");
  tcase("one, strip with clock", one("strip", RED, arrNext, arrTrains), 5000, "12:05 PM");
  tcase("one, bus strip", one("strip", B77, [nx(300, 300, "Harvard", false), nx(4000, 4000, "Harvard", true)], [{ p: 50, go: 300, mine: true }],
    { stations: ["MAS", "MAS", "MAS", "MAS", "MAS", "MAS", "MAS", "MAS", "MAS", "MAS"], here: 6, more: { before: true, after: false }, to: "HARVARD STATION VIA MASSACHUSETTS AVE" }), 120000, "");
  tcase("one, bus platform", one("platform", B77, [nx(20, 20, "Harvard", true)], [], { stop: "MASSACHUSETTS AVE @ PORTER RED LINE STA", to: "HARVARD" }), 0, "");
  tcase("one, two stations", one("strip", GLB, [nx(60, 70, "Boston College", true)], [{ p: 40, go: 60, mine: true }], { stations: ["BOS", "SOU"], here: 1, more: {} }), 30000, "");
  tcase("one, one station", one("strip", GLB, [nx(60, 70, "x", true)], [], { stations: ["BOS"], here: 0 }), 0, "");
  tcase("one, no stations yet", one("strip", CR, [nx(3000, 3000, "Wachusett", false)], [], { stations: [], here: 0, more: null }), 0, "");
  tcase("one, odd trains", one("strip", RED, arrNext, [{ p: "x", go: "y" }, { go: 10 }, { p: 99999, go: null, mine: true }, { p: -400, go: 5, mine: false }]), 2000, "");
  tcase("one, nothing left", one("platform", RED, [nx(-100, -50, "Braintree", true)]), 0, "");
  tcase("one, no row", { order: "fixed", rows: [], one: { ...oneBase, view: "platform" } }, 0, "1:00 PM");
  /* The platform's memory, frame by frame: each frame records the memory before it, so Python checks the step and the drawing. */
  const tseq = (name, frames) => {
    let mem = null;
    for (const f of frames) {
      const before = mem;
      mem = Screens.transitOneStep(mem, f.t, f.el, f.now);
      const fb = fresh();
      Screens.drawTransit(fb, f.t, f.el, f.clock, mem);
      transitCases.push({ name: name + " at " + f.now, t: f.t, el: f.el, clock: f.clock, now: f.now, memBefore: before, memAfter: mem, pixels: hex(fb) });
    }
  };
  const trip = (id, sIn, sOut, extra) => ({ ...nx(sIn, sOut, "Braintree", true, extra), trip: id });
  const plat = (next) => one("platform", RED, next);
  const fr = (t, base, from, to, stepMs) => { const out = []; for (let n = from; n <= to; n += stepMs) out.push({ t, el: n - base, now: n, clock: "11:42 AM" }); return out; };
  const A = plat([trip("t1", 40, 60), trip("t2", 400, 420)]);
  tseq("platform arrival", fr(A, 0, 0, 72000, 500));
  const late = plat([trip("t1", 50, 70), trip("t2", 400, 420)]);   // at 20 s the next reply says t1 is 30 s later
  tseq("platform no roll back", fr(A, 0, 0, 20000, 1000).concat(fr(late, 20000, 20500, 100000, 500)));
  const held = plat([trip("t1", -20, 60, { boarding: true }), trip("t2", 400, 420)]);
  const gone = plat([trip("t2", 340, 360)]);
  tseq("platform held until it leaves", fr(A, 0, 0, 59000, 1000).concat(fr(held, 59500, 59500, 79000, 1000), fr(gone, 79500, 79500, 90000, 500)));
  const sched = plat([nx(25, 25, "Braintree", false), nx(600, 600, "Braintree", false)]);
  tseq("platform timetable (no trips)", fr(sched, 0, 0, 40000, 1000));
  const cancelled = plat([trip("t9", 600, 620)]);
  tseq("platform train dropped while pulling in", fr(A, 0, 15000, 20000, 1000).concat(fr(cancelled, 20500, 20500, 23000, 500)));
  tcase("one, platform no clock", plat([trip("t1", 10, 30)]), 0, "");
  tcase("one, strip going north", one("strip", RED, arrNext, arrTrains, { flip: true, stations: ["DOW", "PAR", "CHA", "KEN", "CEN", "HAR", "POR"], here: 6, more: { before: true, after: false } }), 20000, "");
  tcase("one, strip going north, more after", one("strip", OR, arrNext, [{ p: 30, go: 40, mine: true }, { p: 250, go: null }], { flip: true, more: { before: false, after: true } }), 10000, "");
  tcase("odd data", odd, 0, "12:05 PM");
  tcase("odd data, later", odd, 21000, "");
  tcase("odd data, soonest", { ...odd, order: "soonest" }, 0, "");
  tcase("empty", { rows: [] }, 0, "7:42 AM");
  tcase("old reply shape", { arrivals: [{ in: 60, out: 70, badge: "RED", headsign: "Alewife" }] }, 0, "7:42 AM");
  tcase("no transit", null, 0, "");
  /* Layout F (2026-12-17): branch letters, bus numbers, names shortened (STREET, STATION...), whole words dropped, a long single word. */
  const GLE = { ...GLB, badge: "GLE" }, SL1 = { ...B77, badge: "SL1" };
  const longNames = { order: "fixed", rows: [row(GLB, false, [nx(90, 100, "Boston College", true), nx(500, 510, "Boston College", true)]),
    row(GLE, false, [nx(200, 210, "Heath Street", true), nx(800, 810, "Heath Street", false)]),
    row(B77, false, [nx(300, 300, "Harvard Station via Massachusetts Avenue", true), nx(1500, 1500, "Harvard Station", false)]),
    row(SL1, false, [nx(25, 25, "Logan Airport Terminal E", true), nx(700, 700, "South Station", true)]),
    row(OR, false, [nx(400, 440, "Wonderlandwonderlandwonderland", false), nx(4000, 4040, "Oak Grove", true)]),
    row(RED, false, [nx(4000, 4040, "Kenmore Square Center Station Avenue Terminal", true)])] };
  for (const el of [0, 30000]) {
    tcase("names at " + el, longNames, el, "");
    tcase("names, two, at " + el, { ...longNames, two: true }, el, "");
    tcase("names, no icon, two, at " + el, { ...longNames, two: true, liveIcon: false }, el, "");
  }
  const labels = [];
  for (const sIn of [-100, 0, 29, 30, 31, 89, 90, 91, 149, 150, 3569, 3570, 3600, 7199, 7230])
    for (const el of [0, 500, 1000, 30500]) for (const bus of [false, true]) for (const boarding of [false, true])
      labels.push({ a: { in: sIn, out: sIn + 40, bus, boarding }, el, want: Screens.transitLabel({ in: sIn, out: sIn + 40, bus, boarding }, el) });
  /* Clocks: every style through a day (every minute of some hours, every second of a few minutes), odd data. */
  const clockCases = [];
  const ccase = (clock, ms, offset) => { const fb = fresh(); Screens.drawClock(fb, clock, ms, offset); clockCases.push({ clock, ms, offset, pixels: hex(fb) }); };
  const CL = (style, extra) => ({ style, date: "2026-12-16", wd: 3, rise: 428, set: 973, ...extra });
  for (const style of Screens.CLOCK_STYLES) {
    for (let min = 0; min < 1440; min += 7) ccase(CL(style), (min * 60 + 13) * 1000, 0);
    for (let sec = 0; sec < 180; sec += 1) ccase(CL(style), (15 * 3600 + 41 * 60 + sec) * 1000 + 999, -300);
    ccase(CL(style, { date: "2027-01-01", wd: 5 }), 0, -300);
  }
  for (const m of [0, 4, 5, 9, 15, 29, 30, 31, 35, 44, 45, 50, 55, 59]) for (const h of [0, 11, 12, 23]) ccase(CL("words"), ((h * 60 + m) * 60) * 1000, 0);
  for (const min of [0, 427, 428, 429, 700, 972, 973, 974, 1439]) ccase(CL("sun"), min * 60000, 0);
  ccase(CL("sun", { rise: 300, set: 1300 }), 1299 * 60000, 0);
  ccase(CL("sun", { rise: null }), 0, 0);
  ccase(CL("sun", { rise: 900, set: 800 }), 850 * 60000, 0);
  ccase(CL("nope"), 5000000, 60);
  ccase(CL("analog", { wd: 9, date: "bad" }), 5000000, -720);
  ccase(CL("digits", { wd: 2.5, date: "2026-13-40" }), -5000, 840);
  ccase({ style: "edge" }, 86399999, 0);
  /* World clock (2026-12-17): 1 to 4 cities across the day (a day ahead and behind), half and quarter hour zones,
     the far ends (-11, +14), polar night, long names (two lines in the two-city layout), odd data. */
  const CITIES = [
    { label: "LONDON", offset: 0, rise: 480, set: 952 }, { label: "TOKYO", offset: 540, rise: 405, set: 990 },
    { label: "SYDNEY", offset: 660, rise: 342, set: 1200 }, { label: "KOLKATA", offset: 330, rise: 370, set: 1015 },
    { label: "LOS ANGELES", offset: -480, rise: 410, set: 1005 }, { label: "SVALBARD", offset: 60, rise: 0, set: 0 },
    { label: "KATHMANDU", offset: 345, rise: 400, set: 1030 }, { label: "ST. JOHN'S", offset: -210, rise: 480, set: 990 },
    { label: "PAGO PAGO", offset: -660, rise: 360, set: 1140 }, { label: "KIRITIMATI", offset: 840, rise: 380, set: 1120 },
    { label: "NEW YORK", offset: -300, rise: 427, set: 973 }, { label: "RIO DE JANEIRO", offset: -180, rise: 300, set: 1110 }];
  const WCL = (list, extra) => ({ style: "world", date: "2026-12-16", wd: 3, rise: 428, set: 973, world: list,
    days: ["DEC 14", "DEC 15", "DEC 16", "DEC 17", "DEC 18"], ...extra });
  for (let n = 1; n <= 4; n++) for (let start = 0; start < CITIES.length; start++) {
    const list = [0, 1, 2, 3].slice(0, n).map((k) => CITIES[(start + k * 5) % CITIES.length]);
    for (const min of [0, 61, 299, 300, 517, 902, 1199, 1380, 1439]) ccase(WCL(list), (min * 60 + 30) * 1000, -300);
  }
  ccase(WCL(CITIES.slice(0, 5)), 3600000, -300);
  ccase(WCL([{ label: "", offset: "x" }, null, { offset: 120.7, rise: "a", set: null }]), 4000000, -300);
  ccase(WCL([CITIES[1]], { days: null, wd: null }), 4000000, -300);
  ccase(WCL([CITIES[1], CITIES[2]], { days: ["A"] }), 80000000, 345);
  ccase(WCL([]), 4000000, -300);
  ccase({ style: "world", world: [CITIES[0]] }, 0, 0);
  ccase(WCL([CITIES[0]]), 200000000, -300);
  ccase(null, 1234567, -300);
  /* Weather: real data (the Open-Meteo test reply, summed up by the server's own code) at four times,
     every layout, every kind, the scene's frames, and odd data. */
  const WM = await import(require("url").pathToFileURL(path.join(root, "server", "src", "weather.js")).href);
  const RAW = JSON.parse(fs.readFileSync(path.join(root, "server", "tests", "fixtures", "open-meteo-boston.json"), "utf8"));
  const weatherCases = [], weatherPages = [];
  const wcase = (name, w, layout, clock, t) => { const fb = fresh(); Screens.drawWeather(fb, w, layout, clock, t); weatherCases.push({ name, w, layout, clock, t, pixels: hex(fb) }); };
  const wbase = (ms, place) => { const s = WM.summarize(RAW, ms); delete s._daily; return JSON.parse(JSON.stringify({ layouts: WM.LAYOUTS, ready: true, place, ...s, golf: { place: "LEICESTER", days: WM.weekend(RAW, ms) } })); };
  const TIMES = ["2026-12-16T21:45:00Z", "2026-12-17T07:00:00Z", "2026-12-17T14:00:00Z", "2026-12-18T17:30:00Z"].map(Date.parse);
  for (const ms of TIMES) for (const place of ["BOSTON", null]) for (const lay of WM.LAYOUTS) for (const clock of ["4:45 PM", ""]) wcase("real " + ms, wbase(ms, place), lay, clock, 0);
  const KINDS = ["clear", "clearn", "partly", "partlyn", "cloudy", "fog", "rain", "snow", "storm"];
  for (const k of KINDS) {
    const w = wbase(TIMES[0], "SOMERVILLE");
    w.now.k = k; w.now.name = k.toUpperCase();
    w.hours.forEach((h, i) => { h.k = KINDS[(i + KINDS.indexOf(k)) % 9]; });
    w.days.forEach((d) => { d.k = k; });
    w.golf.days.forEach((d) => { d.k = k; });
    for (const lay of WM.LAYOUTS) wcase("kind " + k, w, lay, "12:58 AM", 0);
    for (const t of [0, 1, 2, 3, 37, 59, 60, 61, 62, 63, 500, 9999, 123456, 17999999]) wcase("scene " + k + " " + t, w, "scene", t % 2 ? "9:09 AM" : "", t);
  }
  const wodd = wbase(TIMES[0], "NORTH ANDOVER XX");
  Object.assign(wodd.now, { t: -14, feels: -27, hi: 104, lo: -3, w: 47, g: 88, d: 359, uv: 15, p: 100, name: "FREEZING DRIZZLE" });
  wodd.hours.forEach((h, i) => { h.t = -40 + i * 7; h.p = (i * 13) % 101; h.w = i * 3; h.g = i * 5; h.d = (i * 47) % 360; });
  wodd.today.forEach((h, i) => { h.uv = [0, 1, 2, 3, 5, 6, 8, 9, 11, 12, 13, 7, 5, 3, 1, 0][i]; h.w = 40 - i * 2; h.g = 60 - i; h.d = i * 23; });
  wodd.days.forEach((d, i) => { d.hi = 100 + i; d.lo = -20 - i; d.w = 5 + i * 9; d.g = 99; d.uv = i * 2; d.p = i * 17; d.d = i * 61; });
  wodd.golf.days.forEach((d, i) => { d.hi = -5 + i * 60; d.lo = -30; d.uv = 11 + i; d.w = 100; d.g = 120; });
  for (const hourNow of [5, 6, 13, 21, 22]) for (const lay of WM.LAYOUTS) wcase("odd " + hourNow, { ...wodd, hourNow }, lay, "10:05 AM", 7);
  const holes = wbase(TIMES[1], "BOSTON");
  Object.assign(holes.now, { t: null, feels: null, hi: null, lo: null, w: null, g: null, d: null, uv: null, p: null });
  holes.hours.forEach((h, i) => { if (i % 2) { h.t = null; h.p = null; h.uv = null; h.w = null; h.g = null; h.d = null; } });
  holes.today.forEach((h, i) => { if (i % 3) { h.uv = null; h.w = null; h.g = null; h.d = null; } });
  holes.days.forEach((d, i) => { if (i % 2) { d.hi = null; d.lo = null; d.w = null; d.g = null; d.d = null; d.uv = null; d.p = null; } });
  holes.golf.days[1] = { wd: "SAT", hi: null, lo: null, k: "fog", uv: null, w: null, g: null, d: null };
  for (const lay of WM.LAYOUTS) wcase("missing values", holes, lay, "", 3);
  const short = wbase(TIMES[0], "BOSTON");
  short.hours = short.hours.slice(0, 3); short.today = short.today.slice(5, 9); short.days = short.days.slice(0, 2); short.golf.days = short.golf.days.slice(0, 2);
  for (const lay of WM.LAYOUTS) wcase("short lists", short, lay, "1:00 PM", 0);
  const empty = { ...wbase(TIMES[0], "BOSTON"), hours: [], today: [], days: [], golf: null };
  for (const lay of WM.LAYOUTS) wcase("empty lists", empty, lay, "1:00 PM", 0);
  /* Rain or snow this hour: real 15-minute steps at four times, then made-up ones for each message. */
  for (const iso of ["2026-12-16T22:05:00Z", "2026-12-16T22:50:00Z", "2026-12-16T23:10:00Z", "2026-12-16T23:20:00Z"]) for (const place of ["CAMBRIDGE", null]) wcase("precip " + iso, wbase(Date.parse(iso), place), "precip", "5:05 PM", 0);
  const pq = (ps, k, start) => ps.map((p, i) => { const m = (start || 17 * 60 + 15) + i * 15; return { end: String(Math.floor(m / 60) % 24).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0"), p, s: k === "snow" ? p : 0, k: k || "rain" }; });
  const pw = (soon, hourNow, minuteNow, place) => ({ ...wbase(TIMES[0], place === undefined ? "BOSTON" : place), soon, hourNow, minuteNow });
  const PSETS = [
    ["rain in 25", pq([0, 0, 30, 80, 120, 40, 0, 0]), 17, 5], ["snow now 2h", pq([12, 40, 60, 80, 100, 120, 90, 70], "snow"), 17, 2], ["dry then later", pq([0, 0, 0, 0, 0, 9, 20, 0]), 17, 3],
    ["dry all", pq([0, 0, 0, 0, 0, 0, 0, 0]), 17, 10], ["drizzle 3", pq([3, 3, 2, 1, 0, 0, 0, 0]), 17, 10], ["just wet", pq([0, 4, 0, 0, 0, 0, 0, 0]), 17, 14],
    ["heavy", pq([999, 400, 49, 50, 51, 52, 1, 0]), 17, 1], ["mixed", [{ end: "17:15", p: 20, s: 28, k: "snow" }, { end: "17:30", p: 24, s: 0, k: "rain" }, { end: "17:45", p: 0, s: 0, k: "rain" }, { end: "18:00", p: 16, s: 5, k: "snow" }], 17, 0],
    ["midnight", pq([0, 8, 16, 0, 0, 0, 0, 0], "rain", 23 * 60 + 45), 23, 40], ["empty", [], 17, 0], ["short", pq([0, 30]), 17, 7], ["start at now", pq([0, 30, 0, 0]), 17, 15]
  ];
  for (const [name, soon, h, m] of PSETS) for (const place of ["BOSTON", "NORTH ANDOVER XX", null]) wcase("precip " + name, pw(soon, h, m, place), "precip", place === null ? "" : "12:58 AM", 0);
  const nochance = pw(pq([0, 0, 0, 0, 0, 0, 0, 0]), 17, 0);
  nochance.hours = [];
  wcase("precip no hours", nochance, "precip", "", 0);
  wcase("not ready, no place", { layouts: ["now"], ready: false, noPlace: true }, "now", "", 0);
  wcase("not ready, waiting", { layouts: ["now"], ready: false, noPlace: false }, "now", "", 0);
  wcase("no weather", null, "now", "", 0);
  wcase("unknown layout", wbase(TIMES[0], "BOSTON"), "nope", "4:45 PM", 0);
  for (const layouts of [WM.LAYOUTS, ["now"], ["windday", "discgolf"], [], ["nope", "graph"], null])
    for (const ms of [0, 7999, 8000, 15999, 16000, 1797457641281, 1797457641281 + 8000])
      for (const pageMs of [8000, 3000, 120000]) weatherPages.push({ w: layouts === null ? null : { layouts }, ms, pageMs, want: Screens.weatherPage(layouts === null ? null : { layouts }, ms, pageMs) });
  /* Update screen: the three kinds, missing values, long reasons, and the countdown line. */
  const updateList = [
    ["installed, all", { kind: "installed", release: 11, was: 10, files: 11, kb: 194, start: "RELOAD", startS: 6, rssi: -44, memKb: 1650 }, 6000],
    ["installed, bare", { kind: "installed", release: 3 }, 10000],
    ["installed, no start seconds", { kind: "installed", release: 104, was: 103, start: "POWER_ON" }, 1],
    ["failed, restart", { kind: "failed", release: 12, now: 11, why: "restarted before its first check-in" }, 9999],
    ["failed, crash", { kind: "failed", release: 12, now: 11, why: "crash name 'draw_updat' isn't defined" }, 5000],
    ["failed, no check-in", { kind: "failed", release: 7, now: 6, why: "no check-in" }, 78],
    ["failed, no reason", { kind: "failed", release: 7, now: 6 }, 0],
    ["error, fingerprint", { kind: "error", release: 12, now: 11, why: "screens.py: fingerprint does not match" }, 2500],
    ["error, long words", { kind: "error", release: 12, now: 11, why: "Could not download board_app.py: [Errno 116] ETIMEDOUT_ETIMEDOUT_ETIMEDOUT and more words here" }, -50],
    ["error, spaces", { kind: "error", release: 99, why: "  two   spaces  " }, 12000],
  ];
  const updateCases = updateList.map(([name, u, left]) => {
    const fb = fresh();
    Screens.drawUpdate(fb, u, left);
    const cd = fresh();
    Screens.drawUpdate(cd, u, 10000);
    Screens.drawUpdateCountdown(cd, left);
    return { name, u, left, pixels: hex(fb), countdown: hex(cd), width: Screens.updateCountdownWidth(fb, left) };
  });
  /* Color test: picks 0 to 4, dark and bright shades, a long name, fewer than 4 shades. */
  const GREENS = [[70, 230, 90], [0, 230, 40], [40, 200, 0], [0, 170, 70]];
  const colorTestCases = [
    ["no pick", { id: "green", name: "Green", shades: GREENS, picked: 0, n: 5, count: 19 }],
    ["pick 1", { id: "green", name: "Green", shades: GREENS, picked: 1, n: 5, count: 19 }],
    ["pick 3", { id: "green", name: "Green", shades: GREENS, picked: 3, n: 5, count: 19 }],
    ["dark grays", { id: "line", name: "Dark gray", shades: [[60, 60, 60], [40, 40, 40], [25, 25, 25], [85, 85, 85]], picked: 2, n: 4, count: 19 }],
    ["long name", { id: "x", name: "A very long color family name that goes on", shades: GREENS, picked: 4, n: 19, count: 19 }],
    ["two shades", { id: "x", name: "Short", shades: GREENS.slice(0, 2), picked: 0, n: 1, count: 2 }],
    ["eight shades, pick 6", { id: "spotify", name: "Spotify green", shades: GREENS.concat([[29, 185, 84], [0, 255, 0], [40, 200, 0], [0, 140, 20]]), picked: 6, n: 6, count: 19 }],
    ["eight shades, pick 1", { id: "spotify", name: "Spotify green", shades: GREENS.concat([[29, 185, 84], [0, 255, 0], [40, 200, 0], [0, 140, 20]]), picked: 1, n: 6, count: 19 }],
    ["five shades", { id: "x", name: "Five", shades: GREENS.concat([[1, 2, 3]]), picked: 5, n: 1, count: 1 }],
    ["nine shades, cut to 8", { id: "x", name: "Nine", shades: GREENS.concat(GREENS, [[9, 9, 9]]), picked: 8, n: 1, count: 1 }],
  ].map(([name, ct]) => { const fb = fresh(); Screens.drawColorTest(fb, ct); return { name, ct, pixels: hex(fb) }; });
  const wraps = [["restarted before its first check-in", 20, 3], ["a", 1, 1], ["", 5, 3], ["abcdefghijklmnopqrstuvwxyz", 10, 2], ["one two three four", 7, 3]]
    .map(([t, m, n]) => [t, m, n, Screens.wrapLines(t, m, n)]);
  process.stdout.write(JSON.stringify({ colorTest: colorTestCases, update: updateCases, wraps, weather: weatherCases, weatherPages, transit: transitCases, clock: clockCases, transitLabels: labels, spotify: spotifyCases, scrolls, positions, cases, loading: hex(loading), names: names.map((n) => [n, Screens.shortEventName(n)]) }));
})();
