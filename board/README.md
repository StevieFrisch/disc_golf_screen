# Board software (CircuitPython, Matrix Portal S3)

The code that will run on the board. `board-sim.html` in the repo root is the same software
running in a browser ("web-v9"); this code must behave and draw exactly like it.

Being built in steps:

1. Font and pixel drawing (done): `lib/font3x5.py`, `lib/pixels.py`, with a pixel-by-pixel test.
2. Screens (done): event pages, idle screen, loading screen: `lib/screens.py`, with a pixel-by-pixel test.
3. Check-in and main loop (done): `code.py`, `lib/board_app.py`, `lib/checkin.py`, tested on the laptop.
4. Hardware day (done): `lib/test_pattern.py`, `tools/copy_to_board.py`, and the guide on `hardware-day.html`.
5. Version 2 (done): every layout (Scores, Highlights, One list), page reports for the phone's live mirror, page timing that never drifts.
6. Version 3 (done, "py-v3"): the Results layout (between rounds and after the event; the server picks it), and the Game of Life idle screen (`lib/life.py`, checked by `tests/test_life.py`).
7. Version 4 (done, "py-v4"): the Spotify "now playing" screen in the Spotify board state (`draw_spotify` in `lib/screens.py`, checked by `tests/test_screens.py`; the board moves the progress bar itself between check-ins).
8. Version 5 (done, "py-v5"): faster check-ins when the server asks (`display.checkinSeconds`, never under 5 s; the server asks for 5 s in the Spotify state), plus one just after a playing song should end.
16. Version 13 (done, "py-v13"): the Clock board state (`draw_clock`, `clock_state`; seven styles).
17. Version 14 (done, "py-v14"): eight more idle animations with a clock in each (`lib/idles.py`: night, rain, warp, fish, fire, snake, maze, ants), drawn by changes only; reported as `anim:<name>:<seed>:<tick>`. `python3 board/tests/test_idles.py` compares them with `js/idles.js`.
18. Version 15 (done, "py-v15"): the Weather board state (`draw_weather`, `weather_page`; nine layouts, icons in `lib/wxicons.py` generated from `js/wxicons.js` by `node board/tools/make_icons.js`; a degree sign in the font).
19. Version 16 (done, "py-v16"): the weather layout for rain or snow this hour (`precip`: 15-minute steps for 2 hours, `WEATHER_CLOCK`).
20. Version 17 (done, "py-v17"): nothing lit behind text, after the owner saw the real panels (2026-12-16): no header bands (event names in the event's color), no row stripes, Spotify and Transit headers on black, route badges as colored text (`badge_color`), the platform view without its band, wall tiles and floor (and its train without wheels, roof line, door panels or door windows), word and edge clocks without their unlit parts, binary clock off bits as one dot, the weather graph without its fill, the scene's ground a line, no weekend band, the night skyline as an outline, the aquarium's sand one row of grains.
15. Version 12 (done, "py-v12"): Transit "One train": the line strip or the platform (`draw_transit_one`, `transit_one_state`; full redraws while a train moves).
14. Version 11 (done, "py-v11"): a Transit row can combine lines (each departure brings its own badge); optional next two departures per row ("3, 12 MIN"); the live icon can be switched off (color only).
13. Version 10 (done, "py-v10"): Transit shows one row per followed direction (its next departure; starred rows first when more than 6, in his order or soonest on top), live times white with the live icon, timetable times gray.
12. Version 9 (done, "py-v9"): the MBTA Transit screen (layout A: one list, soonest first, counting down between check-ins; only changed rows are redrawn).
11. Version 8 (done, "py-v8"): without a cover, titles too wide for 2x go on two lines again (only the second scrolls, if still too wide), and the record sits over the right end of the bar.
10. Version 7 (done, "py-v7"): a small turning record in the bottom right of the Spotify screen without a cover.
9. Version 6 (done, "py-v6"): the album cover on the Spotify screen (downloaded once per album from `/api/board/art`), and scrolling for text too wide for its space; only the parts that change are redrawn.
6. Cloud updates (done, not yet on hardware): the starter (`boot.py`, `code.py`, `lib/updater.py`) runs
   the current release and goes back to the last working one if a new one fails. Design and
   decisions: `BOARD-UPDATES.md` in the repo root.

## Files

- `lib/font3x5.py`: the 3x5 font. Generated from `js/font.js`; do not edit. After changing the
  font, run `node board/tools/make_font.js` from the repo root.
- `lib/pixels.py`: drawing (pixels, rectangles, text) in the same way as `js/display.js`.
- `lib/screens.py`: every layout (Scores event pages, Highlights, One list, Results), idle and loading screens, from `js/screens.js`.
  A change to those screens in `js/screens.js` must be made here too.
- `lib/board_app.py`: the main loop and its rules (check-in every 60 s, page timing, keep scores on
  failure, restart after 5 failures in a row, layout fallback). No hardware code, so the laptop and
  tests run exactly what the board runs.
- `lib/checkin.py`: the request to the server (`/api/board?fw=py-v9&rssi=...&rel=...` with the board
  token) and release file downloads.
- `lib/app.py`: hardware setup (panels, Wi-Fi, watchdog), the 10 frames a second loop, and the
  update hooks (install after a check-in, trial timer). Run by the starter as `versions/<n>/app.py`.
- Starter, only ever changed over USB: `boot.py` (UP held at power-on = laptop mode, else the
  board may write to its drive), `code.py` (runs the current release, rolls back a failing one),
  `lib/updater.py` (download, check, install, trial, roll back, reports).
- A release is every file in `lib/` except `updater.py`. On the board: `versions/0/` (copied over
  USB) and `versions/<n>/` (from the cloud), with `versions/state.json`.
- `settings.toml.example`: copy to `settings.toml` on the board and fill in. Never commit it.
- `lib/test_pattern.py`: the hardware-day test screens (same pixels as `js/test-pattern.js`). With
  `TEST_PATTERN = 1` in settings.toml, `code.py` shows them instead of the scoreboard.
- `tools/copy_to_board.py`: `--make-settings` creates `board/settings.toml` (production address and
  token; add the Wi-Fi), then a plain run copies everything to the CIRCUITPY drive (board in
  laptop mode: hold UP while plugging in); `--test-pattern on|off` switches modes.
- `tools/publish.py`: publishes `lib/` as a new release (runs the tests first; asks "now" or
  "idle" and for patch notes). `--production` for the real server, `--back-to N`, `--status`.
- `tools/try_updates.py`: the whole update flow against the local server with a folder as the
  board's drive (publish, install, trial, broken release rolling back, idle waiting, going back).
- `tools/`, `tests/`: for the laptop only; they do not go on the board.

## Run it on the laptop

With the local server running (`cd server && npm run dev`):

```
python3 board/tools/run_on_laptop.py --checkin 10
```

Then open http://127.0.0.1:8766/board-sim.html?source=python. The page shows the Python board's
pixels, its debug information, and "Same as browser": how many of its frames are identical to
what the browser code draws for the same data. `--checkin 10` checks in every 10 s instead of 60
so changes show sooner. To watch failures and the restart after 5 in a row:

```
curl -X POST "http://127.0.0.1:8770/network?down=1"
curl -X POST "http://127.0.0.1:8770/network?down=0"
```

## To check on hardware day

Written before the hardware arrived; not yet run on a Matrix Portal S3.

- Follow `hardware-day.html`: install CircuitPython, add the libraries, copy with
  `copy_to_board.py --test-pattern on`, compare the six test screens with the page.
- Libraries on the board (Libraries): `adafruit_requests` and `adafruit_connection_manager` from the
  CircuitPython library bundle for the installed version, in `CIRCUITPY/lib`.
- Pin names and the address E line for 64x64 panels; panel order (left/right) and colors (some
  panels swap red, green, blue).
- Drawing speed: the serial console prints "draw ms" once a minute. Event pages draw once, but the
  idle animation redraws 10 times a second and may be too slow in pure Python.
- Brightness: colors are scaled in software; very dim settings can go black (see board-sim.html `?bits=`).
- HTTPS to the Cloudflare server and the watchdog timeout.
- Cloud updates: that `board.BUTTON_UP` exists and reads low when pressed (laptop mode), that
  `storage.remount` in `boot.py` lets the code write, that `hashlib` or `binascii.crc32` exists
  (the updater checks every file with one of them), and one real update (`publish.py --production`).

## Test

From the repo root (needs Node and Python 3):

```
python3 board/tests/test_pixels.py
python3 board/tests/test_screens.py
python3 board/tests/test_life.py
python3 board/tests/test_loop.py
python3 board/tests/test_patterns.py
python3 board/tests/test_updates.py
python3 board/tests/test_flash_test.py
python3 board/tests/test_app_start.py
```

`test_updates.py` checks every update rule with a temporary folder as the board's drive. `test_app_start.py` runs `lib/app.py` with stand-in CircuitPython modules and checks that nothing touches the drive while the panels run (2026-12-17). `test_flash_test.py` checks the flash write test (`lib/flash_test.py`, `tools/copy_to_board.py --flash-test on`). With the
local server running, `python3 board/tools/try_updates.py` walks through the whole flow for real.

`test_pixels.py` draws the scenes in `tests/scenes.json` with the browser code and with `pixels.py`,
both into plain RGB and into a displayio-style Bitmap + Palette, and fails on any differing pixel.

`test_screens.py` builds snapshots in `tests/js_screens.js` (hand-made edge cases plus the sample
data through whole tournaments), draws every page, all 80 idle animation frames and the loading
screen with both `js/screens.js` and `screens.py`, and fails on any difference in page order or
pixels. It also checks event name trimming on a list of real-style names.
