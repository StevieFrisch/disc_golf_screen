"""
Pixel-by-pixel test: board/lib/pixels.py must draw exactly what js/display.js draws.

Draws every scene in scenes.json with the browser code (via Node, js_render.js) and with the
Python port, twice: into a plain RGB canvas and into a displayio-style Bitmap + Palette
(the way the S3 shows pixels). Any differing pixel fails the test.

Run from the repo root (needs Node and Python 3):  python3 board/tests/test_pixels.py
"""
import json
import math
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
    failures += dimming()
    print("all passed" if not failures else "%d FAILED" % failures)
    return 1 if failures else 0


def board_float(x):
    """x as the S3 stores a float: CircuitPython there keeps 30 bits (a 32-bit float with its two
    lowest bits cleared), so 1 + 2**-22 == 1.0 on the board (checked 2026-12-17)."""
    import struct
    bits = struct.unpack("<I", struct.pack("<f", x))[0] & ~3
    return struct.unpack("<f", struct.pack("<I", bits))[0]


def dimming():
    """Dimming is whole-number math (thousandths, halves up), the same in the browser and on the
    board, whatever the floats: before 2026-12-17 the board's coarser floats rounded some halves
    the other way (10 x 0.35: 3 in the browser, 4 on the board)."""
    levels = [k / 1000 for k in range(0, 1001)]
    js = json.loads(subprocess.check_output(["node", "-e", """
const fs = require("fs"), vm = require("vm"), ctx = {}; vm.createContext(ctx);
vm.runInContext(fs.readFileSync("js/display.js", "utf8") + ";this.F = Framebuffer;", ctx);
const fb = new ctx.F(256, 1, null), out = [];
for (let k = 0; k <= 1000; k += 1) {
  fb.brightness = k / 1000;
  for (let c = 0; c < 256; c++) fb.setPixel(c, 0, [c, 255 - c, c]);
  out.push(Array.from(fb.pixels.filter((_, i) => i % 3 === 0)));
}
process.stdout.write(JSON.stringify(out));
"""], cwd=ROOT))
    bad = []
    for k, b in enumerate(levels):
        fb = pixels.Framebuffer(256, 1)
        fb.brightness = b
        for c in range(256):
            fb.set_pixel(c, 0, (c, 255 - c, c))
        got = list(fb.canvas.pixels[0::3])
        if got != js[k]:
            bad.append("brightness %s: channel %d" % (b, next(c for c in range(256) if got[c] != js[k][c])))
        # The board works out the thousandths from its own floats: the same number.
        bb = board_float(b)
        if math.floor(board_float(board_float(bb * 1000.0) + 0.5)) != k:
            bad.append("brightness %s: thousandths differ with the board's floats" % b)
    print("%s  dimming: 1,001 brightness levels x 256 channel values, browser and board, board floats%s" % (
        "PASS" if not bad else "FAIL", "" if not bad else "\n      " + "\n      ".join(bad[:4])))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
