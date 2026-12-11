"""
Pixel-by-pixel test: board/lib/pixels.py must draw exactly what js/display.js draws.

Draws every scene in scenes.json with the browser code (via Node, js_render.js) and with the
Python port, twice: into a plain RGB canvas and into a displayio-style Bitmap + Palette
(the way the S3 shows pixels). Any differing pixel fails the test.

Run from the repo root (needs Node and Python 3):  python3 board/tests/test_pixels.py
"""
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.join(ROOT, "board", "lib"))

import pixels  # noqa: E402


class FakeBitmap:
    """Enough of displayio.Bitmap for BitmapCanvas."""

    def __init__(self, width, height, value_count):
        self.width = width
        self.height = height
        self.data = [0] * (width * height)

    def fill(self, v):
        self.data = [v] * (self.width * self.height)

    def __setitem__(self, xy, v):
        self.data[xy[1] * self.width + xy[0]] = v

    def __getitem__(self, xy):
        return self.data[xy[1] * self.width + xy[0]]


class FakePalette(list):
    """Enough of displayio.Palette: fixed number of 0xRRGGBB slots."""

    def __init__(self, n):
        super().__init__([0] * n)


def run_ops(fb, ops):
    fits = []
    names = {"setPixel": "set_pixel", "fillRect": "fill_rect", "drawText": "draw_text",
             "drawTextRight": "draw_text_right", "drawTextCenter": "draw_text_center", "drawBitmap": "draw_bitmap"}
    for op in ops:
        kind, args = op[0], op[1:]
        if kind == "brightness":
            fb.brightness = args[0]
        elif kind == "fit":
            fits.append(fb.fit(args[0], args[1]))
        else:
            getattr(fb, names[kind])(*args)
    return fits


def as_hex(fb):
    out = bytearray(fb.width * fb.height * 3)
    for y in range(fb.height):
        for x in range(fb.width):
            i = (y * fb.width + x) * 3
            out[i:i + 3] = bytes(fb.canvas.get(x, y))
    return out.hex()


def first_diff(a, b, width):
    for i in range(0, len(a), 6):
        if a[i:i + 6] != b[i:i + 6]:
            p = i // 6
            return "first difference at x=%d y=%d: browser #%s, Python #%s" % (p % width, p // width, a[i:i + 6], b[i:i + 6])
    return ""


def main():
    scenes = json.load(open(os.path.join(HERE, "scenes.json")))
    js = json.loads(subprocess.check_output(["node", os.path.join(HERE, "js_render.js")], cwd=ROOT))
    failures = 0
    for name, ops in scenes.items():
        for label, make in (("RGB canvas", lambda: pixels.Framebuffer(128, 64)),
                            ("Bitmap + Palette", lambda: pixels.Framebuffer(
                                128, 64, canvas=pixels.BitmapCanvas(FakeBitmap(128, 64, 256), FakePalette(256))))):
            fb = make()
            fits = run_ops(fb, ops)
            got = as_hex(fb)
            ok = got == js[name]["pixels"] and fits == js[name]["fits"]
            lit = sum(1 for i in range(0, len(got), 6) if got[i:i + 6] != "000000")
            print("%s  %-22s %-17s %4d lit pixels%s" % ("PASS" if ok else "FAIL", name, label, lit,
                  "" if ok else "  " + (first_diff(js[name]["pixels"], got, 128) or "fit(): browser %r, Python %r" % (js[name]["fits"], fits))))
            failures += 0 if ok else 1
    print("all passed" if not failures else "%d FAILED" % failures)
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
