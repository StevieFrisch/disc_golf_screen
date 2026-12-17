"""
Cloud updates for the board: the starter's part. NEVER updated over the cloud (only over USB),
so a broken release can always be undone. Design: BOARD-UPDATES.md.

On the board's drive:
    /boot.py               starter: UP held at power-on = laptop mode, else the board may write
    /code.py               starter: runs the current version, rolls back a failing new one
    /lib/updater.py        this file
    /versions/state.json   which version runs, which one worked last, which ones failed
    /versions/<n>/         one folder per release: app.py and the board's own modules
                           (0 = the version copied over USB)

Rules:
- A release is offered in the check-in reply: {"version", "mode": "now"|"idle", "files": [...]}.
  "idle" waits until no live round is on screen. A version that failed here is never tried again.
- Files are downloaded into memory, every size and fingerprint is checked, then they are written to
  versions/<n>/ and the board restarts into it as a trial.
- The drive is only touched with the panels off: before any write (or listing) while the program
  runs, the updater calls before_flash(), which the app sets to turn the panels off. On the real
  board (2026-12-17), reading or writing the flash while the panels refresh restarted the chip
  (a watchdog reset), at start-up and during updates.
- The trial passes at the first check-in that works. It fails, and the board goes back to the
  last working version, if the new version crashes, restarts before passing (a hang caught by the
  watchdog), or cannot check in within TRIAL_ONLINE_MS of having Wi-Fi (TRIAL_TOTAL_MS overall).
- What happened is reported at the next check-in ("installed:7", "failed:7:crash ...").

Plain Python that runs on CircuitPython and on the laptop (tests): no os.path, no shutil.
Time is whole milliseconds from the caller's monotonic clock.
"""

import json
import os

try:
    import hashlib
except ImportError:  # some CircuitPython builds
    hashlib = None
try:
    import binascii
except ImportError:
    binascii = None

TRIAL_ONLINE_MS = 5 * 60000
TRIAL_TOTAL_MS = 20 * 60000
RETRY_DOWNLOAD_MS = 10 * 60000
KEEP_FAILED = 20


def _exists(path):
    try:
        os.stat(path)
        return True
    except OSError:
        return False


def _remove_tree(path):
    """Delete a version folder (flat: files only)."""
    if not _exists(path):
        return
    for name in os.listdir(path):
        os.remove(path + "/" + name)
    os.rmdir(path)


def fingerprint(data):
    """sha256 hex when this build can make one, else None (the size and crc32 still get checked).
    CircuitPython's hashlib has only new(name) and digest() (no hashlib.sha256, no hexdigest), found
    on the real board 2026-12-16; CPython has both, so new() works on the laptop too."""
    if hashlib is None:
        return None
    try:
        h = hashlib.new("sha256")
    except (ValueError, AttributeError):  # sha256 not in this build
        return None
    h.update(data)
    return "".join("%02x" % b for b in h.digest())


def crc32(data):
    if binascii is None or not hasattr(binascii, "crc32"):
        return None
    return binascii.crc32(data) & 0xFFFFFFFF


def _short(text, n=60):
    text = str(text).replace("\n", " ").replace(":", " ")
    return text[:n]


class Updater:
    def __init__(self, root, log=print):
        self.root = root.rstrip("/")
        self.dir = self.root + "/versions"
        self.log = log
        self.state = self._load()
        self.trial_started = None
        self.online_ms = 0
        self.last_tick = None
        self.next_download_at = 0
        self.waiting_for = None
        self.before_flash = None  # set by the app: turns the panels off before the drive is touched

    def _touch(self):
        if self.before_flash:
            self.before_flash()

    # ---------- state on the drive ----------

    def _load(self):
        state = None
        for name in ("state.json", "state.new"):
            try:
                with open(self.dir + "/" + name) as f:
                    state = json.load(f)
                break
            except (OSError, ValueError):
                continue
        base = {"current": 0, "good": 0, "trying": None, "trialBoots": 0, "failed": [], "report": None}
        if isinstance(state, dict):
            base.update(state)
        return base

    def _save(self):
        self._touch()
        if not _exists(self.dir):
            os.mkdir(self.dir)
        new = self.dir + "/state.new"
        with open(new, "w") as f:
            json.dump(self.state, f)
        if _exists(self.dir + "/state.json"):
            os.remove(self.dir + "/state.json")
        os.rename(new, self.dir + "/state.json")

    def folder(self, version):
        return self.dir + "/" + str(version)

    def version(self):
        return self.state["current"]

    def in_trial(self):
        return self.state["trying"] is not None

    # ---------- power-on (code.py) ----------

    def start(self):
        """Returns the folder of the version to run now."""
        s = self.state
        if s["trying"] is not None:
            if s["trialBoots"] >= 1:
                self._roll_back("restarted before its first check-in")
            else:
                s["trialBoots"] = 1
                self._save()
        if not _exists(self.folder(s["current"]) + "/app.py"):
            for v in (s["good"], s.get("previous", 0), 0):
                if _exists(self.folder(v) + "/app.py"):
                    break
            self.log("Version %s is missing; using %s" % (s["current"], v))
            s["current"] = s["good"] = v
            s["trying"] = None
            s["trialBoots"] = 0
            self._save()
        return self.folder(s["current"])

    def crashed(self, err):
        """The running version raised. True if it was a trial and the board went back (restart now)."""
        if self.in_trial():
            self._roll_back("crash " + _short(err))
            return True
        return False

    def _roll_back(self, reason):
        s = self.state
        bad = s["trying"]
        self.log("Version %s failed (%s): back to version %s" % (bad, reason, s["good"]))
        s["failed"] = (s["failed"] + [bad])[-KEEP_FAILED:]
        s["current"] = s["good"]
        s["trying"] = None
        s["trialBoots"] = 0
        s["report"] = "failed:%s:%s" % (bad, _short(reason))
        self._save()
        try:
            _remove_tree(self.folder(bad))
        except OSError:
            pass

    # ---------- while running (app.py) ----------

    def tick(self, now, wifi_up):
        """Call every loop. True if a trial ran out of time and the board went back (restart now)."""
        if not self.in_trial():
            return False
        if self.trial_started is None:
            self.trial_started = now
            self.last_tick = now
        if wifi_up:
            self.online_ms += now - self.last_tick
        self.last_tick = now
        if self.online_ms >= TRIAL_ONLINE_MS or now - self.trial_started >= TRIAL_TOTAL_MS:
            self._roll_back("no check-in")
            return True
        return False

    def query(self):
        """Extra check-in values: the version running and anything to report."""
        q = {"rel": self.state["current"]}
        if self.state["report"]:
            q["upd"] = self.state["report"]
        return q

    def checked_in(self):
        """A check-in worked: a trial passes, and the report has been delivered."""
        s = self.state
        changed = False
        if s["trying"] is not None:
            s["good"] = s["current"]
            s["trying"] = None
            s["trialBoots"] = 0
            s["report"] = "installed:%s" % s["current"]
            self.log("Version %s works" % s["current"])
            self._clean_up()
            self._save()
            return  # the "installed" report goes out with the next check-in
        if s["report"]:
            s["report"] = None
            changed = True
        if changed:
            self._save()

    def _clean_up(self):
        """Keep the version running and the one before it; delete the rest."""
        keep = (str(self.state["current"]), str(self.previous_good))
        self._touch()
        try:
            names = os.listdir(self.dir)
        except OSError:
            return
        for name in names:
            if name.isdigit() and name not in keep:
                try:
                    _remove_tree(self.dir + "/" + name)
                except OSError:
                    pass

    @property
    def previous_good(self):
        return self.state.get("previous", self.state["good"])

    def _download_failed(self, version, err, now, folder):
        self.log("Download of version %s failed: %s" % (version, err))
        if folder:
            try:
                _remove_tree(folder)
            except OSError:
                pass
        self.next_download_at = now + RETRY_DOWNLOAD_MS
        self.state["report"] = "error:%s:%s" % (version, _short(err))
        self._save()
        return False

    def offer(self, update, idle, fetch, now, feed=None):
        """
        update: the check-in reply's "update" (or None). idle: no live round on screen.
        fetch(version, name) returns the file's bytes. feed: called between files (watchdog).
        Returns True when a new version is installed and the board should restart into it.
        """
        if not isinstance(update, dict):
            self.waiting_for = None
            return False
        try:
            version = int(update.get("version"))
        except (TypeError, ValueError):
            return False
        s = self.state
        if version == s["current"] or version in s["failed"] or self.in_trial():
            self.waiting_for = None
            return False
        if update.get("mode") == "idle" and not idle:
            self.waiting_for = version
            return False
        if now < self.next_download_at:
            return False
        files = update.get("files") or []
        if not files or not any(f.get("name") == "app.py" for f in files):
            return False
        folder = self.folder(version)
        # 1. Download everything into memory and check it (the panels stay on: no flash access).
        got_files = []
        try:
            for f in files:
                name = str(f["name"])
                if "/" in name or not name.endswith(".py"):
                    raise ValueError("bad file name " + name)
                data = fetch(version, name)
                if len(data) != f.get("size"):
                    raise ValueError("%s: size %d, expected %s" % (name, len(data), f.get("size")))
                want = f.get("sha256")
                got = fingerprint(data)
                if want and got is not None and got != want:
                    raise ValueError(name + ": fingerprint does not match")
                if got is None and f.get("crc32") is not None:
                    c = crc32(data)
                    if c is not None and c != f["crc32"]:
                        raise ValueError(name + ": crc32 does not match")
                got_files.append((name, data))
                if feed:
                    feed()
        except Exception as err:  # noqa: BLE001 - try again later, this does not count as a failure
            return self._download_failed(version, err, now, None)
        # 2. Write it all with the panels off.
        self._touch()
        try:
            if not _exists(self.dir):
                os.mkdir(self.dir)
            _remove_tree(folder)
            os.mkdir(folder)
            for name, data in got_files:
                with open(folder + "/" + name, "wb") as out:
                    out.write(data)
                with open(folder + "/" + name, "rb") as back:  # read back: the flash really has it
                    if back.read() != data:
                        raise ValueError(name + ": wrote wrong bytes")
                if feed:
                    feed()
        except Exception as err:  # noqa: BLE001
            return self._download_failed(version, err, now, folder)
        s["previous"] = s["good"]
        s["current"] = version
        s["trying"] = version
        s["trialBoots"] = 0
        s["report"] = None
        self._save()
        self.log("Version %s downloaded: restarting into it" % version)
        return True
