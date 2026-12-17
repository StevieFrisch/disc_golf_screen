"""
The board's drawing (board/lib/pixels.py, 2026-12-17: colors straight in an RGB565 bitmap, a
color's value worked out once, rectangles filled and letters copied with bitmaptools) draws exactly
what the browser code draws, at the panels' color precision (5 bits red and blue, 6 green: all the
panels can show, and what the palette gave them before; checked on the board).

Every screen of test_screens.py, and every frame of the idle animations and the Game of Life, is
drawn again on an Rgb565Canvas over stand-ins for displayio's Bitmap and for bitmaptools. The stand-ins refuse what the real ones refuse (checked on
the board): fill_region raises past the bitmap's edge, blit raises for a negative x or y, clips at
the right and bottom edges and skips source index 0. Then rules for the edges, each drawn on both a
plain RGB canvas and the stand-in canvas: clipping, letters off the edges and in windows, black
text, a brightness change and clear().
Run from the repo root:  python3 board/tests/test_fast_canvas.py
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.join(ROOT, "board", "lib"))
sys.path.insert(0, HERE)

import pixels  # noqa: E402
import screens  # noqa: E402


class Bitmap:
    """displayio.Bitmap's behavior that matters here: [x, y] with bounds, fill."""

    def __init__(self, width, height, value_count):
        self.width, self.height = width, height
        self.data = [0] * (width * height)

    def __getitem__(self, xy):
        x, y = xy
        if not (0 <= x < self.width and 0 <= y < self.height):
            raise IndexError("pixel out of range")
        return self.data[y * self.width + x]

    def __setitem__(self, xy, v):
        x, y = xy
        if not (0 <= x < self.width and 0 <= y < self.height):
            raise IndexError("pixel out of range")
        self.data[y * self.width + x] = v

    def fill(self, v):
        for i in range(len(self.data)):
            self.data[i] = v


class Tools:
    """bitmaptools.fill_region and blit as they behave on the board."""

    def __init__(self):
        self.fills = self.blits = 0

    def fill_region(self, bm, x1, y1, x2, y2, v):
        if not (0 <= x1 <= bm.width and 0 <= x2 <= bm.width and 0 <= y1 <= bm.height and 0 <= y2 <= bm.height):
            raise ValueError("region out of range")
        self.fills += 1
        for y in range(min(y1, y2), max(y1, y2)):
            for x in range(min(x1, x2), max(x1, x2)):
                bm[x, y] = v

    def blit(self, dest, src, x, y, skip_source_index=None):
        if not (0 <= x <= dest.width and 0 <= y <= dest.height):
            raise ValueError("x or y out of range")
        self.blits += 1
        for sy in range(src.height):
            for sx in range(src.width):
                if x + sx >= dest.width or y + sy >= dest.height:
                    continue
                v = src[sx, sy]
                if v != skip_source_index:
                    dest[x + sx, y + sy] = v


TOOLS = Tools()


def fast_fb():
    return pixels.Framebuffer(128, 64, canvas=pixels.Rgb565Canvas(Bitmap(128, 64, 65536), tools=TOOLS))


FRAME_HEX = 128 * 64 * 3 * 2


def cut(raw):
    """RGB888 bytes at the panels' precision (5, 6 and 5 bits, cut off like rgb565)."""
    b = bytearray(raw)
    for i in range(0, len(b), 3):
        b[i] &= 0xF8
        b[i + 1] &= 0xFC
        b[i + 2] &= 0xF8
    return bytes(b)


def rgb_of(fb):
    c = fb.canvas
    if isinstance(c, pixels.RGBCanvas):
        return cut(c.pixels)
    out = bytearray()
    for y in range(fb.height):
        for x in range(fb.width):
            out.extend(c.get(x, y))
    return bytes(out)


def cut_frames(value):
    """The browser's whole-frame pixels (hex) in a test's JSON, cut to the panels' precision."""
    if isinstance(value, str) and len(value) == FRAME_HEX:
        return cut(bytes.fromhex(value)).hex()
    if isinstance(value, list):
        return [cut_frames(v) for v in value]
    if isinstance(value, dict):
        return {k: cut_frames(v) for k, v in value.items()}
    return value


class CutFrames:
    """Stands in for a test module's subprocess: the browser's frames come back cut."""

    def __init__(self, real):
        self.real = real

    def check_output(self, *a, **k):
        import json
        return json.dumps(cut_frames(json.loads(self.real.check_output(*a, **k))))


failures = []


def same(name, draw):
    a, b = pixels.Framebuffer(128, 64), fast_fb()
    draw(a)
    draw(b)
    if rgb_of(a) != rgb_of(b):
        ra, rb = rgb_of(a), rgb_of(b)
        i = next(i for i in range(len(ra)) if ra[i] != rb[i]) // 3
        failures.append("%s: first different pixel x=%d y=%d" % (name, i % 128, i // 128))


W = (235, 235, 235)
G = (40, 200, 0)


def edges():
    same("rectangles off every edge", lambda fb: [fb.fill_rect(*r, G) for r in
         ((-5, -5, 10, 10), (120, 60, 20, 20), (-3, 30, 200, 2), (10, 10, 0, 5), (10, 10, -3, 5), (2.5, 3.5, 3, 2))])
    same("letters off the left, top, right and bottom", lambda fb: [fb.draw_text("ABC", x, y, W) for x, y in
         ((-3, 0), (0, -2), (120, 20), (5, 61), (-9, -4), (2.5, 7.5))])
    same("large letters off the edges", lambda fb: [screens.draw_scaled(fb, "HEY", x, y, W, 2) for x, y in ((-5, 1), (110, 50), (40, -3))])
    same("clipped windows, 1x and 2x", lambda fb: [screens.draw_clipped(fb, "EVERYBODY WANTS", x, y, W, s, 52, 125) for x, y, s in
         ((40, 10, 1), (47, 20, 2), (-30, 35, 2), (100, 45, 1))])
    same("black text over a fill", lambda fb: [fb.fill_rect(0, 0, 128, 10, G), fb.draw_text("BLACK", 2, 2, (0, 0, 0))])
    same("unknown characters", lambda fb: [fb.draw_text("A~B", 2, 2, W), screens.draw_scaled(fb, "A~B", 2, 20, W, 2)])

    def brightness(fb):
        fb.draw_text("FULL", 2, 2, W)
        fb.brightness = 0.37
        fb.draw_text("DIM", 2, 10, W)
        fb.fill_rect(2, 20, 30, 3, G)
        fb.brightness = 1
        fb.draw_text("FULL", 2, 30, W)
    same("a brightness change between drawings", brightness)

    def cleared(fb):
        fb.draw_text("ONE", 2, 2, (255, 0, 0))
        fb.clear()
        fb.draw_text("TWO", 2, 2, (0, 0, 255))
        fb.draw_text("ONE", 2, 10, (255, 0, 0))
    same("clear hands palette slots out again", cleared)


class ViewCanvas(pixels.Rgb565Canvas):
    """The stand-in canvas, readable like an RGBCanvas (for the animation tests)."""

    @property
    def pixels(self):
        out = bytearray()
        for y in range(self.height):
            for x in range(self.width):
                out.extend(self.get(x, y))
        return out


class FastFramebuffer(pixels.Framebuffer):
    """The board's canvas, readable like an RGBCanvas, for the animation tests (warp at full
    brightness included: it needs up to 435 colors, which the old 255-slot palette could not hold)."""

    def __init__(self, width, height, font=pixels.font3x5, canvas=None):
        super().__init__(width, height, font, canvas or ViewCanvas(Bitmap(width, height, 65536), tools=TOOLS))


def animations():
    """The idle animations and the Game of Life, drawn in full and by changes only, on the stand-in."""
    import test_idles
    import test_life
    import test_sunrise
    plain = pixels.Framebuffer
    pixels.Framebuffer = FastFramebuffer
    mods = (test_idles, test_life, test_sunrise)
    for m in mods:
        m.subprocess = CutFrames(m.subprocess)
    try:
        print("The idle animations on the board's canvas:")
        a = test_idles.main()
        print("The Game of Life on the board's canvas:")
        b = test_life.main()
        print("The boot animation (sunrise) on the board's canvas:")
        b = (b or 0) + (test_sunrise.main() or 0)
    finally:
        pixels.Framebuffer = plain
        for m in mods:
            m.subprocess = m.subprocess.real
    return (a or 0) + (b or 0)


def main():
    import test_screens as ts
    ts.fresh = fast_fb
    ts.hexof = lambda fb: rgb_of(fb).hex()
    ts.subprocess = CutFrames(ts.subprocess)
    print("Every screen of test_screens.py on the board's canvas:")
    code = ts.main()
    ts.subprocess = ts.subprocess.real
    code = (code or 0) + animations()
    edges()
    for f in failures:
        print("FAIL  " + f)
    if TOOLS.fills == 0 or TOOLS.blits == 0:
        failures.append("the fast path was not used (fills %d, glyph copies %d)" % (TOOLS.fills, TOOLS.blits))
        print("FAIL  " + failures[-1])
    ok = not code and not failures
    print("board canvas: %s (%d fills and %d glyph copies made)" % ("all passed" if ok else "FAILED", TOOLS.fills, TOOLS.blits))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
