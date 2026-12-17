"""
Flash write test (2026-12-17): do file writes while the panels run restart the board?

Overnight (2026-12-17), the board ran 7.5 hours on every screen without a single restart, but
every cloud update met a chip watchdog reset (during the download, or after switching to the new
version before its first check-in). An update is the only time the board writes to its flash.
This test writes files the way the updater does (write, read back, delete older ones, save a
small state file) in phases that turn the suspects on one at a time:

  A   WRITE ONLY          panels off, Wi-Fi off, writes
  E   PANELS+NET          panels on, downloads release files from the server, no writes
  B   PANELS+WRITE        panels on, Wi-Fi off, writes
  C   NET+WRITE           panels off, downloads and writes
  D   INSTALL             panels on, downloads and writes (what an update used to do)
  E2, B2                  E and B again, so one unlucky run does not decide it

The program's watchdog is on (120 s, fed every cycle) in every phase, as in the scoreboard: on the
board it cannot be stopped once started (deinit raises), and starting it again in the same program
raises IDFError, so it is started once per start of the test.

Each phase runs CYCLES cycles or MAX_S seconds. A restart ends its phase: the next start records
it (reset reason, and about how many cycles it got through, from the files on the drive) and goes
on with the next phase. Progress is kept in microcontroller.nvm, written only while the panels are
off. The panels show the phase while it runs and all results at the end; the serial console gets
every cycle.

On: `python3 board/tools/copy_to_board.py --flash-test on` (FLASH_TEST = "<run id>" in the
board's settings.toml; a new id starts a new run). Off: `--flash-test off`.
"""

import json
import os
import time

MAGIC = b"FT1"
CYCLES = 120
MAX_S = 150
FOLDER = "ftest"
UNKNOWN = 0xFFFF  # cycles not known (a phase without writes that restarted)

# id, label, panels, network, writes
PHASES = (
    ("A", "WRITE ONLY", False, False, True),
    ("E", "PANELS+NET", True, True, False),
    ("B", "PANELS+WRITE", True, False, True),
    ("C", "NET+WRITE", False, True, True),
    ("D", "INSTALL", True, True, True),
    ("E2", "PANELS+NET AGAIN", True, True, False),
    ("B2", "PANELS+WRITE AGAIN", True, False, True),
)
# The release's files, biggest first (sizes of release 7), downloaded or imitated in turn.
FILES = (("screens.py", 79047), ("board_app.py", 26452), ("idles.py", 21218), ("wxicons.py", 16050),
         ("app.py", 13482), ("test_pattern.py", 6741), ("life.py", 6567), ("checkin.py", 5748),
         ("pixels.py", 5594), ("font3x5.py", 1658))

NOT_RUN, OK, RESET, SKIPPED, ERROR = 0, 1, 2, 3, 4
REASONS = ("?", "POWER_ON", "WATCHDOG", "SOFTWARE", "BROWNOUT", "RESET_PIN", "RELOAD", "UNKNOWN",
           "DEEP_SLEEP_ALARM", "RESCUE_DEBUG")
SHORT = {"WATCHDOG": "WD", "BROWNOUT": "BROWN", "SOFTWARE": "SW", "POWER_ON": "PWR", "RESET_PIN": "PIN"}

WHITE = (235, 235, 235)
AMBER = (255, 170, 40)
GREEN = (40, 220, 60)
RED = (255, 50, 40)
GRAY = (120, 120, 120)

HEAD = 16  # nvm: MAGIC, run id (4), phase index, phase running; then 4 bytes per phase
SIZE = HEAD + 4 * len(PHASES)


def run_id_of(value):
    """The FLASH_TEST setting as a run id (0: off)."""
    try:
        return int(str(value).strip()) & 0xFFFFFFFF
    except ValueError:
        return 1 if value else 0


class Progress:
    """Where the test is, kept in microcontroller.nvm across restarts."""

    def __init__(self, nvm, run_id):
        self.nvm = nvm
        b = bytes(nvm[0:SIZE])
        self.fresh = b[0:3] != MAGIC or int.from_bytes(b[3:7], "big") != run_id
        if self.fresh:
            b = MAGIC + run_id.to_bytes(4, "big") + bytes(SIZE - 7)
        self.b = bytearray(b)
        if self.fresh:
            self.save()

    def save(self):
        self.nvm[0:SIZE] = bytes(self.b)

    @property
    def phase(self):
        return self.b[7]

    @property
    def running(self):
        return self.b[8] == 1

    def start(self, i):
        self.b[7] = i
        self.b[8] = 1
        self.save()

    def finish(self, i, status, cycles, reason=None):
        o = HEAD + 4 * i
        self.b[o] = status
        self.b[o + 1] = REASONS.index(reason) if reason in REASONS else 0
        cycles = min(cycles, UNKNOWN)
        self.b[o + 2] = cycles >> 8
        self.b[o + 3] = cycles & 255
        self.b[7] = i + 1
        self.b[8] = 0
        self.save()

    def result(self, i):
        o = HEAD + 4 * i
        return self.b[o], REASONS[self.b[o + 1]] if self.b[o + 1] < len(REASONS) else "?", (self.b[o + 2] << 8) | self.b[o + 3]


def _join(root, *parts):
    return "/".join([root.rstrip("/")] + list(parts))


def _exists(path):
    try:
        os.stat(path)
        return True
    except OSError:
        return False


def _clear(root):
    folder = _join(root, FOLDER)
    if not _exists(folder):
        return
    for name in os.listdir(folder):
        os.remove(folder + "/" + name)
    os.rmdir(folder)


def _cycles_on_disk(root):
    """About how many write cycles the interrupted phase got through: its newest file's number."""
    best = 0
    try:
        for name in os.listdir(_join(root, FOLDER)):
            if name.startswith("c") and name.endswith(".bin"):
                try:
                    best = max(best, int(name[1:-4]))
                except ValueError:
                    pass
    except OSError:
        pass
    return best


def _write_like_updater(folder, n, data):
    """One cycle of what the updater does: write a file, read it back, delete an old one, save state."""
    path = folder + "/c%d.bin" % n
    with open(path, "wb") as out:
        out.write(data)
    with open(path, "rb") as back:
        if back.read() != bytes(data):
            raise ValueError("cycle %d: wrote wrong bytes" % n)
    old = folder + "/c%d.bin" % (n - 4)
    if _exists(old):
        os.remove(old)
    new = folder + "/state.new"
    with open(new, "w") as f:
        json.dump({"cycle": n, "size": len(data)}, f)
    if _exists(folder + "/state.json"):
        os.remove(folder + "/state.json")
    os.rename(new, folder + "/state.json")


def result_lines(progress):
    rows = []
    for i, ph in enumerate(PHASES):
        status, reason, cycles = progress.result(i)
        n = "?" if cycles == UNKNOWN else str(cycles)
        if status == OK:
            text, color, full = "OK " + n, GREEN, "OK after %s cycles" % n
        elif status == RESET:
            text = "RESET %s %s" % (n, SHORT.get(reason, reason[:3]))
            color, full = RED, "RESTARTED (%s) after about %s cycles" % (reason, n)
        elif status == SKIPPED:
            text, color, full = "SKIP", GRAY, "skipped"
        elif status == ERROR:
            text, color, full = "ERROR " + n, AMBER, "stopped by an error after %s cycles (see the console)" % n
        else:
            text, color, full = "-", GRAY, "not run"
        rows.append((ph[0], ph[1], text, color, full))
    return rows


def run(run_id, nvm, why, make_panels, release_panels, radio, new_fetch, watchdog, release=7,
        root="/", log=print, clock=time.monotonic, sleep=time.sleep, forever=True):
    """
    run_id: from FLASH_TEST. nvm: microcontroller.nvm. why: this start's reset reason.
    make_panels(): turns the panels on, returns (display, fb). release_panels(): turns them off.
    radio(on): Wi-Fi off, or on and connected. new_fetch(): a fresh fetch(version, name) -> bytes.
    watchdog: (arm, feed): started once here, fed every cycle and while showing the results.
    Returns the Progress when forever is False (laptop tests).
    """
    arm, feed = watchdog[0], watchdog[1]
    release_panels()  # nvm and the test folder are only written with the panels off
    progress = Progress(nvm, run_id)
    log("FLASH TEST run %d, started after %s%s" % (run_id, why, " (new run)" if progress.fresh else ""))
    if progress.running:
        i = progress.phase
        cycles = _cycles_on_disk(root) if PHASES[i][4] else UNKNOWN
        progress.finish(i, RESET, cycles, why)
        log("FLASH TEST phase %s RESTARTED the board (%s) after about %s cycles" % (
            PHASES[i][0], why, "?" if cycles == UNKNOWN else cycles))
    if progress.phase < len(PHASES):
        arm()

    while progress.phase < len(PHASES):
        i = progress.phase
        pid, label, panels, network, writes = PHASES[i]
        _clear(root)
        feed()
        progress.start(i)
        log("FLASH TEST phase %s %s: panels %s, Wi-Fi %s, writes %s" % (
            pid, label, "on" if panels else "off", "on" if network else "off", "yes" if writes else "no"))
        status, cycles = _phase(i, make_panels, release_panels, radio, new_fetch, feed, release, root, log, clock)
        release_panels()
        progress.finish(i, status, cycles)
        log("FLASH TEST phase %s: %s" % (pid, result_lines(progress)[i][4]))

    _clear(root)
    log("FLASH TEST DONE")
    for pid, label, _, _, full in result_lines(progress):
        log("  %-3s %-19s %s" % (pid, label, full))
    display, fb = make_panels()
    _show_results(display, fb, progress)
    if not forever:
        return progress
    while True:
        try:
            feed()  # only if it was started (a run that was already done never starts it)
        except Exception:  # noqa: BLE001
            pass
        sleep(10)


def _phase(i, make_panels, release_panels, radio, new_fetch, feed, release, root, log, clock):
    pid, label, panels, network, writes = PHASES[i][:5]
    folder = _join(root, FOLDER)
    blob = None
    if writes:
        os.mkdir(folder)
        if not network:
            blob = bytearray(FILES[0][1])
            pattern = bytes(range(256))
            for k in range(0, len(blob), 256):
                blob[k:k + 256] = pattern[:len(blob) - k]
    display = fb = None
    cycles = 0
    try:
        radio(network)
        fetch = new_fetch() if network else None
        if panels:
            display, fb = make_panels()
        started = clock()
        while cycles < CYCLES and clock() - started < MAX_S:
            name, size = FILES[cycles % len(FILES)]
            t0 = clock()
            if network:
                data = fetch(release, name)
                if len(data) != size:
                    log("  %s %d: %s is %d bytes (expected %d)" % (pid, cycles, name, len(data), size))
            else:
                blob[0] = cycles & 255
                data = memoryview(blob)[:size]
            if writes:
                _write_like_updater(folder, cycles + 1, data)
            cycles += 1
            feed()
            log("  %s %d %s %d B %d ms" % (pid, cycles, "wrote" if writes else "fetched", len(data),
                                           int((clock() - t0) * 1000)))
            if display is not None:
                _show_phase(display, fb, i, cycles, int(clock() - started))
            data = None
        return OK, cycles
    except Exception as err:  # noqa: BLE001 - the test goes on with the next phase
        log("  %s stopped by %s: %s" % (pid, type(err).__name__, err))
        return ERROR, cycles


def _show_phase(display, fb, i, cycles, seconds):
    pid, label = PHASES[i][:2]
    fb.clear()
    fb.draw_text("FLASH TEST", 1, 2, WHITE)
    fb.draw_text_right("PHASE %d OF %d" % (i + 1, len(PHASES)), 126, 2, GRAY)
    fb.draw_text(pid + " " + label, 1, 14, AMBER)
    fb.draw_text("CYCLE %d OF %d" % (cycles, CYCLES), 1, 26, WHITE)
    fb.draw_text("%d S" % seconds, 1, 36, GRAY)
    fb.draw_text("LEAVE IT RUNNING", 1, 52, GRAY)
    display.refresh(minimum_frames_per_second=0)


def _show_results(display, fb, progress):
    fb.clear()
    fb.draw_text("FLASH TEST DONE", 1, 1, WHITE)
    y = 9
    for pid, label, text, color, _ in result_lines(progress):
        fb.draw_text(fb.fit(pid + " " + label, 127 - fb.text_width(text) - 4), 1, y, GRAY)
        fb.draw_text_right(text, 126, y, color)
        y += 8
    display.refresh(minimum_frames_per_second=0)
