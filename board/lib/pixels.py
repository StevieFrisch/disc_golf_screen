"""
Pixel drawing for the board: a line-by-line port of js/display.js (Framebuffer), so the
board draws exactly what the simulator and board-sim.html draw. Runs on CircuitPython (the
Matrix Portal S3) and on normal Python (for the pixel-by-pixel tests in board/tests).

Where the pixels go is a "canvas":
- RGBCanvas: a plain RGB byte array, like the browser's Framebuffer.pixels. Used by tests.
- BitmapCanvas: a displayio Bitmap plus Palette, which is what the LED panels show on the S3.
  Each distinct color gets a palette slot; slots are handed out again after clear().

Rounding follows JavaScript on purpose (Math.round and Math.floor), not Python's round(),
which rounds halves to even and would make some dimmed colors differ by one.
"""

import math

import font3x5


def js_round(v):
    """Math.round for the values used here: halves go up (2.5 -> 3, -2.5 -> -2)."""
    return math.floor(v + 0.5)


class RGBCanvas:
    """Plain RGB pixels, 3 bytes per pixel, row by row: same layout as Framebuffer.pixels in JS."""

    def __init__(self, width, height):
        self.width = width
        self.height = height
        self.pixels = bytearray(width * height * 3)

    def clear(self):
        for i in range(len(self.pixels)):
            self.pixels[i] = 0

    def set(self, x, y, rgb):
        i = (y * self.width + x) * 3
        self.pixels[i] = rgb[0]
        self.pixels[i + 1] = rgb[1]
        self.pixels[i + 2] = rgb[2]

    def get(self, x, y):
        i = (y * self.width + x) * 3
        return (self.pixels[i], self.pixels[i + 1], self.pixels[i + 2])


class BitmapCanvas:
    """
    Pixels in a displayio Bitmap (one palette index per pixel) and its Palette, as the S3
    shows them. Index 0 is always black. Up to len(palette) - 1 other colors at once.
    """

    def __init__(self, bitmap, palette):
        self.bitmap = bitmap
        self.palette = palette
        self.width = bitmap.width
        self.height = bitmap.height
        self._slots = {}
        self.overflow = 0
        palette[0] = 0x000000

    def clear(self):
        self.bitmap.fill(0)
        self._slots = {}
        self.overflow = 0

    def _index(self, rgb):
        key = (rgb[0] << 16) | (rgb[1] << 8) | rgb[2]
        if key == 0:
            return 0
        i = self._slots.get(key)
        if i is None:
            i = len(self._slots) + 1
            if i >= len(self.palette):
                self.overflow += 1  # more colors than palette slots: reuse the last slot
                i = len(self.palette) - 1
            else:
                self.palette[i] = key
                self._slots[key] = i
        return i

    def set(self, x, y, rgb):
        self.bitmap[x, y] = self._index(rgb)

    def get(self, x, y):
        v = self.palette[self.bitmap[x, y]]
        return ((v >> 16) & 255, (v >> 8) & 255, v & 255)


class Framebuffer:
    """Same methods as js/display.js Framebuffer, in Python naming (set_pixel = setPixel)."""

    def __init__(self, width, height, font=font3x5, canvas=None):
        self.width = width
        self.height = height
        self.font = font
        self.brightness = 1
        self.canvas = canvas if canvas is not None else RGBCanvas(width, height)

    def clear(self):
        self.canvas.clear()

    def set_pixel(self, x, y, c):
        x = math.floor(x)
        y = math.floor(y)
        if x < 0 or y < 0 or x >= self.width or y >= self.height:
            return
        b = self.brightness
        self.canvas.set(x, y, (js_round(c[0] * b), js_round(c[1] * b), js_round(c[2] * b)))

    def fill_rect(self, x, y, w, h, c):
        # Same stepping as the JS loops, which also handles fractional positions the same way.
        yy = y
        while yy < y + h:
            xx = x
            while xx < x + w:
                self.set_pixel(xx, yy, c)
                xx += 1
            yy += 1

    def text_width(self, text):
        n = len(str(text))
        return n * self.font.ADVANCE - 1 if n else 0

    def fit(self, text, max_width):
        """Cut text so it fits in max_width pixels."""
        text = str(text)
        most = math.floor((max_width + 1) / self.font.ADVANCE)
        # text[:most] with a negative most drops characters from the end, exactly like JS slice(0, most).
        return text if len(text) <= most else text[:most].rstrip()

    def draw_text(self, text, x, y, c):
        # Note: JS walks UTF-16 units, Python walks characters; they differ only for emoji-like
        # characters, which do not occur in player or event names.
        f = self.font
        text = str(text).upper()
        unknown = f.GLYPHS["?"]
        for n in range(len(text)):
            rows = f.GLYPHS.get(text[n], unknown)
            for r in range(f.HEIGHT):
                bits = rows[r]
                for col in range(f.WIDTH):
                    if bits & (1 << (f.WIDTH - 1 - col)):
                        self.set_pixel(x + n * f.ADVANCE + col, y + r, c)

    def draw_text_right(self, text, right_x, y, c):
        self.draw_text(text, right_x - self.text_width(text) + 1, y, c)

    def draw_text_center(self, text, y, c):
        self.draw_text(text, math.floor((self.width - self.text_width(text)) / 2), y, c)

    def draw_bitmap(self, rows, x, y, palette):
        """rows: list of strings; palette maps a character to a color. Unmapped characters are skipped."""
        for r in range(len(rows)):
            row = rows[r]
            for col in range(len(row)):
                c = palette.get(row[col])
                if c:
                    self.set_pixel(x + col, y + r, c)
