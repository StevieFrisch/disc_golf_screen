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

- While updating: the board keeps showing scores during the download; only the restart blanks
  the screen for a few seconds.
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

## To check on hardware day

UP button pin and level, `storage.remount` in boot.py, `hashlib` or `binascii.crc32` on the board,
and one real update (steps on `hardware-day.html`).
