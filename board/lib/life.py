"""
Conway's Game of Life idle screen: the board's copy of js/life.js (read its top comment for the
rules). It must give the same pixels; board/tests/test_life.py runs both for thousands of ticks.

For speed on the S3 each row of 128 cells is one integer (bit x = cell x), and a whole row is
worked out at once with bit operations: the eight neighbors are added with bitwise adders, and
each cell's age (1 to 7) is kept in three bit planes. draw() only touches the cells whose color
changed since the last draw, unless asked for a full redraw.
"""

W = 128
H = 56
TICK_MS = 200
STUCK_TICKS = 15
MAX_GENS = 3000
FADE_TICKS = 5
AGE_COLORS = [None, (200, 255, 255), (90, 200, 255), (70, 230, 90), (200, 210, 40), (255, 140, 26), (220, 60, 40), (120, 30, 60)]
LINE = (45, 45, 45)
CLOCK = (150, 150, 150)

M32 = 0xFFFFFFFF
MASK = (1 << W) - 1
TOP = W - 1


def js_round(v):
    # Math.round: halves go up.
    f = int(v // 1)
    return f + 1 if v - f >= 0.5 else f


def xorshift(x):
    x ^= (x << 13) & M32
    x ^= x >> 17
    x ^= (x << 5) & M32
    return x & M32


def next_seed(seed):
    return xorshift(((seed ^ 0x9E3779B9) & M32) or 1)


class Life:
    def __init__(self, seed):
        self._fresh(seed)
        self.tick = 0
        self._drawn = None  # (seed, fade, p0, p1, p2) as last drawn

    def _fresh(self, seed):
        s = (seed & M32) or 1
        r = s
        rows = []
        for _ in range(H):
            row = 0
            for k in range(4):
                r = xorshift(r)
                a = r
                r = xorshift(r)
                row |= (a & r) << (32 * k)
            rows.append(row)
        self.seed = s
        self.gen = 0
        self.rows = rows
        self.p0 = list(rows)   # age 1 for every live cell
        self.p1 = [0] * H
        self.p2 = [0] * H
        self.history = [tuple(rows)]
        self.stuck = 0
        self.fade = -1

    def step(self):
        """One tick: a generation, a fade step or a fresh start."""
        self.tick += 1
        if self.fade >= 0:
            self.fade += 1
            if self.fade >= FADE_TICKS:
                self._fresh(next_seed(self.seed))
                self.tick = 0
            return
        rows, p0, p1, p2 = self.rows, self.p0, self.p1, self.p2
        new_rows = [0] * H
        n0 = [0] * H
        n1 = [0] * H
        n2 = [0] * H
        for y in range(H):
            mid = rows[y]
            s0 = s1 = s2 = 0
            for j, r in enumerate((rows[y - 1], mid, rows[(y + 1) % H])):
                left = ((r << 1) | (r >> TOP)) & MASK    # bit x holds cell x-1
                right = (r >> 1) | ((r & 1) << TOP)      # bit x holds cell x+1
                for v in ((left, right) if j == 1 else (left, right, r)):  # not the cell itself
                    c0 = s0 & v
                    s0 ^= v
                    c1 = s1 & c0
                    s1 ^= c0
                    s2 ^= c1
            alive = s1 & ~s2 & (s0 | mid) & MASK
            keep = alive & mid
            born = alive & ~mid
            a0, a1, a2 = p0[y], p1[y], p2[y]
            sat = a0 & a1 & a2
            new_rows[y] = alive
            n0[y] = (((~a0) | sat) & keep) | born
            n1[y] = ((a1 ^ a0) | sat) & keep
            n2[y] = ((a2 ^ (a1 & a0)) | sat) & keep
        self.rows, self.p0, self.p1, self.p2 = new_rows, n0, n1, n2
        self.gen += 1
        k = tuple(new_rows)
        self.stuck = self.stuck + 1 if k in self.history else 0
        self.history.append(k)
        if len(self.history) > 4:
            self.history.pop(0)
        if self.stuck >= STUCK_TICKS or self.gen >= MAX_GENS:
            self.fade = 0

    def advance(self, n):
        for _ in range(n):
            self.step()

    def age(self, x, y):
        return ((self.p0[y] >> x) & 1) | (((self.p1[y] >> x) & 1) << 1) | (((self.p2[y] >> x) & 1) << 2)

    def draw(self, fb, clock, full=True):
        """
        Draws the field and the clock. full=False only redraws cells whose color changed since
        the last draw (the rest of the screen must still hold that draw). Same pixels as Life.draw in JS.
        """
        f = 1 - self.fade / FADE_TICKS if self.fade > 0 else 1
        b = fb.brightness
        colors = [(0, 0, 0)]
        for c in AGE_COLORS[1:]:
            if f != 1:
                c = (js_round(c[0] * f), js_round(c[1] * f), js_round(c[2] * f))
            colors.append((js_round(c[0] * b), js_round(c[1] * b), js_round(c[2] * b)))
        drawn = self._drawn
        if drawn is None or drawn[0] != self.seed or drawn[1] != self.fade or self.fade > 0:
            full = True
        canvas = fb.canvas
        p0, p1, p2 = self.p0, self.p1, self.p2
        if full:
            fb.clear()
        for y in range(H):
            a0, a1, a2 = p0[y], p1[y], p2[y]
            m = (a0 | a1 | a2) if full else ((a0 ^ drawn[2][y]) | (a1 ^ drawn[3][y]) | (a2 ^ drawn[4][y]))
            x = 0
            while m:
                byte = m & 0xFF
                if byte:
                    for i in range(8):
                        if (byte >> i) & 1:
                            xx = x + i
                            canvas.set(xx, y, colors[((a0 >> xx) & 1) | (((a1 >> xx) & 1) << 1) | (((a2 >> xx) & 1) << 2)])
                m >>= 8
                x += 8
        if full or drawn is None or drawn[5] != clock:
            fb.fill_rect(0, H + 1, W, 64 - H - 1, (0, 0, 0))
            fb.fill_rect(0, H, W, 1, LINE)
            if clock:
                fb.draw_text_center(clock, H + 2, CLOCK)
        self._drawn = (self.seed, self.fade, list(p0), list(p1), list(p2), clock)


def clock_text(ms, offset_minutes):
    """'3:42 PM' from a time in ms (any day) and the offset from UTC in minutes."""
    minutes = (ms // 60000 + (offset_minutes or 0)) % 1440
    h = minutes // 60
    m = minutes % 60
    return "%d:%02d %s" % (h % 12 or 12, m, "AM" if h < 12 else "PM")


def ms_of_day(iso):
    """Milliseconds since midnight UTC from '2026-12-15T22:54:49.648Z'; None if it cannot be read."""
    try:
        t = iso.split("T")[1].rstrip("Z")
        hh, mm, rest = t.split(":")[:3]
        if "." in rest:
            sec, frac = rest.split(".")
            ms = int((frac + "000")[:3])
        else:
            sec, ms = rest, 0
        return ((int(hh) * 60 + int(mm)) * 60 + int(sec[:2])) * 1000 + ms
    except Exception:  # noqa: BLE001 - any odd time just means no clock
        return None
