"""
Board screens, version 1: the Scores layout (event pages), the idle screen and the loading
screen. A line-by-line port of the matching parts of js/screens.js, so the board draws exactly
what board.html draws (checked pixel by pixel by board/tests/test_screens.py).

A snapshot is the "snapshot" part of the server's /api/board reply, parsed from JSON into
dicts and lists (shape documented at the top of js/data-source.js).

Differences from the JavaScript, all on purpose:
- Event name trimming uses plain string code: CircuitPython's re module has no
  case-insensitive flag and no {4}-style counts.
- Dates use a small day-of-week formula: CircuitPython has no datetime.
- Ties broken by name compare text directly instead of JavaScript's localeCompare; this only
  matters for two players at the same place and score, and only for unusual characters.
"""

import math

HEADER_H = 9
ROW_H = 9
EVENT_ROWS = 4

COLOR = {
    "text": (235, 235, 235),
    "dim": (120, 120, 120),
    "header": (28, 28, 28),
    "dotOff": (45, 45, 45),
    "under": (70, 230, 90),
    "even": (235, 235, 235),
    "over": (255, 60, 60),
    "finished": (235, 235, 235),
    "amber": (255, 176, 0),
    "gray": (110, 110, 110),
    "disc": (255, 70, 170),
}

BASKET = [
    ".YYYYYYYYYYY.",
    "..c.c.c.c.c..",
    "..c.c.c.c.c..",
    "...c.c.c.c...",
    "....c.c.c....",
    ".YYYYYYYYYYY.",
    ".Y.........Y.",
    "..Y.......Y..",
    "...YYYYYYY...",
    "......p......",
    "......p......",
    "......p......",
    "....ppppp....",
]

DAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"]
MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"]


def js_round(v):
    return math.floor(v + 0.5)


def rows_per_page(height):
    return (height - HEADER_H - 1) // ROW_H


def scale(c, f):
    return (js_round(c[0] * f), js_round(c[1] * f), js_round(c[2] * f))


def format_to_par(n):
    if n == 0:
        return "E"
    return "+" + str(n) if n > 0 else str(n)


def par_color(n):
    if n < 0:
        return COLOR["under"]
    if n > 0:
        return COLOR["over"]
    return COLOR["even"]


def format_thru(p):
    status = p.get("status")
    if status == "dnf":
        return "DNF"
    if status == "finished":
        return "F"
    if status == "notStarted" or not p.get("thru"):
        return "-"
    return str(p.get("thru"))


def format_place(p):
    """'T3' when tied; from 100 on just the number ('111'), so it fits before the name."""
    place = p.get("place")
    if place is None:
        return "-"
    return ("T" if p.get("tied") and place < 100 else "") + str(place)


# ---------- event name trimming (same results as NAME_PREFIX / NAME_TAIL in screens.js) ----------

_PREFIXES = ("dgpt+", "dgpt", "pdga", "dgpt-", "disc golf pro tour", "pro tour", "elite series")
_TAILS = ("presented by", "powered by", "sponsored by", "pres by", "pres. by", "p/b")
_SEPARATORS = ":-"


def _is_space(ch):
    return ch.isspace()


def _cut_tail(s):
    """Drops ' presented by ...' style endings (and a ' - ' before them)."""
    low = s.lower()
    cut = None
    for phrase in _TAILS:
        start = 0
        while True:
            i = low.find(phrase, start)
            if i == -1:
                break
            start = i + 1
            end = i + len(phrase)
            if i == 0 or not _is_space(s[i - 1]) or end >= len(s) or not _is_space(s[end]):
                continue
            j = i
            while j > 0 and _is_space(s[j - 1]):
                j -= 1
            if j > 1 and s[j - 1] == "-" and _is_space(s[j - 2]):
                k = j - 1
                while k > 0 and _is_space(s[k - 1]):
                    k -= 1
                j = k
            if j > 0 and (cut is None or j < cut):
                cut = j
            break
    return s if cut is None else s[:cut]


def _cut_prefix(s):
    """Drops one leading tour word or year plus the spaces, colons or dashes after it; None if none."""
    low = s.lower()
    candidates = list(_PREFIXES)
    if len(s) >= 4 and s[:4].isdigit():
        candidates.append(s[:4])
    for word in candidates:
        if low.startswith(word.lower()):
            k = len(word)
            n = k
            while n < len(s) and (_is_space(s[n]) or s[n] in _SEPARATORS):
                n += 1
            if n > k:
                return s[n:]
    return None


def short_event_name(name):
    """Event name without tour prefixes, years and sponsor tails: 'DGPT+ Ledgestone Open' -> 'Ledgestone Open'."""
    original = str(name or "").strip()
    s = _cut_tail(original)
    while True:
        cut = _cut_prefix(s)
        if cut is None:
            break
        s = cut
    if len(s) >= 5 and s[-4:].isdigit() and _is_space(s[-5]):
        s = s[:-4].rstrip()
    s = " ".join(s.split())
    return s or original


def fit_words(fb, text, max_width):
    """Cuts text at a whole word so it fits max_width; one long word is cut mid-word."""
    fitted = fb.fit(text, max_width)
    if len(fitted) >= len(text):
        return fitted
    last_space = fitted.rfind(" ")
    return fitted[:last_space] if last_space > 0 else fitted


def board_name(p):
    if p.get("boardName"):
        return p["boardName"]
    parts = str(p.get("name")).strip().split()
    if len(parts) < 2:
        return parts[0] if parts else ""
    return parts[0][0] + ". " + " ".join(parts[1:])


def event_code(ev):
    """Three-letter event code: from the feed if given, else the first letters of the name."""
    if ev.get("code"):
        return str(ev["code"])[:3]
    words = str(ev.get("name")).split()
    code = "".join(w[0] for w in words)
    return (code if len(code) >= 2 else "".join(str(ev.get("name")).split()))[:3]


def format_round(ev):
    """'R2', or the feed's label for semis, finals and playoff ('SF', 'F', 'PO')."""
    if ev.get("roundLabel"):
        return ev["roundLabel"]
    return "R" + str(ev["round"]) if ev.get("round") else ""


def round_text(ev):
    r = format_round(ev)
    if not ev.get("roundLabel") and ev.get("round") and ev.get("totalRounds"):
        r += "/" + str(ev["totalRounds"])
    return r


# ---------- Scores layout: event pages ----------

def _same_as(a, b):
    if not a or not b:
        return False
    if a.get("id") is not None:
        return a.get("id") == b.get("id")
    return a.get("name") == b.get("name")


def _place_key(p):
    place = p.get("place")
    to_par = p.get("toPar")
    return (9999 if place is None else place, 999 if to_par is None else to_par, board_name(p))


def build_event_pages(snapshot):
    """
    One page per event and division: the division's leader on top, then up to EVENT_ROWS
    players; more continue on the next page. Groups with the best-placed player come first.
    """
    if not snapshot:
        return []
    events = {}
    for ev in snapshot.get("events", []):
        if ev.get("status") == "live":
            events[str(ev["id"])] = ev
    groups = {}
    order = []
    for p in snapshot.get("players", []):
        ev = events.get(str(p.get("eventId")))
        if not ev:
            continue
        key = str(p["eventId"]) + ":" + (p.get("division") or "")
        if key not in groups:
            groups[key] = {"event": ev, "division": p.get("division") or "", "players": []}
            order.append(key)
        groups[key]["players"].append(p)
    for k in order:
        groups[k]["players"].sort(key=_place_key)
    order.sort(key=lambda k: (_place_key(groups[k]["players"][0]), k))

    pages = []
    for k in order:
        g = groups[k]
        leaders = g["event"].get("leaders") or {}
        leader = leaders.get(g["division"]) or None
        leader_is_favorite = bool(leader) and any(_same_as(p, leader) for p in g["players"])
        rows = [p for p in g["players"] if not (leader_is_favorite and _same_as(p, leader))]
        parts = max(1, (len(rows) + EVENT_ROWS - 1) // EVENT_ROWS)
        for i in range(parts):
            pages.append({
                "kind": "event", "key": "event:" + k + ":" + str(i), "event": g["event"],
                "division": g["division"], "leader": leader, "leaderIsFavorite": leader_is_favorite,
                "rows": rows[i * EVENT_ROWS:(i + 1) * EVENT_ROWS], "part": i, "parts": parts,
            })
    return pages


def build_pages(snapshot, layout="events"):
    """Version 1 of the board has only the Scores layout; any other layout gets event pages."""
    return build_event_pages(snapshot)


def draw_page_dots(fb, index, count):
    """Page dots on the bottom row; narrower dots when there are many pages, none if they cannot fit."""
    if count < 2:
        return
    step = 5 if count * 5 - 2 <= fb.width - 4 else 3
    total = count * step - 2
    if total > fb.width - 4:
        return
    x = (fb.width - total) // 2
    for i in range(count):
        fb.fill_rect(x + i * step, fb.height - 1, step - 2, 1, COLOR["text"] if i == index else COLOR["dotOff"])


def _draw_event_row(fb, p, y, place_color, name_color):
    fb.draw_text_right(format_place(p), 15, y, place_color)
    fb.draw_text(fb.fit(board_name(p), 62), 19, y, name_color)
    if p.get("toPar") is not None:
        fb.draw_text_right(format_to_par(p["toPar"]), 94, y, par_color(p["toPar"]))
    if p.get("roundToPar") is not None and p.get("status") != "notStarted":
        fb.draw_text_right(format_to_par(p["roundToPar"]), 110, y, scale(par_color(p["roundToPar"]), 0.6))
    fb.draw_text_right(format_thru(p), 126, y, COLOR["finished"] if p.get("status") == "finished" else COLOR["dim"])


def draw_event_page(fb, page, page_index, page_count):
    """Pixel map: see drawEventPage in js/screens.js."""
    w = fb.width
    ev = page["event"]
    fb.fill_rect(0, 0, w, HEADER_H, scale(ev["color"], 0.3))
    rnd = round_text(ev)
    fb.draw_text_right(rnd, w - 3, 2, COLOR["text"])
    div = " " + page["division"] if page["division"] else ""
    room = w - 3 - fb.text_width(rnd) - 6 - 2 - fb.text_width(div)
    fb.draw_text(fit_words(fb, ev.get("shortName") or short_event_name(ev.get("name")), room) + div, 2, 2, COLOR["text"])

    y = 22
    if page["leader"]:
        _draw_event_row(fb, page["leader"], 12, COLOR["amber"], COLOR["text"] if page["leaderIsFavorite"] else COLOR["amber"])
        fb.fill_rect(1, 19, w - 2, 1, COLOR["dotOff"])
    else:
        y = 12
    for i, p in enumerate(page["rows"]):
        _draw_event_row(fb, p, y + i * ROW_H, COLOR["dim"], COLOR["text"])
    draw_page_dots(fb, page_index, page_count)


def draw_page(fb, page, page_index, page_count):
    draw_event_page(fb, page, page_index, page_count)


# ---------- idle and loading ----------

def _day_of_week(y, m, d):
    """0 = Sunday. Sakamoto's method, valid for the Gregorian calendar."""
    t = (0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4)
    if m < 3:
        y -= 1
    return (y + y // 4 - y // 100 + y // 400 + t[m - 1] + d) % 7


def format_date(iso):
    """'2027-01-09' -> 'SAT JAN 9'; '' if it is not a plain date."""
    parts = str(iso).split("-")
    try:
        y, m, d = int(parts[0]), int(parts[1]), int(parts[2])
    except (ValueError, IndexError):
        return ""
    if not (1 <= m <= 12 and 1 <= d <= 31):
        return ""  # JS would roll an impossible date over; the server only sends real dates
    return DAYS[_day_of_week(y, m, d)] + " " + MONTHS[m - 1] + " " + str(d)


def draw_idle(fb, snapshot, frame):
    """frame counts up 10 times a second; it drives the disc throw animation."""
    w = fb.width
    oy = max(0, (fb.height - 64) // 2)
    bx = (w - 13) // 2
    by = 3 + oy
    cycle = frame % 80
    chain_hit = 20 <= cycle < 30 and cycle % 2 == 0
    fb.draw_bitmap(BASKET, bx, by, {
        "Y": COLOR["amber"],
        "c": COLOR["text"] if chain_hit else COLOR["gray"],
        "p": COLOR["gray"],
    })

    if cycle < 20:
        t = cycle / 20
        x = -3 + t * (bx + 5 + 3)
        y = (by + 12) + (by + 3 - (by + 12)) * t - math.sin(math.pi * t) * 9
        fb.fill_rect(js_round(x), js_round(y), 3, 1, COLOR["disc"])
    elif cycle < 60:
        fb.fill_rect(bx + 5, by + 7, 3, 1, COLOR["disc"])

    fb.draw_text_center("NO LIVE ROUNDS", 22 + oy, COLOR["text"])

    events = snapshot.get("events", []) if snapshot else []
    upcoming = sorted([e for e in events if e.get("status") == "upcoming"], key=lambda e: str(e.get("startDate")))
    if upcoming:
        nxt = upcoming[0]
        fb.draw_text_center("NEXT UP", 34 + oy, COLOR["dim"])
        fb.draw_text_center(fit_words(fb, nxt.get("shortName") or short_event_name(nxt.get("name")), w - 4), 43 + oy, COLOR["amber"])
        if nxt.get("startDate"):
            fb.draw_text_center(format_date(nxt["startDate"]), 52 + oy, COLOR["dim"])
    else:
        fb.draw_text_center("CHECK BACK SOON", 40 + oy, COLOR["dim"])


def draw_loading(fb):
    fb.draw_text_center("LOADING SCORES", fb.height // 2 - 3, COLOR["dim"])
