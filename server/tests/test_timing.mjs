/*
 * When the board checks in next (server/src/timing.js), for the phone's countdown and "Board updating
 * in 8 sec". Each case is also run through the board's own code (board/lib/board_app.py,
 * plan_next_checkin) so the two never drift apart.
 * Run from the repo root:  node server/tests/test_timing.mjs
 */
import { spawnSync } from "child_process";
import { fileURLToPath } from "url";
import path from "path";
import { nextCheckinAt, routineCheckin } from "../src/timing.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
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

const NOW = Date.parse("2026-12-17T18:00:00.000Z");
const reply = (display, spotify) => ({ v: 1, serverTime: new Date(NOW).toISOString(), display: { on: true, ...display },
  snapshot: { events: [], players: [] }, ...(spotify ? { spotify } : {}) });
const song = (left, playing = true) => ({ item: { title: "A", artists: ["B"], durationMs: 200000, progressMs: 200000 - left, playing },
  readAt: new Date(NOW).toISOString() });

const CASES = [
  ["the normal minute", reply({}), 60000],
  ["Transit: every 20 s", reply({ checkinSeconds: 20 }), 20000],
  ["every screen but the idle ones: every 10 s (2026-12-17)", reply({ checkinSeconds: 10 }), 10000],
  ["Spotify and the color test: every 5 s", reply({ checkinSeconds: 5 }), 5000],
  ["never faster than 5 s", reply({ checkinSeconds: 2 }), 5000],
  ["never slower than the minute", reply({ checkinSeconds: 300 }), 60000],
  ["a song ending in 10 s: 1.5 s after its end", reply({ state: "spotify", checkinSeconds: 30 }, song(10000)), 11500],
  ["a song ending after the next check-in changes nothing", reply({ state: "spotify", checkinSeconds: 5 }, song(10000)), 5000],
  ["a paused song changes nothing", reply({ state: "spotify" }, song(10000, false)), 60000]
];

check("the server's next check-in, case by case", () => {
  for (const [name, r, wantMs] of CASES) eq(nextCheckinAt(r, NOW) - NOW, wantMs, name);
});

check("the board plans the same check-ins (board_app.py)", () => {
  const py = `
import json, sys
sys.path.insert(0, "board/lib")
import board_app, pixels
out = []
for r in json.load(sys.stdin):
    b = board_app.Board(pixels.Framebuffer(128, 64), lambda rssi, report, r=r: r)
    b.do_checkin(1000000)
    out.append(b.next_checkin_at - 1000000)
print(json.dumps(out))
`;
  const res = spawnSync("python3", ["-c", py], { cwd: ROOT, input: JSON.stringify(CASES.map((c) => c[1])), encoding: "utf8" });
  if (res.status !== 0) throw new Error("python: " + res.stderr.slice(-400));
  const board = JSON.parse(res.stdout);
  CASES.forEach(([name, r], i) => {
    const server = nextCheckinAt(r, NOW) - NOW;
    if (Math.abs(board[i] - server) > 50) throw new Error(name + ": board " + board[i] + " ms, server " + server + " ms");
  });
});

check("screens that hold still check in at least every 10 s; screens that move keep their old rate (owner, 2026-12-17)", () => {
  const row = (n) => ({ badge: "RED", next: n ? [{ in: 60, out: 80 }] : [] });
  const cases = [
    ["leaderboard", { state: "golf" }, {}, 10],
    ["clock", { state: "clock" }, {}, 10],
    ["dark board", { state: "golf", on: false }, {}, 10],
    ["departure list", { state: "transit", checkinSeconds: 20 }, { transit: { rows: [row(1), row(0)] } }, 10],
    ["weather without the scene", { state: "weather" }, { weather: { ready: true, layouts: ["now", "hours", "precip"] } }, 10],
    ["Spotify playing", { state: "spotify", checkinSeconds: 5 }, { spotify: { item: { title: "x" } } }, 5],
    ["color test", { state: "colortest", checkinSeconds: 5 }, {}, 5],
    ["idle animation", { state: "idle" }, {}, undefined],
    ["next-up basket", { state: "idle" }, {}, undefined],
    ["weather with the living scene", { state: "weather" }, { weather: { ready: true, layouts: ["now", "scene"] } }, undefined],
    ["weather with nothing to show yet", { state: "weather" }, { weather: { ready: false, layouts: ["now"] } }, undefined],
    ["one train", { state: "transit", checkinSeconds: 20 }, { transit: { one: { view: "platform" }, rows: [row(1)] } }, 20],
    ["departure list with nothing left (idle animation)", { state: "transit", checkinSeconds: 20 }, { transit: { rows: [row(0)] } }, 20],
    ["Spotify with nothing playing, signed in", { state: "spotify", checkinSeconds: 5 }, { spotify: { item: null } }, 5],
    ["Spotify not signed in (idle animation)", { state: "spotify" }, {}, undefined]
  ];
  for (const [name, display, extra, want] of cases) eq(routineCheckin(display, extra), want, name);
});

console.log(failures ? failures + " of " + count + " timing rules FAILED" : count + " timing rules: all passed");
process.exit(failures ? 1 : 0);
