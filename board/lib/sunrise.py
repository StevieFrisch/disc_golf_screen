"""
Sunrise: the boot animation (owner, 2026-12-17: idea 10 of boot-ideas.html; it replaced HELLO WORLD).
Port of js/sunrise.js, the reference: the same seed and step give the same pixels
(board/tests/test_sunrise.py checks every step). Whole numbers only: the S3's floats have 30 bits.

The board plays it once its first check-in brings something to show (board_app.py), then the screen
is black for BLACK_MS and the board state shows. Each step is drawn whole on a cleared framebuffer.
"""

W, H = 128, 64
TICKS = 60
TICK_MS = 100
BLACK_MS = 250
SIN = (0, 98, 195, 290, 383, 471, 556, 634, 707, 773, 831, 882, 924, 957, 981, 995, 1000, 995, 981, 957, 924, 882, 831, 773, 707, 634, 556, 471, 383, 290, 195, 98,
       0, -98, -195, -290, -383, -471, -556, -634, -707, -773, -831, -882, -924, -957, -981, -995, -1000, -995, -981, -957, -924, -882, -831, -773, -707, -634, -556, -471, -383, -290, -195, -98)
WHITE = (235, 235, 235)
BIRD = (170, 170, 190)
PINE = (0, 160, 40)
RED = (255, 0, 0)
ORANGE = (255, 100, 0)
YELLOW = (230, 160, 0)
RIDGE_COLORS = ((120, 60, 220), (0, 160, 120), (40, 200, 0))
BASES = (33, 44, 55)
AMPS = (7, 5, 3)
RIDGE_AT = (2, 7, 12)
PINES_AT = 23
RAYS = ((7, 0, 8, 0), (5, 5, 6, 6), (0, 7, 0, 8), (-5, 5, -6, 6), (-7, 0, -8, 0), (-5, -5, -6, -6), (0, -7, 0, -8), (5, -5, 6, -6))
DISC = tuple((dx, dy) for dy in range(-5, 6) for dx in range(-5, 6) if dx * dx + dy * dy <= 26)


def h32(x):
    x &= 0xFFFFFFFF
    x = ((x ^ (x >> 16)) * 0x45D9F3B) & 0xFFFFFFFF
    x = ((x ^ (x >> 16)) * 0x45D9F3B) & 0xFFFFFFFF
    return x ^ (x >> 16)


class _Gen:
    """Whole numbers lo..hi from a 32-bit xorshift (the same sequence as the browser's)."""

    def __init__(self, seed):
        self.x = h32(seed) or 1

    def __call__(self, lo, hi):
        x = self.x
        x = (x ^ (x << 13)) & 0xFFFFFFFF
        x ^= x >> 17
        x = (x ^ (x << 5)) & 0xFFFFFFFF
        self.x = x
        return lo + x % (hi - lo + 1)


def mix(a, b, k):
    return (a[0] + (b[0] - a[0]) * k // 1000, a[1] + (b[1] - a[1]) * k // 1000, a[2] + (b[2] - a[2]) * k // 1000)


class Sunrise:
    def __init__(self, seed):
        self.seed = seed & 0xFFFFFFFF
        ir = _Gen(seed)
        self.ridges = []
        for k in range(3):
            waves = ((ir(6, 14), ir(0, 1023)), (ir(16, 30), ir(0, 1023)), (ir(40, 70), ir(0, 1023)))
            ys = []
            for x in range(W):
                s = (600 * SIN[((waves[0][1] + x * waves[0][0]) >> 4) & 63] + 300 * SIN[((waves[1][1] + x * waves[1][0]) >> 4) & 63]
                     + 100 * SIN[((waves[2][1] + x * waves[2][0]) >> 4) & 63])
                y = BASES[k] + (AMPS[k] * s + 500000) // 1000000
                if k:
                    y = max(y, self.ridges[k - 1][0][x] + 3)
                ys.append(min(y, H - 1))
            # Its pixels from left to right: the line, and a vertical run where it climbs or drops more than one.
            px = []
            for x in range(W):
                if x and abs(ys[x] - ys[x - 1]) > 1:
                    for yy in range(min(ys[x], ys[x - 1]) + 1, max(ys[x], ys[x - 1])):
                        px.append((x, yy))
                px.append((x, ys[x]))
            self.ridges.append((ys, px, RIDGE_COLORS[k], RIDGE_AT[k]))
        self.pines = []
        for _ in range(ir(5, 10)):
            x = ir(2, W - 3)
            self.pines.append((x, self.ridges[2][0][x], ir(3, 6)))
        far = self.ridges[0][0]
        self.stars = []
        for _ in range(28):
            x = ir(0, W - 1)
            self.stars.append((x, ir(0, max(0, far[x] - 4)), 22 + ir(0, 14), ir(0, 9)))
        sx = ir(24, 104)
        self.sun = (sx, far[sx] + 6, far[sx] - 12)
        self.birds = []
        for _ in range(ir(2, 4)):
            self.birds.append((32 + ir(0, 10), ir(5, 18), 1 if ir(0, 1) else -1, ir(2, 3)))

    def draw(self, fb, t):
        """Step t (0 to TICKS) on a cleared framebuffer."""
        far = self.ridges[0][0]
        sp = fb.set_pixel
        for x, y, gone, tw in self.stars:
            if t < gone and (t + tw) % 7 != 0:
                sp(x, y, WHITE)
        if t >= 12:
            p = max(0, min(1000, (t - 14) * 1000 // 26))
            e = 2 * p * p // 1000 if p < 500 else 1000 - 2 * (1000 - p) * (1000 - p) // 1000
            sx, frm, to = self.sun
            sy = frm + ((to - frm) * e + 500) // 1000
            c = mix(RED, ORANGE, 2 * p) if p < 500 else mix(ORANGE, YELLOW, 2 * p - 1000)
            # Only above the far ridge: the sun comes up from behind it.
            for dx, dy in DISC:
                x, y = sx + dx, sy + dy
                if 0 <= x < W and y < far[x]:
                    sp(x, y, c)
            if p >= 1000:
                for i in range(8):
                    r = RAYS[i]
                    for j in range(2 if (t + i) % 4 < 2 else 1):
                        x, y = sx + r[2 * j], sy + r[2 * j + 1]
                        if 0 <= x < W and y < far[x]:
                            sp(x, y, c)
        for ys, px, c, at in self.ridges:
            if t < at:
                continue
            upto = min(W - 1, (t - at) * 12)
            for x, y in px:
                if x > upto:
                    break
                sp(x, y, c)
        if t >= PINES_AT:
            for x, y, h in self.pines:
                for j in range(1, h + 1):
                    half = (h - j) >> 1
                    fb.fill_rect(x - half, y - j, 2 * half + 1, 1, PINE)
        for at, y, d, spd in self.birds:
            k = t - at
            if k < 0:
                continue
            bx = -3 + k * spd if d > 0 else W + 2 - k * spd
            up = 1 if k % 3 == 0 else 0
            sp(bx, y, BIRD)
            sp(bx - 1, y - up, BIRD)
            sp(bx + 1, y - up, BIRD)
            sp(bx - 2, y - 2 * up, BIRD)
            sp(bx + 2, y - 2 * up, BIRD)
