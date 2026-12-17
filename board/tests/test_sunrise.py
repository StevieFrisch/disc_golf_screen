"""
Boot animation test: board/lib/sunrise.py must draw exactly like js/sunrise.js. Ten seeds at full and
35% brightness, every step from 0 to TICKS, every pixel. Also: the timing constants agree, and a
seed's sunrise differs from another seed's (each start looks different).

Run from the repo root (needs Node and Python 3):  python3 board/tests/test_sunrise.py
"""
import json
import os
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.join(ROOT, "board", "lib"))

import pixels  # noqa: E402
import sunrise  # noqa: E402


def first_diff(a, b):
    for i in range(0, min(len(a), len(b)), 6):
        if a[i:i + 6] != b[i:i + 6]:
            p = i // 6
            return "x=%d y=%d: browser #%s, Python #%s" % (p % 128, p // 128, a[i:i + 6], b[i:i + 6])
    return ""


def main():
    js = json.loads(subprocess.check_output(["node", os.path.join(HERE, "js_sunrise.js")], cwd=ROOT))
    failures = 0
    if (js["ticks"], js["tickMs"], js["blackMs"]) != (sunrise.TICKS, sunrise.TICK_MS, sunrise.BLACK_MS):
        failures += 1
        print("FAIL  timing: browser %r, Python %r" % ((js["ticks"], js["tickMs"], js["blackMs"]), (sunrise.TICKS, sunrise.TICK_MS, sunrise.BLACK_MS)))
    frames = 0
    spent = []
    for run in js["runs"]:
        s = sunrise.Sunrise(run["seed"])
        problems = []
        if list(s.sun) != run["sun"]:
            problems.append("sun: browser %r, Python %r" % (run["sun"], list(s.sun)))
        for t, want in enumerate(run["frames"]):
            fb = pixels.Framebuffer(128, 64)
            fb.brightness = run["brightness"]
            started = time.time()
            s.draw(fb, t)
            spent.append(time.time() - started)
            frames += 1
            got = bytes(fb.canvas.pixels).hex()
            if got != want:
                problems.append("step %d: %s" % (t, first_diff(want, got)))
            if len(problems) > 3:
                break
        print("%s  seed %-10d brightness %-4s %d steps%s" % ("FAIL" if problems else "PASS", run["seed"], run["brightness"],
              len(run["frames"]), "" if not problems else "\n      " + "\n      ".join(problems[:4])))
        failures += 1 if problems else 0
    last = {}
    for run in js["runs"]:
        if run["brightness"] == 1:
            last[run["seed"]] = run["frames"][-1]
    if len(set(last.values())) != len(last):
        failures += 1
        print("FAIL  two seeds gave the same sunrise")
    spent.sort()
    print("%d steps compared, %d different sunrises: %s (one step on this computer: median %.2f ms)" % (
        frames, len(set(last.values())), "all passed" if not failures else "%d FAILED" % failures, 1000 * spent[len(spent) // 2]))
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
