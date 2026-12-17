# Board updates over the cloud: design (built 2026-12-15, not yet on hardware)

New board code (screens, a new screensaver, layouts, fixes) reaches the board through the
server, so nobody has to plug it into a laptop at the friend's house. Designed with the owner
step by step. Must be on the board before it is gifted: an updater cannot be added remotely.

## Decided (2026-12-15)

- Publishing: one command on the owner's laptop, in this folder. It runs the board tests first
  and refuses to publish if any fail. Only the owner can publish; nothing on the phone pages.
- When the board installs: the owner chooses for each release, "now" (at the next check-in,
  whatever is on screen) or "when idle" (only when no live round is on screen; otherwise it
  waits until the round ends).
- If a new version fails (crashes, or cannot reach the server within a few minutes of
  starting): the board restores the last working version, keeps running, and reports
  "v7 failed, back on v6" at its next check-in. It does not try v7 again; the owner publishes
  a newer version.
- Laptop access: hold the UP button while plugging the board in. It then stays off the network
  and the laptop can write to it over USB. Otherwise it starts normally and can update itself.

- While updating: the board keeps showing scores during the download (into memory); the panels
  go dark while the files are written and through the restart (changed 2026-12-17, see below).
- Patch notes: a section on the phone page. When publishing, the command asks for a title and
  a few lines (for example "New screensaver" / "A disc now flies across the screen at night");
  they can be left empty for small fixes, and then nothing new shows on his page.
- A release appears in the patch notes only once the board has installed it and is running it.
  Failed, rolled back or waiting releases never show.
- Patch notes layout: the newest release's notes open with its date; older ones folded under
  "Earlier updates".
- Status for the owner (installed, waiting, failed and rolled back): in the mirror page's debug
  panel, next to the board's software version.
- Going back on purpose: a command such as `publish --back-to v6`; the server offers v6 again
  as the newest, with the same install rules.
- What an update can change: all of the board's own code (screens, loop, check-in, test
  pattern, font). Never the starter (rollback), `settings.toml` (Wi-Fi, token) or the Adafruit
  libraries; those change only over USB.

## How it works (plan)

1. The laptop command sends the board's code files to the server, which stores them in D1 with
   a version number and a fingerprint (hash) of each file.
2. The board's check-in reply names the newest version. The board downloads the files into a
   separate folder, checks every fingerprint, then switches over and restarts.
3. A small starter (`boot.py` and a tiny `code.py`) is never updated over the cloud. It runs the
   current version, notices failures and puts back the last working version.
4. CircuitPython itself (the board's operating system) is still updated over USB, rarely.

## Built (2026-12-15)

- Board: `board/boot.py`, `board/code.py`, `board/lib/updater.py` (the starter), `board/lib/app.py`
  (the program, run as `versions/<n>/app.py`). Trial rules: passes at the first working check-in;
  fails on a crash, a restart before that check-in, or no check-in within 5 minutes with Wi-Fi
  (20 minutes overall, so the friend's Wi-Fi being down is not blamed on the release). A download
  problem is not a failure: it is retried every 10 minutes. The two newest working versions stay
  on the board.
- Server: `server/src/releases.js`, routes `/admin/releases`, `/admin/offer`, `/admin/status`
  (PUBLISH_TOKEN; hidden without it) and `/api/board/file` (board token). Check-in reply carries
  `update`; the board sends `rel` and `upd`.
- Laptop: `board/tools/publish.py`, `board/tools/try_updates.py`; tests in
  `board/tests/test_updates.py`.
- Production needs PUBLISH_TOKEN as a Cloudflare secret (and in
  `server/PRODUCTION-SECRETS.local.md`) before the first publish.

## Panels off for flash access (2026-12-17)

On the real board, reading or writing the flash just after the panels start (or while they run)
restarted the chip with a watchdog reset: about 3 in 4 starts, and most updates. So:

- `app.py` reads settings.toml, loads its libraries and sets up the network before it starts the
  panels, and reads nothing from the drive after that.
- The updater downloads a release into memory with the panels on, then calls `before_flash()`
  (the app's `panels_off`) before any write; the same before saving its state, cleaning up old
  versions or going back to the last working one.
- The app turns the panels back on after a check-in that wrote something, unless it is switching
  versions; `switch_version` and the restart after failed check-ins turn them off first, so the
  next program loads its code with the panels off. `code.py` turns them off as its first step
  (a program restart keeps the old panels running) and before it records a crash.
- "Off" means the RGBMatrix is shut down (`deinit()`), not just the display released: on the
  board `displayio.release_displays()` alone left the matrix holding its pins (a new one failed
  with "MTX_CLK in use") and probably still refreshing. Release 8 had that bug (dark after an
  install until the 5-failed-check-ins restart); fixed in the next release.
- The program's watchdog cannot be stopped on the board (`deinit()` raises), and starting it a
  second time in the same program raises IDFError; a program reload resets it.
- Tests: `board/tests/test_updates.py` (download before any write) and
  `board/tests/test_app_start.py` (app.py with stand-in CircuitPython modules: the order of
  settings, imports, panels, downloads and writes).

## Update screen (2026-12-17)

For 10 seconds the board shows what happened: UPDATE INSTALLED (at the check-in where the trial
passes), UPDATE FAILED (from the start of the release it went back to) or DOWNLOAD FAILED (right
after it), with the release, the reason and a few diagnostics. Details in CLAUDE.md ("Update screen").

## To check on hardware day

UP button pin and level, `storage.remount` in boot.py, `hashlib` or `binascii.crc32` on the board,
and one real update (steps on `hardware-day.html`).
