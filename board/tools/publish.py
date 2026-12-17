"""
Publishes the board's code as a new release, so the board installs it over the cloud
(design: BOARD-UPDATES.md). Run from the repo root.

    python3 board/tools/publish.py                  publish to the local server (127.0.0.1:8787)
    python3 board/tools/publish.py --production     publish to the real server

    Asks whether the board installs it "now" or "when idle" (no round being played), and for
    patch notes: a title and a few lines for his phone page (leave empty for small fixes).
    The board tests run first; nothing is published if any fail.

    --back-to 6      send the board back to release 6 (same install choice: now or when idle)
    --status         what the board runs, what is offered, and what happened lately
    --overnight 9    soak test for 9 hours: every screen in turn (--screen-minutes, default 3) and,
                     with --ota 6,7, the two releases offered in turn every hour (an install test);
                     --overnight 0 stops it
    --health 12      sums up the board's health reports of the last 12 hours

Non-interactive: --mode now|idle --title "..." --notes "...". A release is every .py file in
board/lib except updater.py (the starter's part, which only changes over USB).

Token: PUBLISH_TOKEN from the environment, else server/.dev.vars (local) or
server/PRODUCTION-SECRETS.local.md (--production). It is never printed.
"""

import argparse
import base64
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
BOARD = os.path.dirname(HERE)
ROOT = os.path.dirname(BOARD)
LIB = os.path.join(BOARD, "lib")
STARTER_ONLY = ("updater.py",)
TESTS = ("test_pixels.py", "test_screens.py", "test_life.py", "test_idles.py", "test_sunrise.py", "test_loop.py", "test_patterns.py", "test_updates.py", "test_flash_test.py", "test_app_start.py", "test_fast_canvas.py")
LOCAL = "http://127.0.0.1:8787"
SECRETS = os.path.join(ROOT, "server", "PRODUCTION-SECRETS.local.md")
DEV_VARS = os.path.join(ROOT, "server", ".dev.vars")


def release_files():
    return sorted(n for n in os.listdir(LIB) if n.endswith(".py") and n not in STARTER_ONLY)


def production_url():
    try:
        m = re.search(r'SCOREBOARD_URL = "([^"]+)"', open(SECRETS).read())
    except OSError:
        m = None
    if not m:
        sys.exit("No SCOREBOARD_URL in server/PRODUCTION-SECRETS.local.md.")
    return m.group(1).rstrip("/")


def read_token(production):
    if os.environ.get("PUBLISH_TOKEN"):
        return os.environ["PUBLISH_TOKEN"]
    try:
        text = open(SECRETS if production else DEV_VARS).read()
    except OSError:
        text = ""
    m = re.search(r'^\s*PUBLISH_TOKEN\s*=\s*"?([^"\s]+)"?', text, re.M)
    if not m:
        where = "server/PRODUCTION-SECRETS.local.md" if production else "server/.dev.vars"
        sys.exit("No PUBLISH_TOKEN in %s (or the environment)." % where)
    return m.group(1)


def call(server, token, method, path, body=None):
    req = urllib.request.Request(server + path, method=method,
                                 data=json.dumps(body).encode("utf-8") if body is not None else None,
                                 headers={"Authorization": "Bearer " + token, "Content-Type": "application/json",
                                          "User-Agent": "disc-golf-scoreboard-publish/1"})
    try:
        with urllib.request.urlopen(req, timeout=60) as res:
            return json.loads(res.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        text = err.read().decode("utf-8", "replace")
        try:
            msg = json.loads(text).get("error", text)
        except ValueError:
            msg = text[:200]
        if err.code == 404:
            msg = "not found: is PUBLISH_TOKEN set on the server, and is it the same one?"
        sys.exit("Server said %d: %s" % (err.code, msg))
    except urllib.error.URLError as err:
        sys.exit("Could not reach %s: %s" % (server, err.reason))


def run_tests():
    print("Running the board tests...")
    for name in TESTS:
        path = os.path.join(BOARD, "tests", name)
        res = subprocess.run([sys.executable, path], cwd=ROOT, capture_output=True, text=True)
        last = (res.stdout.strip().splitlines() or [""])[-1]
        print("  %-18s %s" % (name, last if res.returncode == 0 else "FAILED"))
        if res.returncode != 0:
            print(res.stdout[-2000:] + res.stderr[-2000:])
            sys.exit("A test failed: nothing was published.")


def ask(prompt, choices=None, default=None):
    while True:
        answer = input(prompt).strip()
        if not answer and default is not None:
            return default
        if choices is None or answer in choices:
            return answer
        print("Type one of: " + ", ".join(choices))


def print_status(st):
    b, u = st["board"], st["updates"]
    print("Board:     %s, last check-in %s, release %s (software %s)" % (
        b["state"], b["lastSeen"] or "never", "-" if b["rel"] is None else b["rel"], b["fw"] or "-"))
    if b.get("upt") is not None:
        print("           running %s s at that check-in, started after %s%s" % (
            b["upt"], b.get("rr") or "?", ", on Wi-Fi network %s" % b["net"] if b.get("net") else ""))
    boots = st.get("boots") or []
    if boots:
        print("Restarts:  " + ", ".join("%s %s (release %s)" % (x["at"][11:19], x.get("rr") or "?", "-" if x.get("rel") is None else x["rel"])
                                         for x in boots[-8:]))
    if u["offer"]:
        o = u["offer"]
        print("Offered:   release %s (%s)%s: %s" % (o["version"], "when idle" if o["mode"] == "idle" else "now",
                                                   ' "' + o["title"] + '"' if o.get("title") else "", u["state"]))
    else:
        print("Offered:   nothing yet")
    for e in u["log"]:
        print("  %s  %s release %s%s" % (e["at"][:16].replace("T", " "), e["event"], e["version"],
                                         " (" + e["detail"] + ")" if e.get("detail") else ""))
    if st["releases"]:
        print("Releases:  " + ", ".join(str(r["version"]) for r in st["releases"]))


def _median(xs):
    xs = sorted(xs)
    return xs[len(xs) // 2] if xs else None


def print_health(h):
    """A summary of the board's health reports (soak test, 2026-12-17)."""
    e = h["entries"]
    if not e:
        print("No health reports yet.")
        return
    print("Reports:   %d, from %s to %s UTC" % (len(e), e[0]["at"][:16].replace("T", " "), e[-1]["at"][11:16]))
    gaps = []
    for a, b in zip(e, e[1:]):
        from datetime import datetime
        da = datetime.fromisoformat(a["at"].replace("Z", "+00:00"))
        db = datetime.fromisoformat(b["at"].replace("Z", "+00:00"))
        if (db - da).total_seconds() > 150:
            gaps.append("%s-%s" % (a["at"][11:16], b["at"][11:16]))
    print("Silences:  %s" % (", ".join(gaps) if gaps else "none over 2.5 minutes"))
    def span(key, unit):
        v = [x[key] for x in e if x.get(key) is not None]
        return "-" if not v else "min %d, median %d, max %d %s" % (min(v), _median(v), max(v), unit)
    print("Memory:    " + span("mem", "KB free") + ("  (first %s, last %s)" % (
        next((x["mem"] for x in e if x.get("mem") is not None), "-"), next((x["mem"] for x in reversed(e) if x.get("mem") is not None), "-"))))
    print("Chip temp: " + span("tmp", "C"))
    print("Wi-Fi:     " + span("rssi", "dBm"))
    print("Check-in:  " + span("ck", "ms"))
    fails = [x["fl"] for x in e if x.get("fl") is not None]
    print("Failed check-ins counted by the board: %s" % (max(fails) if fails else "-"))
    boots = h.get("boots") or []
    start = e[0]["at"]
    later = [b for b in boots if b["at"] >= start]
    print("Restarts:  %s" % (", ".join("%s %s (release %s)" % (b["at"][11:19], b.get("rr") or "?", b.get("rel")) for b in later) or "none"))
    for ev in (h.get("updates") or {}).get("log", []):
        if ev["at"] >= start:
            print("Update:    %s %s release %s%s" % (ev["at"][11:16], ev["event"], ev["version"], " (" + ev["detail"] + ")" if ev.get("detail") else ""))
    by = {}
    for x in e:
        k = x.get("soak") or x.get("page") or "-"
        if k.startswith("anim:") or k.startswith("life:"):
            k = k.split(":")[0] + ":" + (k.split(":")[1] if k.startswith("anim:") else "")
        by.setdefault(k, []).append(x)
    print("By screen (reports, drawing ms median/max, longest loop ms, loops over 150 ms):")
    rows = []
    for k, xs in by.items():
        dr = [x["dr"] for x in xs if x.get("dr") is not None]
        fm = [x["fmax"] for x in xs if x.get("fmax") is not None]
        sl = sum(x["slow"] or 0 for x in xs if x.get("slow") is not None)
        rows.append((max(fm) if fm else 0, "  %-20s %4d   %5s / %-5s  %6s  %5d" % (k[:20], len(xs), _median(dr) if dr else "-", max(dr) if dr else "-", max(fm) if fm else "-", sl)))
    for _, line in sorted(rows, reverse=True):
        print(line)


def main():
    ap = argparse.ArgumentParser(description="Publish the board's code over the cloud.")
    ap.add_argument("--production", action="store_true", help="the real server (else the local one)")
    ap.add_argument("--server", help="server address (default: local, or production with --production)")
    ap.add_argument("--mode", choices=("now", "idle"))
    ap.add_argument("--title")
    ap.add_argument("--notes")
    ap.add_argument("--back-to", type=int, metavar="N")
    ap.add_argument("--status", action="store_true")
    ap.add_argument("--overnight", type=float, metavar="HOURS")
    ap.add_argument("--screen-minutes", type=int, default=3)
    ap.add_argument("--ota", metavar="A,B")
    ap.add_argument("--health", type=float, metavar="HOURS")
    args = ap.parse_args()

    server = (args.server or (production_url() if args.production else LOCAL)).rstrip("/")
    token = read_token(args.production)
    print("Server:", re.sub(r"/s/.*", "", server))

    if args.status:
        print_status(call(server, token, "GET", "/admin/status"))
        return 0
    if args.overnight is not None:
        ota = [int(v) for v in args.ota.split(",")] if args.ota else None
        res = call(server, token, "POST", "/admin/soak", {"hours": args.overnight, "minutes": args.screen_minutes, "ota": ota})
        if not res["soak"]:
            print("Soak test stopped.")
            return 0
        s = res["soak"]
        print("Soak test until %s UTC: %d screens, %d minutes each (a round every %d minutes)%s." % (
            s["until"][:16].replace("T", " "), len(res["screens"]), s["minutes"], len(res["screens"]) * s["minutes"],
            ", releases %s and %s offered in turn every %d minutes" % (s["ota"][0], s["ota"][1], s["otaMinutes"]) if s["ota"] else ""))
        return 0
    if args.health is not None:
        print_health(call(server, token, "GET", "/admin/health?hours=%d" % max(1, round(args.health))))
        return 0

    interactive = sys.stdin.isatty()
    mode = args.mode or (ask('Install "now" or "idle" (when no round is being played)? [idle] ', ("now", "idle"), "idle")
                         if interactive else "idle")

    if args.back_to is not None:
        res = call(server, token, "POST", "/admin/offer", {"version": args.back_to, "mode": mode})
        print("The board is now offered release %s (%s)." % (res["offer"]["version"], mode))
        print_status(res["status"])
        return 0

    run_tests()
    title = args.title if args.title is not None else (ask("Patch notes title (empty for none): ") if interactive else "")
    notes = args.notes if args.notes is not None else (ask("Patch notes text (empty for none): ") if interactive and title else "")
    files = {}
    for name in release_files():
        with open(os.path.join(LIB, name), "rb") as f:
            files[name] = base64.b64encode(f.read()).decode("ascii")
    res = call(server, token, "POST", "/admin/releases", {"mode": mode, "title": title, "notes": notes, "files": files})
    print("Published release %s (%d files, installs %s)." % (res["version"], res["files"], "now" if mode == "now" else "when idle"))
    print_status(res["status"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
