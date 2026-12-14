"""
Test pattern for hardware day: a port of js/test-pattern.js (same screens, same pixels; checked
by board/tests/test_patterns.py), plus run(), which cycles through the screens on the real
panels and measures drawing speed and the network.

Turn it on with TEST_PATTERN = 1 in settings.toml; code.py then runs this instead of the
scoreboard. Results are also printed to the serial console.
"""

import gc
import time

import screens
from pixels import js_round

WHITE = (235, 235, 235)
DIM = (120, 120, 120)
AMBER = (255, 176, 0)
GREEN = (70, 230, 90)
RED = (255, 60, 60)

SCREEN_MS = 8000
IDLE_OK_MS = 100  # the idle animation runs at 10 frames a second




def big(fb, text, x, y, s, c):
    """Text drawn s times bigger. Unknown characters are skipped."""
    f = fb.font
    t = str(text).upper()
    for i in range(len(t)):
        g = f.GLYPHS.get(t[i])
        if g is None:
            continue
        for r in range(f.HEIGHT):
            for k in range(f.WIDTH):
                if g[r] & (1 << (f.WIDTH - 1 - k)):
                    fb.fill_rect(x + (i * f.ADVANCE + k) * s, y + r * s, s, s, c)


def outline(fb, x, y, w, h, c):
    fb.fill_rect(x, y, w, 1, c)
    fb.fill_rect(x, y + h - 1, w, 1, c)
    fb.fill_rect(x, y, 1, h, c)
    fb.fill_rect(x + w - 1, y, 1, h, c)


def center_in(fb, text, x, w, y, c):
    fb.draw_text(text, x + (w - fb.text_width(text)) // 2, y, c)


def panels(fb, results=None):
    halves = (("A", "S3 HERE", WHITE), ("B", "SECOND", AMBER))
    for i in range(2):
        x = i * 64
        letter, note, c = halves[i]
        outline(fb, x, 0, 64, 64, c)
        big(fb, letter, x + 26, 12, 4, c)
        center_in(fb, "PANEL " + letter, x, 64, 40, c)
        center_in(fb, note, x, 64, 48, DIM)


def colors(fb, results=None):
    bands = (("RED", (255, 0, 0)), ("GREEN", (0, 255, 0)), ("BLUE", (0, 0, 255)), ("WHITE", (255, 255, 255)))
    for i in range(4):
        x = i * 32
        center_in(fb, bands[i][0], x, 32, 2, bands[i][1])
        fb.fill_rect(x + 2, 10, 28, 54, bands[i][1])


ROW_COLORS = ((255, 60, 60), (255, 176, 0), (230, 230, 60), (70, 230, 90), (60, 220, 220), (70, 130, 255), (190, 100, 255), (235, 235, 235))


def rows(fb, results=None):
    for i in range(8):
        y = i * 8
        c = ROW_COLORS[i]
        fb.fill_rect(0, y, fb.width, 8, (js_round(c[0] * 0.25), js_round(c[1] * 0.25), js_round(c[2] * 0.25)))
        fb.draw_text("ROW " + str(y), 3, y + 2, c)
        fb.draw_text_right("TOP HALF" if i < 4 else "BOTTOM HALF", fb.width - 4, y + 2, c)
    outline(fb, 0, 0, fb.width, fb.height, WHITE)


LEVELS = (100, 50, 25, 15, 10, 5)


def brightness(fb, results=None):
    saved = fb.brightness
    for i in range(len(LEVELS)):
        x = i * 21 + 1
        fb.brightness = 1
        center_in(fb, str(LEVELS[i]), x, 21, 2, DIM)
        fb.brightness = LEVELS[i] / 100
        center_in(fb, "LEE", x, 21, 12, WHITE)
        center_in(fb, "-3", x, 21, 20, GREEN)
        center_in(fb, "+2", x, 21, 28, RED)
        center_in(fb, "T4", x, 21, 36, AMBER)
        center_in(fb, "F", x, 21, 44, DIM)
    fb.brightness = 1
    fb.draw_text_center("PICK LOWEST READABLE", 57, DIM)
    fb.brightness = saved


def report(fb, title, results):
    """results: list of (label, value text, ok) where ok is True (green), False (red) or None (white)."""
    fb.fill_rect(0, 0, fb.width, 9, (28, 28, 28))
    fb.draw_text(title, 2, 2, WHITE)
    for i in range(min(len(results), 6)):
        label, value, ok = results[i]
        y = 12 + i * 8
        fb.draw_text(label, 2, y, DIM)
        fb.draw_text_right(fb.fit(value, 70), fb.width - 3, y, RED if ok is False else GREEN if ok is True else WHITE)


def speed(fb, results):
    report(fb, "DRAWING SPEED", results)


def network(fb, results):
    report(fb, "WI-FI AND SERVER", results)


SCREENS = (
    ("panels", panels),
    ("colors", colors),
    ("rows", rows),
    ("brightness", brightness),
    ("speed", speed),
    ("network", network),
)

# A busy event page to time, the same shape the server sends.
_EVENT = {"id": "t", "name": "Cedar Ridge Open", "status": "live", "round": 2, "totalRounds": 3, "color": (60, 200, 90),
          "leaders": {"MPO": {"id": 99, "name": "Milo Calder", "place": 1, "toPar": -13, "roundToPar": -7, "thru": 14, "status": "playing"}}}
_SNAPSHOT = {
    "events": [_EVENT, {"id": "u", "name": "Winter Chill Cup", "status": "upcoming", "startDate": "2027-01-09", "color": (1, 2, 3)}],
    "players": [{"id": i, "name": "Player Number" + str(i), "eventId": "t", "division": "MPO", "place": i + 2, "tied": i % 2 == 0,
                 "toPar": i - 9, "roundToPar": i - 4, "thru": 9 + i, "status": "playing"} for i in range(1, 5)],
}


def _ms(clock, start):
    return clock() - start


def measure_speed(fb, clock, refresh):
    """Times drawing and showing a frame. clock() returns ms; refresh() shows the framebuffer."""
    pages = screens.build_pages(_SNAPSHOT)
    times = []
    for _ in range(3):
        fb.clear()
        t = clock()
        screens.draw_page(fb, pages[0], 0, len(pages))
        times.append(_ms(clock, t))
    page_ms = min(times)
    idle = {"events": [_SNAPSHOT["events"][1]], "players": []}
    times = []
    for frame in range(3):
        fb.clear()
        t = clock()
        screens.draw_idle(fb, idle, frame + 5)
        times.append(_ms(clock, t))
    idle_ms = min(times)
    t = clock()
    refresh()
    show_ms = _ms(clock, t)
    gc.collect()
    try:
        free_kb = str(gc.mem_free() // 1024) + " KB"  # CircuitPython only
    except AttributeError:
        free_kb = "-"
    return [
        ("EVENT PAGE", str(page_ms) + " MS", None),
        ("IDLE FRAME", str(idle_ms) + " MS", idle_ms < IDLE_OK_MS),
        ("SHOW FRAME", str(show_ms) + " MS", None),
        ("FREE MEMORY", free_kb, None),
    ]


def run(fb, refresh, clock, check_network, feed=None):
    """
    Shows each screen for SCREEN_MS, forever. refresh() shows the framebuffer; clock() is ms;
    check_network() returns rows for the network screen; feed() keeps a watchdog happy.
    """
    while True:
        for name, draw in SCREENS:
            results = None
            if name == "speed":
                results = measure_speed(fb, clock, refresh)
            elif name == "network":
                fb.clear()
                fb.draw_text_center("CHECKING WI-FI", 29, DIM)
                refresh()
                results = check_network()
            fb.clear()
            draw(fb, results)
            refresh()
            print("test pattern:", name, results if results else "")
            started = clock()
            while clock() - started < SCREEN_MS:
                if feed:
                    feed()
                time.sleep(0.1)
