"""
Game of Life test: board/lib/life.py (whole rows as bit masks) must run and draw exactly like
js/life.js (one number per cell). Four seeds, 3,100 ticks each, every tick compared (seed,
generation, fade step, live cells), in four colors (one bad), pixels compared at the start, every 250 ticks and around
every fresh start, both drawn in full and drawn by changes only (how the S3 draws it).
Also the clock text and the time reading the board uses.

Run from the repo root (needs Node and Python 3):  python3 board/tests/test_life.py
"""
import json
import os
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.join(ROOT, "board", "lib"))

import life  # noqa: E402
import pixels  # noqa: E402


def count(rows):
    return sum(bin(r).count("1") for r in rows)


def first_diff(a, b):
    for i in range(0, min(len(a), len(b)), 6):
        if a[i:i + 6] != b[i:i + 6]:
            p = i // 6
            return "x=%d y=%d: browser #%s, Python #%s" % (p % 128, p // 128, a[i:i + 6], b[i:i + 6])
    return ""


def main():
    js = json.loads(subprocess.check_output(["node", os.path.join(HERE, "js_life.js")], cwd=ROOT))
    failures = 0
    frames_checked = 0
    step_ms = []

    for run in js["runs"]:
        g = life.Life(run["seed"])
        inc = pixels.Framebuffer(128, 64)        # drawn by changes only, every tick, like the board
        inc.brightness = run["brightness"]
        problems = []
        restarts = 0
        for t, want in enumerate(run["ticks"]):
            if t > 0:
                started = time.time()
                g.step()
                step_ms.append((time.time() - started) * 1000)
            got = [g.seed, g.tick, g.gen, g.fade, count(g.rows)]
            if got != want:
                problems.append("tick %d: browser %s, Python %s" % (t, want, got))
                break
            if g.tick == 0 and t > 0:
                restarts += 1
            frame = run["frames"].get(str(t))
            clock = frame["clock"] if frame else "12:00 PM"
            g.draw(inc, clock, run["color"], full=(t == 0))
            if frame:
                frames_checked += 1
                full = pixels.Framebuffer(128, 64)
                full.brightness = run["brightness"]
                inc_hex = bytes(inc.canvas.pixels).hex()  # before the full draw below updates what counts as drawn
                g.draw(full, frame["clock"], run["color"], full=True)   # same cells and clock as inc, so inc stays in step
                for name, hx in (("full", bytes(full.canvas.pixels).hex()), ("changes only", inc_hex)):
                    if hx != frame["pixels"]:
                        problems.append("tick %d (%s): %s" % (t, name, first_diff(frame["pixels"], hx)))
            if len(problems) > 3:
                break
        print("%s  seed %-10d brightness %-4s %d ticks, %d fresh starts%s" % (
            "FAIL" if problems else "PASS", run["seed"], run["brightness"], len(run["ticks"]), restarts,
            "" if not problems else "\n      " + "\n      ".join(problems[:4])))
        failures += 1 if problems else 0

    for ms, off, want in js["clocks"]:
        got = life.clock_text(ms, off)
        if got != want:
            failures += 1
            print("FAIL  clock %d %d: browser %r, Python %r" % (ms, off, want, got))
    if list(life.SEEDS) != js["seeds"]:
        failures += 1
        print("FAIL  the seed lists differ")
    for n, want in js["seedFor"]:
        if life.seed_for(n) != want:
            failures += 1
            print("FAIL  seed for %d" % n)
    for seed, want in js["nextSeeds"]:
        if life.next_seed(seed) != want:
            failures += 1
            print("FAIL  next seed of %d" % seed)
    for iso, want in (("2026-12-15T22:54:49.648Z", 82489648), ("2026-12-15T00:00:00Z", 0), ("2026-12-15T23:59:59.9Z", 86399900), ("junk", None)):
        if life.ms_of_day(iso) != want:
            failures += 1
            print("FAIL  time of day from %r: %r" % (iso, life.ms_of_day(iso)))

    step_ms.sort()
    print("%d ticks, %d frames, clocks: %s (one generation on this computer: median %.2f ms)" % (
        sum(len(r["ticks"]) for r in js["runs"]), frames_checked,
        "all passed" if not failures else "%d FAILED" % failures, step_ms[len(step_ms) // 2] if step_ms else 0))
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
