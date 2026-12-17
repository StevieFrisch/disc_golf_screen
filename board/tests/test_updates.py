"""
Tests cloud updates on the board (board/lib/updater.py, design in BOARD-UPDATES.md) with a
temporary folder as the board's drive, a fake server and a fake clock. Each test is one rule.
Also checks that the app's check-in sends the release and reports, and can download a file.
Run from the repo root:  python3 board/tests/test_updates.py
"""
import hashlib
import json
import os
import shutil
import sys
import tempfile
import zlib

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.join(ROOT, "board", "lib"))

import checkin  # noqa: E402
import updater  # noqa: E402

MIN = 60000


def release(version, mode="now", files=None):
    """A release as the server offers it, plus the bytes the fake server serves."""
    files = files or {"app.py": b"VERSION = %d\n" % version, "screens.py": b"# screens %d\n" % version}
    meta = [{"name": n, "size": len(b), "sha256": hashlib.sha256(b).hexdigest(), "crc32": zlib.crc32(b) & 0xFFFFFFFF}
            for n, b in sorted(files.items())]
    return {"version": version, "mode": mode, "files": meta}, files


class Drive:
    """A board drive with version 0 copied over USB, like board/tools/copy_to_board.py does."""

    def __init__(self):
        self.root = tempfile.mkdtemp(prefix="board-drive-")
        os.makedirs(self.root + "/versions/0")
        with open(self.root + "/versions/0/app.py", "w") as f:
            f.write("VERSION = 0\n")
        with open(self.root + "/versions/state.json", "w") as f:
            json.dump({"current": 0, "good": 0, "trying": None, "trialBoots": 0, "failed": [], "report": None}, f)
        self.log = []

    def boot(self):
        """A power-on: a fresh updater (memory is gone), as code.py makes it."""
        up = updater.Updater(self.root, log=self.log.append)
        folder = up.start()
        return up, folder

    def running(self, folder):
        with open(folder + "/app.py") as f:
            return f.read().strip()

    def versions(self):
        return sorted(n for n in os.listdir(self.root + "/versions") if n.isdigit())

    def done(self):
        shutil.rmtree(self.root)


def fetcher(files):
    calls = []

    def fetch(version, name):
        calls.append(name)
        return files[name]
    fetch.calls = calls
    return fetch


def install(drive, up, version, mode="now", now=0):
    offer, files = release(version, mode)
    assert up.offer(offer, True, fetcher(files), now) is True
    return drive.boot()


TESTS = []


def test(fn):
    TESTS.append(fn)
    return fn


@test
def starts_on_version_0_from_usb():
    d = Drive()
    up, folder = d.boot()
    assert d.running(folder) == "VERSION = 0" and up.version() == 0 and not up.in_trial()
    assert up.query() == {"rel": 0}
    d.done()


@test
def installs_a_release_offered_now_and_passes_at_the_first_check_in():
    d = Drive()
    up, _ = d.boot()
    offer, files = release(1)
    fetch = fetcher(files)
    assert up.offer(offer, False, fetch, 0) is True, "mode now installs even during a round"
    assert fetch.calls == ["app.py", "screens.py"]
    up, folder = d.boot()
    assert d.running(folder) == "VERSION = 1" and up.in_trial()
    assert up.query() == {"rel": 1}
    up.checked_in()
    assert not up.in_trial() and up.state["good"] == 1
    assert up.query() == {"rel": 1, "upd": "installed:1"}, "reported at the next check-in"
    up.checked_in()
    assert up.query() == {"rel": 1}, "and then cleared"
    up, folder = d.boot()
    assert d.running(folder) == "VERSION = 1" and not up.in_trial(), "stays after later restarts"
    d.done()


@test
def when_idle_waits_for_the_round_to_end():
    d = Drive()
    up, _ = d.boot()
    offer, files = release(1, mode="idle")
    fetch = fetcher(files)
    assert up.offer(offer, False, fetch, 0) is False and fetch.calls == [], "nothing downloaded during a round"
    assert up.waiting_for == 1
    assert up.offer(offer, True, fetch, MIN) is True
    d.done()


@test
def the_same_or_a_failed_version_is_not_installed_again():
    d = Drive()
    up, _ = d.boot()
    up, _ = install(d, up, 1)
    up.checked_in()
    offer, files = release(1)
    assert up.offer(offer, True, fetcher(files), 0) is False, "already running"
    up, _ = install(d, up, 2)
    assert up.crashed(Exception("boom")) is True
    up, folder = d.boot()
    assert d.running(folder) == "VERSION = 1"
    offer, files = release(2)
    fetch = fetcher(files)
    assert up.offer(offer, True, fetch, 0) is False and fetch.calls == [], "release 2 failed here: never again"
    offer, files = release(3)
    assert up.offer(offer, True, fetcher(files), 0) is True, "a newer release is fine"
    d.done()


@test
def a_crash_during_the_trial_goes_back_and_reports_it():
    d = Drive()
    up, _ = d.boot()
    up, _ = install(d, up, 1)
    up.checked_in()
    up.checked_in()
    up, _ = install(d, up, 2)
    assert up.crashed(Exception("NameError: name 'x' is not defined")) is True
    up, folder = d.boot()
    assert d.running(folder) == "VERSION = 1" and not up.in_trial()
    q = up.query()
    assert q["rel"] == 1 and q["upd"].startswith("failed:2:crash NameError"), q
    assert "2" not in d.versions(), "the failed version's files are deleted"
    up.checked_in()
    assert up.query() == {"rel": 1}
    d.done()


@test
def a_crash_of_a_working_version_is_not_a_failed_update():
    d = Drive()
    up, _ = d.boot()
    up, _ = install(d, up, 1)
    up.checked_in()
    assert up.crashed(Exception("MemoryError")) is False, "code.py just restarts it"
    up, folder = d.boot()
    assert d.running(folder) == "VERSION = 1"
    d.done()


@test
def restarting_before_the_first_check_in_goes_back():
    """A hang the watchdog resets, or a crash code.py never caught."""
    d = Drive()
    up, _ = d.boot()
    up, folder = install(d, up, 1)
    assert d.running(folder) == "VERSION = 1" and up.in_trial()
    up, folder = d.boot()
    assert d.running(folder) == "VERSION = 0" and up.query()["upd"].startswith("failed:1:restarted")
    d.done()


@test
def no_check_in_within_five_minutes_online_goes_back():
    d = Drive()
    up, _ = d.boot()
    up, _ = install(d, up, 1)
    t = 1000
    assert up.tick(t, True) is False
    while t < 1000 + 5 * MIN - 100:
        t += 100
        assert up.tick(t, True) is False
    t += 100
    assert up.tick(t, True) is True
    up, folder = d.boot()
    assert d.running(folder) == "VERSION = 0" and up.query()["upd"] == "failed:1:no check-in"
    d.done()


@test
def time_without_wifi_does_not_count_until_twenty_minutes():
    d = Drive()
    up, _ = d.boot()
    up, _ = install(d, up, 1)
    t = 0
    up.tick(t, False)
    while t < 19 * MIN:
        t += 1000
        assert up.tick(t, False) is False, "the friend's Wi-Fi being down is not the new version's fault"
    while t < 20 * MIN - 1000:
        t += 1000
        assert up.tick(t, False) is False
    assert up.tick(20 * MIN, False) is True, "but not forever"
    d.done()


@test
def a_check_in_ends_the_trial_clock():
    d = Drive()
    up, _ = d.boot()
    up, _ = install(d, up, 1)
    up.tick(0, True)
    up.checked_in()
    assert up.tick(30 * MIN, True) is False
    d.done()


@test
def a_bad_download_is_not_installed_and_is_retried_later():
    d = Drive()
    up, _ = d.boot()
    offer, files = release(1)
    broken = dict(files)
    broken["screens.py"] = files["screens.py"].replace(b"1", b"7")  # same size, different bytes
    assert up.offer(offer, True, fetcher(broken), 0) is False
    assert "1" not in d.versions() and up.version() == 0
    assert up.query()["upd"].startswith("error:1:screens.py")
    fetch = fetcher(files)
    assert up.offer(offer, True, fetch, 5 * MIN) is False and fetch.calls == [], "waits 10 minutes"
    assert up.offer(offer, True, fetch, 10 * MIN) is True
    d.done()


@test
def wrong_sizes_missing_files_and_bad_names_are_refused():
    d = Drive()
    up, _ = d.boot()
    offer, files = release(1)
    offer["files"][0]["size"] += 1
    assert up.offer(offer, True, fetcher(files), 0) is False and "size" in up.query()["upd"]
    offer, files = release(2, files={"screens.py": b"x"})
    assert up.offer(offer, True, fetcher(files), 0) is False, "a release without app.py"
    offer, files = release(3, files={"app.py": b"x", "../boot.py": b"y"})
    assert up.offer(offer, True, fetcher(files), MIN * 30) is False and "bad file name" in up.query()["upd"]
    offer, files = release(4)

    def offline(version, name):
        raise OSError("network down")
    assert up.offer(offer, True, offline, MIN * 60) is False and "network down" in up.query()["upd"]
    assert up.version() == 0 and d.versions() == ["0"]
    d.done()


@test
def without_hashlib_the_crc32_is_checked():
    d = Drive()
    up, _ = d.boot()
    saved = updater.hashlib
    updater.hashlib = None
    try:
        offer, files = release(1)
        broken = dict(files)
        broken["app.py"] = files["app.py"].replace(b"1", b"8")
        assert up.offer(offer, True, fetcher(broken), 0) is False and "crc32" in up.query()["upd"]
        assert up.offer(offer, True, fetcher(files), 30 * MIN) is True
    finally:
        updater.hashlib = saved
    d.done()


class CircuitPythonHashlib:
    """Like CircuitPython's hashlib: only new(name), and a Hash with update() and digest()."""
    def __init__(self, names):
        self.names = names

    def new(self, name, data=b""):
        if name not in self.names:
            raise ValueError("Unsupported hash algorithm")
        real = hashlib.new(name, data)

        class Hash:
            def update(self, more):
                real.update(more)

            def digest(self):
                return real.digest()
        return Hash()


@test
def works_with_circuitpythons_hashlib():
    d = Drive()
    up, _ = d.boot()
    saved = updater.hashlib
    updater.hashlib = CircuitPythonHashlib(("sha1", "sha256"))
    try:
        assert updater.fingerprint(b"abc") == hashlib.sha256(b"abc").hexdigest()
        offer, files = release(1)
        broken = dict(files)
        broken["screens.py"] = files["screens.py"].replace(b"1", b"7")
        assert up.offer(offer, True, fetcher(broken), 0) is False and "fingerprint" in up.query()["upd"]
        assert up.offer(offer, True, fetcher(files), 30 * MIN) is True
    finally:
        updater.hashlib = saved
    d.done()


@test
def without_sha256_in_hashlib_the_crc32_is_checked():
    d = Drive()
    up, _ = d.boot()
    saved = updater.hashlib
    updater.hashlib = CircuitPythonHashlib(("sha1",))
    try:
        assert updater.fingerprint(b"abc") is None
        offer, files = release(1)
        broken = dict(files)
        broken["app.py"] = files["app.py"].replace(b"1", b"8")
        assert up.offer(offer, True, fetcher(broken), 0) is False and "crc32" in up.query()["upd"]
        assert up.offer(offer, True, fetcher(files), 30 * MIN) is True
    finally:
        updater.hashlib = saved
    d.done()


@test
def old_versions_are_cleaned_up_keeping_the_one_before():
    d = Drive()
    up, _ = d.boot()
    for v in (1, 2, 3):
        up, _ = install(d, up, v)
        up.checked_in()
    assert d.versions() == ["2", "3"], d.versions()
    d.done()


@test
def going_back_to_an_older_release_installs_it_again():
    d = Drive()
    up, _ = d.boot()
    for v in (1, 2, 3):
        up, _ = install(d, up, v)
        up.checked_in()
    up, folder = install(d, up, 1)
    up.checked_in()
    assert d.running(folder) == "VERSION = 1" and up.state["good"] == 1
    d.done()


@test
def a_missing_version_folder_falls_back_to_the_last_working_one():
    d = Drive()
    up, _ = d.boot()
    up, _ = install(d, up, 1)
    up.checked_in()
    shutil.rmtree(d.root + "/versions/1")
    up, folder = d.boot()
    assert d.running(folder) == "VERSION = 0" and up.version() == 0, "the one before it"
    d.done()


@test
def a_damaged_state_file_does_not_stop_the_board():
    d = Drive()
    with open(d.root + "/versions/state.json", "w") as f:
        f.write("{not json")
    up, folder = d.boot()
    assert d.running(folder) == "VERSION = 0"
    d.done()


@test
def a_power_cut_while_saving_keeps_the_new_state():
    d = Drive()
    up, _ = d.boot()
    up, _ = install(d, up, 1)
    up.checked_in()
    os.rename(d.root + "/versions/state.json", d.root + "/versions/state.new")  # cut between remove and rename
    up, folder = d.boot()
    assert d.running(folder) == "VERSION = 1"
    d.done()


# ---------- the app's check-in: release, reports, file downloads ----------

class FakeResponse:
    def __init__(self, status, body=b"{}"):
        self.status_code = status
        self.content = body
        self.closed = False

    def json(self):
        return json.loads(self.content.decode("utf-8"))

    def close(self):
        self.closed = True


class FakeSession:
    def __init__(self):
        self.urls = []
        self.responses = []

    def get(self, url, headers=None, timeout=None):
        self.urls.append(url)
        self.headers = headers
        return self.responses.pop(0)


@test
def check_in_sends_the_release_and_the_report():
    d = Drive()
    up, _ = d.boot()
    up.state["report"] = "failed:2:crash x"
    s = FakeSession()
    s.responses.append(FakeResponse(200, json.dumps({"display": {}, "snapshot": {}}).encode()))
    c = checkin.Checkin(s, "https://example.test/", "tok", "py-v2", extra=up.query)
    c(None, None)
    assert s.urls[0] == "https://example.test/api/board?fw=py-v2&rel=0&upd=failed%3A2%3Acrash%20x", s.urls[0]
    d.done()


@test
def files_download_with_the_board_token():
    s = FakeSession()
    s.responses.append(FakeResponse(200, b"print(1)\n"))
    s.responses.append(FakeResponse(404, b"{}"))
    c = checkin.Checkin(s, "https://example.test", "tok", "py-v2")
    assert c.fetch_file(7, "app.py") == b"print(1)\n"
    assert s.urls[0] == "https://example.test/api/board/file?v=7&name=app.py"
    assert s.headers["Authorization"] == "Bearer tok"
    try:
        c.fetch_file(7, "screens.py")
        raise AssertionError("a 404 must raise")
    except checkin.CheckinError as err:
        assert "404" in str(err)


# ---------- the panels go off before the drive is touched (2026-12-17) ----------

class Panels:
    """Stands in for the app's panels_off: records when the updater asks for the drive."""

    def __init__(self, drive):
        self.drive = drive
        self.calls = []

    def __call__(self):
        self.calls.append(self.drive.versions())


@test
def downloads_everything_before_touching_the_drive():
    d = Drive()
    up, _ = d.boot()
    panels = Panels(d)
    up.before_flash = panels
    offer, files = release(1)
    events = []

    def fetch(version, name):
        assert not panels.calls, "the drive was touched during the download"
        events.append(name)
        return files[name]
    assert up.offer(offer, True, fetch, 0) is True
    assert events == ["app.py", "screens.py"]
    assert panels.calls and panels.calls[0] == ["0"], "the panels must go off before the version folder is made"
    up, folder = d.boot()
    assert d.running(folder) == "VERSION = 1"
    d.done()


@test
def a_failed_download_touches_the_drive_only_for_its_report():
    d = Drive()
    up, _ = d.boot()
    panels = Panels(d)
    up.before_flash = panels
    offer, files = release(1)

    def fetch(version, name):
        if name == "screens.py":
            raise OSError("connection reset")
        return files[name]
    assert up.offer(offer, True, fetch, 0) is False
    assert d.versions() == ["0"], "nothing of version 1 is written"
    assert len(panels.calls) >= 1 and up.query()["upd"].startswith("error:1:")
    d.done()


@test
def check_ins_touch_the_drive_only_when_something_changed():
    d = Drive()
    up, _ = d.boot()
    panels = Panels(d)
    up.before_flash = panels
    up.checked_in()
    assert panels.calls == [], "a plain check-in writes nothing"
    up, _ = install(d, up, 1)
    up.before_flash = panels
    up.checked_in()
    n = len(panels.calls)
    assert n >= 1, "passing the trial writes the state (and cleans up)"
    up.checked_in()
    assert len(panels.calls) > n, "clearing the report writes the state"
    n = len(panels.calls)
    up.checked_in()
    assert len(panels.calls) == n, "then nothing more"
    d.done()


@test
def a_trial_that_runs_out_of_time_turns_the_panels_off_before_going_back():
    d = Drive()
    up, _ = d.boot()
    up, _ = install(d, up, 1)
    panels = Panels(d)
    up.before_flash = panels
    assert up.tick(0, True) is False and panels.calls == []
    assert up.tick(updater.TRIAL_ONLINE_MS + 1, True) is True
    assert panels.calls, "the roll-back wrote with the panels on"
    d.done()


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
    print("%d update rules: all passed" % len(TESTS))


if __name__ == "__main__":
    main()
