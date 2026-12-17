"""
Tests the flash write test (board/lib/flash_test.py) on the laptop: a temporary folder as the
board's drive, a fake nvm, fake panels, Wi-Fi and watchdog, a fake clock, and restarts imitated
by an exception the test cannot catch, after which the run starts again like the board would.
Each test is one rule. Run from the repo root:  python3 board/tests/test_flash_test.py
"""
import os
import shutil
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.join(ROOT, "board", "lib"))

import flash_test as ft  # noqa: E402
import pixels  # noqa: E402

IDS = [p[0] for p in ft.PHASES]


class Restart(BaseException):
    """The chip restarting: nothing in the program catches it."""


class Board:
    def __init__(self, restart_at=None, fetch_error_at=None, disarm_works=True, sizes=None, tick=0.1):
        self.root = tempfile.mkdtemp(prefix="flash-test-")
        self.nvm_bytes = bytearray(8192)
        self.panels_on = False
        self.nvm_writes_with_panels_on = 0
        self.radio_on = None
        self.armed = False
        self.feeds = []  # (phase id, armed)
        self.arms = []
        self.log_lines = []
        self.now = 0.0
        self.tick = tick
        self.restart_at = dict(restart_at or {})  # phase id -> cycle at which the chip restarts
        self.fetch_error_at = dict(fetch_error_at or {})
        self.disarm_works = disarm_works
        self.sizes = sizes or dict(ft.FILES)
        self.radio_by_phase = {}
        self.fetches = {}
        self.panels_by_phase = {}
        self.shown = None
        board = self

        class Nvm:
            def __getitem__(self, k):
                return board.nvm_bytes[k]

            def __setitem__(self, k, v):
                if board.panels_on:
                    board.nvm_writes_with_panels_on += 1
                board.nvm_bytes[k] = v

        self.nvm = Nvm()

    def phase(self):
        return ft.PHASES[self.nvm_bytes[7]][0]

    # ---- what app.py passes in ----

    def make_panels(self):
        self.panels_on = True
        self.panels_by_phase[self.phase() if self.nvm_bytes[8] else "results"] = True
        fb = pixels.Framebuffer(128, 64, canvas=pixels.RGBCanvas(128, 64))
        board = self

        class Display:
            def refresh(self, minimum_frames_per_second=0):
                board.shown = fb

        return Display(), fb

    def release_panels(self):
        self.panels_on = False

    def radio(self, on):
        self.radio_on = on
        self.radio_by_phase[self.phase()] = on

    def new_fetch(self):
        def fetch(version, name):
            assert self.radio_on, "fetched with Wi-Fi off"
            pid = self.phase()
            done = self.fetches.get(pid, 0)
            self.fetches[pid] = done + 1
            if self.fetch_error_at.get(pid) == done + 1:
                raise OSError("connection reset")
            if self.restart_at.get(pid) == done + 1 and not ft.PHASES[self.nvm_bytes[7]][4]:
                raise Restart()
            return bytes(self.sizes[name])
        return fetch

    def arm(self):
        self.armed = True
        self.arms.append(self.phase())

    def feed(self):
        self.feeds.append((self.phase() if self.nvm_bytes[7] < len(ft.PHASES) else 'done', self.armed))

    def disarm(self):
        if self.disarm_works:
            self.armed = False
        return self.disarm_works

    def clock(self):
        self.now += self.tick
        return self.now

    # ---- running it ----

    def start(self, run_id, why):
        """One start of the board: runs until the test is done or the chip restarts."""
        self.panels_on = False  # a chip reset turns the panels off
        self.armed = False
        self.feeds = []
        try:
            return ft.run(run_id, self.nvm, why, self.make_panels, self.release_panels, self.radio, self.new_fetch,
                          (self.arm, self.feed, self.disarm), release=7, root=self.root,
                          log=self.log_lines.append, clock=self.clock, forever=False)
        except Restart:
            return None

    def run_to_end(self, run_id=1234, first_why="POWER_ON", why_after="WATCHDOG", most=10):
        why = first_why
        for _ in range(most):
            res = self.start(run_id, why)
            if res is not None:
                return res
            why = why_after
        raise AssertionError("the test never finished")

    def results(self, progress):
        return {ft.PHASES[i][0]: progress.result(i) for i in range(len(ft.PHASES))}

    def close(self):
        shutil.rmtree(self.root, ignore_errors=True)


def restart_inside_writes(board):
    """Patch the writes so a restart can come right after a given cycle's file is on the drive."""
    real = ft._write_like_updater

    def write(folder, n, data):
        real(folder, n, data)
        if board.restart_at.get(board.phase()) == n:
            raise Restart()
    ft._write_like_updater = write
    return real


# ---------- rules ----------

def without_restarts_every_phase_passes():
    b = Board()
    try:
        r = b.results(b.run_to_end())
        for pid in IDS:
            assert r[pid][0] == ft.OK and r[pid][2] == ft.CYCLES, (pid, r[pid])
        assert not os.path.exists(os.path.join(b.root, ft.FOLDER)), "the test folder is left behind"
        assert any("FLASH TEST DONE" in line for line in b.log_lines)
    finally:
        b.close()


def phases_turn_on_what_they_say():
    b = Board()
    try:
        b.run_to_end()
        assert b.radio_by_phase == {"A": False, "E": True, "B": False, "C": True, "D": True, "E2": True, "B2": False}, \
            b.radio_by_phase
        assert set(k for k in b.panels_by_phase if k != "results") == {"E", "B", "D", "E2", "B2"}, b.panels_by_phase
    finally:
        b.close()


def the_watchdog_starts_once_per_start_and_is_fed_in_every_phase():
    b = Board(restart_at={"B": 7, "D": 3})
    real = restart_inside_writes(b)
    try:
        b.run_to_end()
        assert b.arms == ["A", "C", "E2"], "once per start, before its first phase: %s" % b.arms
        fed = set(pid for pid, _ in b.feeds)
        assert {"E2", "B2"} <= fed, fed
    finally:
        ft._write_like_updater = real
        b.close()


def nvm_is_only_written_with_the_panels_off():
    for restart in ({}, {"B": 7, "D": 3}, {"E": 5}):
        b = Board(restart_at=restart)
        real = restart_inside_writes(b)
        try:
            b.run_to_end()
            assert b.nvm_writes_with_panels_on == 0, (restart, b.nvm_writes_with_panels_on)
        finally:
            ft._write_like_updater = real
            b.close()


def a_restart_is_recorded_with_its_reason_and_cycles():
    b = Board(restart_at={"B": 7, "D": 3})
    real = restart_inside_writes(b)
    try:
        r = b.results(b.run_to_end())
        assert r["B"] == (ft.RESET, "WATCHDOG", 7), r["B"]
        assert r["D"] == (ft.RESET, "WATCHDOG", 3), r["D"]
        for pid in ("A", "E", "C", "E2", "B2"):
            assert r[pid][0] == ft.OK, (pid, r[pid])
        lines = [row[2] for row in ft.result_lines(ft.Progress(b.nvm, 1234))]
        assert lines[IDS.index("B")] == "RESET 7 WD", lines
    finally:
        ft._write_like_updater = real
        b.close()


def a_restart_in_a_phase_without_writes_has_unknown_cycles():
    b = Board(restart_at={"E": 5})
    try:
        r = b.results(b.run_to_end())
        assert r["E"] == (ft.RESET, "WATCHDOG", ft.UNKNOWN), r["E"]
        assert ft.result_lines(ft.Progress(b.nvm, 1234))[IDS.index("E")][2] == "RESET ? WD"
        assert r["B"][0] == ft.OK
    finally:
        b.close()


def an_error_ends_only_its_phase():
    b = Board(fetch_error_at={"C": 4})
    try:
        r = b.results(b.run_to_end())
        assert r["C"] == (ft.ERROR, "?", 3), r["C"]
        assert r["B"][0] == ft.OK and r["D"][0] == ft.OK, r
    finally:
        b.close()


def a_finished_run_only_shows_its_results_and_a_new_run_id_starts_over():
    b = Board(restart_at={"B": 2})
    real = restart_inside_writes(b)
    try:
        b.run_to_end(run_id=1)
        b.restart_at = {}
        b.log_lines = []
        b.arms = []
        again = b.results(b.start(1, "POWER_ON"))
        assert again["B"][0] == ft.RESET, "a power cycle after the end must not run it again"
        assert not any(" 1 wrote " in line for line in b.log_lines), "phases ran again"
        assert b.arms == [], "nothing to run: the watchdog is not started"
        fresh = b.results(b.run_to_end(run_id=2))
        assert fresh["B"][0] == ft.OK, fresh
    finally:
        ft._write_like_updater = real
        b.close()


def the_screens_fit_the_panels():
    b = Board(restart_at={"B": 117, "D": 99})
    real = restart_inside_writes(b)
    try:
        b.run_to_end()
        fb = b.shown
        canvas = fb.canvas
        lit = [(x, y) for y in range(64) for x in range(128) if any(canvas.get(x, y))]
        assert lit and max(x for x, _ in lit) <= 127 and max(y for _, y in lit) <= 63
        texts = [row[2] for row in ft.result_lines(ft.Progress(b.nvm, 1234))]
        assert "RESET 117 WD" in texts and "RESET 99 WD" in texts, texts
    finally:
        ft._write_like_updater = real
        b.close()


def a_slow_phase_ends_at_the_time_limit():
    b = Board(tick=1.0)  # four clock reads a cycle: 4 s a cycle
    try:
        r = b.results(b.run_to_end())
        cycles = r["A"][2]
        assert r["A"][0] == ft.OK and 30 <= cycles < ft.CYCLES, r["A"]
    finally:
        b.close()


TESTS = (without_restarts_every_phase_passes, phases_turn_on_what_they_say,
         the_watchdog_starts_once_per_start_and_is_fed_in_every_phase, nvm_is_only_written_with_the_panels_off,
         a_restart_is_recorded_with_its_reason_and_cycles, a_restart_in_a_phase_without_writes_has_unknown_cycles,
         an_error_ends_only_its_phase, a_finished_run_only_shows_its_results_and_a_new_run_id_starts_over,
         a_slow_phase_ends_at_the_time_limit, the_screens_fit_the_panels)


def main():
    failed = 0
    for fn in TESTS:
        try:
            fn()
        except AssertionError as err:
            failed += 1
            print("FAIL", fn.__name__, err)
    if failed:
        print("%d of %d failed" % (failed, len(TESTS)))
        sys.exit(1)
    print("%d flash test rules: all passed" % len(TESTS))


if __name__ == "__main__":
    main()
