# Disc golf LED scoreboard simulator

Browser simulator for a 128x64 LED scoreboard (two chained 64x64 HUB75 panels on an Adafruit Matrix Portal S3). Open `index.html` in a browser; no build step, works from `file://`.

All events and players are made up. Nothing here contacts pdga.com or any other site.

## Files
- `js/data-source.js`: sample data and the snapshot shape. Replace this file with an approved feed later; nothing else needs to change.
- `js/font.js`: 3x5 bitmap font (4 px advance, 32 characters per line) and a BDF exporter.
- `js/display.js`: 128x64 framebuffer with pixel, rectangle, text and bitmap drawing, plus the LED-look canvas renderer.
- `js/screens.js`: leaderboard and idle layouts, with the pixel map in the header comment.
- `js/app.js`: fetch, page cycling and controls.

## Implementation
- Layouts only use the framebuffer primitives, so they can be ported to CircuitPython `displayio` (or `framebufferio` with `rgbmatrix`) line by line.
- "Download font (BDF)" writes `scoreboard-3x5.bdf`, loadable with `adafruit_bitmap_font.bitmap_font.load_font()` on the board.
- One mixed list of followed players, sorted by place in their own event, six per page, cycling every 8 seconds. Each row starts with a 3-letter event code in the event's color.
- Header: when a page holds one event, its name and round; when it holds several, a legend of codes and rounds (for example `CRO R2  LSC R1`).
- Scores to par: green under, white for E, red over.
- A live event stays on the board between rounds, showing final round results (F in the holes column). The idle screen shows when no followed player is at a live event.
