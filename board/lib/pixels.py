"""
Pixel drawing for the board: a line-by-line port of js/display.js (Framebuffer), so the
board draws exactly what the simulator and board-sim.html draw. Runs on CircuitPython (the
Matrix Portal S3) and on normal Python (for the pixel-by-pixel tests in board/tests).

Where the pixels go is a "canvas":
- RGBCanvas: a plain RGB byte array, like the browser's Framebuffer.pixels. Used by tests.
- Rgb565Canvas: a displayio Bitmap of RGB565 values shown through a ColorConverter: what the LED
  panels show on the S3 since 2026-12-17. Any number of colors (the warp animation needs up to 435).
- BitmapCanvas: a displayio Bitmap plus Palette (the board's canvas before 2026-12-17). Each
  distinct color gets a palette slot; slots are handed out again after clear(); more than 255
  colors between clears show as the last slot's color.

Rounding follows JavaScript on purpose (Math.round and Math.floor), not Python's round(),
which rounds halves to even and would make some dimmed colors differ by one. Dimming itself is
whole-number math in thousandths, halves up, in both (2026-12-17): the S3's CircuitPython floats
have 30 bits, so c * 0.35 rounded some halves the other way there (found by drawing on the board).

Speed (2026-12-17, measured on the S3: about 140 us a pixel through set_pixel): a color is worked
out once per brightness (Framebuffer.value), rectangles are filled in one call, and letters fully
on the canvas are copied from cached glyph bitmaps, both with CircuitPython's bitmaptools (C code)
on the board. Everything else, and every canvas without bitmaptools (the laptop tests), takes the
same per-pixel path as before, so the pixels are the same either way (tests/test_fast_canvas.py).
"""

import math

import font3x5

try:
    import bitmaptools  # CircuitPython's drawing helpers in C (fill_region, blit); not on the laptop
except ImportError:
    bitmaptools = None

GLYPH_CACHE_MAX = 400  # cached glyph bitmaps (letter, scale, palette index) before starting over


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

    # The canvas side of Framebuffer.value: what put() and fill() take for a (dimmed) color.
    def value(self, rgb):
        return rgb

    def put(self, x, y, v):
        self.set(x, y, v)

    def fill(self, x0, y0, x1, y1, v):
        """[x0, x1) x [y0, y1), already inside the canvas."""
        for yy in range(y0, y1):
            for xx in range(x0, x1):
                self.set(xx, yy, v)

    blit_glyph = None  # no fast glyphs: Framebuffer draws them pixel by pixel


class BitmapCanvas:
    """
    Pixels in a displayio Bitmap (one palette index per pixel) and its Palette, as the S3
    shows them. Index 0 is always black. Up to len(palette) - 1 other colors at once.
    """

    def __init__(self, bitmap, palette, tools=None):
        self.bitmap = bitmap
        self.palette = palette
        self.width = bitmap.width
        self.height = bitmap.height
        self._slots = {}
        self.overflow = 0
        palette[0] = 0x000000
        # bitmaptools on the board (tests pass a stand-in); without it, plain loops.
        self.tools = bitmaptools if tools is None else tools
        self._glyphs = {}
        if not self.tools:
            self.blit_glyph = None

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

    def value(self, rgb):
        return self._index(rgb)

    def put(self, x, y, v):
        self.bitmap[x, y] = v

    def fill(self, x0, y0, x1, y1, v):
        """[x0, x1) x [y0, y1), already inside the canvas (fill_region refuses anything past it)."""
        if self.tools:
            self.tools.fill_region(self.bitmap, x0, y0, x1, y1, v)
            return
        b = self.bitmap
        for yy in range(y0, y1):
            for xx in range(x0, x1):
                b[xx, yy] = v

    def glyph_bitmap(self, w, h):
        return type(self.bitmap)(w, h, len(self.palette))

    def blit_glyph(self, key, rows, w, h, s, x, y, v):
        """A letter at scale s with palette index v (not 0) at x, y, wholly inside the canvas: copied
        from a cached bitmap; its unlit pixels are left alone (skip_source_index=0)."""
        g = self._glyphs.get(key)
        if g is None:
            if len(self._glyphs) >= GLYPH_CACHE_MAX:
                self._glyphs = {}
            g = self.glyph_bitmap(w * s, h * s)
            for r in range(h):
                bits = rows[r]
                for k in range(w):
                    if bits & (1 << (w - 1 - k)):
                        for dy in range(s):
                            for dx in range(s):
                                g[k * s + dx, r * s + dy] = v
            self._glyphs[key] = g
        self.tools.blit(self.bitmap, g, x, y, skip_source_index=0)


def rgb565(rgb):
    """The 16-bit color the panels get: 5 bits red, 6 green, 5 blue, cut off (not rounded), exactly
    as displayio turned palette colors into the RGBMatrix's pixels (checked on the board,
    2026-12-17: all 8,192 framebuffer values the same either way)."""
    return ((rgb[0] & 0xF8) << 8) | ((rgb[1] & 0xFC) << 3) | (rgb[2] >> 3)


class Rgb565Canvas(BitmapCanvas):
    """
    Pixels in a displayio Bitmap of RGB565 values (value_count 65536), shown through
    displayio.ColorConverter(input_colorspace=Colorspace.RGB565). No palette, so no limit on the
    number of colors (owner, 2026-12-17: the warp animation's stars showed wrong colors once the
    palette's 255 slots were full). Fills and letter copies work as on BitmapCanvas.
    """

    def __init__(self, bitmap, tools=None):
        self.bitmap = bitmap
        self.palette = None
        self.width = bitmap.width
        self.height = bitmap.height
        self.overflow = 0
        self.tools = bitmaptools if tools is None else tools
        self._glyphs = {}
        if not self.tools:
            self.blit_glyph = None

    def clear(self):
        self.bitmap.fill(0)

    def value(self, rgb):
        return rgb565(rgb)

    def set(self, x, y, rgb):
        self.bitmap[x, y] = rgb565(rgb)

    def get(self, x, y):
        v = self.bitmap[x, y]
        return ((v >> 11) << 3, ((v >> 5) & 0x3F) << 2, (v & 0x1F) << 3)

    def glyph_bitmap(self, w, h):
        return type(self.bitmap)(w, h, 65536)


class Framebuffer:
    """Same methods as js/display.js Framebuffer, in Python naming (set_pixel = setPixel)."""

    def __init__(self, width, height, font=font3x5, canvas=None):
        self.width = width
        self.height = height
        self.font = font
        self.brightness = 1
        self.canvas = canvas if canvas is not None else RGBCanvas(width, height)
        self._values = {}
        self._values_b = None
        self._t = 1000  # brightness in thousandths
        # On the board, set_pixel writes the color value straight into the Bitmap (each extra
        # Python call costs tens of microseconds on the S3).
        self._bm = canvas.bitmap if isinstance(canvas, BitmapCanvas) else None

    def clear(self):
        self.canvas.clear()
        self._values = {}  # the canvas hands its palette slots out again

    def value(self, c):
        """The canvas value of color c at this brightness: worked out once per color."""
        b = self.brightness
        if b != self._values_b:
            self._values = {}
            self._values_b = b
            self._t = js_round(b * 1000)
        key = c if type(c) is tuple else tuple(c)
        v = self._values.get(key)
        if v is None:
            # Whole-number math, halves up, like js/display.js (2026-12-17): the S3's floats are
            # coarser (30 bits), so c * 0.35 + 0.5 rounded some halves the other way there.
            t = self._t
            v = self.canvas.value(((c[0] * t + 500) // 1000, (c[1] * t + 500) // 1000, (c[2] * t + 500) // 1000))
            self._values[key] = v
        return v

    def set_pixel(self, x, y, c):
        if type(x) is not int:
            x = math.floor(x)
        if type(y) is not int:
            y = math.floor(y)
        if x < 0 or y < 0 or x >= self.width or y >= self.height:
            return
        v = None
        if self.brightness == self._values_b:
            v = self._values.get(c if type(c) is tuple else tuple(c))
        if v is None:
            v = self.value(c)
        bm = self._bm
        if bm is not None:
            bm[x, y] = v
        else:
            self.canvas.put(x, y, v)

    def fill_rect(self, x, y, w, h, c):
        if type(x) is int and type(y) is int and type(w) is int and type(h) is int:
            # Whole pixels (nearly always): the part inside the canvas in one call.
            x0, y0 = max(x, 0), max(y, 0)
            x1, y1 = min(x + w, self.width), min(y + h, self.height)
            if x0 < x1 and y0 < y1:
                self.canvas.fill(x0, y0, x1, y1, self.value(c))
            return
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
        self.draw_glyphs(text, x, y, c, 1, True)

    def draw_glyphs(self, text, x, y, c, s, unknown_as_question, x0=None, x1=None):
        """Text at scale s (each font pixel an s x s block), unknown characters as '?' or blank, and
        if x0 and x1 are given only the pixels between them (inclusive). draw_text and the screens'
        draw_scaled and draw_clipped draw through here: a letter wholly on the canvas (and in the
        window) is copied in one go when the canvas can, else pixel by pixel as before."""
        f = self.font
        text = str(text).upper()
        W, H, A = f.WIDTH, f.HEIGHT, f.ADVANCE
        glyphs = f.GLYPHS
        blit = self.canvas.blit_glyph
        v = self.value(c) if blit else None
        whole = blit is not None and v != 0 and type(x) is int and type(y) is int and y >= 0 and y + H * s <= self.height
        windowed = x0 is not None
        for n in range(len(text)):
            ch = text[n]
            rows = glyphs.get(ch)
            if rows is None:
                if not unknown_as_question:
                    continue
                ch = "?"
                rows = glyphs["?"]
            gx = x + n * A * s
            if windowed and (gx > x1 or gx + W * s <= x0):
                continue
            if whole and gx >= 0 and gx + W * s <= self.width and (not windowed or (gx >= x0 and gx + W * s - 1 <= x1)):
                blit((f.NAME, ch, s, v), rows, W, H, s, gx, y, v)  # the font's name too: two fonts share the cache
                continue
            for r in range(H):
                bits = rows[r]
                for k in range(W):
                    if not bits & (1 << (W - 1 - k)):
                        continue
                    if s == 1:
                        if not windowed or x0 <= gx + k <= x1:
                            self.set_pixel(gx + k, y + r, c)
                        continue
                    for dy in range(s):
                        for dx in range(s):
                            px = gx + k * s + dx
                            if not windowed or x0 <= px <= x1:
                                self.set_pixel(px, y + r * s + dy, c)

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
