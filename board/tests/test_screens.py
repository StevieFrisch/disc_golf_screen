"""
Pixel-by-pixel test: board/lib/screens.py must draw exactly what js/screens.js draws in every
layout (Scores event pages, Highlights, One list, Results), the Spotify screen, the idle screen (every animation frame) and
the loading screen.

Snapshots come from js_screens.js: hand-made edge cases (real-style event names, ties past 100,
DNF, not started, finals label, no leader, accented names) and the built-in sample data at
every 25th check-in through whole tournaments. Each is drawn by the browser code (in Node) and
by the Python port; page order, page keys and every pixel must match.

Run from the repo root (needs Node and Python 3):  python3 board/tests/test_screens.py
"""
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.join(ROOT, "board", "lib"))

import pixels  # noqa: E402
import screens  # noqa: E402


def fresh():
    return pixels.Framebuffer(128, 64)


def hexof(fb):
    return bytes(fb.canvas.pixels).hex()


LAYOUTS = ("events", "highlights", "list", "results")


def draw_all(snapshot, layout):
    pages = screens.build_pages(snapshot, layout)
    out = []
    if not pages and layout == "events":
        for frame in range(80):
            fb = fresh()
            screens.draw_idle(fb, snapshot, frame)
            out.append({"key": "idle:" + str(frame), "pixels": hexof(fb)})
    for i, p in enumerate(pages):
        fb = fresh()
        screens.draw_page(fb, p, i, len(pages))
        out.append({"key": p["key"], "pixels": hexof(fb)})
    return out


def first_diff(a, b):
    for i in range(0, min(len(a), len(b)), 6):
        if a[i:i + 6] != b[i:i + 6]:
            p = i // 6
            return "x=%d y=%d: browser #%s, Python #%s" % (p % 128, p // 128, a[i:i + 6], b[i:i + 6])
    return ""


def main():
    js = json.loads(subprocess.check_output(["node", os.path.join(HERE, "js_screens.js")], cwd=ROOT))
    failures = 0
    screens_checked = 0

    for name, want in js["names"]:
        got = screens.short_event_name(name)
        if got != want:
            failures += 1
            print("FAIL  short name %r: browser %r, Python %r" % (name, want, got))

    fb = fresh()
    screens.draw_loading(fb)
    if hexof(fb) != js["loading"]:
        failures += 1
        print("FAIL  loading screen: " + first_diff(js["loading"], hexof(fb)))

    for case in js["update"]:
        fb = fresh()
        screens.draw_update(fb, case["u"], case["left"])
        screens_checked += 1
        if hexof(fb) != case["pixels"]:
            failures += 1
            print("FAIL  update %s at %s" % (case["name"], first_diff(case["pixels"], hexof(fb))))
        fb = fresh()
        screens.draw_update(fb, case["u"], 10000)
        screens.draw_update_countdown(fb, case["left"])
        if hexof(fb) != case["countdown"]:
            failures += 1
            print("FAIL  update countdown %s at %s" % (case["name"], first_diff(case["countdown"], hexof(fb))))
        if screens.update_countdown_width(fb, case["left"]) != case["width"]:
            failures += 1
            print("FAIL  update countdown width %s" % case["name"])
    for case in js["colorTest"]:
        fb = fresh()
        screens.draw_color_test(fb, case["ct"])
        screens_checked += 1
        if hexof(fb) != case["pixels"]:
            failures += 1
            print("FAIL  color test %s at %s" % (case["name"], first_diff(case["pixels"], hexof(fb))))
    for text, m, n, want in js["wraps"]:
        got = screens.wrap_lines(text, m, n)
        if got != want:
            failures += 1
            print("FAIL  wrap_lines(%r, %d, %d): browser %r, Python %r" % (text, m, n, want, got))

    for case in js["spotify"]:
        fb = fresh()
        art = case["art"]
        if art:
            art = {"size": art["size"], "palette": [tuple(c) for c in art["palette"]], "index": bytes(art["index"])}
        screens.draw_spotify(fb, case["sp"], case["pos"], art)
        screens_checked += 1
        if hexof(fb) != case["pixels"]:
            failures += 1
            print("FAIL  spotify %s at %s" % (case["name"], first_diff(case["pixels"], hexof(fb))))
    transit_failures = 0
    for case in js["transit"]:
        fb = fresh()
        if "now" in case:
            mem = screens.transit_one_step(case["memBefore"], case["t"], case["el"], case["now"])
            if mem != case["memAfter"]:
                transit_failures += 1
                print("FAIL  transit %s: memory browser %r, Python %r" % (case["name"], case["memAfter"], mem))
            screens.draw_transit(fb, case["t"], case["el"], case["clock"], mem)
        else:
            screens.draw_transit(fb, case["t"], case["el"], case["clock"])
        screens_checked += 1
        if hexof(fb) != case["pixels"]:
            transit_failures += 1
            print("FAIL  transit %s at %s" % (case["name"], first_diff(case["pixels"], hexof(fb))))
    weather_failures = 0
    for case in js["weather"]:
        fb = pixels.Framebuffer(128, 64)
        screens.draw_weather(fb, case["w"], case["layout"], case["clock"], case["t"])
        if hexof(fb) != case["pixels"]:
            weather_failures += 1
            if weather_failures <= 5:
                print("FAIL  weather %s, %s: %s" % (case["name"], case["layout"], first_diff(case["pixels"], hexof(fb))))
    for c in js["weatherPages"]:
        got = screens.weather_page(c["w"], c["ms"], c["pageMs"])
        if got != c["want"]:
            weather_failures += 1
            print("FAIL  weather page %r at %d ms: browser %r, Python %r" % (c["w"], c["ms"], c["want"], got))
    print(("PASS" if not weather_failures else "FAIL") + "  weather                              %d screens, %d page picks" % (len(js["weather"]), len(js["weatherPages"])))
    failures += weather_failures
    clock_failures = 0
    for case in js["clock"]:
        fb = pixels.Framebuffer(128, 64)
        screens.draw_clock(fb, case["clock"], case["ms"], case["offset"])
        if hexof(fb) != case["pixels"]:
            clock_failures += 1
            if clock_failures <= 5:
                print("FAIL  clock %r at %d ms, offset %d: %s" % (case["clock"], case["ms"], case["offset"], first_diff(case["pixels"], hexof(fb))))
    print(("PASS" if not clock_failures else "FAIL") + "  clocks                               %d screens" % len(js["clock"]))
    failures += clock_failures
    for c in js["transitLabels"]:
        got = screens.transit_label(c["a"], c["el"])
        if got != c["want"]:
            transit_failures += 1
            print("FAIL  transit label %r at %d ms: browser %r, Python %r" % (c["a"], c["el"], c["want"], got))
    failures += transit_failures
    print("%s  %-36s %d screens, %d labels" % ("PASS" if not transit_failures else "FAIL", "mbta next arrivals", len(js["transit"]), len(js["transitLabels"])))
    for c in js["positions"]:
        got = screens.spotify_position(c["sp"], c["readAt"], c["now"])
        if got != c["want"]:
            failures += 1
            print("FAIL  spotify position: browser %r, Python %r" % (c["want"], got))
    for c in js["scrolls"]:
        got = screens.spotify_scroll(c["tw"], c["aw"], c["p"])
        if got != c["want"]:
            failures += 1
            print("FAIL  spotify scroll %r: browser %r, Python %r" % (c, c["want"], got))
    print("%s  %-36s %d screens, %d positions, %d scrolls" % ("PASS" if not failures else "FAIL", "spotify now playing", len(js["spotify"]), len(js["positions"]), len(js["scrolls"])))

    for case in js["cases"]:
        problems = []
        counts = []
        for layout in LAYOUTS:
            want = case["layouts"][layout]
            got = draw_all(case["snapshot"], layout)
            screens_checked += len(want)
            counts.append("idle" if want and want[0]["key"].startswith("idle") else str(len(want)))
            if [s["key"] for s in want] != [s["key"] for s in got]:
                problems.append("%s: pages differ: browser %s, Python %s" % (layout, [s["key"] for s in want], [s["key"] for s in got]))
                continue
            for w, g in zip(want, got):
                if w["pixels"] != g["pixels"]:
                    problems.append("%s: %s at %s" % (layout, w["key"], first_diff(w["pixels"], g["pixels"])))
        print("%s  %-36s pages (scores/highl./list/results): %s%s" % ("FAIL" if problems else "PASS", case["name"], "/".join(counts),
                                  "" if not problems else "\n      " + "\n      ".join(problems[:4])))
        failures += 1 if problems else 0

    print("%d screens, %d event names, loading screen: %s" % (
        screens_checked, len(js["names"]), "all passed" if not failures else "%d FAILED" % failures))
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
