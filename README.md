# Disc golf LED scoreboard simulator

Browser simulator for a 128x64 LED scoreboard (two chained 64x64 HUB75 panels on an Adafruit Matrix Portal S3). Open `index.html` in a browser; no build step, works from `file://`.

All events and players are made up. Nothing here contacts pdga.com or any other site yet: the PDGA connection will live only in the server (see below), once the owner's PDGA developer registration is done.

## Files
- `js/data-source.js`: sample data and the snapshot shape. Replace this file with an approved feed later; nothing else needs to change.
- `js/font.js`: 3x5 bitmap font (4 px advance, 32 characters per line) and a BDF exporter.
- `js/display.js`: 128x64 framebuffer with pixel, rectangle, text and bitmap drawing, plus the LED-look canvas renderer.
- `js/screens.js`: board layouts: Scores (event pages, default; one page per event and division with its leader on top), Highlights (split panels: one featured player, the rest listed, with last-hole results) and one mixed list, the Results page (between rounds and after the event: every round's score, the best one marked, and the total; the server picks it), plus the idle screens (disc and basket, or Game of Life with a clock: `js/life.js`). Pixel maps in the comments. The phone settings page picks the layout and which saved players are "On board".
- `board.html`: live mirror of the real board, over the cloud. Paste the phone settings link once; it shows the server's mirror page (`<settings link>/board`), which rebuilds the board's screen with the board's own drawing code and follows the page the board reports at each check-in, with a debug panel.
- `board-sim.html`: the board's software (version 2) running in the browser, with a debug panel of what it received and decided. The CircuitPython code in `board/` must match it.
- `board/`: the board's CircuitPython code for the Matrix Portal S3 (in progress; see `board/README.md`). Uses the local server if the simulator has a board token saved, else the sample data.
- `js/server-source.js`: "Local server" mode. The simulator checks in with `server/` exactly like the board will, and follows the brightness, seconds per page and quiet hours set on the phone settings page. Pick "Local server" in the Data menu, enter the board token (`BOARD_TOKEN` in `server/.dev.vars`) and press Connect. The built-in sample mode makes no network calls and still works from `file://`.
- `js/app.js`: fetch, page cycling and controls.

## Implementation
- Layouts only use the framebuffer primitives, so they can be ported to CircuitPython `displayio` (or `framebufferio` with `rgbmatrix`) line by line.
- "Download font (BDF)" writes `scoreboard-3x5.bdf`, loadable with `adafruit_bitmap_font.bitmap_font.load_font()` on the board.
- One mixed list of followed players, sorted by place in their own event, six per page, cycling every 8 seconds. Each row starts with a 3-letter event code in the event's color.
- Header: when a page holds one event, its name and round; when it holds several, a legend of codes and rounds (for example `CRO R2  LSC R1`).
- Scores to par: green under, white for E, red over.
- A live event stays on the board between rounds, showing final round results (F in the holes column). The idle screen shows when no followed player is at a live event.

## Server (`server/`)
A Cloudflare Worker that the board and the phone settings page talk to. Only the server talks to PDGA. Production (Cloudflare) uses real PDGA scores; local runs use the same made-up sample data as the simulator and make no outside calls (`DATA_SOURCE=sample` in `.dev.vars`).

Run it locally (needs Node; wrangler is installed only inside `server/`):

1. `cd server`
2. `npm install` (first time only)
3. Copy `.dev.vars.example` to `.dev.vars` and fill in two long random strings. Never commit `.dev.vars`.
4. `npm run db:init` (first time only; creates the local database table)
5. `npm run dev`, then open `http://127.0.0.1:8787/s/<SETTINGS_TOKEN>` for the settings page.

Production (deployed 2026-12-11): https://disc-golf-scoreboard.disc-golf-scoreboard-server.workers.dev
on the free Workers plan, with the D1 database `scoreboard`. The settings link and the board token
are in `server/PRODUCTION-SECRETS.local.md` (git-ignored; never share or commit it).

- Publish a change: `cd server && npx wrangler deploy` (needs `npx wrangler login` once on the laptop).
- Production secrets (`SETTINGS_TOKEN`, `BOARD_TOKEN`, `PDGA_PLAYER_EVENTS_URL`, and for the name search `PDGA_USERNAME` and `PDGA_PASSWORD`, for Spotify `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET`) are Cloudflare secrets:
  `npx wrangler secret put <NAME>`. `DEV` is never set there, so the `/dev/` test routes do not exist.
- Look at the production data: `npx wrangler d1 execute scoreboard --remote --command "SELECT key, updated_at FROM kv"`.
- Live logs: `npx wrangler tail`.
- Phone page extras: "Board now" is a live copy of the board (drawn with the board's own code) and has the **Demo mode** switch, which shows made-up sample rounds instead of real scores.

### Implementation
- `src/index.js`: routes and the every-minute scheduled job.
  - `GET /api/board` (header `Authorization: Bearer <BOARD_TOKEN>`): what the board should show right now: `{ v, serverTime, source, display: { on, state, brightness, pageSeconds, layout, quiet, phase, phaseUntil }, snapshot }`. `layout` is the phone's round layout, or `results` between and after rounds; `phase` (round, cooldown, between, after, none, idle) is for the mirror. The snapshot has the same shape as `js/data-source.js`, limited to the favorite players. Optional `fw` and `rssi` query values are saved for the board status.
  - `GET /s/<SETTINGS_TOKEN>`: the phone settings page (the secret link). `GET`/`PUT .../api/settings` reads and saves settings (including tags and each player's now or next event). `GET .../api/lookup?pdga=<number>` looks up a player's name and events (at most 30 lookups an hour). `GET /api/board/art?id=` (board token) and `GET .../api/art?id=` give the current album cover (48 x 48, palette and pixels; `src/spotify-art.js`, JPEG decoder copied in `src/vendor/`). In the Transit board state the reply also has `transit` (one row per MBTA direction he follows with its next departures, live or from the timetable, `src/mbta.js`; optional secret MBTA_API_KEY). `GET .../api/mbta/near|find|stop` find stops (near the phone, by station name, bus stop number or street address through the US Census Bureau's geocoder) and their directions (120 an hour, nothing stored). `GET /spotify/setup` is the public setup page for the Spotify app (no secrets). `GET .../spotify/signin` starts the Spotify sign-in, which comes back to `GET /spotify/callback`; `POST .../api/spotify/signout` forgets it (needs the `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET` secrets). `GET .../api/search?q=<name or number>` finds players through the PDGA REST API (at most 60 searches an hour; needs the `PDGA_USERNAME` and `PDGA_PASSWORD` secrets, results are not stored).
  - Board releases (cloud updates, see `BOARD-UPDATES.md`): `POST /admin/releases`, `POST /admin/offer`, `GET /admin/status` with `PUBLISH_TOKEN` (used by `board/tools/publish.py`; the routes do not exist without that secret), and `GET /api/board/file?v=&name=` with the board token.
  - `POST /dev/tick` and `POST /dev/scenario?id=multi|single|idle`: local testing only, when `DEV=1`.
- `src/settings.js`: the settings and their limits. Every save goes through `cleanSettings()`. Quiet hours are worked out on the server (`displayFor()`), so the board only follows `display.on` and `display.brightness`.
- `src/phases.js`: what the board shows around rounds (the owner's rules in `PHONE-FEATURES.md`): the round layout while anyone on the board plays, a cooldown with the finished scores, then the results page or the idle screen between rounds, and final results (or idle) after the event until midnight the day after it finished. After each refresh `notePhase()` saves a small memo (`phase_memo`: when someone last played, a copy of each finished event); `boardView()` builds the board's reply from it. Test: `node server/tests/test_phases.mjs`. Player search: `node server/tests/test_search.mjs`. Spotify: `node server/tests/test_spotify.mjs`.
- `src/settings.html`: the settings page. Plain HTML, CSS and JavaScript, built for a phone.
- `src/sources/sample.js`: made-up data from `js/data-source.js`, saved in the database between runs.
- `src/sources/pdga.js`: real scores from the PDGA Live API (set `DATA_SOURCE = "pdga"`). Every 3 hours per favorite it looks up which events they are in (private player events endpoint, URL in the `PDGA_PLAYER_EVENTS_URL` secret only). During an event's dates it loads full standings once per round (one request per event for all needed divisions), then only changes (one delta request per division) at most every 60 s while a round is underway. Before tee-off and after everyone has finished: a light ETag check every 10 minutes. After the last day: nothing. Sends If-None-Match and a descriptive User-Agent (`PDGA_USER_AGENT` to change it). Each player's finished rounds (`rounds`, to par) are written down as they finish (`seenRounds` in the saved state); a round the server never saw comes from the row's stroke totals minus that round's par, or from the event total when only one is missing. An event gets `finished` once its last round is over for every followed division. Round 11/12/13 show as SF/F/PO; round scores of 888/999 show as DNF. Progress is saved in D1 under `pdga_state`, including the request count of the last run.
- Testing PDGA locally without a live round: with `DEV=1`, run `npx wrangler dev --test-scheduled --port 8788 --persist-to .wrangler/pdga-test --var DATA_SOURCE:pdga --var PDGA_TEST_EVENT:<TournID>` (create that database first with `npx wrangler d1 execute scoreboard --local --persist-to .wrangler/pdga-test --file=schema.sql`). It treats that one event as live for every favorite. Set favorites to PDGA numbers from that event on the settings page.
- `src/store.js` and `schema.sql`: one key/value table in D1 (`settings`, `snapshot`, `sample_state`, `board_status`, `phase_memo`, `pdga_state`, release keys).
- Secrets (`SETTINGS_TOKEN`, `BOARD_TOKEN`, later the PDGA credentials) live in `.dev.vars` locally and in Cloudflare secrets when published, never in the repo.
