"""
Idle animations test: board/lib/idles.py must run and draw exactly like js/idles.js. Every animation,
two seeds and brightnesses, 700 ticks (the snake 3,100: seed 2 gets stuck at tick 1,552 and restarts): seed and tick compared after every step, pixels every 7 ticks,
both drawn in full and drawn by changes only every tick (how the S3 draws it), with the clock text
changing every 100 ticks. Also checks the browser's fast-forward (the mirror) against stepping.

Run from the repo root (needs Node and Python 3):  python3 board/tests/test_idles.py
"""
import json
import os
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.join(ROOT, "board", "lib"))

import idles  # noqa: E402
import pixels  # noqa: E402


def first_diff(a, b):
    for i in range(0, min(len(a), len(b)), 6):
        if a[i:i + 6] != b[i:i + 6]:
            p = i // 6
            return "x=%d y=%d: browser #%s, Python #%s" % (p % 128, p // 128, a[i:i + 6], b[i:i + 6])
    return ""


def main():
    js = json.loads(subprocess.check_output(["node", os.path.join(HERE, "js_idles.js")], cwd=ROOT))
    failures = 0
    frames = 0
    timing = {}
    for run in js["runs"]:
        clocks = run["clocks"]
        clock_at = lambda t: clocks[(t // 100) % len(clocks)]  # noqa: E731
        a = idles.make(run["name"], run["seed"])
        inc = pixels.Framebuffer(128, 64)
        inc.brightness = run["brightness"]
        problems = []
        spent = []
        for t, want in enumerate(run["ticks"]):
            if t > 0:
                started = time.time()
                a.step()
                spent.append(time.time() - started)
            if [a.seed, a.tick] != want:
                problems.append("tick %d: browser seed/tick %s, Python %s" % (t, want, [a.seed, a.tick]))
                break
            started = time.time()
            a.draw(inc, clock_at(t), full=(t == 0))
            if t:
                spent[-1] += time.time() - started
            frame = run["frames"].get(str(t))
            if frame:
                frames += 1
                inc_hex = bytes(inc.canvas.pixels).hex()
                full = pixels.Framebuffer(128, 64)
                full.brightness = run["brightness"]
                # A full draw on its own canvas, without disturbing what the changes-only canvas holds.
                shown, fg, ck, dirty = a._shown, a._fg, a._ck, set(a.dirty)
                a.draw(full, clock_at(t), full=True)
                a._shown, a._fg, a._ck, a.dirty = shown, fg, ck, dirty
                for name, hx in (("full", bytes(full.canvas.pixels).hex()), ("changes only", inc_hex)):
                    if hx != frame:
                        problems.append("tick %d (%s): %s" % (t, name, first_diff(frame, hx)))
            if len(problems) > 3:
                break
        spent.sort()
        timing.setdefault(run["name"], []).extend(spent)
        print("%s  %-6s seed %-10d brightness %-4s %d ticks%s" % (
            "FAIL" if problems else "PASS", run["name"], run["seed"], run["brightness"], len(run["ticks"]) - 1,
            "" if not problems else "\n      " + "\n      ".join(problems[:4])))
        failures += 1 if problems else 0
    for name, n, same in js["ffw"]:
        if not same:
            failures += 1
            print("FAIL  %s: the browser's fast-forward to tick %d differs from stepping" % (name, n))
    print("Step and draw, median on this computer: " + ", ".join(
        "%s %.1f ms" % (k, 1000 * sorted(v)[len(v) // 2]) for k, v in timing.items()))
    print("%d frames compared, fast-forward checked: %s" % (frames, "all passed" if not failures else "%d FAILED" % failures))
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
