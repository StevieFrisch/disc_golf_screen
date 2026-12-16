"""
Tries cloud updates end to end against the LOCAL server (cd server && npm run dev), with a
temporary folder as the board's drive: publish, download, restart, trial, report, patch notes,
a broken release that rolls back, going back on purpose, and "when idle" waiting for a round.

    python3 board/tools/try_updates.py

The board's code runs on the laptop with the hardware left out (board_app, screens, pixels from
the downloaded version), so this proves the files that arrive really work. Leaves releases in
the local database. Tokens come from server/.dev.vars and are never printed.
"""

import base64
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
BOARD = os.path.dirname(HERE)
ROOT = os.path.dirname(BOARD)
LIB = os.path.join(BOARD, "lib")
sys.path.insert(0, LIB)

import checkin  # noqa: E402
import updater  # noqa: E402

SERVER = "http://127.0.0.1:8787"
DEV_VARS = open(os.path.join(ROOT, "server", ".dev.vars")).read()


def var(name):
    m = re.search(r"^%s=\"?([^\"\n]+)\"?" % name, DEV_VARS, re.M)
    if not m:
        sys.exit("No %s in server/.dev.vars" % name)
    return m.group(1).strip()


BOARD_TOKEN, SETTINGS_TOKEN, PUBLISH_TOKEN = var("BOARD_TOKEN"), var("SETTINGS_TOKEN"), var("PUBLISH_TOKEN")


class Res:
    def __init__(self, status, raw):
        self.status_code, self.content = status, raw

    def json(self):
        return json.loads(self.content.decode("utf-8"))

    def close(self):
        pass


class Session:
    def get(self, url, headers=None, timeout=None):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers or {}), timeout=timeout) as r:
                return Res(r.status, r.read())
        except urllib.error.HTTPError as err:
            return Res(err.code, err.read())


def http(method, path, body=None, token=None):
    req = urllib.request.Request(SERVER + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Authorization": "Bearer " + (token or PUBLISH_TOKEN), "Content-Type": "application/json",
                                          "User-Agent": "try-updates"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode("utf-8"))


def publish(*args):
    res = subprocess.run([sys.executable, os.path.join(HERE, "publish.py")] + list(args), cwd=ROOT,
                         capture_output=True, text=True, stdin=subprocess.DEVNULL)
    if res.returncode != 0:
        sys.exit("publish.py failed:\n" + res.stdout + res.stderr)
    m = re.search(r"Published release (\d+)", res.stdout)
    return int(m.group(1)) if m else None


def publish_broken():
    files = {}
    for name in sorted(os.listdir(LIB)):
        if name.endswith(".py") and name != "updater.py":
            files[name] = base64.b64encode(open(os.path.join(LIB, name), "rb").read()).decode()
    files["board_app.py"] = base64.b64encode(b"this is not python (a broken release)\n").decode()
    return http("POST", "/admin/releases", {"mode": "now", "title": "", "notes": "", "files": files})["version"]


def live_round(reply):
    snap = reply.get("snapshot") or {}
    live = [e.get("id") for e in snap.get("events") or [] if e.get("status") == "live"]
    return any(p.get("eventId") in live and p.get("status") == "playing" for p in snap.get("players") or [])


RUN_VERSION = r"""
import json, sys
sys.path.insert(0, sys.argv[1])
import board_app, pixels
reply = json.loads(sys.stdin.read())
fb = pixels.Framebuffer(128, 64)
b = board_app.Board(fb, lambda rssi, report: reply)
b.step(0)
lit = sum(1 for y in range(64) for x in range(128) if fb.canvas.get(x, y) != (0, 0, 0))
print(board_app.FIRMWARE, b.status(0)["screen"], lit)
"""


class FakeBoard:
    """The board's starter and check-in, as code.py and app.py do them, on a laptop folder."""

    def __init__(self):
        self.root = tempfile.mkdtemp(prefix="board-drive-")
        os.makedirs(self.root + "/versions/0")
        for name in os.listdir(LIB):
            if name.endswith(".py") and name != "updater.py":
                shutil.copyfile(os.path.join(LIB, name), self.root + "/versions/0/" + name)
        self.clock = 0
        self.power_on()

    def power_on(self):
        self.up = updater.Updater(self.root, log=lambda m: print("        board:", m))
        self.folder = self.up.start()
        self.ask = checkin.Checkin(Session(), SERVER, BOARD_TOKEN, "py-v11", extra=self.up.query)
        return self.folder

    def run_code(self, reply):
        res = subprocess.run([sys.executable, "-I", "-c", RUN_VERSION, self.folder], input=json.dumps(reply),
                             capture_output=True, text=True)
        if res.returncode != 0:
            return None, (res.stderr.strip().splitlines() or ["?"])[-1]
        return res.stdout.strip(), None

    def check_in(self):
        """One check-in like app.py's: returns (reply, restarted)."""
        self.clock += 60000
        reply = self.ask(None, None)
        self.up.checked_in()
        if self.up.offer(reply.get("update"), not live_round(reply), self.ask.fetch_file, self.clock):
            self.power_on()
            return reply, True
        return reply, False

    def boot_and_run(self):
        """Power-on plus the first moments: run the code; a crash goes back like code.py does."""
        probe = json.loads(json.dumps(self.ask.session.get(SERVER + "/api/board", headers={
            "Authorization": "Bearer " + BOARD_TOKEN, "User-Agent": "try-updates"}).json()))
        out, err = self.run_code(probe)
        if err:
            print("        version %s crashed: %s" % (self.up.version(), err))
            if self.up.crashed(Exception(err)):
                self.power_on()
            return None
        return out


def step(n, text):
    print("%d. %s" % (n, text))


def check(ok, what):
    print("   %s %s" % ("ok  " if ok else "FAIL", what))
    if not ok:
        sys.exit(1)


def status():
    return http("GET", "/admin/status")


def main():
    try:
        status()
    except Exception as err:  # noqa: BLE001
        sys.exit("The local server is not answering with PUBLISH_TOKEN (%s). Start it: cd server && npm run dev" % err)
    http("POST", "/dev/scenario?id=multi", {}, token=BOARD_TOKEN)
    b = FakeBoard()
    try:
        step(1, "A board on version 0 (copied over USB) checks in.")
        reply, restarted = b.check_in()
        check(b.up.version() == 0, "runs version 0")

        step(2, "Publish a release to install now, with patch notes.")
        v1 = publish("--mode", "now", "--title", "Test: new screensaver", "--notes", "A disc now flies across the screen.")
        check(v1 is not None, "published release %s (board tests passed first)" % v1)

        step(3, "Next check-in: the board downloads it and restarts into it as a trial.")
        reply, restarted = b.check_in()
        check(restarted and b.up.version() == v1 and b.up.in_trial(), "restarted into release %s, on trial" % v1)
        out = b.boot_and_run()
        check(out is not None and out.startswith("py-v11"), "the downloaded code runs and draws: %s" % out)
        files = sorted(os.listdir(b.folder))
        check("app.py" in files and "updater.py" not in files, "files: " + ", ".join(files))

        step(4, "First check-in on the new release: the trial passes; the next one reports it.")
        b.check_in()
        check(not b.up.in_trial(), "trial passed")
        b.check_in()
        st = status()
        check(st["updates"]["state"] == "installed" and st["updates"]["running"] == v1, "server: release %s installed" % v1)
        notes = json.loads(urllib.request.urlopen(SERVER + "/s/" + SETTINGS_TOKEN + "/api/settings").read())["patchNotes"]
        check(notes and notes[0]["title"] == "Test: new screensaver", "phone page patch notes: %r" % (notes[0]["title"] if notes else None))

        step(5, "A broken release: the board installs it, it crashes, the board goes back.")
        v2 = publish_broken()
        reply, restarted = b.check_in()
        check(restarted and b.up.version() == v2, "restarted into broken release %s" % v2)
        b.boot_and_run()
        check(b.up.version() == v1 and not b.up.in_trial(), "back on release %s" % v1)
        b.check_in()
        st = status()
        check(st["updates"]["state"] == "failed" and st["updates"]["running"] == v1, "server: release %s failed, board runs %s" % (v2, v1))
        check(st["updates"]["log"][0]["event"] == "failed", "mirror event: %s" % st["updates"]["log"][0].get("detail"))
        reply, restarted = b.check_in()
        check(not restarted, "the broken release is not tried again")
        notes = json.loads(urllib.request.urlopen(SERVER + "/s/" + SETTINGS_TOKEN + "/api/settings").read())["patchNotes"]
        check(all(n["version"] != v2 for n in notes), "no patch notes for the failed release")

        step(6, 'A fix "when idle" while players are on the course: it waits.')
        v3 = publish("--mode", "idle", "--title", "", "--notes", "")
        reply, restarted = b.check_in()
        check(live_round(reply) and not restarted and b.up.waiting_for == v3, "waiting: a round is being played")
        check("waiting" in status()["updates"]["state"], "server: " + status()["updates"]["state"])
        http("POST", "/dev/scenario?id=idle", {}, token=BOARD_TOKEN)
        reply, restarted = b.check_in()
        check(restarted and b.up.version() == v3, "no round now: installed release %s" % v3)
        b.boot_and_run()
        b.check_in()
        b.check_in()

        step(7, "Going back on purpose to release %s." % v1)
        res = subprocess.run([sys.executable, os.path.join(HERE, "publish.py"), "--back-to", str(v1), "--mode", "now"],
                             cwd=ROOT, capture_output=True, text=True, stdin=subprocess.DEVNULL)
        check(res.returncode == 0, "publish.py --back-to %s" % v1)
        reply, restarted = b.check_in()
        check(restarted and b.up.version() == v1, "restarted into release %s" % v1)
        b.boot_and_run()
        b.check_in()
        b.check_in()
        st = status()
        check(st["updates"]["state"] == "installed" and st["updates"]["running"] == v1, "server: back on release %s" % v1)
        print("All update steps worked.")
    finally:
        http("POST", "/dev/scenario?id=multi", {}, token=BOARD_TOKEN)
        shutil.rmtree(b.root, ignore_errors=True)


if __name__ == "__main__":
    main()
