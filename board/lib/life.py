"""
Conway's Game of Life idle screen: the board's copy of js/life.js (read its top comment for the
rules). It must give the same pixels; board/tests/test_life.py runs both for thousands of ticks.

For speed on the S3 each row of 128 cells is one integer (bit x = cell x), and a whole row is
worked out at once with bit operations: the eight neighbors are added with bitwise adders.
draw() only touches the cells that changed since the last draw, unless asked for a full redraw.
"""

W = 128
H = 56
TICK_MS = 200
STUCK_TICKS = 15
MAX_GENS = 3000
FADE_TICKS = 5
DEFAULT_COLOR = (255, 0, 0)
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


# The only seeds the board runs (see js/life.js): random-looking, about 10% lit at most, moving to the end.
SEEDS = (495561824, 987900837, 3660671880, 4007338905, 3561408139, 126947162, 2296767747, 1066484187,
         310171138, 1356461073, 3738025378, 3122353455, 1550358059, 323848591, 2810764501)


def next_seed(seed):
    """The next seed in the list (any other seed: the first one)."""
    s = seed & M32
    i = SEEDS.index(s) if s in SEEDS else -1
    return SEEDS[(i + 1) % len(SEEDS)]


def seed_for(n):
    """One of the seeds, from any whole number (the board uses its clock)."""
    return SEEDS[n % len(SEEDS)]


def clean_color(c):
    """(r, g, b) with each part 0 to 255 from the server's [r, g, b], or the default red."""
    try:
        if len(c) == 3 and all(type(v) is int and 0 <= v <= 255 for v in c):
            return (c[0], c[1], c[2])
    except TypeError:
        pass
    return DEFAULT_COLOR


class Life:
    def __init__(self, seed):
        self._fresh(seed)
        self.tick = 0
        self._drawn = None  # (seed, fade, rows, clock, colors) as last drawn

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
                b = r
                r = xorshift(r)
                row |= (a & b & r) << (32 * k)   # about 1 in 8 cells alive
            rows.append(row)
        self.seed = s
        self.gen = 0
        self.rows = rows          # live cells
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
        rows = self.rows
        new_rows = [0] * H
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
            new_rows[y] = alive
        self.rows = new_rows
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

    def colors(self, color, brightness):
        """[dead, alive] as the panel gets them (same rounding as Life.draw in JS)."""
        f = 1 - self.fade / FADE_TICKS if self.fade > 0 else 1
        k = clean_color(color)
        if f != 1:
            k = (js_round(k[0] * f), js_round(k[1] * f), js_round(k[2] * f))
        return [(0, 0, 0), (js_round(k[0] * brightness), js_round(k[1] * brightness), js_round(k[2] * brightness))]

    def draw(self, fb, clock, color=None, full=True):
        """
        Draws the field and the clock. full=False only redraws cells whose color changed since
        the last draw (the rest of the screen must still hold that draw). Same pixels as Life.draw in JS.
        """
        colors = self.colors(color, fb.brightness)
        drawn = self._drawn
        if drawn is None or drawn[0] != self.seed or drawn[1] != self.fade or self.fade > 0 or drawn[4] != colors:
            full = True
        canvas = fb.canvas
        rows = self.rows
        if full:
            fb.clear()
        for y in range(H):
            a = rows[y]
            m = a if full else (a ^ drawn[2][y])
            x = 0
            while m:
                byte = m & 0xFF
                if byte:
                    for i in range(8):
                        if (byte >> i) & 1:
                            xx = x + i
                            canvas.set(xx, y, colors[(a >> xx) & 1])
                m >>= 8
                x += 8
        if full or drawn[3] != clock:
            fb.fill_rect(0, H + 1, W, 64 - H - 1, (0, 0, 0))
            fb.fill_rect(0, H, W, 1, LINE)
            if clock:
                fb.draw_text_center(clock, H + 2, CLOCK)
        self._drawn = (self.seed, self.fade, list(rows), clock, colors)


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
