"""
Pixel-by-pixel test: board/lib/test_pattern.py must draw the hardware-day test pattern exactly
like js/test-pattern.js (what hardware-day.html previews), including the speed and network
report screens with long values, failures and too many rows. Also runs one cycle of the
board's test runner with a fake clock.

Run from the repo root (needs Node and Python 3):  python3 board/tests/test_patterns.py
"""
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.join(ROOT, "board", "lib"))

import pixels  # noqa: E402
import test_pattern  # noqa: E402


class Done(Exception):
    pass


def runner_cycle():
    """One pass through run(): every screen shown, speed measured, network checked."""
    fb = pixels.Framebuffer(128, 64)
    now = [0]
    shown = []

    def clock():
        now[0] += 1000
        return now[0]

    calls = [0]

    def network():
        calls[0] += 1
        if calls[0] > 1:
            raise Done()
        return [("WI-FI", "CONNECTED", True)]

    real_sleep = test_pattern.time.sleep
    test_pattern.time.sleep = lambda s: None
    try:
        test_pattern.run(fb, lambda: shown.append(bytes(fb.canvas.pixels)), clock, network)
    except Done:
        pass
    finally:
        test_pattern.time.sleep = real_sleep
    return shown


def main():
    cases = json.loads(subprocess.check_output(["node", os.path.join(HERE, "js_patterns.js")], cwd=ROOT))
    screens = dict(test_pattern.SCREENS)
    failures = 0
    for c in cases:
        fb = pixels.Framebuffer(128, 64)
        fb.brightness = c["start"]
        results = [tuple(r) for r in c["results"]] if c["results"] else None
        screens[c["id"]](fb, results)
        got = bytes(fb.canvas.pixels).hex()
        ok = got == c["pixels"] and fb.brightness == c["after"]
        label = "%-11s %s, start brightness %s" % (c["id"], "example" if results is None or c["results"] == c.get("example") else "%d rows" % len(results), c["start"])
        if not ok:
            failures += 1
            diff = next((i // 6 for i in range(0, len(got), 6) if got[i:i + 6] != c["pixels"][i:i + 6]), None)
            print("FAIL  " + label + ("  first difference x=%d y=%d" % (diff % 128, diff // 128) if diff is not None else "  brightness not restored"))
        else:
            print("PASS  " + label)
    shown = runner_cycle()
    # A cycle is 8 frames: 6 screens, plus the speed timing's own refresh and the network
    # screen's "checking" message. The fake network stops the run at the second cycle's check,
    # after 7 more frames (4 screens, 2 for speed, 1 "checking").
    ok = len(shown) == 15 and shown[0] == shown[8]
    print(("PASS" if ok else "FAIL") + "  board runner: a full cycle, then it starts over (%d frames)" % len(shown))
    failures += 0 if ok else 1
    rows = test_pattern.measure_speed(pixels.Framebuffer(128, 64), lambda: 0, lambda: None)
    ok = [r[0] for r in rows] == ["EVENT PAGE", "IDLE FRAME", "SHOW FRAME", "FREE MEMORY"]
    print(("PASS" if ok else "FAIL") + "  speed measurement rows")
    failures += 0 if ok else 1
    print("all passed" if not failures else "%d FAILED" % failures)
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
