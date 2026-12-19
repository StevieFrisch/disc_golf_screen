"""
Board screens, version 2: every layout (Scores event pages, Highlights, One list), the idle
screen and the loading screen. A line-by-line port of js/screens.js, so the board draws exactly
what board-sim.html draws (checked pixel by pixel by board/tests/test_screens.py).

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

import font5x7

HEADER_H = 9
ROW_H = 9
EVENT_ROWS = 4
BIG_ROWS = 4  # Big scores: rows a page, the leader's included

COLOR = {
    "text": (235, 235, 235),
    "dim": (120, 120, 120),
    "dotOff": (45, 45, 45),
    "under": (40, 200, 0),
    "even": (235, 235, 235),
    "over": (255, 0, 0),
    "finished": (235, 235, 235),
    "amber": (255, 140, 0),
    "gray": (110, 110, 110),
    "disc": (255, 40, 90),
}

RESULT = {
    "eagle": (0, 110, 255),
    "par": (95, 95, 95),
    "parText": (150, 150, 150),
    "double": (180, 20, 0),
    "unplayed": (25, 25, 25),
}
HIGHLIGHT_LIST_ROWS = 6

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


def build_event_pages(snapshot, kind="event"):
    """
    One page per event and division: the division's leader on top, then up to EVENT_ROWS
    players; more continue on the next page. Groups with the best-placed player come first.
    kind "big" (Big scores): BIG_ROWS rows a page, the leader's included.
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
        per = BIG_ROWS - (1 if leader else 0) if kind == "big" else EVENT_ROWS
        parts = max(1, (len(rows) + per - 1) // per)
        for i in range(parts):
            pages.append({
                "kind": kind, "key": kind + ":" + k + ":" + str(i), "event": g["event"],
                "division": g["division"], "leader": leader, "leaderIsFavorite": leader_is_favorite,
                "rows": rows[i * per:(i + 1) * per], "part": i, "parts": parts,
            })
    return pages


def _live_events(snapshot):
    events = {}
    for ev in snapshot.get("events", []):
        if ev.get("status") == "live":
            events[str(ev["id"])] = ev
    return events


def build_list_pages(snapshot, per_page=None):
    """One mixed list of every player at a live event, best place first, per_page rows a page."""
    per_page = per_page or rows_per_page(64)
    if not snapshot:
        return []
    events = _live_events(snapshot)
    players = [p for p in snapshot.get("players", []) if str(p.get("eventId")) in events]
    if not players:
        return []
    players.sort(key=_place_key)
    pages = []
    count = (len(players) + per_page - 1) // per_page
    for i in range(count):
        rows = [{"player": p, "event": events[str(p["eventId"])]} for p in players[i * per_page:(i + 1) * per_page]]
        page_events = []
        for r in rows:
            if not any(e is r["event"] for e in page_events):
                page_events.append(r["event"])
        pages.append({"kind": "mixed", "key": "page:" + str(i), "rows": rows, "events": page_events})
    return pages


def build_highlight_pages(snapshot):
    """One page per player at a live event, best placed first; the others listed on the right."""
    if not snapshot:
        return []
    events = _live_events(snapshot)
    players = [p for p in snapshot.get("players", []) if str(p.get("eventId")) in events]
    players.sort(key=_place_key)
    pages = []
    for p in players:
        ev = events[str(p["eventId"])]
        others = [{"player": q, "event": events[str(q["eventId"])]} for q in players if q is not p][:HIGHLIGHT_LIST_ROWS]
        pages.append({"kind": "highlight", "key": "hl:" + str(p["eventId"]) + ":" + str(p.get("id")),
                      "featured": p, "event": ev, "events": [ev], "others": others})
    return pages


def build_pages(snapshot, layout="events"):
    """
    Pages for the layout the server picked: "events" (Scores, also for anything unknown),
    "highlights", "list", or "results" (between rounds and after the event).
    """
    if layout == "highlights":
        return build_highlight_pages(snapshot)
    if layout == "results":
        return build_results_pages(snapshot)
    if layout == "list":
        return build_list_pages(snapshot)
    if layout == "big":
        return build_event_pages(snapshot, "big")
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
    rnd = round_text(ev)
    fb.draw_text_right(rnd, w - 3, 2, COLOR["text"])
    div = " " + page["division"] if page["division"] else ""
    room = w - 3 - fb.text_width(rnd) - 6 - 2 - fb.text_width(div)
    fb.draw_text(fit_words(fb, ev.get("shortName") or short_event_name(ev.get("name")), room) + div, 2, 2, ev["color"])

    y = 22
    if page["leader"]:
        _draw_event_row(fb, page["leader"], 12, COLOR["amber"], COLOR["text"] if page["leaderIsFavorite"] else COLOR["amber"])
        fb.fill_rect(1, 19, w - 2, 1, COLOR["dotOff"])
    else:
        y = 12
    for i, p in enumerate(page["rows"]):
        _draw_event_row(fb, p, y + i * ROW_H, COLOR["dim"], COLOR["text"])
    draw_page_dots(fb, page_index, page_count)


# ---------- Highlights layout (split panels) ----------

def result_color(diff):
    """Blue eagle or better, green birdie, gray par, red bogey, dark red worse."""
    if diff <= -2:
        return RESULT["eagle"]
    if diff == -1:
        return COLOR["under"]
    if diff == 0:
        return RESULT["par"]
    if diff == 1:
        return COLOR["over"]
    return RESULT["double"]


def result_name(strokes, par):
    d = strokes - par
    if strokes == 1:
        return "ACE"
    if d <= -3:
        return "ALBATROSS"
    names = {-2: "EAGLE", -1: "BIRDIE", 0: "PAR", 1: "BOGEY", 2: "DOUBLE", 3: "TRIPLE"}
    return names.get(d, "+" + str(d))


def last_hole_of(p):
    """The player's most recent hole as (number, strokes, par), or None."""
    n = p.get("lastHole")
    holes = p.get("holes")
    pars = p.get("pars")
    if not n or not holes or not pars:
        return None
    strokes = holes[n - 1] if 0 < n <= len(holes) else None
    par = pars[n - 1] if 0 < n <= len(pars) else None
    if strokes is None or par is None:
        return None
    return (n, strokes, par)


def last_name(p):
    b = board_name(p)
    dot = b.find(". ")
    return b[dot + 2:] if dot != -1 else b.split(" ")[-1]


def scaled_width(fb, text, s):
    n = len(str(text))
    return (n * fb.font.ADVANCE - 1) * s if n else 0


def draw_scaled(fb, text, x, y, c, s):
    """Text s times bigger: each font pixel becomes an s x s block. Unknown characters are blank.
    (Drawn by pixels.Framebuffer.draw_glyphs, which copies whole letters at once on the board.)"""
    fb.draw_glyphs(text, x, y, c, s, False)


def draw_highlight_page(fb, page, page_index, page_count):
    """Pixel map: see drawHighlightPage in js/screens.js."""
    w = fb.width
    p = page["featured"]
    ev = page["event"]
    left = 64
    right = left - 3

    fb.draw_text(fb.fit(event_code(ev) + (" " + p["division"] if p.get("division") else "") + " " + round_text(ev), left - 4), 2, 2, ev["color"])

    ln = last_name(p)
    if scaled_width(fb, ln, 2) <= left - 4:
        draw_scaled(fb, ln, 2, 12, COLOR["text"], 2)
    else:
        fb.draw_text(fb.fit(ln, left - 4), 2, 15, COLOR["text"])

    if p.get("toPar") is not None:
        draw_scaled(fb, format_to_par(p["toPar"]), 2, 25, par_color(p["toPar"]), 3)
    if p.get("roundToPar") is not None and p.get("status") != "notStarted":
        fb.draw_text_right("TODAY", right, 26, COLOR["dim"])
        fb.draw_text_right(format_to_par(p["roundToPar"]), right, 33, scale(par_color(p["roundToPar"]), 0.8))

    fb.draw_text(format_place(p), 2, 43, COLOR["text"])
    status = p.get("status")
    holes_text = ("FINISHED" if status == "finished" else "DNF" if status == "dnf"
                  else "NOT STARTED" if status == "notStarted" else "THRU " + _js_str(p.get("thru")))
    fb.draw_text_right(holes_text, right, 43, COLOR["dim"])

    lh = last_hole_of(p)
    if lh:
        n, strokes, par = lh
        fb.draw_text("H" + str(n), 2, 50, COLOR["dim"])
        d = strokes - par
        fb.draw_text_right(result_name(strokes, par), right, 50, RESULT["parText"] if d == 0 else result_color(d))
    holes = p.get("holes")
    pars = p.get("pars")
    if holes and pars:
        n = len(holes)
        step = 3 if n <= 18 else 2
        x0 = (left - (n * step - 1)) // 2
        for i in range(n):
            st = holes[i]
            par = pars[i] if i < len(pars) else None
            fb.fill_rect(x0 + i * step, 57, step - 1, 2, result_color(st - par) if st is not None and par is not None else RESULT["unplayed"])

    fb.fill_rect(left, 0, 1, fb.height - 1, COLOR["dotOff"])
    fb.draw_text("PLAYERS", left + 3, 2, COLOR["dim"])
    fb.draw_text_right("LAST", w - 2, 2, COLOR["dim"])
    for r, row in enumerate(page["others"]):
        q = row["player"]
        y = 11 + r * ROW_H
        fb.fill_rect(left + 2, y, 2, 5, row["event"]["color"])
        fb.draw_text(fb.fit(last_name(q), 28), left + 6, y, COLOR["text"])
        if q.get("toPar") is not None:
            fb.draw_text_right(format_to_par(q["toPar"]), 115, y, par_color(q["toPar"]))
        qh = last_hole_of(q)
        if qh:
            fb.fill_rect(120, y, 5, 5, result_color(qh[1] - qh[2]))

    draw_page_dots(fb, page_index, page_count)


def _js_str(v):
    """String() in JavaScript: None is 'null', whole floats lose '.0'."""
    if v is None:
        return "null"
    if isinstance(v, float) and v == int(v):
        return str(int(v))
    return str(v)


# ---------- One list layout ----------

def draw_header(fb, events):
    """One event: its name in its color and the round. Several: a legend of codes and rounds in their colors."""
    w = fb.width
    if len(events) == 1:
        ev = events[0]
        rnd = round_text(ev)
        fb.draw_text_right(rnd, w - 3, 2, COLOR["text"])
        fb.draw_text(fit_words(fb, ev.get("shortName") or short_event_name(ev.get("name")), w - 3 - fb.text_width(rnd) - 6 - 2), 2, 2, ev["color"])
        return
    x = 2
    for ev in events:
        label = event_code(ev) + " " + format_round(ev)
        if x + fb.text_width(label) > w - 2:
            continue
        fb.draw_text(label, x, 2, ev["color"])
        x += fb.text_width(label) + 9


def draw_list_page(fb, page, page_index, page_count):
    """Pixel map: see drawLeaderboard in js/screens.js."""
    w = fb.width
    draw_header(fb, page["events"])
    for i, row in enumerate(page["rows"]):
        p = row["player"]
        y = HEADER_H + i * ROW_H
        ty = y + 2
        fb.draw_text(event_code(row["event"]), 1, ty, row["event"]["color"])
        fb.draw_text_right(format_place(p), 27, ty, COLOR["dim"])
        fb.draw_text(fb.fit(board_name(p), 94 - 31), 31, ty, COLOR["text"])
        if p.get("toPar") is not None:
            fb.draw_text_right(format_to_par(p["toPar"]), 107, ty, par_color(p["toPar"]))
        fb.draw_text_right(format_thru(p), 126, ty, COLOR["finished"] if p.get("status") == "finished" else COLOR["dim"])
    draw_page_dots(fb, page_index, page_count)


# ---------- Results layout (between rounds and after the event; the server picks it) ----------

RESULT_ROWS = 5
RESULT_MAX_ROUNDS = 5


def build_results_pages(snapshot):
    """One page per event and division: the leader on top, then players by place. See buildResultsPages in js/screens.js."""
    if not snapshot:
        return []
    events = {}
    for ev in snapshot.get("events", []):
        if ev.get("status") in ("live", "complete"):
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
        rounds = 0
        for p in g["players"] + ([leader] if leader else []):
            rounds = max(rounds, len(p.get("rounds") or []))
        if not rounds:
            continue
        per = RESULT_ROWS - 1 if leader else RESULT_ROWS
        parts = max(1, (len(rows) + per - 1) // per)
        for i in range(parts):
            pages.append({
                "kind": "results", "key": "results:" + k + ":" + str(i), "event": g["event"],
                "division": g["division"], "leader": leader, "leaderIsFavorite": leader_is_favorite,
                "rounds": rounds, "rows": rows[i * per:(i + 1) * per], "part": i, "parts": parts,
            })
    return pages


def results_title(ev, rounds):
    if ev.get("status") == "complete" or ev.get("finished"):
        return "FINAL"
    return "AFTER R" + str(rounds) + ("/" + str(ev["totalRounds"]) if ev.get("totalRounds") else "")


def draw_results_page(fb, page, page_index, page_count):
    """Pixel map: see drawResultsPage in js/screens.js."""
    w = fb.width
    ev = page["event"]
    shown = min(page["rounds"], RESULT_MAX_ROUNDS)
    first = page["rounds"] - shown
    gap = 13 if shown > 4 else 15
    edges = [105 - (shown - 1 - k) * gap for k in range(shown)]

    title = results_title(ev, page["rounds"])
    fb.draw_text_right(title, w - 3, 2, COLOR["text"])
    div = " " + page["division"] if page["division"] else ""
    room = w - 3 - fb.text_width(title) - 6 - 2 - fb.text_width(div)
    fb.draw_text(fit_words(fb, ev.get("shortName") or short_event_name(ev.get("name")), room) + div, 2, 2, ev["color"])

    for c in range(shown):
        fb.draw_text_right("R" + str(first + c + 1), edges[c], 11, COLOR["gray"])
    fb.draw_text_right("TOT", 126, 11, COLOR["gray"])
    fb.fill_rect(1, 17, w - 2, 1, COLOR["dotOff"])

    name_room = edges[0] - 12 - 19 - 2
    rows = ([page["leader"]] if page["leader"] else []) + page["rows"]
    for i, p in enumerate(rows):
        y = 20 + i * ROW_H
        is_leader = bool(page["leader"]) and i == 0
        fb.draw_text_right(format_place(p), 15, y, COLOR["amber"] if is_leader else COLOR["dim"])
        name = board_name(p)
        if fb.text_width(name) > name_room:
            name = fb.fit(last_name(p), name_room)
        fb.draw_text(name, 19, y, COLOR["amber"] if is_leader and not page["leaderIsFavorite"] else COLOR["text"])

        all_rounds = p.get("rounds") or []
        known = [v for v in all_rounds if v is not None]
        best = min(known) if known else None
        for c in range(shown):
            n = first + c
            v = all_rounds[n] if n < len(all_rounds) else None
            if v is None:
                if n < len(all_rounds):
                    fb.draw_text_right("-", edges[c], y, COLOR["dim"])
                continue
            text = format_to_par(v)
            if v == best:
                fb.draw_text_right(text, edges[c], y, par_color(v))
                if len(known) > 1:
                    fb.fill_rect(edges[c] - fb.text_width(text) + 1, y + 6, fb.text_width(text), 1, scale(par_color(v), 0.6))
            else:
                fb.draw_text_right(text, edges[c], y, scale(par_color(v), 0.45))
        if p.get("status") == "dnf":
            fb.draw_text_right("DNF", 126, y, COLOR["dim"])
        elif p.get("toPar") is not None:
            fb.draw_text_right(format_to_par(p["toPar"]), 126, y, par_color(p["toPar"]))
        else:
            fb.draw_text_right("-", 126, y, COLOR["dim"])
    draw_page_dots(fb, page_index, page_count)


# ---------- Big scores layout ("big", owner 2026-12-18; pixel map in js/screens.js, drawBigEventPage) ----------

def medium_right(fb, text, right, y, c):
    medium_text(fb, text, right - medium_width(text) + 1, y, c)


def medium_fit(text, w):
    t = str(text)
    while t and medium_width(t) > w:
        t = t[:-1]
    return t.rstrip(" .")


def big_name(p, shared):
    last = str(last_name(p)).upper()
    if shared.get(last, 0) > 1:
        first = str(p.get("name") or board_name(p) or "").strip()
        if first:
            return first[0].upper() + "." + last
    return last


def _draw_big_row(fb, p, y, place_color, name_color, shared):
    total = format_to_par(p["toPar"]) if p.get("toPar") is not None else ""
    medium_right(fb, format_place(p), 16, y, place_color)
    medium_text(fb, medium_fit(big_name(p, shared), 94 - medium_width(total) + 1 - 3 - 21), 21, y, name_color)
    if total:
        medium_right(fb, total, 94, y, par_color(p["toPar"]))
    if p.get("roundToPar") is not None and p.get("status") not in ("notStarted", "dnf"):
        medium_right(fb, format_to_par(p["roundToPar"]), 115, y, scale(par_color(p["roundToPar"]), 0.6))
    fb.draw_text_right(format_thru(p), 126, y + 1, COLOR["finished"] if p.get("status") == "finished" else COLOR["dim"])


def draw_big_event_page(fb, page, page_index, page_count):
    w = fb.width
    ev = page["event"]
    rnd = round_text(ev)
    fb.draw_text_right(rnd, w - 2, 1, COLOR["text"])
    div = " " + page["division"] if page["division"] else ""
    room = w - 2 - fb.text_width(rnd) - 5 - fb.text_width(div)
    fb.draw_text(fit_words(fb, ev.get("shortName") or short_event_name(ev.get("name")), room) + div, 1, 1, ev["color"])
    fb.fill_rect(1, 8, w - 2, 1, COLOR["dotOff"])
    everyone = ([page["leader"]] if page["leader"] else []) + list(page["rows"])
    shared = {}
    for p in everyone:
        l = str(last_name(p)).upper()
        shared[l] = shared.get(l, 0) + 1
    first = 0
    if page["leader"]:
        _draw_big_row(fb, page["leader"], 12, COLOR["amber"], COLOR["text"] if page["leaderIsFavorite"] else COLOR["amber"], shared)
        first = 1
    for i, p in enumerate(page["rows"]):
        _draw_big_row(fb, p, 12 + (first + i) * 13, COLOR["dim"], COLOR["text"], shared)
    draw_page_dots(fb, page_index, page_count)


def draw_page(fb, page, page_index, page_count):
    """Draws one page of any layout."""
    kind = page["kind"]
    if kind == "results":
        draw_results_page(fb, page, page_index, page_count)
    elif kind == "event":
        draw_event_page(fb, page, page_index, page_count)
    elif kind == "big":
        draw_big_event_page(fb, page, page_index, page_count)
    elif kind == "highlight":
        draw_highlight_page(fb, page, page_index, page_count)
    else:
        draw_list_page(fb, page, page_index, page_count)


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
    """Start-up until the first check-in brings something to show (owner, 2026-12-17): nothing, a
    dark board; then the sunrise (sunrise.py). HELLO WORLD and LOADING SCORES before it went."""


# ---------- update screen (owner, 2026-12-17; pixel map in js/screens.js drawUpdate) ----------

UPDATE_MS = 10000
UPDATE_LINE = (60, 60, 60)
UPDATE_VALUE_CHARS = 20


def wrap_lines(text, max_chars, n):
    """Words into lines of at most max_chars characters (a longer word is cut), at most n lines."""
    words = str("" if text is None else text).split(" ")
    out = []
    cur = ""
    for w in words:
        while len(w) > max_chars:
            if cur:
                out.append(cur)
                cur = ""
            out.append(w[:max_chars])
            w = w[max_chars:]
        if not w:
            continue
        if not cur:
            cur = w
        elif len(cur) + 1 + len(w) <= max_chars:
            cur += " " + w
        else:
            out.append(cur)
            cur = w
    if cur:
        out.append(cur)
    return out[:n]


def update_rows(u):
    rows = []
    kind = u.get("kind")
    if kind == "installed":
        was = u.get("was")
        rows.append(("RELEASE", "%s (WAS %s)" % (u.get("release"), was) if was is not None else str(u.get("release")), COLOR["text"]))
        rows.append(("RESULT", "PASSED", COLOR["under"]))  # owner, 2026-12-18 (was "PASSED ITS TRIAL")
        if u.get("files") is not None:
            rows.append(("FILES", "%s, %s KB" % (u.get("files"), u.get("kb")), COLOR["text"]))
        if u.get("start"):
            rows.append(("START", "%s, %s S" % (u["start"], u["startS"]) if u.get("startS") is not None else u["start"], COLOR["text"]))
        if u.get("rssi") is not None:
            rows.append(("WI-FI", "%s DBM" % u["rssi"], COLOR["text"]))
        if u.get("memKb") is not None:
            rows.append(("MEMORY", "%s KB FREE" % u["memKb"], COLOR["text"]))
        return rows
    failed = kind == "failed"
    c = COLOR["over"] if failed else COLOR["amber"]
    rows.append(("RELEASE", str(u.get("release")), COLOR["text"]))
    why = wrap_lines(u.get("why") or "unknown", UPDATE_VALUE_CHARS, 3)
    for i, line in enumerate(why):
        rows.append(("WHY" if i == 0 else "", line, c))
    if u.get("now") is not None:
        rows.append(("NOW ON", "RELEASE %s" % u["now"], COLOR["amber"] if failed else COLOR["text"]))
    rows.append(("NEXT", "NOT TRIED AGAIN" if failed else "RETRY IN 10 MIN", COLOR["text"]))
    return rows


def update_countdown_width(fb, left_ms):
    t = max(0, min(UPDATE_MS, left_ms))
    return (t * fb.width + UPDATE_MS - 1) // UPDATE_MS


def draw_update_countdown(fb, left_ms):
    fb.fill_rect(0, fb.height - 1, fb.width, 1, (0, 0, 0))
    w = update_countdown_width(fb, left_ms)
    if w > 0:
        fb.fill_rect(0, fb.height - 1, w, 1, COLOR["dim"])


# ---------- color test (owner, 2026-12-17; pixel map in js/screens.js drawColorTest) ----------

COLOR_TEST_LINE = (60, 60, 60)


def draw_color_test(fb, ct):
    count = "%s/%s" % (ct.get("n"), ct.get("count"))
    fb.draw_text(fb.fit(ct.get("name") or "", 96), 2, 1, COLOR["text"])
    fb.draw_text_right(count, fb.width - 3, 1, COLOR["dim"])
    fb.fill_rect(2, 8, fb.width - 4, 1, COLOR_TEST_LINE)
    shades = (ct.get("shades") or [])[:8]
    picked = ct.get("picked")
    w = 16 if len(shades) > 4 else 32  # more than 4 shades (up to 8): narrower columns
    pad = 4 if w == 32 else 2
    for c in range(len(shades)):
        col = tuple(shades[c])
        x0 = c * w
        num = str(c + 1)
        draw_scaled(fb, num, x0 + (w - scaled_width(fb, num, 2)) // 2, 11, col, 2)
        fb.fill_rect(x0 + pad, 24, w - 2 * pad, 12, col)
        fb.draw_text("ABC", x0 + (w - fb.text_width("ABC")) // 2, 39, col)
        fb.draw_text("-12", x0 + (w - fb.text_width("-12")) // 2, 46, col)
        fb.fill_rect(x0 + pad, 53, w - 2 * pad, 1, col)
        mark = None
        if picked == c + 1:
            mark = ("PICK", COLOR["text"])
        elif c == 0 and picked != 1:
            mark = ("NOW", COLOR["dim"])
        if mark:
            fb.draw_text(mark[0], x0 + (w - fb.text_width(mark[0])) // 2, 57, mark[1])


def draw_update(fb, u, left_ms):
    kind = u.get("kind")
    if kind == "installed":
        head = ("UPDATE INSTALLED", COLOR["under"])
    elif kind == "failed":
        head = ("UPDATE FAILED", COLOR["over"])
    else:
        head = ("DOWNLOAD FAILED", COLOR["amber"])
    fb.draw_text(head[0], 2, 1, head[1])
    fb.draw_text_right("R%s" % u.get("release"), fb.width - 3, 1, COLOR["text"])
    fb.fill_rect(2, 8, fb.width - 4, 1, UPDATE_LINE)
    for i, row in enumerate(update_rows(u)):
        if row[0]:
            fb.draw_text(row[0], 2, 12 + i * 8, COLOR["dim"])
        fb.draw_text(row[1], 46, 12 + i * 8, row[2])
    draw_update_countdown(fb, left_ms)


# Spotify "now playing" (feature 3). Same pixel map as drawSpotify in js/screens.js, with or
# without the album cover, and the same scrolling for text wider than its space.
SPOTIFY = {
    "green": (0, 255, 0), "title": (235, 235, 235), "artist": (170, 170, 170),
    "album": (90, 90, 90), "bar": (40, 40, 40), "time": (170, 170, 170),
}
SCROLL_STEP_MS = 100
SCROLL_PAUSE_MS = 2000
BLACK = (0, 0, 0)


def clock_time(ms):
    s = max(0, int(ms // 1000))
    h, m, sec = s // 3600, (s // 60) % 60, s % 60
    return (("%d:%02d" % (h, m)) if h else str(m)) + ":%02d" % sec


def spotify_position(sp, read_at_ms, now_ms):
    """Where the song is now: the reading moved on by the time since, while playing; never past the end."""
    pos = (sp.get("progressMs") or 0) + (max(0, now_ms - read_at_ms) if sp.get("playing") else 0)
    dur = sp.get("durationMs") or 0
    return min(pos, dur) if dur > 0 else pos


def spotify_scroll(text_w, area_w, pos_ms):
    over = text_w - area_w
    if over <= 0:
        return 0
    travel = over * SCROLL_STEP_MS
    t = int(math.floor(max(0, pos_ms))) % (SCROLL_PAUSE_MS * 2 + travel)
    if t < SCROLL_PAUSE_MS:
        return 0
    t -= SCROLL_PAUSE_MS
    return t // SCROLL_STEP_MS if t < travel else over


def draw_clipped(fb, text, x, y, c, s, x0, x1):
    """Text at scale s drawn only between x0 and x1 (inclusive); unknown characters as '?'.
    (Drawn by pixels.Framebuffer.draw_glyphs: whole letters inside the window in one go.)"""
    fb.draw_glyphs(text, x, y, c, s, True, x0, x1)


def spotify_two_lines(fb, title, max_w):
    """A title too wide for one 2x line that fits on two, split between whole words (as many as fit
    on the first): the two lines; else None. Same as spotifyTwoLines in js/screens.js."""
    def width(t):
        return scaled_width(fb, t, 2)
    if width(title) <= max_w:
        return None
    words = [w for w in str(title).split(" ") if w]
    if len(words) < 2 or width(words[0]) > max_w:
        return None
    first = words[0]
    i = 1
    while i < len(words) and width(first + " " + words[i]) <= max_w:
        first += " " + words[i]
        i += 1
    rest = " ".join(words[i:])
    return [first, rest] if rest and width(rest) <= max_w else None


def spotify_layout(fb, sp, has_art):
    lines = []
    W = fb.width
    artists = ", ".join(sp.get("artists") or [])
    title = sp.get("title")
    album = sp.get("album")
    title = str(title or "")
    if has_art:
        X, AW = 52, 74
        two = spotify_two_lines(fb, title, AW) if title else None
        if two:  # fits on two 2x lines: they stand still, no room for the album (owner, 2026-12-17)
            lines.append({"text": two[0], "x": X, "y": 11, "w": AW, "s": 2, "c": SPOTIFY["title"]})
            lines.append({"text": two[1], "x": X, "y": 23, "w": AW, "s": 2, "c": SPOTIFY["title"]})
            if artists:
                lines.append({"text": artists, "x": X, "y": 36, "w": AW, "s": 1, "c": SPOTIFY["artist"]})
        else:
            if title:  # at 2x, scrolling when too wide (owner, 2026-12-17)
                lines.append({"text": title, "x": X, "y": 12, "w": AW, "s": 2, "c": SPOTIFY["title"]})
            if artists:
                lines.append({"text": artists, "x": X, "y": 26, "w": AW, "s": 1, "c": SPOTIFY["artist"]})
            if album:
                lines.append({"text": str(album), "x": X, "y": 33, "w": AW, "s": 1, "c": SPOTIFY["album"]})
        return {"lines": lines, "barX": X, "barW": AW, "barY": 45, "timeY": 51, "right": X + AW - 1}
    y = 11
    pair = spotify_two_lines(fb, title, W - 4) if title else None
    if pair:  # fits on two 2x lines: they stand still (owner, 2026-12-17)
        lines.append({"text": pair[0], "x": 2, "y": 11, "w": W - 4, "s": 2, "c": SPOTIFY["title"]})
        lines.append({"text": pair[1], "x": 2, "y": 23, "w": W - 4, "s": 2, "c": SPOTIFY["title"]})
        y = 36
    elif title:  # at 2x, scrolling when too wide (owner, 2026-12-17)
        lines.append({"text": title, "x": 2, "y": y, "w": W - 4, "s": 2, "c": SPOTIFY["title"]})
        y += 14
    if artists:
        lines.append({"text": artists, "x": 2, "y": y, "w": W - 4, "s": 1, "c": SPOTIFY["artist"]})
        y += 7
    if album:
        lines.append({"text": str(album), "x": 2, "y": y, "w": W - 4, "s": 1, "c": SPOTIFY["album"]})
    return {"lines": lines, "barX": 2, "barW": W - 4, "barY": 50, "timeY": 57, "right": W - 3}


def _line_width(fb, line):
    return scaled_width(fb, line["text"], line["s"])


def spotify_still_for(fb, lay, position_ms):
    """Ms until any line of the Spotify screen next moves (0: one is moving now; a large number: none
    scrolls). Board timing only (owner, 2026-12-17): a check-in pauses the drawing about half a second,
    so the board starts one while every line holds still (spotify_scroll's rests). A line's rest at its
    end runs into its rest at the start (the jump back is one redraw, not motion): 4 s still a cycle."""
    soonest = 10 ** 9
    pos = int(math.floor(max(0, position_ms)))
    for l in lay["lines"]:
        over = _line_width(fb, l) - l["w"]
        if over <= 0:
            continue
        travel = over * SCROLL_STEP_MS
        cycle = SCROLL_PAUSE_MS * 2 + travel
        t = pos % cycle
        if SCROLL_PAUSE_MS <= t < SCROLL_PAUSE_MS + travel:
            return 0
        wait = SCROLL_PAUSE_MS - t if t < SCROLL_PAUSE_MS else cycle - t + SCROLL_PAUSE_MS
        soonest = min(soonest, wait)
    return soonest


def spotify_scrolls(fb, lay, position_ms):
    """How far each line is scrolled now (a line is redrawn when its number changes)."""
    return tuple(spotify_scroll(_line_width(fb, l), l["w"], position_ms) for l in lay["lines"])


def draw_spotify_line(fb, line, position_ms):
    fb.fill_rect(line["x"], line["y"], line["w"], 5 * line["s"], BLACK)
    off = spotify_scroll(_line_width(fb, line), line["w"], position_ms)
    draw_clipped(fb, line["text"], line["x"] - off, line["y"], line["c"], line["s"], line["x"], line["x"] + line["w"] - 1)


def draw_spotify_progress(fb, sp, position_ms, lay):
    """The bar and the two times; they move in whole seconds."""
    paused = not sp.get("playing")
    position_ms = (int(max(0, position_ms or 0)) // 1000) * 1000
    fb.fill_rect(lay["barX"], lay["barY"], lay["barW"], 3, BLACK)
    fb.fill_rect(lay["barX"], lay["barY"] + 1, lay["barW"], 1, SPOTIFY["bar"])
    fb.fill_rect(lay["barX"], lay["timeY"], lay["right"] - lay["barX"] + 1, 5, BLACK)
    dur = sp.get("durationMs") or 0
    pos = max(0, min(position_ms or 0, dur if dur else float("inf")))
    if dur > 0:
        w = js_round(lay["barW"] * pos / dur)
        if w > 0:
            fb.fill_rect(lay["barX"], lay["barY"], w, 3, scale(SPOTIFY["green"], 0.4) if paused else SPOTIFY["green"])
        fb.draw_text_right(clock_time(dur), lay["right"], lay["timeY"], SPOTIFY["time"])
    fb.draw_text(clock_time(pos), lay["barX"], lay["timeY"], SPOTIFY["time"])


def draw_art(fb, art, x0, y0):
    """art: {"size", "palette": [(r, g, b), ...], "index": bytes, one palette index per pixel}."""
    n = art["size"]
    pal = art["palette"]
    idx = art["index"]
    for y in range(n):
        row = y * n
        for x in range(n):
            i = idx[row + x]
            fb.set_pixel(x0 + x, y0 + y, pal[i] if i < len(pal) else BLACK)


def draw_spotify_band(fb, sp):
    paused = not sp.get("playing")
    band = COLOR["amber"] if paused else SPOTIFY["green"]
    fb.draw_text("PAUSED ON SPOTIFY" if paused else "NOW PLAYING ON SPOTIFY", 2, 1, band)


def draw_spotify(fb, sp, position_ms, art=None):
    draw_spotify_band(fb, sp)
    if art:
        draw_art(fb, art, 0, 10)
    lay = spotify_layout(fb, sp, bool(art))
    for line in lay["lines"]:
        draw_spotify_line(fb, line, position_ms)
    draw_spotify_progress(fb, sp, position_ms, lay)


# ---------- MBTA next departures (feature 4: one row per followed direction; pixel map in js/screens.js) ----------

TRANSIT = {"band": (170, 170, 170), "head": (235, 235, 235), "live": (255, 255, 255), "sched": (120, 120, 120),
           "soon": (255, 140, 0)}
TRANSIT_ROWS = 5
TRANSIT_PITCH = 13
TRANSIT_ABBR = {"STREET": "ST", "STATION": "STA", "SQUARE": "SQ", "CENTER": "CTR", "AVENUE": "AVE", "TERMINAL": "TERM"}
LIVE_ICON = ("..###", ".#...", "#..##", "#.#..", "#.#.#")
SOON_LABELS = ("ARR", "BRD", "NOW")


def transit_label(a, elapsed_ms):
    """The time shown for one arrival, elapsed_ms after the reply; None once it has left."""
    leave = a.get("out", 0) * 1000 - elapsed_ms
    come = a.get("in", 0) * 1000 - elapsed_ms
    if leave < 0:
        return None
    if a.get("boarding") and not a.get("bus"):
        return "BRD"
    if come <= 30000:
        return "NOW" if a.get("bus") else "ARR"
    m = int((come + 30000) // 60000)
    if m < 60:
        return "%d MIN" % m
    return "%dH" % (m // 60) + (" %dM" % (m % 60) if m % 60 else "")


def _color(c, fallback):
    return tuple(c) if isinstance(c, (list, tuple)) and len(c) == 3 else fallback


def transit_rows(transit, elapsed_ms):
    """The rows on screen now: each followed direction's first departure that has not left, at most
    TRANSIT_ROWS (starred first, then the soonest), in his order or soonest on top."""
    transit = transit or {}
    want = 2 if transit.get("two") is True else 1
    found = []
    for i, r in enumerate(transit.get("rows") or []):
        got = []
        for n in r.get("next") or []:
            if len(got) >= want:
                break
            bus = n["bus"] if "bus" in n else r.get("bus")
            label = transit_label({"in": n.get("in", 0), "out": n.get("out", 0), "boarding": n.get("boarding"),
                                   "bus": bus}, elapsed_ms)
            if label is not None:
                got.append((n, label, bool(bus)))
        if got:
            found.append((i, r, got[0][0], got[0][1], got[1] if len(got) > 1 else None, got[0][2]))

    def soonest(x):
        return (x[2].get("in", 0), x[0])

    if len(found) > TRANSIT_ROWS:
        starred = [x for x in found if x[1].get("star") is True]
        rest = sorted([x for x in found if x[1].get("star") is not True], key=soonest)
        found = (starred + rest)[:TRANSIT_ROWS]
    found.sort(key=soonest if transit.get("order") == "soonest" else (lambda x: x[0]))
    rows = []
    for i, r, n, label, second, bus in found:
        rows.append({"badge": str(n.get("badge") or r.get("badge") or "?"),
                     "color": _color(n.get("color") or r.get("color"), (120, 120, 120)),
                     "textColor": _color(n.get("textColor") or r.get("textColor"), (255, 255, 255)),
                     "headsign": str(n.get("headsign") or ""),
                     "label": label, "soon": label in SOON_LABELS, "live": n.get("live") is True, "bus": bus,
                     "icon": n.get("live") is True and transit.get("liveIcon") is not False,
                     "label2": second[1] if second else None, "soon2": bool(second and second[1] in SOON_LABELS),
                     "live2": bool(second and second[0].get("live") is True)})
    return rows


def badge_color(c):
    """A route's badge text color: its own color raised so its brightest part is at least 200 (see js/screens.js)."""
    m = max(c[0], c[1], c[2])
    if m >= 200:
        return tuple(c)
    if m <= 0:
        return (200, 200, 200)
    return (c[0] * 200 // m, c[1] * 200 // m, c[2] * 200 // m)


def medium_text(fb, text, x, y, c):
    """Text in the medium font (font5x7): the framebuffer's font is swapped in for the call."""
    f = fb.font
    fb.font = font5x7
    try:
        fb.draw_text(text, x, y, c)
    finally:
        fb.font = f


def medium_width(text):
    n = len(str(text))
    return n * font5x7.ADVANCE - 1 if n else 0


def transit_name(name, w):
    """Where it goes, to fit w pixels in the medium font: common words shortened first, then whole
    words dropped from the end, then letters (see transitName in js/screens.js)."""
    t = str(name).upper()
    if medium_width(t) <= w:
        return t
    words = [TRANSIT_ABBR.get(word, word) for word in t.split(" ")]
    while len(words) > 1 and medium_width(" ".join(words)) > w:
        words.pop()
    t = " ".join(words)
    while t and medium_width(t) > w:
        t = t[:-1]
    return t.rstrip()


def draw_transit_time(fb, label, right, y, c):
    """A time with its right edge at right: "4 MIN" as a medium 4 and a small MIN, else the label
    whole in the medium font. Returns its left x."""
    if label.endswith(" MIN") and label[:-4].isdigit():
        fb.draw_text_right("MIN", right, y + 2, c)
        right -= fb.text_width("MIN") + 2
        label = label[:-4]
    left = right - medium_width(label) + 1
    medium_text(fb, label, left, y, c)
    return left


def draw_transit_clock(fb, clock):
    """The clock in the 5th row's place (with 4 rows or fewer, owner 2026-12-17), on that row's cleared pixels."""
    if clock:
        medium_text(fb, clock, fb.width - 2 - medium_width(clock) + 1, (TRANSIT_ROWS - 1) * TRANSIT_PITCH + 1, TRANSIT["band"])


def draw_transit_row(fb, i, row):
    """Row i (0 to 4): its 9 rows of pixels cleared, then drawn (row None: left empty). Layout F
    (owner, 2026-12-17); pixel map in js/screens.js."""
    y0 = i * TRANSIT_PITCH
    y = y0 + 1
    right = fb.width - 2
    fb.fill_rect(0, y0, fb.width, 9, BLACK)
    if not row:
        return
    fb.fill_rect(0, y0, 2, 9, badge_color(row["color"]))
    c = TRANSIT["soon"] if row["soon"] else TRANSIT["live"] if row.get("live") else TRANSIT["sched"]
    label2 = row.get("label2")
    if label2:
        left2 = draw_transit_time(fb, label2, right, y,
                                  TRANSIT["soon"] if row.get("soon2") else TRANSIT["live"] if row.get("live2") else TRANSIT["sched"])
        label = row["label"]
        first = (label[:-4] if label.endswith(" MIN") and label2.endswith(" MIN") else label) + ","
        left = left2 - 4 - medium_width(first) + 1
        medium_text(fb, first, left, y, c)
    else:
        left = draw_transit_time(fb, row["label"], right, y, c)
    if row.get("icon"):
        left -= 7
        for dy in range(5):
            for dx in range(5):
                if LIVE_ICON[dy][dx] == "#":
                    fb.set_pixel(left + dx, y + 1 + dy, c)
    x = 5
    badge = row["badge"]
    pre = badge if row.get("bus") else badge[2] if len(badge) == 3 and badge[:2] == "GL" and "A" <= badge[2] <= "Z" else ""
    if pre:
        medium_text(fb, pre, x, y, badge_color(row["color"]))
        x += medium_width(pre) + 5
    medium_text(fb, transit_name(row["headsign"], left - 4 - x), x, y, TRANSIT["head"])


# One train (port of the one-train part of js/screens.js; pixel map there).
ONE = {"body": (170, 172, 182), "lamp": (255, 190, 120), "light": (235, 235, 235), "trainWin": (30, 30, 40),
       "tail": (255, 230, 180)}


def _num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def one_next(transit, elapsed_ms):
    """The single row's departures that have not left, as (departure, label)."""
    rows = transit.get("rows") or []
    if not rows:
        return []
    r = rows[0]
    out = []
    for n in r.get("next") or []:
        label = transit_label({"in": n.get("in", 0), "out": n.get("out", 0), "boarding": n.get("boarding"),
                               "bus": n["bus"] if "bus" in n else r.get("bus")}, elapsed_ms)
        if label is not None:
            out.append((n, label))
    return out


def one_color(x):
    return TRANSIT["soon"] if x[1] in SOON_LABELS else TRANSIT["live"] if x[0].get("live") is True else TRANSIT["sched"]


def one_big(label):
    return "BOARDING" if label == "BRD" else "ARRIVING" if label == "ARR" else label


def one_train_at(t, here, elapsed_ms):
    goal = here * 100
    p = t.get("p") if _num(t.get("p")) else 0
    go = t.get("go")
    if not _num(go) or p >= goal:
        return p
    ms = go * 1000
    if ms <= 0 or elapsed_ms >= ms:
        return goal
    if elapsed_ms <= 0:
        return p
    return p + (goal - p) * elapsed_ms // ms


def transit_one_step(mem, transit, elapsed_ms, now_ms):
    """The platform's memory, one step (see transitOneStep in js/screens.js): None or
    {"trip", "x", "open", "leaveAt"}; the board calls this once per frame and keeps what it returns."""
    lst = one_next(transit, elapsed_ms)
    d0 = lst[0] if lst else None
    # Which train: its trip id, else (timetable) when it leaves on the board's clock, give or take 2 s across replies.
    trip = None if d0 is None else str(d0[0]["trip"]) if d0[0].get("trip") is not None else now_ms - elapsed_ms + d0[0].get("out", 0) * 1000
    if mem is not None and mem["leaveAt"] is not None:
        g = now_ms - mem["leaveAt"]
        if 0 <= g < 6000:
            return {"trip": mem["trip"], "x": 70 + 160 * g * g // 36000000, "open": False, "leaveAt": mem["leaveAt"]}
        mem = None
    tx, opened = None, False
    if d0 is not None:
        come = d0[0].get("in", 0) * 1000 - elapsed_ms
        if d0[0].get("boarding") is True or come <= 0:
            tx, opened = 70, True
        elif come <= 30000:
            q = 30000 - come
            tx = -60 + 130 * q * (60000 - q) // 900000000
    if mem is not None:
        mt = mem["trip"]
        same = d0 is not None and (trip == mt if isinstance(trip, str) else
                                   (isinstance(mt, (int, float)) and not isinstance(mt, bool) and abs(trip - mt) <= 2000))
        if same:
            x = mem["x"] if tx is None else max(mem["x"], tx)
            return {"trip": mem["trip"], "x": x, "open": mem["open"] or (opened and x >= 70), "leaveAt": None}
        if mem["open"]:
            return {"trip": mem["trip"], "x": 70, "open": False, "leaveAt": now_ms}
    return None if tx is None else {"trip": trip, "x": tx, "open": opened, "leaveAt": None}


def transit_one_state(transit, elapsed_ms, mem=None):
    """What the one-train screen shows now, as a tuple: the board redraws only when it changes."""
    one = transit.get("one") or {}
    lst = one_next(transit, elapsed_ms)
    labels = tuple(x[1] + ("+" if x[0].get("live") is True else "") for x in lst[:3])
    if one.get("view") != "platform":
        here = one.get("here") or 0
        return ("strip", labels, tuple(one_train_at(t, here, elapsed_ms) for t in (one.get("trains") or [])))
    return ("platform", labels, (mem["x"], mem["open"], mem["leaveAt"] is not None) if mem else None)


def _one_car(fb, x, y, col, opened, front):
    """One car (see drawOneCar in js/screens.js): no wheels or other fine detail."""
    fb.fill_rect(x, y, 46, 17, ONE["body"])
    fb.fill_rect(x, y + 11, 46, 2, col)
    for w in (3, 15, 27, 39):
        fb.fill_rect(x + w, y + 3, 5, 5, BLACK)
    if opened:
        for d in (10, 34):
            fb.fill_rect(x + d, y + 2, 4, 15, BLACK)
    if front:
        fb.fill_rect(x + 46, y + 2, 3, 15, ONE["body"])
        fb.fill_rect(x + 46, y + 3, 2, 5, BLACK)
        fb.fill_rect(x + 46, y + 11, 3, 2, col)
        fb.set_pixel(x + 48, y + 14, ONE["lamp"])
        fb.fill_rect(x + 49, y + 4, 1, 13, ONE["body"])


def _one_strip(fb, transit, elapsed_ms, st, clock):
    one = transit.get("one") or {}
    r = transit["rows"][0]
    col = r.get("color") or (120, 120, 120)
    lst = one_next(transit, elapsed_ms)
    b = str(r.get("badge") or "?")[:3]
    fb.draw_text(b, (15 - fb.text_width(b)) // 2, 1, badge_color(col))
    fb.draw_text(fb.fit("TO " + (one.get("to") or ""), fb.width - 2 - 18), 18, 1, TRANSIT["sched"])
    codes = one.get("stations") or []
    n = len(codes)
    here = one.get("here") or 0
    if n:
        sp = min(19, 114 // (n - 1)) if n > 1 else 0
        x0 = 6
        last = x0 + (n - 1) * sp
        more = one.get("more") or {}
        flip = one.get("flip") is True
        if more.get("after") if flip else more.get("before"):
            fb.fill_rect(0, 30, x0, 2, scale(col, 0.4))
        fb.fill_rect(x0, 30, last - x0 + 1, 2, col)
        if more.get("before") if flip else more.get("after"):
            fb.fill_rect(last + 1, 30, fb.width - last - 1, 2, scale(col, 0.4))
        for i in range(n):
            x = x0 + (n - 1 - i if flip else i) * sp
            if i == here:
                fb.fill_rect(x - 2, 28, 5, 6, (255, 255, 255))
                fb.fill_rect(x - 1, 29, 3, 4, col)
            else:
                fb.fill_rect(x - 1, 29, 3, 4, ONE["light"])
            if r.get("bus") is not True:
                fb.draw_text(str(codes[i])[:3], x - 5, 37, (255, 255, 255) if i == here else TRANSIT["sched"])
        trains = one.get("trains") or []
        for k in range(len(trains)):
            tp = (n - 1) * 100 - st[2][k] if flip else st[2][k]
            tx = x0 + tp * sp // 100 - 4
            mine = trains[k].get("mine") is True
            fb.fill_rect(tx, 23, 8, 4, col if mine else scale(col, 0.55))
            for w in (1, 3, 5):
                fb.set_pixel(tx + (w + 1 if flip else w), 24, ONE["trainWin"])
            fb.set_pixel(tx + (0 if flip else 7), 25, TRANSIT["soon"] if mine else ONE["tail"])
    if lst:
        big = one_big(lst[0][1])
        draw_scaled(fb, big, 2, 46, one_color(lst[0]), 2)
    if clock:
        fb.draw_text_right(clock, fb.width - 3, 52, TRANSIT["sched"])


def _one_platform(fb, transit, elapsed_ms, mem, clock):
    one = transit.get("one") or {}
    r = transit["rows"][0]
    col = r.get("color") or (120, 120, 120)
    lst = one_next(transit, elapsed_ms)
    fb.fill_rect(0, 11, fb.width, 1, col)
    name = fb.fit(one.get("stop") or "", 60)
    fb.draw_text(name, 3, 3, (255, 255, 255))
    nw = fb.text_width(name)
    fb.draw_text_right(fb.fit(one.get("to") or "", fb.width - 3 - (3 + nw + 5)), fb.width - 3, 3, TRANSIT["sched"])
    here = mem is not None and mem["leaveAt"] is None
    if here or lst:
        big = ("BOARDING" if mem["open"] else "ARRIVING") if here else one_big(lst[0][1])
        draw_scaled(fb, big, (fb.width - scaled_width(fb, big, 2)) // 2, 15, TRANSIT["soon"] if here else one_color(lst[0]), 2)
    if mem is not None:
        _one_car(fb, mem["x"] - 100, 27, col, mem["open"], False)
        _one_car(fb, mem["x"] - 50, 27, col, mem["open"], False)
        _one_car(fb, mem["x"], 27, col, mem["open"], True)
    for dx in range(0, fb.width, 4):
        fb.fill_rect(dx, 50, 2, 2, TRANSIT["soon"])
    if clock:
        fb.draw_text_right(clock, fb.width - 3, 56, (200, 200, 200))


_NO_MEM = object()


def draw_transit_one(fb, transit, elapsed_ms, clock, mem=_NO_MEM):
    """mem: the platform's memory after this frame's transit_one_step (left out: worked out with no memory)."""
    if (transit.get("one") or {}).get("view") == "platform":
        _one_platform(fb, transit, elapsed_ms, transit_one_step(None, transit, elapsed_ms, 0) if mem is _NO_MEM else mem, clock)
    else:
        _one_strip(fb, transit, elapsed_ms, transit_one_state(transit, elapsed_ms), clock)


def draw_transit(fb, transit, elapsed_ms, clock, mem=_NO_MEM):
    if transit and transit.get("one") and transit.get("rows"):
        draw_transit_one(fb, transit, elapsed_ms, clock, mem)
        return
    rows = transit_rows(transit, elapsed_ms)
    for i in range(TRANSIT_ROWS):
        draw_transit_row(fb, i, rows[i] if i < len(rows) else None)
    if len(rows) < TRANSIT_ROWS:
        draw_transit_clock(fb, clock)


# ---------- Clock (port of the clock part of js/screens.js; pixel map there) ----------

SIN120 = (0,52,105,156,208,259,309,358,407,454,500,545,588,629,669,707,743,777,809,839,866,891,914,934,951,966,978,988,995,999,1000,999,995,988,978,966,951,934,914,891,866,839,809,777,743,707,669,629,588,545,500,454,407,358,309,259,208,156,105,52,0,-52,-105,-156,-208,-259,-309,-358,-407,-454,-500,-545,-588,-629,-669,-707,-743,-777,-809,-839,-866,-891,-914,-934,-951,-966,-978,-988,-995,-999,-1000,-999,-995,-988,-978,-966,-951,-934,-914,-891,-866,-839,-809,-777,-743,-707,-669,-629,-588,-545,-500,-454,-407,-358,-309,-259,-208,-156,-105,-52)
CLOCK_STYLES = ("digits", "analog", "words", "binary", "sun", "edge", "corner", "world")
DAYS = ("SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY")
MONTHS3 = ("JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC")
CK = {"warm": (255, 190, 120), "gray": (120, 120, 120), "amber": (255, 140, 0), "white": (255, 255, 255)}
WORDS = ("ITLISBAMPMHALFE", "QUARTERTWENTYAK", "FIVETENMINUTESR", "PASTGTOONETWOLZ", "THREEFOURFIVEMQ", "SIXSEVENEIGHTUY",
         "NINETENELEVENWD", "TWELVEOCLOCKPNA")
WORD_AT = {"IT": (0, 0, 2), "IS": (0, 3, 2), "AM": (0, 6, 2), "PM": (0, 8, 2), "HALF": (0, 10, 4), "QUARTER": (1, 0, 7),
           "TWENTY": (1, 7, 6), "FIVE_M": (2, 0, 4), "TEN_M": (2, 4, 3), "MINUTES": (2, 7, 7), "PAST": (3, 0, 4), "TO": (3, 5, 2),
           "ONE": (3, 7, 3), "TWO": (3, 10, 3), "THREE": (4, 0, 5), "FOUR": (4, 5, 4), "FIVE": (4, 9, 4), "SIX": (5, 0, 3),
           "SEVEN": (5, 3, 5), "EIGHT": (5, 8, 5), "NINE": (6, 0, 4), "TEN": (6, 4, 3), "ELEVEN": (6, 7, 6), "TWELVE": (7, 0, 6),
           "OCLOCK": (7, 6, 6)}
HOUR_WORDS = ("TWELVE", "ONE", "TWO", "THREE", "FOUR", "FIVE", "SIX", "SEVEN", "EIGHT", "NINE", "TEN", "ELEVEN")
_MINS = {5: ("FIVE_M", "MINUTES"), 10: ("TEN_M", "MINUTES"), 15: ("QUARTER",), 20: ("TWENTY", "MINUTES"),
         25: ("TWENTY", "FIVE_M", "MINUTES"), 30: ("HALF",)}


def clock_at(ms_utc, offset):
    """His time of day: (h 0-23, m, s)."""
    t = (ms_utc // 1000 + (offset or 0) * 60) % 86400
    return (t // 3600, t // 60 % 60, t % 60)


def _hm12(t):
    return "%d:%02d" % (t[0] % 12 or 12, t[1])


def _ampm(t):
    return "AM" if t[0] < 12 else "PM"


def _min_text(m):
    return "%d:%02d" % ((m // 60) % 12 or 12, m % 60)


def _clock_date(clock):
    p = str(clock.get("date") or "").split("-")
    try:
        mo, d = int(p[1]), int(p[2])
    except (IndexError, ValueError):
        mo, d = 0, 0
    wd = clock.get("wd")
    wd = wd if _num(wd) and wd == int(wd) and 0 <= wd < 7 else None
    day = "" if wd is None else DAYS[int(wd)]
    return day, day[:3], (MONTHS3[mo - 1] + " " + str(d)) if 1 <= mo <= 12 and 1 <= d <= 31 else ""


def _join(a, b):
    return a + " " + b if a and b else a or b


CLOCK_SECONDS_STYLES = ("analog", "binary", "edge")  # the styles that show seconds (redrawn each second)


def clock_style(clock):
    return clock.get("style") if clock and clock.get("style") in CLOCK_STYLES else "digits"


def _has_sun(clock):
    r, s = clock.get("rise"), clock.get("set")
    return _num(r) and _num(s) and s > r


def clock_state(clock, ms_utc, offset):
    """What the clock shows, as a tuple: the board redraws only when it changes."""
    st = clock_style(clock)
    t = clock_at(ms_utc, offset)
    secs = st in CLOCK_SECONDS_STYLES
    world = repr((clock.get("world") or [], clock.get("days") or [])) if st == "world" else ""
    return (st, t[0], t[1], t[2] if secs else -1, str(clock.get("date") or ""), clock.get("wd"), clock.get("rise"), clock.get("set"), world)


def _clock_line(fb, x0, y0, x1, y1, c, w):
    dx, dy = abs(x1 - x0), -abs(y1 - y0)
    sx = 1 if x0 < x1 else -1
    sy = 1 if y0 < y1 else -1
    err = dx + dy
    while True:
        fb.fill_rect(x0, y0, w, w, c)
        if x0 == x1 and y0 == y1:
            return
        e2 = 2 * err
        if e2 >= dy:
            err += dy
            x0 += sx
        if e2 <= dx:
            err += dx
            y0 += sy


def _clock_point(cx, cy, r, k):
    k %= 120
    return cx + (r * SIN120[k] + 500) // 1000, cy - (r * SIN120[(k + 30) % 120] + 500) // 1000


def _clock_digits(fb, t, dt):
    txt = _hm12(t)
    w = scaled_width(fb, txt, 5)
    draw_scaled(fb, txt, (fb.width - w) // 2 - 6, 10, CK["warm"], 5)
    fb.draw_text(_ampm(t), (fb.width + w) // 2 - 3, 30, scale(CK["warm"], 0.6))
    fb.draw_text_center(_join(dt[0], dt[2]), 46, CK["gray"])


def _clock_analog(fb, t, dt):
    cx, cy = 31, 31
    for k in range(0, 120, 2):
        x, y = _clock_point(cx, cy, 29, k)
        fb.set_pixel(x, y, (70, 70, 76))
    for k in range(12):
        x, y = _clock_point(cx, cy, 26, k * 10)
        if k % 3:
            fb.set_pixel(x, y, CK["gray"])
        else:
            fb.fill_rect(x - 1, y - 1, 2, 2, CK["white"])
    x, y = _clock_point(cx, cy, 15, ((t[0] % 12) * 60 + t[1]) // 6)
    _clock_line(fb, cx, cy, x, y, CK["white"], 2)
    x, y = _clock_point(cx, cy, 23, (t[1] * 60 + t[2]) // 30)
    _clock_line(fb, cx, cy, x, y, (210, 210, 210), 1)
    x, y = _clock_point(cx, cy, 25, t[2] * 2)
    _clock_line(fb, cx, cy, x, y, (255, 60, 40), 1)
    fb.fill_rect(cx - 1, cy - 1, 3, 3, CK["amber"])
    txt = _hm12(t)
    draw_scaled(fb, txt, 70, 12, CK["white"], 2)
    fb.draw_text(_ampm(t), 70 + scaled_width(fb, txt, 2) + 4, 17, CK["gray"])
    fb.draw_text(dt[0], 70, 32, CK["gray"])
    fb.draw_text(dt[2], 70, 40, CK["gray"])


def _clock_words(fb, t):
    m5 = t[1] - t[1] % 5
    h = t[0] % 12
    lit = ["IT", "IS", "AM" if t[0] < 12 else "PM"]
    if m5 == 0:
        lit += [HOUR_WORDS[h], "OCLOCK"]
    elif m5 <= 30:
        lit += list(_MINS[m5]) + ["PAST", HOUR_WORDS[h]]
    else:
        lit += list(_MINS[60 - m5]) + ["TO", HOUR_WORDS[(h + 1) % 12]]
    on = set()
    for w in lit:
        r, c, n = WORD_AT[w]
        for i in range(n):
            on.add(r * 15 + c + i)
    for r in range(len(WORDS)):
        for i in range(15):
            if (r * 15 + i) in on:
                fb.draw_text(WORDS[r][i], 5 + i * 8, 2 + r * 7, CK["warm"])
    for k in range(t[1] % 5):
        fb.fill_rect(52 + k * 7, 60, 3, 2, CK["amber"])


def _clock_binary(fb, t):
    digits = (t[0] // 10, t[0] % 10, t[1] // 10, t[1] % 10, t[2] // 10, t[2] % 10)
    cols = (CK["amber"], CK["amber"], (80, 200, 255), (80, 200, 255), (255, 80, 120), (255, 80, 120))
    for i in range(6):
        x = 14 + i * 17 + (i >> 1) * 6
        for b in range(4):
            y = 40 - b * 10
            on = digits[i] & (1 << b)
            if not on:
                fb.set_pixel(x + 3, y + 3, (60, 60, 66))
                continue
            fb.fill_rect(x, y, 7, 7, cols[i])
            for px, py in ((x, y), (x + 6, y), (x, y + 6), (x + 6, y + 6)):
                fb.set_pixel(px, py, (0, 0, 0))
        fb.draw_text(str(digits[i]), x + 2, 52, scale(cols[i], 0.7))


def _clock_sun(fb, t, clock):
    x0, N, base, hgt = 8, 112, 40, 30
    now = t[0] * 60 + t[1]
    orange = (255, 120, 20)
    rise, sset = clock["rise"], clock["set"]
    for n in range(N + 1):
        fb.set_pixel(x0 + n, base - 4 * hgt * n * (N - n) // (N * N), (70, 50, 20) if (x0 + n) % 3 else (120, 90, 30))
    fb.fill_rect(0, base + 1, fb.width, 1, (60, 60, 70))
    if rise <= now < sset:
        sn = N * (now - rise) // (sset - rise)
        sx = x0 + sn
        sy = base - 4 * hgt * sn * (N - sn) // (N * N)
        for dy in range(-3, 4):
            for dx in range(-3, 4):
                d = dx * dx + dy * dy
                if d <= 9:
                    fb.set_pixel(sx + dx, sy + dy, (255, 200, 60) if d <= 4 else orange)
        left = sset - now
        top = ("SUNSET IN " + ("%d MIN" % left if left < 60 else "%dH" % (left // 60) + (" %dM" % (left % 60) if left % 60 else "")),
               scale(orange, 0.9))
    else:
        top = ("SUNRISE " + _min_text(rise) + " AM", CK["gray"])
    fb.draw_text_center(top[0], 2, top[1])
    fb.draw_text(_min_text(rise), 2, 44, CK["gray"])
    fb.draw_text_right(_min_text(sset), fb.width - 3, 44, orange)
    txt = _hm12(t)
    w = scaled_width(fb, txt, 2)
    x = (fb.width - w - 10) // 2
    draw_scaled(fb, txt, x, 48, CK["white"], 2)
    fb.draw_text(_ampm(t), x + w + 3, 53, CK["gray"])


def _clock_edge(fb, t, dt):
    pts = []
    for k in range(60):
        d = (k * 376 // 60 + 63) % 376
        if d < 126:
            pts.append((1 + d, 1))
        elif d < 188:
            pts.append((126, 1 + d - 126))
        elif d < 314:
            pts.append((126 - (d - 188), 62))
        else:
            pts.append((1, 62 - (d - 314)))
    for k in range(t[1]):
        fb.fill_rect(pts[k][0] - 1, pts[k][1] - 1, 2, 2, CK["white"] if k == t[1] - 1 else (0, 150, 255))
    fb.fill_rect(pts[t[2]][0] - 1, pts[t[2]][1] - 1, 2, 2, CK["amber"])
    txt = _hm12(t)
    w = scaled_width(fb, txt, 3)
    draw_scaled(fb, txt, (fb.width - w) // 2, 16, CK["white"], 3)
    fb.draw_text_center(_join(_join(dt[1], dt[2]), _ampm(t)), 40, CK["gray"])


# ---------- the world clock (owner, 2026-12-17; pixel map in js/screens.js, "world") ----------

WORLD_LINE = (70, 70, 70)


def _world_cities(clock, ms_utc, offset):
    """Each city now: its time, days from his (-1, 0, 1), weekday and date, day or night, minutes from his time."""
    um = (ms_utc // 60000) % 1440
    home_off = int(math.floor(offset or 0))
    home = (um + home_off) // 1440
    world = clock.get("world")
    days = clock.get("days")
    wd0 = clock.get("wd")
    out = []
    for c in (world if isinstance(world, list) else [])[:4]:
        c = c if isinstance(c, dict) else {}
        off = int(math.floor(c["offset"])) if _num(c.get("offset")) else 0
        local = um + off
        shift = local // 1440 - home
        lm = local % 1440
        rise = c["rise"] if _num(c.get("rise")) else 360
        sset = c["set"] if _num(c.get("set")) else 1080
        wd = (int(wd0) + shift) % 7 if _num(wd0) and wd0 == int(wd0) else None
        md = (days[shift + 2] if isinstance(days, list) and 0 <= shift + 2 < len(days) else "") or ""
        out.append({"label": str(c.get("label") or "?"), "t": (lm // 60, lm % 60, 0), "shift": shift, "wd": wd,
                    "md": md, "day": rise <= lm < sset, "diff": off - home_off})
    return out


def _world_diff(m, long):
    """How far from his time: "+14H", "+5:30H", "-3H"; long: "+14 HRS FROM HOME", "SAME TIME AS HOME"."""
    a = abs(m)
    s = ("-" if m < 0 else "+") + str(a // 60) + (":%02d" % (a % 60) if a % 60 else "")
    if not long:
        return s + "H"
    if not m:
        return "SAME TIME AS HOME"
    return s + (" HR" if a == 60 else " HRS") + " FROM HOME"


def _world_day(c, short):
    if c["wd"] is None:
        return ""
    return DAYS[c["wd"]][:3] if short else DAYS[c["wd"]]


def _world_sky(fb, c, x, y):
    _wx_icon(fb, "clear" if c["day"] else "clearn", "S", x, y)


def _world_fit(fb, t, w):
    words = t.split(" ")
    while fb.text_width(t) > w and len(words) > 1:
        words.pop()
        t = " ".join(words)
    while t and fb.text_width(t) > w:
        t = t[:-1]
    return t.rstrip()


def _world_name(fb, name, x, y, w, c, two=False):
    """A name in w pixels: medium when it fits, else small; two: two small lines when one is not enough."""
    if medium_width(name) <= w:
        medium_text(fb, name, x, y, c)
        return
    if fb.text_width(name) <= w or not two or " " not in name:
        fb.draw_text(_world_fit(fb, name, w), x, y + 1, c)
        return
    words = name.split(" ")
    n = 1
    while n < len(words) - 1 and fb.text_width(" ".join(words[:n + 1])) <= w:
        n += 1
    fb.draw_text(_world_fit(fb, " ".join(words[:n]), w), x, y - 1, c)
    fb.draw_text(_world_fit(fb, " ".join(words[n:]), w), x, y + 5, c)


def _world_one(fb, c):
    _world_name(fb, c["label"], 2, 2, 110, CK["warm"])
    _world_sky(fb, c, 116, 1)
    txt = _hm12(c["t"])
    w = scaled_width(fb, txt, 5)
    x = (fb.width - w) // 2 - 6
    draw_scaled(fb, txt, x, 13, CK["warm"], 5)
    fb.draw_text(_ampm(c["t"]), x + w + 3, 33, scale(CK["warm"], 0.6))
    fb.draw_text_center(_join(_world_day(c, False), c["md"]), 45, CK["gray"])
    fb.draw_text_center(_world_diff(c["diff"], True), 55, CK["amber"] if c["shift"] else CK["gray"])


def _world_two(fb, cities):
    for k in range(2):
        c = cities[k]
        y0 = k * 32
        txt = _hm12(c["t"])
        tx = 113 - scaled_width(fb, txt, 3)
        _world_sky(fb, c, 1, y0 + 4)
        _world_name(fb, c["label"], 15, y0 + 5, tx - 4 - 15, CK["warm"], True)
        fb.draw_text(_join(_world_day(c, True), _world_diff(c["diff"], False)), 15, y0 + 17, CK["amber"] if c["shift"] else CK["gray"])
        draw_scaled(fb, txt, tx, y0 + 8, CK["warm"], 3)
        fb.draw_text(_ampm(c["t"]), 116, y0 + 18, scale(CK["warm"], 0.6))
    fb.fill_rect(2, 31, 124, 1, WORLD_LINE)


def _world_card(fb, c, x0, y0, wide):
    right = x0 + (124 if wide else 60)
    txt = _hm12(c["t"])
    _world_sky(fb, c, right - 10, y0)
    _world_name(fb, c["label"], x0 + 2, y0 + 1, right - 14 - x0, CK["warm"])
    draw_scaled(fb, txt, x0 + 2, y0 + 11, CK["warm"], 2)
    fb.draw_text(_ampm(c["t"]), x0 + 5 + scaled_width(fb, txt, 2), y0 + 16, scale(CK["warm"], 0.6))
    fb.draw_text(_join(_world_day(c, True), _world_diff(c["diff"], False)), x0 + 70 if wide else x0 + 2, y0 + 16 if wide else y0 + 24,
                 CK["amber"] if c["shift"] else CK["gray"])


def _world_cards(fb, cities):
    if len(cities) >= 4:
        for i in range(4):
            _world_card(fb, cities[i], (i % 2) * 64, (i // 2) * 32, False)
        fb.fill_rect(63, 2, 1, 60, WORLD_LINE)
    else:
        _world_card(fb, cities[0], 0, 0, False)
        _world_card(fb, cities[1], 64, 0, False)
        _world_card(fb, cities[2], 0, 32, True)
        fb.fill_rect(63, 2, 1, 28, WORLD_LINE)
    fb.fill_rect(2, 31, 124, 1, WORLD_LINE)


def _clock_world(fb, clock, ms_utc, offset):
    cities = _world_cities(clock, ms_utc, offset)
    if len(cities) == 1:
        _world_one(fb, cities[0])
    elif len(cities) == 2:
        _world_two(fb, cities)
    else:
        _world_cards(fb, cities)


def draw_clock(fb, clock, ms_utc, offset):
    clock = clock or {}
    st = clock_style(clock)
    t = clock_at(ms_utc, offset)
    dt = _clock_date(clock)
    if st == "sun" and not _has_sun(clock):
        st = "digits"
    if st == "world" and not (isinstance(clock.get("world"), list) and clock.get("world")):
        st = "digits"
    if st == "digits":
        _clock_digits(fb, t, dt)
    elif st == "analog":
        _clock_analog(fb, t, dt)
    elif st == "words":
        _clock_words(fb, t)
    elif st == "binary":
        _clock_binary(fb, t)
    elif st == "sun":
        _clock_sun(fb, t, clock)
    elif st == "edge":
        _clock_edge(fb, t, dt)
    elif st == "world":
        _clock_world(fb, clock, ms_utc, offset)
    else:
        fb.draw_text_right(_hm12(t) + " " + _ampm(t), fb.width - 3, 58, (150, 150, 150))


# ---------- weather (board version 15): the board's copy of the weather block in js/screens.js ----------
# Read the pixel map in js/screens.js; this must draw the same pixels (board/tests/test_screens.py).
import wxicons  # noqa: E402

WEATHER_LAYOUTS = ("now", "hours", "days", "graph", "precip", "scene", "uvday", "windday", "windweek", "discgolf")
WEATHER_CLOCK = ("now", "hours", "precip", "scene")   # the layouts that show the clock
WET_MILS = 4   # 0.004 inch in 15 minutes counts as rain or snow
WX = {
    "text": (230, 230, 235), "dim": (120, 122, 135), "faint": (40, 40, 50), "amber": (255, 170, 40), "rain": (0, 110, 255),
    "snow": (200, 220, 255), "place": (150, 140, 110), "wind": (0, 110, 255), "windNow": (120, 175, 255),
    "grass": (40, 100, 40), "snowGround": (150, 160, 180), "bolt": (230, 160, 0), "fogBand": (55, 58, 66),
}
_BLACK = (0, 0, 0)


def _wx_scale(c, k):
    return ((c[0] * k) // 1000, (c[1] * k) // 1000, (c[2] * k) // 1000)


def _wx_num(n):
    return "--" if n is None else str(n)


def _wx_mid(fb, t, cx, y, c):
    t = str(t)
    fb.draw_text(t, cx - fb.text_width(t) // 2, y, c)


def _wx_mid2(fb, t, cx, y, c, s):
    t = str(t)
    draw_scaled(fb, t, cx - scaled_width(fb, t, s) // 2, y, c, s)


def _wx_deg_scale(s):
    return 2 if s >= 4 else 1


def _wx_temp_width(fb, n, s):
    return scaled_width(fb, _wx_num(n), s) + (0 if n is None else s + 3 * _wx_deg_scale(s))


def _wx_temp(fb, n, x, y, c, s=1):
    draw_scaled(fb, _wx_num(n), x, y, c, s)
    if n is not None:
        draw_scaled(fb, "°", x + scaled_width(fb, _wx_num(n), s) + s, y, c, _wx_deg_scale(s))


def _wx_temp_mid(fb, n, cx, y, c, s=1):
    _wx_temp(fb, n, cx - _wx_temp_width(fb, n, s) // 2, y, c, s)


def _wx_temp_right(fb, n, right, y, c, s=1):
    _wx_temp(fb, n, right - _wx_temp_width(fb, n, s) + 1, y, c, s)


def _wx_icon(fb, kind, size, x, y):
    icons = wxicons.ICONS[size]
    rows = icons.get(kind) or icons["cloudy"]
    pal = wxicons.PALETTE
    for r in range(len(rows)):
        row = rows[r]
        for k in range(len(row)):
            c = pal.get(row[k])
            if c:
                fb.set_pixel(x + k, y + r, c)


def _wx_line(fb, x0, y0, x1, y1, c):
    _clock_line(fb, x0, y0, x1, y1, c, 1)


def _hour_label(h):
    return "12A" if h == 0 else str(h) + "A" if h < 12 else "12P" if h == 12 else str(h - 12) + "P"


def _compass(d):
    return "" if d is None else ("N", "NE", "E", "SE", "S", "SW", "W", "NW")[((d + 22) // 45) % 8]


def _uv_color(v):
    if v is None or v <= 2:
        return (60, 200, 60)
    if v <= 5:
        return (240, 220, 30)
    if v <= 7:
        return (255, 130, 0)
    if v <= 10:
        return (240, 40, 40)
    return (170, 70, 255)


def _uv_name(v):
    if v is None:
        return ""
    return "LOW" if v <= 2 else "MODERATE" if v <= 5 else "HIGH" if v <= 7 else "VERY HIGH" if v <= 10 else "EXTREME"


def _wet_color(kind):
    return WX["snow"] if kind == "snow" else WX["rain"]


def _wx_arrow(fb, cx, cy, h, d, c):
    """An arrow centered at cx, cy pointing where the wind blows (it comes from d degrees)."""
    if d is None:
        return
    k = ((d + 180) % 360) // 3
    tip = _clock_point(cx, cy, h, k)
    tail = _clock_point(cx, cy, h, k + 60)
    _wx_line(fb, tail[0], tail[1], tip[0], tip[1], c)
    hl = 3 if h > 3 else 2
    a = _clock_point(tip[0], tip[1], hl, k + 50)
    b = _clock_point(tip[0], tip[1], hl, k + 70)
    _wx_line(fb, tip[0], tip[1], a[0], a[1], c)
    _wx_line(fb, tip[0], tip[1], b[0], b[1], c)


def _wx_today_at(w, h):
    for x in w.get("today") or ():
        if x.get("h") == h:
            return x
    return None


def _wx_now(fb, w, clock):
    n = w["now"]
    _wx_icon(fb, n.get("k"), "L", 3, 4)
    _wx_temp(fb, n.get("t"), 32, 4, WX["text"], 4)
    fb.draw_text(n.get("name") or "", 32, 29, WX["dim"])
    fb.draw_text_right("HI", 108, 6, WX["dim"])
    _wx_temp_right(fb, n.get("hi"), 126, 6, WX["text"], 1)
    fb.draw_text_right("LO", 108, 14, WX["dim"])
    _wx_temp_right(fb, n.get("lo"), 126, 14, WX["text"], 1)
    place = w.get("place")
    if place and 32 + _wx_temp_width(fb, n.get("t"), 4) + 4 <= 127 - fb.text_width(place):
        fb.draw_text_right(place, 126, 22, WX["place"])
    fb.fill_rect(2, 39, 124, 1, WX["faint"])
    fb.draw_text("FEELS", 2, 44, WX["dim"])
    _wx_temp(fb, n.get("feels"), 25, 44, WX["text"], 1)
    fb.draw_text("WIND", 50, 44, WX["dim"])
    g, wv = n.get("g"), n.get("w")
    fb.draw_text((_compass(n.get("d")) + " " + _wx_num(wv)).strip() + (" G" + str(g) if g is not None and wv is not None and g >= wv + 5 else ""), 69, 44, WX["text"])
    fb.draw_text("SNOW" if n.get("k") == "snow" else "RAIN", 2, 53, WX["dim"])
    p = n.get("p")
    fb.draw_text(_wx_num(p) + ("" if p is None else "%"), 25, 53, WX["text"])
    uv = n.get("uv")
    fb.draw_text("UV", 50, 53, WX["dim"])
    fb.draw_text(_wx_num(uv), 61, 53, _uv_color(uv))
    fb.draw_text(_uv_name(uv), 61 + fb.text_width(_wx_num(uv)) + 4, 53, WX["dim"])
    if clock:
        fb.draw_text_right(clock, 126, 58, WX["dim"])


def _wx_hours(fb, w, clock):
    n = w["now"]
    _wx_icon(fb, n.get("k"), "L", 9, 2)
    _wx_temp_mid(fb, n.get("t"), 21, 28, WX["text"], 2)
    _wx_mid(fb, "H" + _wx_num(n.get("hi")) + " L" + _wx_num(n.get("lo")), 21, 41, WX["dim"])
    if w.get("place"):
        _wx_mid(fb, fb.fit(w["place"], 40), 21, 48, WX["place"])
    if clock:
        _wx_mid(fb, clock.split(" ")[0], 21, 56, WX["dim"])
    fb.fill_rect(42, 2, 1, 60, WX["faint"])
    hours = w.get("hours") or []
    for i in range(6):
        if i + 1 >= len(hours):
            break
        hr = hours[i + 1]
        cx = 51 + i * 14
        _wx_mid(fb, _hour_label(hr["h"]), cx, 2, WX["dim"])
        _wx_icon(fb, hr.get("k"), "S", cx - 5, 9)
        _wx_temp_mid(fb, hr.get("t"), cx, 21, WX["text"], 1)
        p = hr.get("p") or 0
        bh = (p * 20) // 100
        if bh:
            fb.fill_rect(cx - 3, 50 - bh, 6, bh, _wx_scale(_wet_color(hr.get("k")), 750))
        fb.fill_rect(cx - 3, 50, 6, 1, WX["faint"])
        if p >= 20:
            _wx_mid(fb, str(p), cx, 54, WX["dim"])


def _wx_days(fb, w):
    days = w.get("days") or []
    for i in range(5):
        if i >= len(days):
            break
        d = days[i]
        cx = 13 + i * 25
        _wx_mid(fb, d.get("wd") or "", cx, 2, WX["amber"] if i == 0 else WX["dim"])
        _wx_icon(fb, w["now"].get("k") if i == 0 and w.get("now") else d.get("k"), "M", cx - 7, 9)
        _wx_temp_mid(fb, d.get("hi"), cx, 26, WX["text"], 1)
        _wx_temp_mid(fb, d.get("lo"), cx, 33, WX["dim"], 1)
        if (d.get("p") or 0) >= 20:
            _wx_mid(fb, str(d["p"]) + "%", cx, 40, _wx_scale(WX["rain"], 900))
    fb.fill_rect(0, 49, 128, 1, WX["faint"])
    fb.draw_text("NOW", 2, 54, WX["dim"])
    t = w["now"].get("t")
    x = 16 + _wx_temp_width(fb, t, 1) + 4
    _wx_temp(fb, t, 16, 54, WX["text"], 1)
    place = w.get("place")
    place_w = fb.text_width(place) if place else 0
    room = ((126 - place_w - 4) if place else 126) - x + 1
    fb.draw_text(fb.fit(w["now"].get("name") or "", room), x, 54, WX["dim"])
    if place:
        fb.draw_text_right(place, 126, 54, WX["place"])


def _wx_graph(fb, w):
    hours = (w.get("hours") or [])[:24]
    n = len(hours)
    t_now = w["now"].get("t")
    _wx_temp(fb, t_now, 2, 1, WX["text"], 2)
    ix = 2 + _wx_temp_width(fb, t_now, 2) + 3
    _wx_icon(fb, w["now"].get("k"), "S", ix, 1)
    temps = [h.get("t") for h in hours if h.get("t") is not None]
    if n < 2 or not temps:
        return
    mx, mn = max(temps), min(temps)
    hl = "H" + str(mx) + " L" + str(mn)
    fb.draw_text_right(hl, 126, 3, WX["dim"])
    if w.get("place"):
        px = ix + 13
        room = 126 - fb.text_width(hl) - 4 - px + 1
        if room >= 12:
            fb.draw_text(fb.fit(w["place"], room), px, 3, WX["place"])
    x0, span, top, bot = 14, 112, 17, 42
    xs, ys = [], []
    for i in range(n):
        xs.append(x0 + (i * span) // (n - 1))
        t = hours[i].get("t")
        t = mn if t is None else t
        ys.append((top + bot) // 2 if mx == mn else bot - ((t - mn) * (bot - top)) // (mx - mn))
    for i in range(n - 1):
        _wx_line(fb, xs[i], ys[i], xs[i + 1], ys[i + 1], WX["amber"])
    fb.draw_text(str(mx), 1, top - 2, WX["dim"])
    fb.draw_text(str(mn), 1, bot - 4, WX["dim"])
    for i in range(n):
        bh = ((hours[i].get("p") or 0) * 7) // 100
        if bh:
            fb.fill_rect(xs[i] - 1, 52 - bh, 3, bh, _wx_scale(_wet_color(hours[i].get("k")), 700))
    fb.fill_rect(x0, 52, span + 1, 1, WX["faint"])
    fb.draw_text("NOW", x0, 57, WX["dim"])
    last_right = x0 + fb.text_width("NOW")
    for i in range(1, n):
        h = hours[i]["h"]
        if h % 6:
            continue
        lab = _hour_label(h)
        lx = xs[i] - fb.text_width(lab) // 2
        if lx <= last_right + 2 or lx + fb.text_width(lab) > 127:
            continue
        fb.draw_text(lab, lx, 57, WX["dim"])
        last_right = lx + fb.text_width(lab)
    fb.set_pixel(xs[0], ys[0], WX["text"])


def _wx_minutes(hhmm):
    p = str(hhmm).split(":")
    return int(p[0]) * 60 + int(p[1])


def _wx_time12(m):
    m %= 1440
    h, mm = m // 60, m % 60
    return "%d:%02d" % (h % 12 or 12, mm)


def _wx_inches(mils):
    h = (mils + 5) // 10
    return "%d.%02d" % (h // 100, h % 100)


def _wx_precip(fb, w, clock):
    q = (w.get("soon") or [])[:8]
    n = len(q)
    now_min = (w.get("hourNow") or 0) * 60 + (w.get("minuteNow") or 0)
    first = -1
    for i in range(n):
        if q[i]["p"] >= WET_MILS:
            first = i
            break
    kind = "SNOW" if first >= 0 and q[first].get("k") == "snow" else "RAIN"
    if not n:
        msg, sub = "THIS HOUR", "NO 15-MINUTE FORECAST YET"
    elif first == 0:
        msg = kind + " NOW"
        stop = -1
        for i in range(1, n):
            if q[i]["p"] < WET_MILS:
                stop = i
                break
        sub = "FOR 2 HOURS OR MORE" if stop < 0 else "UNTIL ABOUT " + _wx_time12(_wx_minutes(q[stop - 1]["end"]))
    elif 0 < first < 4:
        mins = (_wx_minutes(q[first]["end"]) - 15 - now_min) % 1440
        msg = kind + " IN " + str(mins) + " MIN" if mins > 0 else kind + " NOW"
        sub = "FROM ABOUT " + _wx_time12(_wx_minutes(q[first]["end"]) - 15)
    else:
        msg = "DRY THIS HOUR"
        sub = kind + " FROM ABOUT " + _wx_time12(_wx_minutes(q[first]["end"]) - 15) if first > 0 else "NONE IN THE NEXT 2 HOURS"
    _wx_mid2(fb, msg, 64, 1, WX["text"] if 0 <= first < 4 else WX["dim"], 2)
    fb.draw_text(sub, 2, 13, WX["dim"])
    place = w.get("place")
    if place and 2 + fb.text_width(sub) + 4 <= 127 - fb.text_width(place):
        fb.draw_text_right(place, 126, 13, WX["place"])
    for i in range(8):
        x = 4 + i * 15
        fb.fill_rect(x, 45, 13, 1, WX["faint"])
        if i >= n:
            continue
        p = q[i]["p"]
        h = min(24, 2 + p // 2) if p else 0
        if h:
            fb.fill_rect(x, 45 - h, 13, h, _wx_scale(_wet_color(q[i].get("k")), 1000 if i < 4 else 550))
    fb.fill_rect(63, 20, 1, 26, WX["faint"])
    fb.draw_text("NOW", 4, 49, WX["dim"])
    _wx_mid(fb, "30M", 33, 49, WX["dim"])
    _wx_mid(fb, "1H", 63, 49, WX["dim"])
    _wx_mid(fb, "90M", 93, 49, WX["dim"])
    fb.draw_text_right("2H", 122, 49, WX["dim"])
    total = 0
    for i in range(min(4, n)):
        total += q[i]["p"]
    hours = w.get("hours") or []
    hr = hours[0] if hours else None
    if total >= WET_MILS:
        fb.draw_text(("UNDER 0.01" if total < 5 else _wx_inches(total)) + " IN THIS HOUR", 2, 57, WX["text"])
    else:
        fb.draw_text("CHANCE THIS HOUR " + (str(hr["p"]) + "%" if hr and hr.get("p") is not None else "--"), 2, 57, WX["dim"])
    if clock:
        fb.draw_text_right(clock, 126, 57, WX["dim"])


_WX_CLOUDS = ((0, 4, 12), (60, 0, 7), (105, 8, 10))


def _wx_cloud(fb, x, y, c):
    rows = wxicons.ICONS["L"]["cloudy"]
    for r in range(len(rows)):
        row = rows[r]
        for k in range(len(row)):
            if row[k] == "w":
                fb.set_pixel(x + k, y + r, c)


def _wx_scene(fb, w, clock, t):
    now = w["now"]
    k = now.get("k")
    snowy = k == "snow"
    fb.fill_rect(0, 56, 128, 1, WX["snowGround"] if snowy else WX["grass"])
    if k in ("clear", "partly"):
        _wx_icon(fb, "clear", "L", 92, 3)
    if k in ("clearn", "partlyn"):
        _wx_icon(fb, "clearn", "L", 92, 3)
    if k not in ("clear", "clearn", "fog"):
        pal = wxicons.PALETTE
        for i in range(3):
            if k in ("partly", "partlyn") and i == 1:
                continue
            c0, cy, sp = _WX_CLOUDS[i]
            cx = (c0 + (t * sp) // 100) % 170 - 30
            _wx_cloud(fb, cx, cy, pal["d"] if k == "storm" else (pal["g"] if i == 1 else pal["w"]))
    if k in ("rain", "storm"):
        rc = _wx_scale(WX["rain"], 850)
        sc = _wx_scale(WX["rain"], 600)
        for i in range(34):
            x = (i * 29) % 128
            y = (i * 17 + t * (2 + i % 3)) % 40 + 16
            _wx_line(fb, x, y, x - 1, y + 2, rc)
            if y > 50:
                fb.set_pixel(x - 2, 55, sc)
        if k == "storm" and t % 60 < 3:
            _wx_line(fb, 70, 14, 64, 30, WX["bolt"])
            _wx_line(fb, 64, 30, 72, 30, WX["bolt"])
            _wx_line(fb, 72, 30, 66, 48, WX["bolt"])
    if snowy:
        for i in range(40):
            fy = ((i * 53) % 56 + (t * (4 + (i % 5) * 2)) // 10) % 56
            fx = (i * 37) % 128 + (SIN120[(t * 2 + i * 7) % 120] * 2) // 1000
            fb.set_pixel(fx, fy, WX["snow"])
    if k == "fog":
        for i in range(6):
            fb.fill_rect(((t * (3 + i)) // 10 + i * 30) % 160 - 30, 12 + i * 7, 60, 2, WX["fogBand"])
    place = w.get("place")
    name = now.get("name") or ""
    pw = max(_wx_temp_width(fb, now.get("t"), 3), fb.text_width(name), fb.text_width(place) if place else 0)
    fb.fill_rect(0, 0, pw + 6, 42 if place else 35, _BLACK)
    _wx_temp(fb, now.get("t"), 3, 3, WX["text"], 3)
    fb.draw_text(name, 3, 21, WX["text"])
    fb.draw_text("H" + _wx_num(now.get("hi")) + " L" + _wx_num(now.get("lo")), 3, 28, WX["dim"])
    if place:
        fb.draw_text(place, 3, 35, WX["place"])
    if clock:
        fb.draw_text_right(clock, 126, 58, WX["dim"])


def _wx_uv_day(fb, w):
    uv = w["now"].get("uv")
    today = w.get("today") or []
    draw_scaled(fb, "UV " + _wx_num(uv), 2, 2, _uv_color(uv), 2)
    fb.draw_text(_uv_name(uv), 2, 15, _uv_color(uv))
    if w.get("place"):
        fb.draw_text(w["place"], 2, 22, WX["place"])
    first = last = -1
    peak = peak_h = None
    for x in today:
        v = x.get("uv")
        if v is not None and v >= 3:
            if first < 0:
                first = x["h"]
            last = x["h"]
        if v is not None and (peak is None or v > peak):
            peak, peak_h = v, x["h"]
    fb.draw_text_right("SUNSCREEN", 126, 2, WX["dim"])
    fb.draw_text_right("NOT NEEDED" if first < 0 else _hour_label(first) + "-" + _hour_label((last + 1) % 24), 126, 9, WX["dim"] if first < 0 else WX["text"])
    if peak is not None:
        fb.draw_text_right("PEAK " + str(peak) + " " + _hour_label(peak_h), 126, 16, WX["dim"])
    hour_now = w.get("hourNow")
    for i in range(16):
        hr = _wx_today_at(w, 6 + i)
        x = 8 + i * 7
        u = min(hr["uv"], 12) if hr and hr.get("uv") is not None else 0
        h = (u * 22) // 11
        if h:
            fb.fill_rect(x, 50 - h, 6, h, _wx_scale(_uv_color(u), 1000 if 6 + i == hour_now else 600))
        fb.fill_rect(x, 50, 6, 1, WX["faint"])
    if hour_now is not None and 6 <= hour_now <= 21:
        fb.fill_rect(8 + (hour_now - 6) * 7 + 2, 52, 2, 2, WX["text"])
    fb.draw_text("6A", 8, 57, WX["dim"])
    _wx_mid(fb, "12P", 8 + 6 * 7 + 3, 57, WX["dim"])
    _wx_mid(fb, "6P", 8 + 12 * 7 + 3, 57, WX["dim"])


def _wx_wind_day(fb, w):
    n = w["now"]
    draw_scaled(fb, (_compass(n.get("d")) + " " + _wx_num(n.get("w"))).strip(), 2, 1, WX["text"], 2)
    fb.draw_text("GUSTS " + _wx_num(n.get("g")), 2, 13, WX["dim"])
    if w.get("place"):
        fb.draw_text_right(w["place"], 126, 1, WX["place"])
    mx = 10
    peak = None
    for i in range(16):
        hr = _wx_today_at(w, 6 + i)
        if not hr:
            continue
        mx = max(mx, hr.get("g") or 0, hr.get("w") or 0)
        if hr.get("w") is not None and (peak is None or hr["w"] > peak["w"]):
            peak = hr
    if peak:
        fb.draw_text_right("PEAK " + str(peak["w"]) + (" G" + str(peak["g"]) if peak.get("g") is not None else "") + " " + _hour_label(peak["h"]), 126, 13, WX["dim"])
    hour_now = w.get("hourNow")
    for i in range(16):
        h2 = _wx_today_at(w, 6 + i)
        x = 8 + i * 7
        fb.fill_rect(x, 50, 5, 1, WX["faint"])
        if not h2:
            continue
        past = hour_now is not None and 6 + i < hour_now
        cur = 6 + i == hour_now
        bh = ((h2.get("w") or 0) * 26) // mx
        if bh:
            fb.fill_rect(x, 50 - bh, 5, bh, WX["windNow"] if cur else _wx_scale(WX["wind"], 550 if past else 850))
        if h2.get("g") is not None:
            fb.fill_rect(x, 50 - (h2["g"] * 26) // mx, 5, 1, WX["dim"] if past else WX["text"])
        if i % 3 == 1:
            _wx_arrow(fb, x + 2, 20, 2, h2.get("d"), WX["dim"])
    if hour_now is not None and 6 <= hour_now <= 21:
        fb.fill_rect(8 + (hour_now - 6) * 7 + 1, 52, 3, 2, WX["text"])
    fb.draw_text("6A", 8, 57, WX["dim"])
    _wx_mid(fb, "12P", 8 + 6 * 7 + 2, 57, WX["dim"])
    _wx_mid(fb, "6P", 8 + 12 * 7 + 2, 57, WX["dim"])


def _wx_wind_week(fb, w):
    days = (w.get("days") or [])[:7]
    mx = 10
    for d in days:
        mx = max(mx, d.get("g") or 0, d.get("w") or 0)
    for i in range(len(days)):
        d = days[i]
        cx = 9 + i * 18
        wd = d.get("wd") or ""
        wk = wd in ("FRI", "SAT", "SUN")
        _wx_mid(fb, wd, cx, 10, WX["amber"] if wk else WX["dim"])
        _wx_arrow(fb, cx, 22, 4, d.get("d"), WX["text"])
        _wx_mid2(fb, _wx_num(d.get("w")), cx, 30, WX["text"], 2)
        _wx_mid(fb, "G" + _wx_num(d.get("g")), cx, 43, WX["dim"])
        gh = ((d.get("g") or 0) * 10) // mx
        hw = ((d.get("w") or 0) * 10) // mx
        if gh:
            fb.fill_rect(cx - 3, 61 - gh, 6, gh, _wx_scale(WX["wind"], 500))
        if hw:
            fb.fill_rect(cx - 3, 61 - hw, 6, hw, WX["wind"])
    fb.draw_text("WIND THIS WEEK", 2, 1, WX["dim"])
    if w.get("place"):
        fb.draw_text_right(w["place"], 126, 1, WX["place"])


def _wx_disc_golf(fb, w):
    fb.draw_text("WEEKEND AHEAD", 2, 1, WX["amber"])
    fb.fill_rect(0, 8, 128, 1, WX["faint"])
    g = w.get("golf")
    if not g or not g.get("days"):
        _wx_mid(fb, "SET THE COURSE", 64, 26, WX["dim"])
        _wx_mid(fb, "ON THE PHONE", 64, 34, WX["dim"])
        return
    fb.draw_text_right(fb.fit(g.get("place") or "", 70), 126, 1, WX["place"])
    for i in range(min(3, len(g["days"]))):
        d = g["days"][i]
        x0 = i * 43
        cx = x0 + 21
        if i:
            fb.fill_rect(x0 - 1, 11, 1, 51, WX["faint"])
        _wx_mid(fb, d.get("wd") or "", cx, 11, WX["text"])
        _wx_icon(fb, d.get("k"), "M", x0 + 2, 17)
        _wx_temp(fb, d.get("hi"), x0 + 19, 19, WX["text"], 2)
        fb.draw_text("LOW", x0 + 3, 34, WX["dim"])
        _wx_temp(fb, d.get("lo"), x0 + 20, 34, WX["dim"], 1)
        _wx_arrow(fb, x0 + 6, 43, 3, d.get("d"), WX["text"])
        fb.draw_text(_wx_num(d.get("w")), x0 + 12, 41, WX["text"])
        fb.draw_text("G" + _wx_num(d.get("g")), x0 + 23, 41, WX["dim"])
        fb.draw_text("UV", x0 + 3, 49, WX["dim"])
        fb.draw_text(_wx_num(d.get("uv")), x0 + 14, 49, _uv_color(d.get("uv")))
        fb.draw_text(_uv_name(d.get("uv")), x0 + 3, 56, _wx_scale(_uv_color(d.get("uv")), 800))


def weather_page(weather, server_ms, page_ms):
    """The weather layout on screen at the server's time (one per page, a fixed schedule), or None."""
    layouts = [x for x in ((weather or {}).get("layouts") or ()) if x in WEATHER_LAYOUTS]
    if not layouts:
        return None
    return layouts[(server_ms // (page_ms or 8000)) % len(layouts)]


def draw_weather(fb, weather, layout, clock, t=0):
    """Draws one weather layout. clock: '3:42 PM' or ''; t: the living scene's frame (server ms // 100)."""
    if not weather or not weather.get("ready") or not weather.get("now"):
        _wx_icon(fb, "cloudy", "L", 52, 8)
        _wx_mid(fb, "WEATHER", 64, 38, WX["text"])
        _wx_mid(fb, "SET THE PLACE ON THE PHONE" if not weather or weather.get("noPlace") else "WAITING FOR THE FORECAST", 64, 48, WX["dim"])
        return
    if layout == "hours":
        _wx_hours(fb, weather, clock)
    elif layout == "days":
        _wx_days(fb, weather)
    elif layout == "graph":
        _wx_graph(fb, weather)
    elif layout == "scene":
        _wx_scene(fb, weather, clock, t or 0)
    elif layout == "precip":
        _wx_precip(fb, weather, clock)
    elif layout == "uvday":
        _wx_uv_day(fb, weather)
    elif layout == "windday":
        _wx_wind_day(fb, weather)
    elif layout == "windweek":
        _wx_wind_week(fb, weather)
    elif layout == "discgolf":
        _wx_disc_golf(fb, weather)
    else:
        _wx_now(fb, weather, clock)
