"""
Idle animations with a clock in each: the board's copy of js/idles.js (read its top comment for what
each one is). It must give the same pixels; board/tests/test_idles.py runs both and compares.
draw() only redraws the pixels that changed since the last draw (the S3 is slow at drawing),
unless asked for a full redraw.
"""
import font3x5

W = 128
H = 64
TICK_MS = 100
NAMES = ("night", "rain", "warp", "fish", "fire", "snake", "maze", "ants")
M32 = 0xFFFFFFFF
BLACK = (0, 0, 0)
SIN = (0, 98, 195, 290, 383, 471, 556, 634, 707, 773, 831, 882, 924, 957, 981, 995, 1000, 995, 981, 957, 924, 882, 831, 773, 707, 634, 556, 471, 383, 290, 195, 98,
       0, -98, -195, -290, -383, -471, -556, -634, -707, -773, -831, -882, -924, -957, -981, -995, -1000, -995, -981, -957, -924, -882, -831, -773, -707, -634, -556, -471, -383, -290, -195, -98)


# ---------- whole-number helpers (the same in idles.js) ----------
def h32(x):
    x &= M32
    x = ((x ^ (x >> 16)) * 0x45d9f3b) & M32
    x = ((x ^ (x >> 16)) * 0x45d9f3b) & M32
    return x ^ (x >> 16)


def hsh(a, b, c):
    return h32((h32((h32(a) + b) & M32) + c) & M32)


def xorshift(x):
    x ^= (x << 13) & M32
    x ^= x >> 17
    x ^= (x << 5) & M32
    return x & M32


def next_seed(seed):
    return xorshift(((seed ^ 0x9E3779B9) & M32) or 1)


def scale(c, k):
    return ((c[0] * k) // 1000, (c[1] * k) // 1000, (c[2] * k) // 1000)


def px(m, x, y, c):
    if 0 <= x < W and 0 <= y < H:
        m[y * W + x] = c


def rect(m, x, y, w, h, c):
    for yy in range(y, y + h):
        for xx in range(x, x + w):
            px(m, xx, yy, c)


def frame(m, x, y, w, h, c):
    rect(m, x, y, w, 1, c)
    rect(m, x, y + h - 1, w, 1, c)
    rect(m, x, y, 1, h, c)
    rect(m, x + w - 1, y, 1, h, c)


def line(m, x0, y0, x1, y1, c):
    dx = abs(x1 - x0)
    dy = -abs(y1 - y0)
    sx = 1 if x0 < x1 else -1
    sy = 1 if y0 < y1 else -1
    e = dx + dy
    while True:
        px(m, x0, y0, c)
        if x0 == x1 and y0 == y1:
            return
        e2 = 2 * e
        if e2 >= dy:
            e += dy
            x0 += sx
        if e2 <= dx:
            e += dx
            y0 += sy


def disc(m, cx, cy, r, c):
    for y in range(-r, r + 1):
        for x in range(-r, r + 1):
            if x * x + y * y <= r * r + r:
                px(m, cx + x, cy + y, c)


def text_width(t, s=1):
    return (len(t) * 4 - 1) * s if t else 0


def text(m, t, x, y, c, s=1, each=None):
    t = str(t).upper()
    unknown = font3x5.GLYPHS["?"]
    for n in range(len(t)):
        rows = font3x5.GLYPHS.get(t[n], unknown)
        cc = each(n) if each else c
        for r in range(5):
            bits = rows[r]
            for col in range(3):
                if bits & (1 << (2 - col)):
                    rect(m, x + (n * 4 + col) * s, y + r * s, s, s, cc)


def split(clock):
    p = str(clock or "").split(" ")
    return (p[0] if p else "", p[1] if len(p) > 1 else "")


# ---------- the shared part of every animation ----------
class Base:
    def __init__(self, seed):
        self.setup(seed)
        self._shown = None   # what the screen holds: index -> color (lit pixels only)
        self._fg = {}
        self._ck = {}
        self.start()

    def setup(self, seed):
        self.seed = (seed & M32) or 1
        self.tick = 0
        self.bg = {}
        self.dirty = set()

    def put(self, i, c):
        if c:
            self.bg[i] = c
        else:
            self.bg.pop(i, None)
        self.dirty.add(i)

    def clear_bg(self):
        self.dirty.update(self.bg)
        self.bg = {}

    def renew(self):
        """A fresh start with the next seed; the old background is erased by the next draw."""
        self.clear_bg()
        dirty = self.dirty
        self.setup(next_seed(self.seed))
        self.dirty = dirty
        self.start()

    def start(self):
        pass

    def step(self):
        self.tick += 1

    def advance(self, n):
        for _ in range(n):
            self.step()
        return self

    def render(self):
        return {}

    def clock_px(self, clock, fg):
        return {}

    def draw(self, fb, clock, full=True):
        """Draws the screen; full=False only redraws pixels that may have changed since the last draw."""
        bg = self.bg
        fg = self.render()
        ck = self.clock_px(clock or "", fg)
        if full or self._shown is None:
            fb.clear()
            shown = {}
            todo = set(bg)
            todo.update(fg)
            todo.update(ck)
        else:
            shown = self._shown
            todo = self.dirty
            todo.update(self._fg)
            todo.update(fg)
            todo.update(self._ck)
            todo.update(ck)
        for i in todo:
            c = ck.get(i) or fg.get(i) or bg.get(i)
            if c == BLACK:
                c = None
            if c != shown.get(i):
                fb.set_pixel(i % W, i // W, c or BLACK)
                if c:
                    shown[i] = c
                else:
                    del shown[i]
        self.dirty = set()
        self._fg = fg
        self._ck = ck
        self._shown = shown


# ---------- night ----------
BLD = (14, 14, 30)
MOON = (255, 240, 190)


class Night(Base):
    def start(self):
        seed = self.seed
        x = k = 0
        b = []
        tall = None
        while x < W:
            hb = hsh(seed, 1, k)
            bd = (x, 7 + hb % 10, 8 + (hb >> 8) % 17, hsh(seed, 2, k))   # x, w, h, window seed
            b.append(bd)
            if tall is None or bd[2] > tall[2]:
                tall = bd
            x += bd[1] + (hb >> 16) % 3
            k += 1
        self.b = b
        self.tall = tall
        m = {}
        for bd in b:
            rect(m, bd[0], H - bd[2], bd[1], bd[2], BLD)
        disc(m, 100, 13, 6, MOON)
        cut = {}
        disc(cut, 103, 11, 6, MOON)
        for i in cut:
            m.pop(i, None)
        for i, c in m.items():
            self.put(i, c)
        self.stars = []
        for i in range(70):
            hs = hsh(seed, 3, i)
            self.stars.append((hs % 128, (hs >> 7) % 41, (hs >> 13) & 63, 1 + (hs >> 19) % 3))

    def render(self):
        fg = {}
        t = self.tick
        bg = self.bg
        for sx, sy, p, v in self.stars:
            if sy * W + sx in bg:
                continue
            k = 250 + (750 * (1000 + SIN[(t * v + p) & 63])) // 2000
            px(fg, sx, sy, scale((200, 210, 255), k))
        epoch = t // 60
        for bx, bw, bh, bs in self.b:
            wi = 0
            for y in range(H - bh + 2, H - 2, 3):
                for x in range(bx + 2, bx + bw - 2, 3):
                    if hsh(bs, epoch, wi) % 10 < 3:
                        px(fg, x, y, (255, 180, 60))
                    wi += 1
        hb = hsh(self.seed, 4, t // 40)
        n = t % 40
        if hb % 5 == 0 and n <= 14:
            sx = 10 + (hb >> 8) % 81
            sy = 2 + (hb >> 16) % 11
            for i in range(7):
                px(fg, sx + n * 2 - i * 2, sy + n - i, scale((255, 255, 255), (1000 * (7 - i)) // 7))
        return fg

    def clock_px(self, clock, fg):
        m = {}
        bt = self.tall
        bw = text_width(clock) + 4
        bx = min(W - bw, max(0, bt[0] + (bt[1] - bw) // 2))
        by = H - bt[2] - 10
        rect(m, bx, by, bw, 9, BLACK)
        frame(m, bx, by, bw, 9, (90, 30, 110))
        px(m, bx + 2, by + 9, (90, 30, 110))
        px(m, bx + bw - 3, by + 9, (90, 30, 110))
        text(m, clock, bx + 2, by + 2, (255, 90, 210))
        return m


# ---------- rain ----------
class Rain(Base):
    def start(self):
        self.drops = []
        for i in range(46):
            hd = hsh(self.seed, 1, i)
            L = 6 + (hd >> 8) % 13
            C = H + L + (hd >> 16) % 40
            self.drops.append((10 + hd % 22, L, C, hsh(self.seed, 2, i) % (C * 16), hsh(self.seed, 3, i)))

    def render(self):
        fg = {}
        t = self.tick
        for v, L, C, off, key in self.drops:
            pos = (off + t * v) // 16
            y = pos % C
            x = 2 * (hsh(key, pos // C, 0) % 64)
            for j in range(L):
                if y - j < 0 or y - j >= H:
                    continue
                px(fg, x, y - j, (255, 230, 170) if j == 0 else scale((255, 150, 20), (850 * (L - j)) // L))
        return fg

    def clock_px(self, clock, fg):
        m = {}
        p = split(clock)
        bw = text_width(p[0], 3)
        aw = text_width(p[1])
        x0 = (W - bw - (aw + 4 if aw else 0)) // 2
        shape = {}
        text(shape, p[0], x0, 24, 1, 3)
        text(shape, p[1], x0 + bw + 4, 34, 1, 1)
        for i in shape:
            m[i] = (255, 255, 220) if i in fg else (90, 50, 10)
        return m


# ---------- warp ----------
class Warp(Base):
    def start(self):
        self.st = []
        for i in range(140):
            hs = hsh(self.seed, 1, i)
            P = 40 + hs % 40
            self.st.append((P, (hs >> 8) % P, hsh(self.seed, 2, i)))

    def render(self):
        fg = {}
        t = self.tick
        for P, off, key in self.st:
            u = t + off
            k = u % P
            if k == 0:
                continue
            hd = hsh(key, u // P, 0)
            dx = hd % 2001 - 1000
            dy = (hd >> 11) % 2001 - 1000
            z = 1000 - (k * 1000) // P
            z0 = 1000 - ((k - 1) * 1000) // P
            x = 64 + (dx * 20) // z
            y = 32 + (dy * 20) // z
            if x < 0 or y < 0 or x >= W or y >= H:
                continue
            line(fg, 64 + (dx * 20) // z0, 32 + (dy * 20) // z0, x, y, scale((200, 220, 255), min(1000, 1100 - z)))
        return fg

    def clock_px(self, clock, fg):
        m = {}
        bw = text_width(clock) + 6
        bx = (W - bw) // 2
        by = 26
        c = (40, 110, 130)
        rect(m, bx, by, bw, 11, BLACK)
        for x, y, ex, ey in ((bx, by, 1, 1), (bx + bw - 1, by, -1, 1), (bx, by + 10, 1, -1), (bx + bw - 1, by + 10, -1, -1)):
            px(m, x, y, c)
            px(m, x + ex, y, c)
            px(m, x, y + ey, c)
        text(m, clock, bx + 3, by + 3, (80, 220, 255))
        return m


# ---------- fish ----------
FISH = ("..##...", ".####.#", "#######", ".####.#", "..##...")
FISH_COLORS = ((255, 130, 20), (60, 200, 255), (255, 220, 0), (255, 80, 160))
WEED = (12, 40, 77, 104, 118)


class Fish(Base):
    def start(self):
        for x in range(W):
            self.put(61 * W + x, (60, 50, 25))
            if (x * 7) % 5 < 3:
                self.put(62 * W + x, (90, 75, 35))
            self.put(63 * W + x, (60, 50, 25))
        self.fish = []
        for i in range(4):
            hf = hsh(self.seed, 6, i)
            self.fish.append((3 + hf % 5, (hf >> 8) % 4000, (hf >> 16) & 63, FISH_COLORS[i], 8 + i * 11))

    def render(self):
        fg = {}
        t = self.tick
        for i in range(len(WEED)):
            bx = WEED[i]
            h = 14 + (i * 5) % 12
            for y in range(h):
                px(fg, bx + (SIN[(y * 7 + t * 2 + i * 10) & 63] * y) // 8000, 60 - y, (20, 150 - 3 * y, 40))
        k = max(0, (t - 82) // 9)
        while k * 9 <= t:
            age = t - k * 9
            if age <= 82:
                y = 58 - (age * 7) // 10
                s = SIN[(y * 5) & 63]
                px(fg, 40 + hsh(self.seed, 5, k) % 3 - 1 + (1 if s > 500 else -1 if s < -500 else 0), y, (120, 180, 255))
            k += 1
        S = W + 11
        for v, off, p, c, fy in self.fish:
            d = ((off + t * v) // 8) % (2 * S)
            right = d < S
            x = -9 + d if right else W + 2 - (d - S)
            y0 = fy + (SIN[(t * 2 + p) & 63] * 2) // 1000
            for yy in range(5):
                row = FISH[yy]
                for xx in range(7):
                    if row[xx] == "#":
                        px(fg, x + (6 - xx if right else xx), y0 + yy, c)
            px(fg, x + (5 if right else 1), y0 + 1, BLACK)
        return fg

    def clock_px(self, clock, fg):
        m = {}
        bw = text_width(clock) + 4
        bx = (W - bw) // 2
        wood = (110, 70, 30)
        rect(m, bx + bw // 2, 56, 1, 5, wood)
        rect(m, bx, 47, bw, 9, wood)
        frame(m, bx, 47, bw, 9, (70, 45, 20))
        text(m, clock, bx + 2, 49, (255, 235, 190))
        return m


# ---------- fire ----------
FW = 48
FH = 36
FX = 40
FY = 22
FIRE = []
for _i in range(37):
    if _i <= 12:
        FIRE.append(((_i * 255) // 12, 0, 0))
    elif _i <= 27:
        FIRE.append((255, ((_i - 12) * 200) // 15, 0))
    else:
        FIRE.append((255, 200 + ((_i - 27) * 55) // 9, ((_i - 27) * 200) // 9))
SHIFT = (-1, 0, 0, 1)
COOL = (0, 1, 1, 2)


class Fire(Base):
    def start(self):
        m = {}
        line(m, 36, 61, 92, 56, (110, 60, 25))
        line(m, 36, 62, 92, 57, (80, 45, 20))
        line(m, 36, 56, 92, 61, (110, 60, 25))
        line(m, 36, 57, 92, 62, (80, 45, 20))
        for i, c in m.items():
            self.put(i, c)
        self.heat = bytearray(FW * FH)

    def step(self):
        self.tick += 1
        old = self.heat
        nb = bytearray(FW * FH)
        seed = self.seed
        t = self.tick
        base_row = (FH - 1) * FW
        word = 0
        for x in range(FW):
            if x & 7 == 0:
                word = hsh(seed, t, 4096 + (x >> 3))
            bits = (word >> ((x & 7) * 4)) & 15
            e = abs(2 * x - (FW - 1))
            base = 36 - (e * e) // 56 if e < 40 else 0
            if bits & 3 == 0:
                base -= 6
            nb[base_row + x] = base if base > 0 else 0
        for y in range(FH - 1):
            below = (y + 1) * FW
            row = y * FW
            for x in range(FW):
                if x & 7 == 0:
                    word = hsh(seed, t, y * 8 + (x >> 3))
                b = (word >> ((x & 7) * 4)) & 15
                sx = x + SHIFT[b & 3]
                v = old[below + sx] if 0 <= sx < FW else 0
                v -= COOL[(b >> 2) & 3]
                nb[row + x] = v if v > 0 else 0
        self.heat = nb

    def advance(self, n):
        if n > FH + 2:
            self.tick += n - (FH + 2)
            self.heat = bytearray(FW * FH)
            n = FH + 2
        for _ in range(n):
            self.step()
        return self

    def render(self):
        fg = {}
        h = self.heat
        for y in range(FH):
            row = y * FW
            at = (FY + y) * W + FX
            for x in range(FW):
                t = h[row + x]
                if t:
                    fg[at + x] = FIRE[t]
        return fg

    def clock_px(self, clock, fg):
        m = {}
        p = split(clock)
        c = (240, 200, 140)
        rect(m, 5, 47, 28, 3, (150, 100, 50))
        rect(m, 4, 50, 30, 13, (90, 55, 25))
        frame(m, 9, 48, 18, 1, (110, 70, 35))
        text(m, p[0], 4 + (30 - text_width(p[0])) // 2, 52, c)
        text(m, p[1], 4 + (30 - text_width(p[1])) // 2, 58, c)
        return m


# ---------- snake ----------
DIRS = ((1, 0), (-1, 0), (0, 1), (0, -1))


def blocked(x, y):
    return x < 0 or y < 0 or x >= 32 or y >= 16 or (10 <= x <= 21 and 6 <= y <= 9)


def on_body(body, x, y, n):
    for i in range(n):
        b = body[i]
        if b[0] == x and b[1] == y:
            return True
    return False


class Snake(Base):
    def start(self):
        self.body = [(4, 2), (3, 2), (2, 2)]
        self.dir = (1, 0)
        self.dead = 0
        self.eaten = 0
        self.place()

    def place(self):
        body = self.body
        for k in range(64):
            hf = hsh(self.seed, 7, self.eaten * 64 + k)
            fx = hf % 32
            fy = (hf >> 8) % 16
            if not blocked(fx, fy) and not on_body(body, fx, fy, len(body)):
                self.food = (fx, fy)
                return
        for y in range(16):
            for x in range(32):
                if not blocked(x, y) and not on_body(body, x, y, len(body)):
                    self.food = (x, y)
                    return
        self.food = (0, 0)

    def restart(self):
        self.setup(next_seed(self.seed))
        self.start()

    def step(self):
        self.tick += 1
        if self.dead:
            self.dead -= 1
            if self.dead == 0:
                self.restart()
            return
        if self.tick >= 3000:
            self.restart()
            return
        if self.tick % 2:
            return
        body = self.body
        head = body[0]
        food = self.food
        best = None
        best_d = 10 ** 9
        for d in DIRS:
            if d[0] == -self.dir[0] and d[1] == -self.dir[1]:
                continue
            nx = head[0] + d[0]
            ny = head[1] + d[1]
            if blocked(nx, ny) or on_body(body, nx, ny, len(body) - 1):
                continue
            free = 0
            for e in DIRS:
                if not blocked(nx + e[0], ny + e[1]) and not on_body(body, nx + e[0], ny + e[1], len(body)):
                    free += 1
            dist = abs(nx - food[0]) + abs(ny - food[1]) + (40 if free < 2 else 0)
            if dist < best_d:
                best_d = dist
                best = d
        if best is None:
            self.dead = 20
            return
        self.dir = best
        n = (head[0] + best[0], head[1] + best[1])
        body.insert(0, n)
        if n == food:
            self.eaten += 1
            self.place()
        else:
            body.pop()

    def render(self):
        fg = {}
        flash = self.dead and self.dead % 4 < 2
        n = len(self.body)
        for i in range(n):
            b = self.body[i]
            c = (255, 40, 40) if flash else (180, 255, 120) if i == 0 else scale((40, 220, 80), 1000 - (600 * i) // n)
            rect(fg, b[0] * 4, b[1] * 4, 3, 3, c)
        rect(fg, self.food[0] * 4, self.food[1] * 4, 3, 3, (255, 60, 60))
        return fg

    def clock_px(self, clock, fg):
        m = {}
        p = split(clock)
        bw = text_width(p[0], 2)
        frame(m, 40, 24, 47, 15, (30, 90, 40))
        if bw + 9 <= 43:
            x0 = 40 + (47 - (bw + 9)) // 2
            text(m, p[0], x0, 27, (120, 255, 120), 2)
            text(m, p[1], x0 + bw + 2, 32, (60, 160, 60))
        else:
            text(m, clock, 40 + (47 - text_width(clock)) // 2, 29, (120, 255, 120))
        return m


# ---------- maze ----------
MW = 63
MH = 31
PATH = (25, 35, 90)
SOLVED = (255, 170, 0)


class Maze(Base):
    def start(self):
        seen = bytearray(MW * MH)
        for cy in range(12, 19):
            for cx in range(24, 39):
                seen[cy * MW + cx] = 1
        seen[0] = 1
        self.seen = seen
        self.stack = [(0, 0)]
        self.put(1 * W + 1, PATH)
        self.carves = 0
        self.path = None
        self.shown = 0
        self.hold = 0

    def step(self):
        self.tick += 1
        seen = self.seen
        stack = self.stack
        k = 0
        while k < 14 and stack:
            k += 1
            c = stack[-1]
            nb = []
            for d in DIRS:
                nx = c[0] + d[0]
                ny = c[1] + d[1]
                if 0 <= nx < MW and 0 <= ny < MH and not seen[ny * MW + nx]:
                    nb.append((nx, ny, d))
            if not nb:
                stack.pop()
                continue
            n = nb[hsh(self.seed, 8, self.carves) % len(nb)]
            self.carves += 1
            seen[n[1] * MW + n[0]] = 1
            self.put((c[1] * 2 + 1 + n[2][1]) * W + c[0] * 2 + 1 + n[2][0], PATH)
            self.put((n[1] * 2 + 1) * W + n[0] * 2 + 1, PATH)
            stack.append((n[0], n[1]))
        if not stack and self.path is None:
            self.solve()
        if self.path is not None:
            upto = min(len(self.path), self.shown + 6)
            for i in range(self.shown, upto):
                self.put(self.path[i], SOLVED)
            self.shown = upto
            if self.shown == len(self.path):
                self.hold += 1
                if self.hold > 40:
                    self.renew()

    def solve(self):
        bg = self.bg
        prev = {}
        start = 1 * W + 1
        goal = (2 * MH - 1) * W + 2 * MW - 1
        q = [start]
        head = 0
        prev[start] = start
        while head < len(q):
            p = q[head]
            head += 1
            if p == goal:
                break
            for d in (1, -1, W, -W):
                t = p + d
                if 0 <= t < W * H and t in bg and t not in prev:
                    prev[t] = p
                    q.append(t)
        path = []
        at = goal
        while at != start:
            path.append(at)
            at = prev[at]
        path.append(start)
        path.reverse()
        self.path = path

    def render(self):
        fg = {}
        if self.stack:
            c = self.stack[-1]
            px(fg, c[0] * 2 + 1, c[1] * 2 + 1, (255, 255, 255))
        return fg

    def clock_px(self, clock, fg):
        m = {}
        p = split(clock)
        frame(m, 48, 24, 31, 15, (120, 80, 0))
        text(m, p[0], 48 + (31 - text_width(p[0])) // 2, 27, (230, 230, 255))
        text(m, p[1], 48 + (31 - text_width(p[1])) // 2, 32, (150, 150, 170))
        return m


# ---------- ants ----------
AH = 56
DX = (0, 1, 0, -1)
DY = (-1, 0, 1, 0)
ANT_COLORS = (None, (255, 90, 40), (40, 180, 255), (160, 255, 60))
ANT_TRAIL = (None,) + tuple(scale(c, 600) for c in ANT_COLORS[1:])


class Ants(Base):
    def start(self):
        self.grid = bytearray(W * AH)
        self.ants = []
        for a in range(3):
            ha = hsh(self.seed, 9, a)
            self.ants.append([20 + ha % 88, 8 + (ha >> 8) % 40, (ha >> 16) & 3, a + 1])

    def step(self):
        self.tick += 1
        if self.tick >= 600:
            self.renew()
            return
        grid = self.grid
        ants = self.ants
        for _ in range(25):
            for a in ants:
                i = a[1] * W + a[0]
                if not grid[i]:
                    a[2] = (a[2] + 1) % 4
                    grid[i] = a[3]
                    self.put(i, ANT_TRAIL[a[3]])
                else:
                    a[2] = (a[2] + 3) % 4
                    grid[i] = 0
                    self.put(i, None)
                a[0] = (a[0] + DX[a[2]]) % W
                a[1] = (a[1] + DY[a[2]]) % AH

    def render(self):
        fg = {}
        for a in self.ants:
            px(fg, a[0], a[1], (255, 255, 255))
        return fg

    def clock_px(self, clock, fg):
        m = {}
        rect(m, 0, AH, W, 1, (45, 45, 45))
        text(m, clock, (W - text_width(clock)) // 2, AH + 2, None, 1, lambda n: ANT_COLORS[n % 3 + 1])
        return m


KINDS = {"night": Night, "rain": Rain, "warp": Warp, "fish": Fish, "fire": Fire, "snake": Snake, "maze": Maze, "ants": Ants}


def make(name, seed):
    return KINDS.get(name, Night)(seed)
