"""
Tests the order of things in the board program (board/lib/app.py) on the laptop, with stand-ins for
the CircuitPython modules, a fake server, a fake clock and a temporary drive. The rule they check
comes from the real board (2026-12-17): reading or writing the flash just after the panels start, or
while they run, restarted the chip. So:

- everything from the drive (settings, libraries) is read before the panels start;
- the updater writes only with the panels off, a download happens with them on (picture kept);
- the panels come back on after a write, unless the board is switching versions;
- the panels are off when the program restarts into another version.

Each test is one rule. Run from the repo root:  python3 board/tests/test_app_start.py
"""
import hashlib
import importlib
import importlib.util
import json
import os
import shutil
import sys
import tempfile
import types
import zlib

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.join(ROOT, "board", "lib"))
sys.path.insert(0, HERE)

import screens  # noqa: E402
import updater  # noqa: E402
from test_loop import LIVE, player, reply  # noqa: E402


class Stop(BaseException):
    """Ends the program under test (a reload, a reset, or enough time)."""


class World:
    """Everything outside app.py: panels, drive, network, clock. Records events in order."""

    def __init__(self, settings=None):
        self.events = []
        self.panels = False
        self.pins_claimed = False
        self.violations = []
        self.now_ns = 0
        self.limit_ns = 30 * 10 ** 9
        self.settings = {"CIRCUITPY_WIFI_SSID": "home", "CIRCUITPY_WIFI_PASSWORD": "pw", "SCOREBOARD_URL": "http://server.test",
                         "BOARD_TOKEN": "secret-token", "BIT_DEPTH": 5}
        self.settings.update(settings or {})
        self.answer = reply([player(1, 1)])
        self.files = {}
        self.update_screens = []  # the facts each update screen was drawn with
        self.urls = []            # every check-in address
        self.depths = []          # the bit depth of each RGBMatrix made
        self.root = tempfile.mkdtemp(prefix="app-start-")
        os.makedirs(self.root + "/versions/0")
        with open(self.root + "/versions/0/app.py", "w") as f:
            f.write("VERSION = 0\n")
        with open(self.root + "/versions/state.json", "w") as f:
            json.dump({"current": 0, "good": 0, "trying": None, "trialBoots": 0, "failed": [], "report": None}, f)

    def note(self, what):
        self.events.append((what, self.panels))

    def flash(self, what):
        """The drive is read or written: never with the panels running."""
        self.note(what)
        if self.panels:
            self.violations.append(what)

    def done(self):
        shutil.rmtree(self.root, ignore_errors=True)

    # ---- an update the server offers ----

    def offer(self, version, files):
        meta = [{"name": n, "size": len(b), "sha256": hashlib.sha256(b).hexdigest(), "crc32": zlib.crc32(b) & 0xFFFFFFFF}
                for n, b in sorted(files.items())]
        self.files = files
        self.answer = dict(self.answer)
        self.answer["update"] = {"version": version, "mode": "now", "files": meta}


def install_fakes(w):
    """Stand-ins for the CircuitPython modules app.py imports; returns the restore function."""
    saved_modules = {k: sys.modules.get(k) for k in ("board", "displayio", "framebufferio", "microcontroller", "rgbmatrix",
                                                      "socketpool", "ssl", "supervisor", "wifi", "watchdog",
                                                      "adafruit_requests", "app")}
    saved_getenv = os.getenv

    def mod(name, **attrs):
        m = types.ModuleType(name)
        for k, v in attrs.items():
            setattr(m, k, v)
        sys.modules[name] = m
        return m

    pins = {n: n for n in ("MTX_R1", "MTX_G1", "MTX_B1", "MTX_R2", "MTX_G2", "MTX_B2", "MTX_ADDRA", "MTX_ADDRB",
                           "MTX_ADDRC", "MTX_ADDRD", "MTX_ADDRE", "MTX_CLK", "MTX_LAT", "MTX_OE")}
    mod("board", **pins)

    class Bitmap:
        def __init__(self, width, height, colors):
            self.width, self.height = width, height
            self.data = [0] * (width * height)  # RGB565 values, up to 65535

        def __setitem__(self, xy, v):
            self.data[xy[1] * self.width + xy[0]] = v

        def __getitem__(self, xy):
            return self.data[xy[1] * self.width + xy[0]]

        def fill(self, v):
            for i in range(len(self.data)):
                self.data[i] = v

    class Palette(list):
        def __init__(self, n):
            super().__init__([0] * n)

    class Group(list):
        pass

    def release_displays():
        # As on the board (2026-12-17): the display goes, but the RGBMatrix keeps its pins (and
        # may keep refreshing) until its own deinit().
        w.note("release displays")

    mod("displayio", Bitmap=Bitmap, Palette=Palette, Group=Group, TileGrid=lambda bitmap, pixel_shader: (bitmap, pixel_shader),
        release_displays=release_displays, ColorConverter=lambda input_colorspace=None, dither=False: ("converter", input_colorspace),
        Colorspace=types.SimpleNamespace(RGB565="RGB565", RGB888="RGB888"))

    class Display:
        def __init__(self, matrix, auto_refresh=True):
            self.root_group = None

        def refresh(self, minimum_frames_per_second=0):
            w.note("refresh")

    mod("framebufferio", FramebufferDisplay=Display)

    class Matrix:
        def __init__(self, **kw):
            if w.pins_claimed:
                raise ValueError("MTX_CLK in use")
            w.pins_claimed = True
            w.panels = True
            self.alive = True
            w.depths.append(kw.get("bit_depth"))
            w.note("panels on")

        def deinit(self):
            if self.alive:
                self.alive = False
                w.pins_claimed = False
                w.panels = False
                w.note("panels off")

    mod("rgbmatrix", RGBMatrix=Matrix)

    class Watchdog:
        timeout = None
        mode = None

        def feed(self):
            pass

        def deinit(self):
            self.mode = None

    def reset():
        w.note("chip reset")
        raise Stop("reset")

    mod("microcontroller", cpu=types.SimpleNamespace(reset_reason="microcontroller.ResetReason.POWER_ON", temperature=30.0),
        watchdog=Watchdog(), reset=reset, nvm=bytearray(64))

    def reload():
        w.note("reload")
        raise Stop("reload")

    mod("supervisor", runtime=types.SimpleNamespace(run_reason=0), RunReason=types.SimpleNamespace(SUPERVISOR_RELOAD=1),
        reload=reload)
    pm = types.SimpleNamespace(MIN="MIN", MAX="MAX", NONE="NONE")
    w.radio = types.SimpleNamespace(connected=True, enabled=True, ap_info=types.SimpleNamespace(ssid="home", rssi=-50), power_management="MIN")
    mod("wifi", radio=w.radio, PowerManagement=pm)
    mod("socketpool", SocketPool=lambda radio: object())
    mod("ssl", create_default_context=lambda: object())
    mod("watchdog", WatchDogMode=types.SimpleNamespace(RESET="RESET", RAISE="RAISE"))

    class Response:
        def __init__(self, status, body):
            self.status_code = status
            self.body = body
            self.content = body if isinstance(body, bytes) else body.encode()

        def json(self):
            return json.loads(self.body)

        def close(self):
            pass

    class Session:
        def __init__(self, pool, ctx):
            w.note("session made")

        def get(self, url, headers=None, timeout=None):
            if "/api/board/file?" in url:
                name = url.split("name=")[1]
                w.note("download " + name)
                return Response(200, w.files[name])
            if "/api/board/art?" in url:
                return Response(404, '{"error": "not found"}')
            w.note("check-in")
            w.urls.append(url)
            return Response(200, json.dumps(w.answer))

    # adafruit_requests: recorded when app.py imports it (a library read from the drive on the board)
    class Finder:
        def find_spec(self, name, path=None, target=None):
            if name == "adafruit_requests":
                return importlib.util.spec_from_loader(name, self)
            return None

        def create_module(self, spec):
            w.flash("import adafruit_requests")
            return mod("adafruit_requests", Session=Session)

        def exec_module(self, module):
            pass

    sys.modules.pop("adafruit_requests", None)
    finder = Finder()
    sys.meta_path.insert(0, finder)

    def getenv(name, default=None):
        w.flash("setting " + name)
        v = w.settings.get(name)
        return default if v is None else v
    os.getenv = getenv

    def restore():
        os.getenv = saved_getenv
        sys.meta_path.remove(finder)
        for k, v in saved_modules.items():
            if v is None:
                sys.modules.pop(k, None)
            else:
                sys.modules[k] = v
    return restore


class Clock:
    def __init__(self, w):
        self.w = w

    def monotonic_ns(self):
        return self.w.now_ns

    def monotonic(self):
        return self.w.now_ns / 1e9

    def sleep(self, s):
        self.w.now_ns += int(s * 1e9) + 1000000
        if self.w.now_ns > self.w.limit_ns:
            raise Stop("time")


def watch_updater(w, up):
    """Every drive access the updater makes is recorded (and must happen with the panels off)."""
    real_os = updater.os

    class Os:
        def __getattr__(self, name):
            fn = getattr(real_os, name)
            if name in ("mkdir", "remove", "rename", "rmdir", "listdir", "stat"):
                def wrapped(*a, **k):
                    w.flash(name)
                    return fn(*a, **k)
                return wrapped
            return fn

    def logging_open(path, mode="r", *a, **k):
        w.flash(("write " if "w" in mode else "read ") + os.path.basename(path))
        return open(path, mode, *a, **k)

    updater.os = Os()
    updater.open = logging_open

    def restore():
        updater.os = real_os
        del updater.open
    return restore


def run_app(w, up):
    """Runs app.main on the world until it reloads, resets or runs out of time."""
    restore = install_fakes(w)
    unwatch = watch_updater(w, up)
    real_draw_update = screens.draw_update

    def draw_update(fb, info, left):
        if not w.update_screens or w.update_screens[-1] is not info:
            w.update_screens.append(info)
            w.note("update screen " + str(info.get("kind")))
        return real_draw_update(fb, info, left)
    screens.draw_update = draw_update

    class AppOs:
        """app.py's own drive reads (listdir, stat) are recorded too."""
        def __getattr__(self, name):
            fn = getattr(os, name)
            if name in ("listdir", "stat"):
                def wrapped(*a, **k):
                    w.flash("app " + name)
                    return fn(*a, **k)
                return wrapped
            return fn
    try:
        app = importlib.import_module("app")
        app.time = Clock(w)
        app.os = AppOs()
        try:
            app.main(up)
        except Stop as stop:
            return str(stop)
    finally:
        screens.draw_update = real_draw_update
        unwatch()
        restore()
        sys.modules.pop("app", None)
    return None


def boot(w):
    """code.py's part: a fresh updater on the drive (panels are off at power-on)."""
    up = updater.Updater(w.root, log=lambda *a: None)
    up.start()
    return up


def first(events, what):
    return next(i for i, e in enumerate(events) if e[0] == what)


TESTS = []


def test(fn):
    TESTS.append(fn)
    return fn


@test
def settings_and_libraries_are_read_before_the_panels_start():
    w = World()
    try:
        why = run_app(w, boot(w))
        assert why == "time", why
        on = first(w.events, "panels on")
        before = [e[0] for e in w.events[:on]]
        assert "import adafruit_requests" in before and "session made" in before, before
        assert any(e.startswith("setting ") for e in before)
        assert not [e for e in w.events[on:] if e[0].startswith("setting ") or e[0].startswith("import ")], \
            "the drive was read after the panels started"
        assert w.violations == [], w.violations
        assert [e[0] for e in w.events].count("check-in") >= 1
    finally:
        w.done()


@test
def an_update_downloads_with_the_panels_on_and_writes_with_them_off():
    w = World()
    try:
        w.offer(8, {"app.py": b"VERSION = 8\n", "screens.py": b"# screens 8\n"})
        why = run_app(w, boot(w))
        assert why == "reload", why
        names = [e[0] for e in w.events]
        downloads = [e for e in w.events if e[0].startswith("download ")]
        assert len(downloads) == 2 and all(on for _, on in downloads), "downloads keep the picture"
        assert w.violations == [], "written with the panels on: %s" % w.violations
        last_write = max(i for i, e in enumerate(w.events) if e[0].startswith("write "))
        assert "panels on" not in names[last_write:], "the panels came back on before the switch"
        assert w.events[-1] == ("reload", False), w.events[-3:]
        with open(w.root + "/versions/8/app.py") as f:
            assert f.read() == "VERSION = 8\n"
    finally:
        w.done()


@test
def the_new_version_starts_with_the_panels_off_and_passing_its_trial_turns_them_off_and_on_again():
    w = World()
    try:
        w.offer(8, {"app.py": b"VERSION = 8\n", "screens.py": b"# screens 8\n"})
        run_app(w, boot(w))
        # the reload: code.py's updater starts version 8 as a trial
        w.events = []
        w.answer = reply([player(1, 1)])
        w.now_ns = 0
        up = boot(w)
        assert up.in_trial()
        why = run_app(w, up)
        assert why == "time", why
        assert w.violations == [], w.violations
        names = [e[0] for e in w.events]
        on = first(w.events, "panels on")
        checkin = first(w.events, "check-in")
        assert on < checkin
        writes = [i for i, e in enumerate(w.events) if e[0].startswith("write ")]
        assert writes, "passing the trial saves the state"
        assert "panels off" in names[checkin:writes[0]], "the panels must go off before the save"
        assert "panels on" in names[writes[-1]:], "and come back on after it"
        assert names[-1] in ("refresh", "check-in", "panels on") or "refresh" in names[writes[-1]:], "the picture is shown again"
        assert not up.in_trial() and up.state["good"] == 8
    finally:
        w.done()


@test
def a_plain_check_in_never_touches_the_drive():
    w = World()
    try:
        w.limit_ns = 200 * 10 ** 9  # a few check-ins
        run_app(w, boot(w))
        on = first(w.events, "panels on")
        after = [e[0] for e in w.events[on:]]
        assert after.count("check-in") >= 3, after.count("check-in")
        assert "panels off" not in after, "the panels went off without a reason"
        assert w.violations == []
    finally:
        w.done()


@test
def a_failed_download_reports_with_the_panels_off_then_turns_them_back_on():
    w = World()
    try:
        w.offer(8, {"app.py": b"VERSION = 8\n", "screens.py": b"# screens 8\n"})
        w.files = {"app.py": b"VERSION = 8\n", "screens.py": b"# wrong size\n"}
        why = run_app(w, boot(w))
        assert why == "time", why
        assert w.violations == [], w.violations
        names = [e[0] for e in w.events]
        assert "write state.new" in names, "the error report is saved"
        last_write = max(i for i, n in enumerate(names) if n.startswith("write "))
        assert "panels on" in names[last_write:], "the panels come back on"
        assert not os.path.exists(w.root + "/versions/8")
    finally:
        w.done()


# ---------- update screen (owner, 2026-12-17) ----------

def install_8(w):
    """Offers release 8, lets the board install it, and returns the updater code.py makes next."""
    w.offer(8, {"app.py": b"VERSION = 8\n" * 100, "screens.py": b"# screens 8\n" * 200})
    assert run_app(w, boot(w)) == "reload"
    w.events, w.update_screens, w.now_ns = [], [], 0
    w.answer = reply([player(1, 1)])
    return boot(w)


@test
def passing_the_trial_shows_the_installed_screen_with_its_facts():
    w = World()
    try:
        up = install_8(w)
        assert up.in_trial()
        run_app(w, up)
        assert w.violations == [], w.violations
        assert len(w.update_screens) == 1, w.update_screens
        u = w.update_screens[0]
        assert u["kind"] == "installed" and u["release"] == 8 and u["was"] == 0, u
        assert u["files"] == 2 and u["kb"] == (1200 + 2400) // 1024, u
        assert u["start"] == "POWER_ON" and u["startS"] >= 0 and u["rssi"] == -50, u
        names = [e[0] for e in w.events]
        assert names.index("update screen installed") > names.index("check-in"), "after the check-in that passed the trial"
        reads = [i for i, n in enumerate(names) if n in ("app listdir", "app stat")]
        assert reads and max(reads) < names.index("panels on"), "the file sizes are read before the panels start"
    finally:
        w.done()


@test
def going_back_from_a_failed_release_shows_the_failed_screen_from_the_start():
    w = World()
    try:
        up = boot(w)
        up.state["report"] = "failed:8:restarted before its first check-in"
        up._save()
        why = run_app(w, boot(w))
        assert why == "time", why
        assert w.update_screens and w.update_screens[0] == {"kind": "failed", "release": 8, "now": 0,
                                                           "why": "restarted before its first check-in"}, w.update_screens
        names = [e[0] for e in w.events]
        assert names.index("update screen failed") < len(names) and w.violations == []
    finally:
        w.done()


@test
def a_failed_download_shows_the_download_failed_screen():
    w = World()
    try:
        w.offer(8, {"app.py": b"VERSION = 8\n", "screens.py": b"# screens 8\n"})
        w.files = {"app.py": b"VERSION = 8\n", "screens.py": b"# wrong size\n"}
        run_app(w, boot(w))
        assert w.update_screens, "no screen"
        u = w.update_screens[0]
        assert u["kind"] == "error" and u["release"] == 8 and u["now"] == 0 and "size" in u["why"], u
    finally:
        w.done()


@test
def a_plain_start_shows_no_update_screen():
    w = World()
    try:
        w.limit_ns = 130 * 10 ** 9
        run_app(w, boot(w))
        assert w.update_screens == [], w.update_screens
    finally:
        w.done()


@test
def the_phone_panel_test_changes_the_bit_depth_and_wifi_power_saving_live():
    """Owner, 2026-12-18 (the cover shimmers): display.panel {depth, save} from the phone is applied after the
    reply: a new RGBMatrix with the other bit depth (panels off, then on), Wi-Fi power saving set; reported back."""
    w = World()
    try:
        w.limit_ns = 200 * 10 ** 9
        w.answer = dict(w.answer)
        w.answer["display"] = dict(w.answer["display"], panel={"depth": 4, "save": False})
        run_app(w, boot(w))
        assert w.depths[:2] == [5, 4], w.depths
        assert len(w.depths) == 2, "made again only when the depth changes: " + str(w.depths)
        assert w.radio.power_management == "NONE"
        assert "pd=5" in w.urls[0] and "ps=1" in w.urls[0], w.urls[0]
        assert "pd=4" in w.urls[1] and "ps=0" in w.urls[1], w.urls[1]
        assert w.violations == []
    finally:
        w.done()
    w = World()
    try:
        w.limit_ns = 120 * 10 ** 9
        w.answer = dict(w.answer)
        w.answer["display"] = dict(w.answer["display"], panel={"depth": 5, "save": True})
        run_app(w, boot(w))
        assert w.depths == [5], "the same as now: nothing restarted " + str(w.depths)
        assert w.radio.power_management == "MIN", "left as CircuitPython set it"
    finally:
        w.done()
    w = World()
    try:
        w.limit_ns = 120 * 10 ** 9
        w.answer = dict(w.answer)
        w.answer["display"] = dict(w.answer["display"], panel={"depth": 9, "save": "maybe"})
        run_app(w, boot(w))
        assert w.depths == [5] and w.radio.power_management == "MIN", "bad values change nothing"
    finally:
        w.done()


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
    print("%d start-up rules: all passed" % len(TESTS))


if __name__ == "__main__":
    main()
