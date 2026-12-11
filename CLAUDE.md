# Disc golf LED scoreboard

A gift for a friend: an LED scoreboard showing live disc golf scores for the players he follows. Right now it is a browser simulator only; the hardware comes later.

## Hardware (eventual target)
- Decided (2026-12-10): two chained 64x64 HUB75 panels, 128x64 total. The owner looked at six panels (2 across, 3 down, 128x192) and chose two because of price. Design for 128x64.
- Layouts read `fb.width` / `fb.height` and rows per page come from `Screens.rowsPerPage(height)` (6 on 128x64), left over from trying the tall board. The simulator's panel-size menu was removed after the decision.
- Adafruit Matrix Portal S3, most likely running CircuitPython (`rgbmatrix` + `framebufferio` / `displayio`)
- Power: panels need their own 5 V feed (not from the controller or USB). For two panels: one enclosed 5 V supply of 4 A or more, split to both panels' power cables and to a USB socket that powers the Matrix Portal S3 (see the hardware map). Simulator estimate for 128x64: about 1.3 A on the busiest leaderboard page at 100% brightness, 8.4 A if every LED were full white.
- 64x64 panels need the S3's address E jumper set (may need a solder blob; see Adafruit's MatrixPortal S3 guide).

## Software plan (decided 2026-12-10)
- Goal: everything working in software before the hardware arrives (around 2026-12-16), so the hardware is the only remaining step.
- Network: the board and the phone talk only to the owner's server; only the server talks to PDGA. The board pulls about every 60 s (scores plus settings in one small JSON, same shape as `js/data-source.js`); nothing connects into the friend's home.
- Server: Cloudflare Workers free plan, plain JavaScript, with `wrangler` as a dev tool inside a server folder only (the simulator page stays dependency-free). Store data in D1, not KV (KV allows only 1,000 writes a day). Free `workers.dev` address.
- Wi-Fi: the owner enters the friend's Wi-Fi in the board's `settings.toml` before gifting.
- Settings page (phone): protected by a secret link. Controls: favorite players, brightness, quiet hours, seconds per page, board status, different board layout options, and other disc golf specific options (still to be defined with the owner). Shows full PDGA attribution and links.

## Rules from the owner
- PDGA data (2026-12-10): PDGA replied that this use fits their Developer Program. Before any real data: the owner registers at pdga.com/dev and signs the API License Agreement (the owner does this, not Claude). Registration and terms are done (2026-12-10). PDGA calls belong only in `server/src/sources/pdga.js`; never from the simulator or the board, and never scrape pages.
- PDGA Live API: the owner signed the developer terms (2026-12-10) and shared the Live API docs. Private summary in `PDGA-API-NOTES.local.md` (git-ignored; do not commit or publish it). Key points: base https://www.pdga.com/apps/tournament/live-api, GET only, no key, unofficial and may change without notice; `live_results_fetch` takes several divisions at once; send If-None-Match, a descriptive User-Agent, prefer the delta endpoint, stop when every row is Completed.
- PDGA terms from that reply: Live API for live scores (docs behind the license). A separate "player events" endpoint (recent, live, upcoming events per PDGA number) is under development, may change, and must not be shared or published: never put its URL in this repo, docs or the page; keep it in server config. API credentials stay on the owner's server, never on the board or in the repo. Refresh at most every 60 s during live play, one request per division for players in the same division, and no live polling when no round is underway. Attribution: PDGA approved "Data: PDGA" on the board plus full attribution and links on the settings page. Decided: attribution only on the settings page (used on a phone), none on the board. The owner confirmed with PDGA that no on-board attribution is fine. PDGA would like a photo or video of the finished board.
- Keep the data source in its own module (`js/data-source.js`) so an approved feed can replace the sample data later without touching anything else.
- Ask about layout choices before polishing the design.
- Plain HTML, CSS and JavaScript. No build step, no dependencies. Must keep working opened straight from `file://`: no ES modules (plain `<script>` tags with globals), and `fetch` only in the opt-in "Local server" mode (`js/server-source.js`); the default built-in sample mode makes no network calls.
- No emojis and no em-dashes. Use the heading "Implementation" (not "Developer Notes") in docs.
- The settings page (planned, served by the owner's server) is used on a phone, so it must work on narrow screens. The simulator page is only used by the owner, on a laptop. No need to design or check for phones or narrow screens. Still check keyboard focus after layout changes.

## Run it
Open `index.html` in a browser. To view it in Claude's in-app browser pane, serve the folder (the pane will not run scripts from local files):
`python3 -m http.server 8766 --bind 127.0.0.1` from this folder, then open http://127.0.0.1:8766/. Port 8765 is often already used by another local server (the design guide).

## Files
- `js/font.js`: `FONT_3X5`, a 3x5 bitmap font (4 px advance, 32 characters per line; lowercase drawn as uppercase) and `fontToBDF()`. This is the single source of truth for the font; the page's "Download font (BDF)" button exports `scoreboard-3x5.bdf` for `adafruit_bitmap_font` on the board.
- `js/display.js`: `Framebuffer` (RGB, any size; `brightness` 0 to 1 scales colors in setPixel; with setPixel, fillRect, drawText, drawTextRight, drawTextCenter, fit, drawBitmap) and `LedRenderer` (canvas, LED or flat look). Layouts only use framebuffer primitives so they port to CircuitPython line by line.
- `js/data-source.js`: `ScoreSource.fetchSnapshot()` returns a Promise of a snapshot. The snapshot shape is documented in the file's top comment. Sample extras: `ScoreSource.scenarios`, `ScoreSource.setScenario(id)` (multi, single, idle). Each fetch moves the simulated rounds forward.
- `js/screens.js`: `Screens.buildPages`, `drawLeaderboard`, `drawIdle`, `drawLoading`, `eventCode`. Pixel map is in the top comment.
- `js/server-source.js`: `ServerSource`, used when the page's Data menu is "Local server". Checks in like the board (`GET /api/board` with the board token, kept in localStorage), optionally POSTs `/dev/tick` first to move the server's sample rounds, and `setScenario` posts `/dev/scenario`. In that mode `app.js` follows the server's `display` (on/off, brightness, seconds per page) and disables the page's brightness menu.
- `final-designs.html` + `js/final-designs.js` (2026-12-10): the decided designs only, drawn by the real `screens.js` from fixed invented snapshots that show every case (favorite leading, field leader, more than four players, finished round, idle). Owner wants it separate from the ideas page; move a design here once the owner decides it.
- `design-ideas.html` + `js/concepts.js` (2026-12-10): rough board design concepts on the real grid and font (kept for later by the owner) (leaderboard, spotlight, split panels, event pages with field leader, tiles + ticker). Exploration only; linked from the simulator. Invented data inside the file.
- `js/app.js`: polling, page cycling (8 s per page in sample mode), controls (panels, brightness, pixel look), status line, power estimate (4 A per panel at full white, plus an assumed 0.2 A per panel for driver chips, scaled by how brightly the screen is lit).
- `server/`: Cloudflare Worker (see README "Server" for routes and how to run it). `src/index.js` routes plus the every-minute job; `src/settings.js` settings rules and quiet hours; `src/settings.html` phone settings page; `src/sources/sample.js` (shares `js/data-source.js` through `globalThis.ScoreSource`, state saved in D1) and `src/sources/pdga.js` (real PDGA source, see README; pure mapping functions are exported for offline tests); `src/store.js` + `schema.sql` one D1 key/value table. Secrets in `server/.dev.vars` (git-ignored). Run locally: `cd server && npm run dev` on http://127.0.0.1:8787; settings page at `/s/<SETTINGS_TOKEN>`. Never print or commit the tokens.
- `js/data-source.js` also exposes `roster`, `exportState()` and `importState()` for the server, and sets `globalThis.ScoreSource`. Keep it plain script so the simulator still works from `file://`.
- `index.html`, `css/sim.css`: page shell and controls, a "Software map" section (inline SVG system diagram: PDGA, server, board, simulator, phone, with who-asks-whom arrows; "what happens each minute" steps; a tournament-day timeline of PDGA requests vs board check-ins, with numbers matching the timings in `server/src/sources/pdga.js`, so update both together), plus a "Hardware map" section at the bottom for the owner, who is new to hardware: an inline SVG wiring diagram (back view, numbered steps), build steps, parts list with status badges (in cart / comes with panel / to get), and a glossary. Wiring plan: S3 plugs onto panel A's IN; ribbon A OUT to B IN; one 5 V supply through a jack adapter into lever connectors, which feed both panel power sockets and a SparkFun USB Type A Female Breakout (BOB-12700, red/black 22 AWG wires soldered to VCC/GND; owner has access to a soldering iron); a USB-A to USB-C cable from that socket powers the S3 (owner's choice: one wall plug). To load code, the S3's cable moves to the laptop, so laptop and supply can never be connected at once. S3's +5V/GND screw posts stay empty (Adafruit: USB-fed outputs, do not feed power in). Not tested on hardware yet. Parts status (2026-12-10), shown in the page's parts list in groups: ORDERED from Adafruit (2 x #3649 64x64 2.5 mm panels, #5778 Matrix Portal S3) and SparkFun (TOL-15352 5 V 4 A supply, PRT-10288 female barrel jack adapter, BOB-12700 USB-A breakout, CAB-15426 USB A to C 0.3 m). COMES WITH PANELS: ribbon and power cables. FROM KRISH (owner's friend): soldering iron, solder, stranded wire, cutters and strippers, multimeter, screwdriver. YOU HAVE: a USB-C data cable for the laptop. STILL TO GET: 2 x WAGO 221-415 lever connectors. Later: something to mount the panels together. Needed by Wednesday 2026-12-16. When the owner reports a change, move the card to its new group and update the summary counts.

## Owner's plan for layouts and players (2026-12-10, not built yet)
- Three layouts, switchable from the phone settings page: "scores" (event pages, below), "highlights" for a smaller group with single-player moments (based on split panels), and "stats" (hole information, especially the throws on each player's previous hole).
- Stats layout ON HOLD (owner, 2026-12-10): "work without stats for now, maybe later". Reason discussed: no last-hole or throw-history endpoint; throws would be pieced together from the per-minute `PlayerThrowStatus`, with gaps, only on tracked cards, and untestable in the off-season. Do not build stats or call the stats service until the owner brings it back. Sketches 8 to 11 stay on the ideas page for later.
- Players: "saved" (favorites) and "active" (the subset the board cycles through), both managed on the settings page.
- Sketches for highlights and stats are concepts 6 to 11 on `design-ideas.html`; waiting for the owner to pick.
- Data reality (from the Live API docs): hole-by-hole strokes are always there (`HoleScores`, plus pars and lengths in the event's `Layouts`). Throws exist only as `PlayerThrowStatus` (the lie of the current throw: zone, distance to target), only for cards a scorekeeper tracks, nulled once the hole is scored; the server would have to record it each minute and may miss throws, and it is unclear whether delta rows carry it between holes (test in a live round). Round stats (FWH, C1R, C2R, PKD, C1X, OB) and per-hole field averages come from PDGA's separate /api/v1 stats service: one request per division-round, cached about 5 minutes, so poll no faster than that.
- The font now has "%".

## Board layout: event pages (chosen by the owner 2026-12-10, the default)
- Picked from five concepts on `design-ideas.html` ("Event pages with context"). Layout id "events"; the old mixed list stays available as "list" (phone settings "Board layout", simulator "Layout" menu).
- One page per event and division. Header: trimmed event name + division (for example "LEDGESTONE OPEN MPO") on a dim band of the event color, round on the right.
- Top row: that division's leader in the whole field (place and name amber). When a favorite leads, they take the top row with a white name and are not repeated below.
- Thin separator, then up to 4 favorites; more continue on the next page with the same header and leader.
- Columns: place (right edge x=15), name (x=19), total to par (right edge x=94), this round to par (right edge x=110, dimmer), holes (right edge x=126).
- No strokes-behind-the-lead column (owner did not want it).
- Pages ordered by each group's best-placed favorite.
- Data: players carry `division` and `roundToPar`; live events carry `leaders` per division. The PDGA source keeps each division's leader and follows lead changes from deltas, reloading full standings when the new leader's row lacks a name.

## Layout decisions for the "list" layout (confirmed by the owner earlier)
- Players at different events: one mixed list, not one page per event. Each row starts with a 3-letter event code in the event's color (`code` from the feed, or initials of the event name).
- Rows: event code (x=1), place (right edge x=27, "T" prefix when tied, but no "T" from 100 on so "111" fits; decided 2026-12-10), name as "R. HALE" (x=31), score to par (right edge x=107), holes completed this round (right edge x=126; "F" finished, "-" not started). Six rows of 9 px under a 9 px header; page dots on the bottom pixel row.
- Sort: by place in each player's own event, then score to par. So T2 at one event lists above T6 at another.
- Header: if the page has one event, its short name plus round (for example "CEDAR RIDGE OPEN  R2/3") on a dim band of the event color. Real names are trimmed by `Screens.shortEventName` (drops tour prefixes like "DGPT+"/"PDGA", years, and "presented by ..." tails), then cut at a whole word if still too long (decided 2026-12-10). Same for the idle screen's NEXT UP name. If several events, a legend of codes and rounds ("CRO R2  LSC R1") in each event's color.
- Score colors: green under par, white for E, red over par.
- After a round: keep showing final round results (F in the holes column) while the event is live, until the next round starts. Idle screen only when no followed player is at a live event (event status "complete" or none live).

## Idle screen
Pixel-art basket with a small disc-throw animation, "NO LIVE ROUNDS", then "NEXT UP" with the next upcoming event and its date. The owner said to keep it as is for now and decide later (ideas raised: clock, last results, lower brightness at night).

## Sample data
All invented: events Cedar Ridge Open (CRO), Lakeshore Classic (LSC), Granite Peak Invitational (GPI), plus upcoming Winter Chill Cup (WCC, 2027-01-09) and Thaw Out Throwdown (TOT, 2027-02-20). 14 invented followed players inside invented fields of 48 to 90 players, so places look realistic. Rounds run, pause for 8 fetches when everyone finishes, then the next round starts or the event completes. At Normal speed (4 s), the three-event run reaches idle in about 25 minutes; Fast (1 s) in about 6.

## How it was checked
Screens were rendered to PNG in Node and inspected, the page script was run against a stubbed DOM, and the page was opened in the browser pane over a local server with no console errors.

## Known issues and next steps
- Real-data layout (2026-12-10): big places and long header names fixed. Owner chose to keep "-" for players who missed a cut. Event codes from initials still include sponsor prefixes ("DGPT+ Ledgestone Open" -> "DLO"); the owner skipped that choice, so ask again before changing `eventCode`.
- PDGA source tested offline (mapping, simulated live round with fake PDGA) and against finished event 96414 locally. Not yet run during a real live round or on Cloudflare.
- At 3x5, the letter O and the digit 0 look alike ("CRO" can read as "CR0"). Options: different event codes or a tweak to the font.
- Idle screen content still to be decided.
- No hardware port yet. Next big step: CircuitPython version of `screens.js` using the exported BDF font, with the data source swapped for an approved feed once PDGA permission is granted.
- In git, pushed to GitHub: `git@github.com:StevieFrisch/disc_golf_screen.git` (branch `main`).
