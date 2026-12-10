# Disc golf LED scoreboard

A gift for a friend: an LED scoreboard showing live disc golf scores for the players he follows. Right now it is a browser simulator only; the hardware comes later.

## Hardware (eventual target)
- Two chained 64x64 HUB75 panels, 128x64 total
- Adafruit Matrix Portal S3, most likely running CircuitPython (`rgbmatrix` + `framebufferio` / `displayio`)

## Rules from the owner
- Made-up sample data only. Do not call, fetch or scrape pdga.com or any live source: PDGA permission has not been granted yet.
- Keep the data source in its own module (`js/data-source.js`) so an approved feed can replace the sample data later without touching anything else.
- Ask about layout choices before polishing the design.
- Plain HTML, CSS and JavaScript. No build step, no dependencies. Must keep working opened straight from `file://`, so no `fetch` and no ES modules (plain `<script>` tags with globals).
- No emojis and no em-dashes. Use the heading "Implementation" (not "Developer Notes") in docs.
- Check narrow screens and keyboard focus after layout changes.

## Run it
Open `index.html` in a browser. To view it in Claude's in-app browser pane, serve the folder (the pane will not run scripts from local files):
`python3 -m http.server 8766 --bind 127.0.0.1` from this folder, then open http://127.0.0.1:8766/. Port 8765 is often already used by another local server (the design guide).

## Files
- `js/font.js`: `FONT_3X5`, a 3x5 bitmap font (4 px advance, 32 characters per line; lowercase drawn as uppercase) and `fontToBDF()`. This is the single source of truth for the font; the page's "Download font (BDF)" button exports `scoreboard-3x5.bdf` for `adafruit_bitmap_font` on the board.
- `js/display.js`: `Framebuffer` (128x64 RGB, with setPixel, fillRect, drawText, drawTextRight, drawTextCenter, fit, drawBitmap) and `LedRenderer` (canvas, LED or flat look). Layouts only use framebuffer primitives so they port to CircuitPython line by line.
- `js/data-source.js`: `ScoreSource.fetchSnapshot()` returns a Promise of a snapshot. The snapshot shape is documented in the file's top comment. Sample extras: `ScoreSource.scenarios`, `ScoreSource.setScenario(id)` (multi, single, idle). Each fetch moves the simulated rounds forward.
- `js/screens.js`: `Screens.buildPages`, `drawLeaderboard`, `drawIdle`, `drawLoading`, `eventCode`. Pixel map is in the top comment.
- `js/app.js`: polling, page cycling (8 s per page), controls, status line.
- `index.html`, `css/sim.css`: page shell and controls.

## Layout decisions (confirmed by the owner)
- Players at different events: one mixed list, not one page per event. Each row starts with a 3-letter event code in the event's color (`code` from the feed, or initials of the event name).
- Rows: event code (x=1), place (right edge x=27, "T" prefix when tied), name as "R. HALE" (x=31), score to par (right edge x=107), holes completed this round (right edge x=126; "F" finished, "-" not started). Six rows of 9 px under a 9 px header; page dots on the bottom pixel row.
- Sort: by place in each player's own event, then score to par. So T2 at one event lists above T6 at another.
- Header: if the page has one event, its full short name plus round (for example "CEDAR RIDGE OPEN  R2/3") on a dim band of the event color. If several events, a legend of codes and rounds ("CRO R2  LSC R1") in each event's color.
- Score colors: green under par, white for E, red over par.
- After a round: keep showing final round results (F in the holes column) while the event is live, until the next round starts. Idle screen only when no followed player is at a live event (event status "complete" or none live).

## Idle screen
Pixel-art basket with a small disc-throw animation, "NO LIVE ROUNDS", then "NEXT UP" with the next upcoming event and its date. The owner said to keep it as is for now and decide later (ideas raised: clock, last results, lower brightness at night).

## Sample data
All invented: events Cedar Ridge Open (CRO), Lakeshore Classic (LSC), Granite Peak Invitational (GPI), plus upcoming Winter Chill Cup (WCC, 2027-01-09) and Thaw Out Throwdown (TOT, 2027-02-20). 14 invented followed players inside invented fields of 48 to 90 players, so places look realistic. Rounds run, pause for 8 fetches when everyone finishes, then the next round starts or the event completes. At Normal speed (4 s), the three-event run reaches idle in about 25 minutes; Fast (1 s) in about 6.

## How it was checked
Screens were rendered to PNG in Node and inspected, the page script was run against a stubbed DOM, and the page was opened in the browser pane over a local server with no console errors.

## Known issues and next steps
- At 3x5, the letter O and the digit 0 look alike ("CRO" can read as "CR0"). Options: different event codes or a tweak to the font.
- Idle screen content still to be decided.
- No hardware port yet. Next big step: CircuitPython version of `screens.js` using the exported BDF font, with the data source swapped for an approved feed once PDGA permission is granted.
- In git, pushed to GitHub: `git@github.com:StevieFrisch/disc_golf_screen.git` (branch `main`).
