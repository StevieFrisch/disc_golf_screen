"""
Tests the board's main loop (board/lib/board_app.py) and check-in (board/lib/checkin.py)
with a fake clock and a fake server, so minutes of board time run in a moment.
Each test is one rule from board-sim.html. Run from the repo root:  python3 board/tests/test_loop.py
"""
import binascii
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.join(ROOT, "board", "lib"))

import board_app  # noqa: E402
import checkin  # noqa: E402
import idles  # noqa: E402
import life  # noqa: E402
import pixels  # noqa: E402
import screens  # noqa: E402
import sunrise  # noqa: E402

LIVE = {"id": "e", "name": "Cedar Ridge Open", "status": "live", "round": 2, "totalRounds": 3, "color": [60, 200, 90]}


def player(i, place, eventId="e", division="MPO"):
    return {"id": i, "name": "Player Number%d" % i, "eventId": eventId, "division": division, "place": place,
            "tied": False, "toPar": place - 10, "roundToPar": 0, "thru": 9, "status": "playing"}


def reply(players, events=None, **display):
    d = {"on": True, "brightness": 1, "pageSeconds": 8, "layout": "events", "quiet": False}
    d.update(display)
    return {"v": 1, "display": d, "snapshot": {"events": events if events is not None else [LIVE], "players": players}}


class FakeResponse:
    def __init__(self, status, body):
        self.status_code = status
        self.body = body
        self.closed = False

    def json(self):
        return json.loads(self.body)

    def close(self):
        self.closed = True


class FakeServer:
    """A session: answers from a queue; None in the queue means the network is down."""

    def __init__(self):
        self.answer = (200, reply([player(1, 1)]))
        self.art_answer = (404, {"error": "not found"})  # GET /api/board/art
        self.down = False
        self.requests = []
        self.responses = []

    def get(self, url, headers=None, timeout=None):
        self.requests.append((url, headers, timeout))
        if self.down:
            raise OSError("network down")
        status, body = self.art_answer if "/api/board/art?" in url else self.answer
        r = FakeResponse(status, body if isinstance(body, str) else json.dumps(body))
        self.responses.append(r)
        return r


def make(server=None, restart=None, intro=False):
    """A board and its fake server. Without the boot animation unless asked: most rules are about
    the running board (the start-up rules are near the end)."""
    server = server or FakeServer()
    fb = pixels.Framebuffer(128, 64)
    b = board_app.Board(fb, checkin.Checkin(server, "http://server.test/", "secret-token", board_app.FIRMWARE),
                        restart=restart, rssi=lambda: -61, intro=intro)
    return b, server


def run(b, start, end):
    """Steps every 100 ms from start up to (not including) end; returns the times it redrew."""
    drew = []
    t = start
    while t < end:
        if b.step(t):
            drew.append(t)
        t += board_app.FRAME_MS
    return drew


TESTS = []


def test(fn):
    TESTS.append(fn)
    return fn


@test
def checks_in_at_start_then_every_60_seconds():
    b, s = make()
    run(b, 0, 180001)
    assert len(s.requests) == 4, len(s.requests)  # 0, 60, 120, 180 s
    url, headers, timeout = s.requests[0]
    assert url == "http://server.test/api/board?fw=" + board_app.FIRMWARE + "&rssi=-61", url
    assert headers == {"Authorization": "Bearer secret-token", "User-Agent": "disc-golf-scoreboard/" + board_app.FIRMWARE}, headers
    assert timeout == checkin.TIMEOUT_S
    assert all(r.closed for r in s.responses), "responses must be closed (sockets are scarce on the S3)"


@test
def shows_loading_until_first_good_checkin():
    s = FakeServer()
    s.down = True
    b, _ = make(s)
    run(b, 0, 1000)
    assert b.screen() == ("loading",)
    s.down = False
    run(b, 60000, 60100)
    assert b.screen()[0] == "page"


@test
def failed_checkin_keeps_last_scores():
    b, s = make()
    run(b, 0, 1000)
    before = b.snapshot
    s.down = True
    run(b, 1000, 60000 * 3 + 1)
    assert b.snapshot is before and b.screen()[0] == "page"
    assert b.failures == 3 and b.failures_in_row == 3
    assert "Could not reach the server" in b.last_error


@test
def restarts_after_five_failures_in_a_row():
    restarted = []
    b, s = make(restart=lambda: restarted.append(1))
    run(b, 0, 1000)
    s.down = True
    run(b, 1000, 60000 * 4 + 1)
    assert not restarted and b.snapshot
    run(b, 60000 * 4 + 1, 60000 * 5 + 101)  # steps land at ...01, so the 300 s check-in runs at 300001
    assert restarted == [1] and b.restarts == 1
    assert b.snapshot is None and b.screen() == ("loading",)
    s.down = False
    run(b, 60000 * 5 + 101, 60000 * 6 + 201)
    assert b.screen()[0] == "page" and b.failures_in_row == 0


@test
def a_success_resets_the_failure_count():
    b, s = make()
    for minute in range(12):
        s.down = minute % 3 != 0  # fail, fail, ok, ...
        run(b, minute * 60000, (minute + 1) * 60000)
    assert b.restarts == 0, b.restarts


@test
def server_errors_and_bad_replies_count_as_failures():
    for answer, words in (((401, {}), "did not accept the board token"), ((500, {}), "error (500)"),
                          ((200, "not json"), "not JSON"), ((200, {"display": {}}), "expected shape")):
        b, s = make()
        s.answer = answer
        run(b, 0, 100)
        assert b.failures == 1 and words in b.last_error, (answer, b.last_error)


@test
def pages_change_every_page_seconds():
    b, s = make()
    s.answer = (200, reply([player(1, 1), player(2, 2, division="FPO")], pageSeconds=5))
    run(b, 0, 100)
    assert len(b.pages) == 2 and b.page_index == 0
    run(b, 100, 5000)
    assert b.page_index == 0
    run(b, 5000, 5100)
    assert b.page_index == 1
    run(b, 5100, 10100)
    assert b.page_index == 0


@test
def pages_keep_a_fixed_schedule():
    b, s = make()
    s.answer = (200, reply([player(i, i, division="D%d" % i) for i in range(1, 4)], pageSeconds=5))
    run(b, 0, 100)
    t = 100
    for _ in range(60):  # 60 slow frames of 130 ms: changes land late but must not add up
        b.step(t)
        t += 130
    assert b.page_started % 5000 == 0, b.page_started
    b.step(60000)  # a long stall (over two pages): the schedule starts fresh
    assert b.page_started == 60000, b.page_started


@test
def page_on_screen_stays_after_checkin():
    b, s = make()
    s.answer = (200, reply([player(1, 1), player(2, 2, division="FPO"), player(3, 3, division="MA1")], pageSeconds=50))
    run(b, 0, 50100)
    assert b.page_index == 1
    key = b.pages[1]["key"]
    # A new leader in another division changes the order; the same page must stay on screen.
    s.answer = (200, reply([player(3, 1, division="MA1"), player(1, 2), player(2, 3, division="FPO")], pageSeconds=50))
    run(b, 50100, 60100)
    assert b.pages[b.page_index]["key"] == key


@test
def follows_brightness_and_quiet_hours():
    b, s = make()
    s.answer = (200, reply([player(1, 1)], brightness=0.4))
    run(b, 0, 100)
    assert b.fb.brightness == 0.4
    lit = [v for v in b.fb.canvas.pixels if v]
    assert max(lit) <= round(255 * 0.4) + 1
    s.answer = (200, reply([player(1, 1)], on=False))
    run(b, 100, 60100)
    assert b.screen() == ("off",) and not any(b.fb.canvas.pixels)


@test
def unknown_layout_falls_back_to_scores():
    b, s = make()
    s.answer = (200, reply([player(1, 1)], layout="stats"))
    run(b, 0, 100)
    assert b.asked_layout == "stats" and b.layout() == "events"
    assert b.pages[0]["kind"] == "event"


@test
def follows_the_phones_layout():
    for layout, kind in (("highlights", "highlight"), ("list", "mixed"), ("events", "event"), ("big", "big")):
        b, s = make()
        s.answer = (200, reply([player(1, 1), player(2, 2)], layout=layout))
        run(b, 0, 100)
        assert b.layout() == layout and b.pages[0]["kind"] == kind, (layout, b.pages[0]["kind"])


@test
def reports_its_page_for_the_mirror():
    b, s = make()
    s.answer = (200, reply([player(1, 1), player(2, 2, division="FPO")], pageSeconds=8))
    run(b, 0, 60100)  # first check-in has nothing on screen yet; the second reports the page
    first, second = s.requests[0][0], s.requests[1][0]
    assert "&page=" not in first, first
    key = b.pages[b.page_index]["key"]
    assert "&page=" + checkin._quote(key) + "&age=" in second, second
    age = int(second.rsplit("&age=", 1)[1])
    assert 0 <= age < 8000, age


@test
def idle_animates_and_pages_do_not_redraw():
    b, s = make()
    s.answer = (200, reply([], events=[{"id": "u", "name": "Winter Chill Cup", "status": "upcoming", "startDate": "2027-01-09", "color": [1, 2, 3]}]))
    drew = run(b, 0, 2000)
    assert len(drew) == 20, len(drew)  # idle: every frame
    s.answer = (200, reply([player(1, 1)]))
    drew = run(b, 60000, 62000)
    assert drew == [60000], drew  # a single page: drawn once


UPCOMING = [{"id": "u", "name": "Winter Chill Cup", "status": "upcoming", "startDate": "2027-01-09", "color": [1, 2, 3]}]


def life_reply(**display):
    r = reply([], events=UPCOMING, idle="life", utcOffset=-300, **display)
    r["serverTime"] = "2026-12-15T20:41:30.000Z"
    return r


@test
def game_of_life_ticks_every_200_ms_with_a_clock():
    b, s = make()
    s.answer = (200, life_reply())
    run(b, 0, 100)
    assert b.screen(0)[0] == "life", b.screen(0)
    run(b, 100, 2100)
    assert b.life.tick == 10, b.life.tick
    assert b.screen(2000)[3] == "3:41 PM", b.screen(2000)
    assert b.screen(31000)[3] == "3:42 PM", b.screen(31000)  # the clock moves on from the server's time


@test
def game_of_life_matches_the_life_module():
    b, s = make()
    s.answer = (200, life_reply(brightness=0.7))
    run(b, 0, 5000)  # drawn by changes only, every tick
    ref = life.Life(b.life.seed)
    ref.advance(b.life.tick)
    fb = pixels.Framebuffer(128, 64)
    fb.brightness = 0.7
    ref.draw(fb, b.screen(4900)[3], None, full=True)  # default red
    assert fb.canvas.pixels == b.fb.canvas.pixels


@test
def idle_animations_tick_every_100_ms_and_match_the_idles_module():
    for name in idles.NAMES:
        b, s = make()
        r = reply([], events=UPCOMING, idle=name, utcOffset=-300, brightness=0.6)
        r["serverTime"] = "2026-12-15T20:41:30.000Z"
        s.answer = (200, r)
        run(b, 0, 100)
        assert b.screen(0)[0] == "anim" and b.screen(0)[1] == name, b.screen(0)
        run(b, 100, 3100)   # drawn by changes only, every tick
        assert b.anim.tick == 30, (name, b.anim.tick)
        ref = idles.make(name, b.anim.seed).advance(b.anim.tick)
        fb = pixels.Framebuffer(128, 64)
        fb.brightness = 0.6
        ref.draw(fb, b.screen(3000)[4], full=True)
        assert b.screen(3000)[4] == "3:41 PM", b.screen(3000)
        assert fb.canvas.pixels == b.fb.canvas.pixels, name
        assert b.status(3000)["anim"] == [name, b.anim.seed, 30]


@test
def idle_animation_reported_and_switched_by_the_server():
    b, s = make()
    r = reply([], events=UPCOMING, idle="fish", utcOffset=-300)
    r["serverTime"] = "2026-12-15T20:41:30.000Z"
    s.answer = (200, r)
    run(b, 0, 60100)
    page = lambda: s.requests[-1][0].split("&page=")[1].split("&")[0]  # noqa: E731
    assert page().startswith(checkin._quote("anim:fish:")), page()
    r2 = dict(r, display=dict(r["display"], idle="maze"))
    s.answer = (200, r2)
    run(b, 60100, 121000)
    assert b.anim_name == "maze" and page().startswith(checkin._quote("anim:fish:")), (b.anim_name, page())
    s.answer = (200, dict(r, display=dict(r["display"], idle="spinning-top")))
    run(b, 121000, 181000)
    assert b.anim is None and b.screen(181000)[0] == "idle"   # unknown: the basket screen


WEATHER = {
    "layouts": ["now", "windday", "scene"], "ready": True, "place": "BOSTON", "hourNow": 15,
    "now": {"t": 37, "feels": 26, "hum": 95, "k": "snow", "name": "SNOW", "w": 18, "g": 40, "d": 274, "uv": 0, "hi": 59, "lo": 32, "p": 77},
    "hours": [{"h": (15 + i) % 24, "t": 37 - i, "p": 50, "k": "snow", "uv": 0, "w": 10 + i, "g": 20 + i, "d": 270} for i in range(25)],
    "today": [{"h": 6 + i, "t": 30 + i, "p": 10, "k": "cloudy", "uv": i % 4, "w": 5 + i, "g": 12 + i, "d": 300} for i in range(16)],
    "days": [{"wd": d, "date": "2026-12-%02d" % (16 + i), "hi": 40 + i, "lo": 30 - i, "k": "cloudy", "uv": 2, "w": 10 + i, "g": 20 + i, "d": 45 * i, "p": 10 * i}
             for i, d in enumerate(["WED", "THU", "FRI", "SAT", "SUN", "MON", "TUE"])],
}


def weather_reply(**display):
    r = reply([], events=UPCOMING, state="weather", utcOffset=-300, pageSeconds=8, **display)
    r["serverTime"] = "2026-12-16T20:41:30.000Z"   # 74,490,000 ms into the day: page 9311 of 8 s, 2,000 ms in
    r["weather"] = WEATHER
    return r


@test
def weather_pages_follow_the_server_time_and_match_the_screens_module():
    b, s = make()
    s.answer = (200, weather_reply(brightness=0.8))
    run(b, 0, 100)
    want = screens.weather_page(WEATHER, 74490000, 8000)
    assert b.screen(0)[0] == "weather" and b.screen(0)[2] == want, (b.screen(0), want)
    run(b, 100, 6100)   # 6 s later: 8,000 ms after the page started, the next page
    assert b.screen(6000)[2] == screens.weather_page(WEATHER, 74496000, 8000)
    run(b, 6100, 60100)
    page = s.requests[-1][0].split("&page=")[1].split("&")[0]
    assert page.startswith(checkin._quote("weather:")), page
    lay, text, frame = b._weather
    fb = pixels.Framebuffer(128, 64)
    fb.brightness = 0.8
    screens.draw_weather(fb, WEATHER, lay, text, frame)
    assert fb.canvas.pixels == b.fb.canvas.pixels, lay
    assert b.status(60000)["weather"] == lay
    assert b.life is None and b.anim is None


@test
def weather_scene_moves_every_100_ms_and_the_clock_shows_on_its_layouts():
    b, s = make()
    w = dict(WEATHER, layouts=["scene"])
    r = weather_reply()
    r["weather"] = w
    s.answer = (200, r)
    run(b, 0, 100)
    assert b.screen(0)[2] == "scene" and b.screen(0)[3] == "3:41 PM", b.screen(0)
    drew = run(b, 100, 1100)
    assert len(drew) == 10, len(drew)   # a new frame every 100 ms
    w2 = dict(WEATHER, layouts=["windday"])
    r2 = weather_reply()
    r2["weather"] = w2
    s.answer = (200, r2)
    run(b, 1100, 61200)
    assert b.screen(61200)[2] == "windday" and b.screen(61200)[3] == "" and b.screen(61200)[4] == 0
    drew = run(b, 61200, 62200)
    assert drew == [], drew   # a still page: drawn once


@test
def game_of_life_takes_the_phone_color():
    b, s = make()
    s.answer = (200, life_reply())
    run(b, 0, 3000)
    s.answer = (200, life_reply(lifeColor=[0, 255, 40]))
    run(b, 3000, 70000)  # a check-in brings the new color; the whole field is redrawn in it
    ref = life.Life(b.life.seed)
    ref.advance(b.life.tick)
    fb = pixels.Framebuffer(128, 64)
    ref.draw(fb, b._drawn[3], [0, 255, 40], full=True)
    assert fb.canvas.pixels == b.fb.canvas.pixels
    colors = set(tuple(b.fb.canvas.pixels[i:i + 3]) for i in range(0, 128 * 56 * 3, 3))
    assert colors == {(0, 0, 0), (0, 255, 40)}, colors  # live cells in the color, dead cells dark


@test
def game_of_life_reported_for_the_mirror():
    b, s = make()
    s.answer = (200, life_reply())
    run(b, 0, 60100)
    url = s.requests[1][0]
    seed, tick = b.life.seed, b.life.tick
    assert "&page=" + checkin._quote("life:%d:" % seed) in url, url
    age = int(url.rsplit("&age=", 1)[1])
    assert 0 <= age <= life.TICK_MS, age  # the tick due right now runs after the check-in


@test
def game_of_life_only_when_chosen_and_nothing_live():
    b, s = make()
    s.answer = (200, reply([], events=UPCOMING))  # the basket
    run(b, 0, 1000)
    assert b.life is None and b.screen(900)[0] == "idle"
    s.answer = (200, life_reply())
    run(b, 60000, 61000)
    assert b.life is not None
    s.answer = (200, reply([player(1, 1)], idle="life"))  # a round started: scores, and the next idle starts fresh
    run(b, 120000, 121000)
    assert b.life is None and b.screen(120900)[0] == "page"
    s.answer = (200, life_reply(on=False))
    run(b, 180000, 181000)
    assert b.life is None and b.screen(180900)[0] == "off"


SONG = {"kind": "track", "title": "Dreams", "artists": ["Fleetwood Mac"], "album": "Rumours",
        "durationMs": 257000, "progressMs": 134000, "playing": True}


def spotify_reply(item=SONG, read_age_ms=5000, **display):
    r = reply([], events=UPCOMING, idle="life", state="spotify", **display)
    r["serverTime"] = "2026-12-16T03:00:10.000Z"
    ms = 10000 - read_age_ms
    r["spotify"] = {"item": item, "readAt": "2026-12-16T03:00:%02d.%03dZ" % (ms // 1000, ms % 1000) if item else None}
    return r


def spotify_screen(sp, pos):
    fb = pixels.Framebuffer(128, 64)
    screens.draw_spotify(fb, sp, pos)
    return fb.canvas.pixels


@test
def spotify_shows_the_song_and_moves_the_bar():
    b, s = make()
    s.answer = (200, spotify_reply())
    run(b, 0, 100)
    assert b.screen(100)[0] == "spotify", b.screen(100)
    # Read 5 s before the reply: 134 s + 5 s, then the board moves it on by itself.
    assert b.fb.canvas.pixels == spotify_screen(SONG, 139000)
    run(b, 100, 30100)
    assert b.fb.canvas.pixels == spotify_screen(SONG, 169000)
    assert b.life is None  # no Game of Life underneath


@test
def spotify_read_just_after_the_reply_time_is_not_a_day_old():
    b, s = make()
    s.answer = (200, spotify_reply(read_age_ms=-30))  # readAt 30 ms after serverTime
    run(b, 0, 100)
    assert b.fb.canvas.pixels == spotify_screen(SONG, 134000)


@test
def spotify_redraws_once_a_second_only():
    """With or without a cover: once a second (the bar and the times); nothing turns in between
    (the record was removed, owner 2026-12-17)."""
    for with_cover in (True, False):
        b, s = make()
        s.art_answer = (200, make_cover(1))
        s.answer = (200, spotify_reply(dict(SONG, art="aaa111") if with_cover else SONG))
        run(b, 0, 100)
        drawn = []
        t = 100
        while t < 10100:
            t += board_app.FRAME_MS
            if b.step(t):
                drawn.append(t)
        assert 9 <= len(drawn) <= 11, (with_cover, drawn)


@test
def spotify_paused_stays_put():
    b, s = make()
    paused = dict(SONG, playing=False)
    s.answer = (200, spotify_reply(paused))
    run(b, 0, 30000)
    assert b.fb.canvas.pixels == spotify_screen(paused, 134000)


@test
def spotify_stops_at_the_end_of_the_song():
    b, s = make()
    s.answer = (200, spotify_reply(dict(SONG, progressMs=250000)))
    run(b, 0, 3000)  # read 5 s before: 255 s + 2 s reaches the end (257 s) and stays there
    assert b.fb.canvas.pixels == spotify_screen(SONG, 257000)


def times_of_requests(b, s, start, end):
    """Steps from start to end; returns the step times at which a check-in went out."""
    out = []
    t = start
    while t < end:
        n = len(s.requests)
        b.step(t)
        if len(s.requests) > n:
            out.append(t)
        t += board_app.FRAME_MS
    return out


def spaced(got, every, first=0):
    """Check-ins as asked: the first at `first`, then each `every` ms after the one before, or up to
    TICK_WAIT_MS later while a playing song's second ticks over (board_app.wait_for_tick)."""
    slack = board_app.TICK_WAIT_MS
    return (bool(got) and first <= got[0] <= first + slack
            and all(every <= b - a <= every + slack for a, b in zip(got, got[1:])))


@test
def spotify_checks_in_every_5_seconds_when_asked():
    b, s = make()
    s.answer = (200, spotify_reply(dict(SONG, progressMs=0), checkinSeconds=5))
    got = times_of_requests(b, s, 0, 20100)
    assert len(got) == 4 and spaced(got, 5000), got
    assert b.status(20000)["checkinEveryMs"] == 5000


@test
def never_faster_than_5_seconds():
    b, s = make()
    s.answer = (200, spotify_reply(dict(SONG, progressMs=0), checkinSeconds=1))
    got = times_of_requests(b, s, 0, 10400)
    assert len(got) == 3 and spaced(got, 5000), got
    s.answer = (200, spotify_reply(dict(SONG, progressMs=0), checkinSeconds="2"))
    got2 = times_of_requests(b, s, 10400, 130100)
    assert len(got2) == 2 and spaced(got2, 60000, got[-1] + 5000), got2  # the one already planned, then junk means once a minute


@test
def without_the_servers_ask_once_a_minute():
    b, s = make()
    s.answer = (200, spotify_reply(dict(SONG, progressMs=0)))
    got = times_of_requests(b, s, 0, 121500)
    assert len(got) == 3 and spaced(got, 60000), got


@test
def one_more_check_in_just_after_a_song_ends():
    b, s = make()
    # Read 5 s before the reply, 2 s left: the song ends at 2000 ms on the board, check-in at 3500.
    s.answer = (200, spotify_reply(dict(SONG, progressMs=250000), checkinSeconds=5))
    got = times_of_requests(b, s, 0, 4000)
    assert got == [0, 3500], got
    paused = dict(SONG, progressMs=250000, playing=False)  # paused: no extra one
    b2, s2 = make()
    s2.answer = (200, spotify_reply(paused, checkinSeconds=5))
    assert times_of_requests(b2, s2, 0, 5100) == [0, 5000]


@test
def failed_fast_check_in_waits_the_normal_minute():
    b, s = make()
    s.answer = (200, spotify_reply(dict(SONG, progressMs=0), checkinSeconds=5))
    times_of_requests(b, s, 0, 100)
    s.down = True
    got = times_of_requests(b, s, 100, 70100)
    assert len(got) == 2 and spaced(got, 60000, 5000), got  # no hammering (and no quick restart) while the network is down
    assert b.screen(70000)[0] == "spotify"  # keeps the last song


def make_cover(seed):
    palette = [[(i * 37 + seed) % 256, (i * 91) % 256, (i * 53 + 40) % 256] for i in range(150)]
    index = bytes(((y * 3 + (x >> 3) + seed) % 150) for y in range(48) for x in range(48))
    return {"size": 48, "palette": palette, "pixels": binascii.b2a_base64(index).decode().strip()}


def cover_for_drawing(c, art_id):
    return {"id": art_id, "size": 48, "palette": [tuple(x) for x in c["palette"]], "index": binascii.a2b_base64(c["pixels"])}


LONG = dict(SONG, title="Everybody Wants to Rule the World", artists=["Tears for Fears", "Someone Else"],
            album="Songs from the Big Chair (Super Deluxe Edition)", progressMs=0)


def art_requests(s):
    return [r[0] for r in s.requests if "/api/board/art?" in r[0]]


@test
def spotify_cover_downloaded_once_per_album_and_drawn():
    b, s = make()
    c1 = make_cover(1)
    s.art_answer = (200, c1)
    s.answer = (200, spotify_reply(dict(SONG, art="aaa111"), checkinSeconds=5))
    run(b, 0, 15100)
    assert len(art_requests(s)) == 1, art_requests(s)
    assert art_requests(s)[0].endswith("/api/board/art?id=aaa111")
    want = pixels.Framebuffer(128, 64)
    screens.draw_spotify(want, SONG, b._spotify_pos, cover_for_drawing(c1, "aaa111"))
    assert b.fb.canvas.pixels == want.canvas.pixels
    s.art_answer = (200, make_cover(2))
    s.answer = (200, spotify_reply(dict(SONG, art="bbb222"), checkinSeconds=5))
    run(b, 15100, 25100)
    assert len(art_requests(s)) == 2 and art_requests(s)[1].endswith("id=bbb222"), art_requests(s)


@test
def spotify_cover_works_when_the_check_in_is_wrapped():
    """On the S3 (lib/app.py) and the laptop runner the check-in is a wrapper function: the cover
    download is passed on its own."""
    server = FakeServer()
    fb = pixels.Framebuffer(128, 64)
    ask = checkin.Checkin(server, "http://server.test/", "secret-token", board_app.FIRMWARE)
    b = board_app.Board(fb, lambda rssi, report=None: ask(rssi, report), rssi=lambda: -61, fetch_art=ask.fetch_art)
    server.art_answer = (200, make_cover(1))
    server.answer = (200, spotify_reply(dict(SONG, art="aaa111"), checkinSeconds=5))
    run(b, 0, 100)
    assert b.shown_art() is not None and b.status(100)["cover"] == "aaa111"


@test
def spotify_cover_off_or_missing_draws_the_screen_without_one():
    b, s = make()
    s.art_answer = (200, make_cover(1))
    s.answer = (200, spotify_reply(dict(SONG), checkinSeconds=5))  # no "art": cover switched off or none
    run(b, 0, 6100)
    assert art_requests(s) == []
    assert b.fb.canvas.pixels == spotify_screen(SONG, b._spotify_pos)


@test
def spotify_cover_failing_is_tried_again_after_a_minute():
    b, s = make()
    s.answer = (200, spotify_reply(dict(SONG, art="aaa111"), checkinSeconds=5))
    run(b, 0, 30100)
    assert len(art_requests(s)) == 1
    assert b.fb.canvas.pixels == spotify_screen(dict(SONG, art="aaa111"), b._spotify_pos)  # without a cover meanwhile
    s.art_answer = (200, make_cover(1))
    run(b, 30100, 65100)
    assert len(art_requests(s)) == 2, art_requests(s)
    assert b.shown_art() is not None
    s.art_answer = (200, {"size": 48, "palette": [], "pixels": "AAAA"})  # wrong size: refused
    s.answer = (200, spotify_reply(dict(SONG, art="ccc333"), checkinSeconds=5))
    run(b, 65100, 70100)
    assert b.shown_art() is None


@test
def spotify_partial_redraws_match_a_full_drawing():
    b, s = make()
    c1 = make_cover(3)
    s.art_answer = (200, c1)
    for with_cover in (True, False):
        item = dict(LONG, art="aaa111") if with_cover else dict(LONG)
        s.answer = (200, spotify_reply(item, checkinSeconds=60))
        b2, s2 = make()
        s2.art_answer = s.art_answer
        s2.answer = s.answer
        t, checked, partial = 0, 0, 0
        while t < 14000:
            before = b2._drawn
            if b2.step(t) and before and before[0] == "spotify" and before[1] == b2._drawn[1]:
                partial += 1
                want = pixels.Framebuffer(128, 64)
                screens.draw_spotify(want, item, b2._spotify_pos, b2.shown_art())
                assert b2.fb.canvas.pixels == want.canvas.pixels, (with_cover, t)
                checked += 1
            t += board_app.FRAME_MS
        assert partial > 40, partial  # lines scrolled many times without a full redraw


@test
def spotify_nothing_playing_shows_the_idle_screen():
    b, s = make()
    s.answer = (200, spotify_reply(None))
    run(b, 0, 3000)
    assert b.screen(3000)[0] == "life", b.screen(3000)


@test
def spotify_reported_for_the_mirror_and_off_when_dark():
    b, s = make()
    s.answer = (200, spotify_reply())
    run(b, 0, 61500)  # the second check-in may wait for the song's second to tick over (TICK_WAIT_MS)
    assert "&page=spotify&age=" in s.requests[1][0], s.requests[1][0]
    s.answer = (200, spotify_reply(on=False))
    run(b, 61500, 123000)
    assert b.screen(123000) == ("off",)


@test
def screen_matches_screens_module():
    b, s = make()
    s.answer = (200, reply([player(i, i) for i in range(1, 7)]))
    run(b, 0, 100)
    fb = pixels.Framebuffer(128, 64)
    pages = screens.build_pages(b.snapshot)
    screens.draw_page(fb, pages[0], 0, len(pages))
    assert fb.canvas.pixels == b.fb.canvas.pixels


@test
def missing_token_fails_without_a_request():
    s = FakeServer()
    b = board_app.Board(pixels.Framebuffer(128, 64), checkin.Checkin(s, "http://server.test", "", "py-v1"))
    run(b, 0, 100)
    assert not s.requests and "BOARD_TOKEN" in b.last_error


@test
def token_never_in_status():
    b, s = make()
    run(b, 0, 100)
    assert "secret-token" not in json.dumps(b.status(100))


# ---------- MBTA next departures (Transit state: one row per followed direction) ----------

def arrival(badge, sin, sout, headsign, bus=False, boarding=False, color=(218, 41, 28), live=True, star=False, later=()):
    """A followed direction whose next departure is this one (then the ones in later)."""
    first = {"in": sin, "out": sout, "headsign": headsign, "boarding": boarding, "live": live}
    return {"badge": badge, "color": list(color), "textColor": [255, 255, 255], "bus": bus, "star": star,
            "next": [first] + list(later)}


TRAINS = [arrival("RED", 14, 54, "Ashmont"), arrival("OR", 40, 80, "Oak Grove", boarding=True, color=(237, 139, 0)),
          arrival("39", 89, 89, "Forest Hills", bus=True, color=(255, 199, 44)), arrival("RED", 129, 169, "Alewife"),
          arrival("OR", 189, 229, "Forest Hills", color=(237, 139, 0)), arrival("RED", 374, 414, "Ashmont"),
          arrival("RED", 600, 640, "Alewife")]


def transit_reply(arrivals=TRAINS, order="fixed", **display):
    d = {"idle": "basket", "state": "transit", "checkinSeconds": 20, "utcOffset": -300}
    d.update(display)
    r = reply([], events=UPCOMING, **d)
    r["serverTime"] = "2026-12-16T12:42:00.000Z"
    r["transit"] = {"order": order, "rows": arrivals, "readAt": "2026-12-16T12:41:55.000Z"}
    return r


def transit_screen(arrivals, elapsed, clock):
    fb = pixels.Framebuffer(128, 64)
    screens.draw_transit(fb, {"order": "fixed", "rows": arrivals}, elapsed, clock)
    return fb.canvas.pixels


@test
def transit_shows_the_arrivals_and_checks_in_every_20_seconds():
    b, s = make()
    s.answer = (200, transit_reply())
    run(b, 0, 100)
    assert b.screen(0)[0] == "transit"
    assert b.fb.canvas.pixels == transit_screen(TRAINS, 0, "7:42 AM")
    assert b.checkin_every == 20000
    run(b, 100, 20100)
    assert b.check_ins == 2
    assert "page=transit" in s.requests[-1][0], s.requests[-1][0]
    assert board_app.FIRMWARE == "py-v24"
    # The seconds count from the moment the reply came: 90.5 s away shows 2 MIN until exactly 0.5 s later.
    b2, s2 = make()
    s2.answer = (200, transit_reply([arrival("RED", 91, 131, "Ashmont")], checkinSeconds=600))
    run(b2, 0, 100)
    assert [r["label"] for r in b2.transit_rows(1000)] == ["2 MIN"]
    assert [r["label"] for r in b2.transit_rows(1100)] == ["1 MIN"]


@test
def transit_counts_down_and_partial_redraws_match_a_full_drawing():
    b, s = make()
    s.answer = (200, transit_reply(checkinSeconds=600))  # no new reply: the board counts down alone
    b.checkin_ms = 600000
    t, redraws, partial = 0, 0, 0
    while t < 240000:
        before = b._drawn
        if b.step(t):
            redraws += 1
            if before and before[0] == "transit" and b._drawn[0] == "transit":
                partial += 1
                el = t - b.transit[1]
                assert b.fb.canvas.pixels == transit_screen(TRAINS, el, b.clock_text(t)), t
        t += board_app.FRAME_MS
    assert 5 <= partial <= 20, partial  # only when a time, a train or the minute changes, not every frame
    assert b._drawn[0] == "transit"
    labels = [r["label"] for r in b._transit[0]]
    assert labels == ["2 MIN", "6 MIN"], labels  # the others have left


@test
def one_train_redraws_as_the_train_comes_and_matches_a_full_drawing():
    for view in ("platform", "strip"):
        b, s = make()
        r = transit_reply([arrival("RED", 40, 60, "Braintree", later=[{"in": 400, "out": 420, "headsign": "Ashmont", "live": True}])], checkinSeconds=600)
        r["transit"]["one"] = {"view": view, "stop": "PORTER", "to": "ASHMONT/BRAINTREE", "stations": ["ALE", "DAV", "POR", "HAR"],
                               "here": 2, "more": {"after": True}, "trains": [{"p": 120, "go": 40, "mine": True}]}
        s.answer = (200, r)
        b.checkin_ms = 600000
        t, redraws = 0, 0
        while t < 70000:
            if b.step(t):
                redraws += 1
                if b._drawn[0] == "transit1":
                    fb = pixels.Framebuffer(128, 64)
                    screens.draw_transit(fb, r["transit"], t - b.transit[1], b.clock_text(t), b.one_mem)
                    assert b.fb.canvas.pixels == fb.canvas.pixels, (view, t)
            t += board_app.FRAME_MS
        assert b._drawn[0] == "transit1", b._drawn
        if view == "platform":
            assert b.one_mem is None, b.one_mem  # pulled in, boarded, left
        # Platform: the train pulls in over 30 s (a redraw for each step it moves), not every frame.
        assert (60 <= redraws <= 200) if view == "platform" else (10 <= redraws <= 120), (view, redraws)


@test
def clock_state_draws_the_clock_each_second_or_minute():
    for style, most in (("analog", 70), ("digits", 3)):
        b, s = make()
        r = reply([], events=UPCOMING, idle="basket", state="clock", utcOffset=-300,
                  clock={"style": style, "date": "2026-12-16", "wd": 3, "rise": 427, "set": 973})
        r["serverTime"] = "2026-12-16T20:42:00.000Z"
        s.answer = (200, r)
        b.checkin_ms = 600000
        t, redraws = 0, 0
        while t < 61000:
            if b.step(t):
                redraws += 1
                if b._drawn[0] == "clock":
                    fb = pixels.Framebuffer(128, 64)
                    screens.draw_clock(fb, r["display"]["clock"], b.clock_ms(t), -300)
                    assert b.fb.canvas.pixels == fb.canvas.pixels, (style, t)
            t += board_app.FRAME_MS
        assert b._drawn[0] == "clock", b._drawn
        assert redraws <= most, (style, redraws)  # once a second (analog), once a minute (digits)
        assert b.life is None
    assert b.status(61000)["screen"] == "clock"



@test
def clocks_with_seconds_check_in_every_10_s_just_after_a_second_ticks():
    """Owner, 2026-12-17: check-ins at least every 10 s; each pauses the S3 about a second, so on a clock
    that shows seconds the check-in waits for the shown second to tick over (like Spotify)."""
    for style in ("analog", "binary", "edge", "digits"):
        now_box, asked = [0], []

        def ask(rssi, report=None):
            r = reply([], events=UPCOMING, idle="basket", state="clock", utcOffset=-300, checkinSeconds=10,
                      clock={"style": style, "date": "2026-12-16", "wd": 3, "rise": 427, "set": 973})
            r["serverTime"] = iso_at(20 * 3600000 + 42 * 60000 + 437 + now_box[0])  # 437 ms out of step with the frames
            asked.append(now_box[0])
            return r
        b = board_app.Board(pixels.Framebuffer(128, 64), ask, intro=False)
        t = 0
        while t < 60000:
            now_box[0] = t
            b.step(t)
            t += board_app.FRAME_MS
        assert len(asked) >= 5, (style, asked)
        assert all(10000 <= b2 - a <= 10000 + board_app.TICK_WAIT_MS for a, b2 in zip(asked, asked[1:])), (style, asked)
        if style != "digits":
            assert all((437 + at) % 1000 <= board_app.TICK_WINDOW_MS for at in asked[1:]), (style, [(437 + at) % 1000 for at in asked])
        else:
            assert all(b2 - a == 10000 for a, b2 in zip(asked, asked[1:])), (style, asked)  # no seconds shown: no waiting

@test
def world_clock_draws_its_cities_and_redraws_each_minute():
    """Owner, 2026-12-17: the world clock style (1A, 2B, 3B by how many cities); no seconds, so a redraw a minute."""
    for n, most in ((1, 3), (2, 3), (4, 3)):
        b, s = make()
        world = [{"label": "LONDON", "offset": 0, "rise": 480, "set": 952}, {"label": "TOKYO", "offset": 540, "rise": 405, "set": 990},
                 {"label": "SYDNEY", "offset": 660, "rise": 342, "set": 1200}, {"label": "KOLKATA", "offset": 330, "rise": 370, "set": 1015}][:n]
        r = reply([], events=UPCOMING, idle="basket", state="clock", utcOffset=-300,
                  clock={"style": "world", "date": "2026-12-16", "wd": 3, "rise": 427, "set": 973, "world": world,
                         "days": ["DEC 14", "DEC 15", "DEC 16", "DEC 17", "DEC 18"]})
        r["serverTime"] = "2026-12-16T20:42:00.000Z"
        s.answer = (200, r)
        b.checkin_ms = 600000
        t, redraws = 0, 0
        while t < 61000:
            if b.step(t):
                redraws += 1
                fb = pixels.Framebuffer(128, 64)
                screens.draw_clock(fb, r["display"]["clock"], b.clock_ms(t), -300)
                assert b.fb.canvas.pixels == fb.canvas.pixels, (n, t)
            t += board_app.FRAME_MS
        assert redraws <= most, (n, redraws)  # the first drawing and once a minute
        assert not b.wait_for_tick(b.next_checkin_at or 0), "no seconds: check-ins do not wait for a tick"


@test
def transit_with_nothing_left_shows_the_idle_screen():
    b, s = make()
    s.answer = (200, transit_reply([arrival("RED", 10, 30, "Ashmont")], checkinSeconds=600))
    b.checkin_ms = 600000
    run(b, 0, 100)
    assert b.screen(0)[0] == "transit"
    run(b, 100, 31000)
    assert b.screen(31000)[0] == "idle", b.screen(31000)
    b2, s2 = make()
    s2.answer = (200, transit_reply([], idle="life"))
    run(b2, 0, 1000)
    assert b2.screen(1000)[0] == "life"
    b3, s3 = make()
    s3.answer = (200, transit_reply(on=False))
    run(b3, 0, 1000)
    assert b3.screen(1000)[0] == "off"


@test
def transit_new_reply_replaces_the_old_arrivals():
    b, s = make()
    s.answer = (200, transit_reply())
    run(b, 0, 100)
    s.answer = (200, transit_reply([arrival("BL", 300, 340, "Wonderland", color=(0, 61, 165))]))
    run(b, 100, 20100)
    assert [r["badge"] for r in b._transit[0]] == ["BL"]
    s.answer = (200, reply([player(1, 1)]))  # back to disc golf
    run(b, 20100, 80100)
    assert b.transit is None and b.screen(80100)[0] == "page"


@test
def transit_row_moves_to_its_next_departure_and_live_changes_redraw():
    b, s = make()
    nxt = {"in": 300, "out": 340, "headsign": "Braintree", "boarding": False, "live": False}
    s.answer = (200, transit_reply([arrival("RED", 30, 40, "Ashmont", later=[nxt]), arrival("OR", 200, 240, "Oak Grove", color=(237, 139, 0))],
                                   checkinSeconds=600))
    b.checkin_ms = 600000
    run(b, 0, 100)
    rows = b._transit[0]
    assert [(r["headsign"], r["live"]) for r in rows] == [("Ashmont", True), ("Oak Grove", True)], rows
    run(b, 100, 41000)
    rows = b._transit[0]
    assert [(r["headsign"], r["label"], r["live"]) for r in rows] == [("Braintree", "4 MIN", False), ("Oak Grove", "3 MIN", True)], rows
    assert b.fb.canvas.pixels == transit_screen(b.transit[0]["rows"], 41000 - b.transit[1], b.clock_text(41000))
    # Soonest on top, and with more than 5 (layout F, 2026-12-17): starred ones first, then the soonest of the rest.
    many = [arrival("R%d" % i, 600 - i * 60, 640 - i * 60, "Row %d" % i, star=(i == 0)) for i in range(8)]
    b2, s2 = make()
    s2.answer = (200, transit_reply(many, order="soonest", checkinSeconds=600))
    run(b2, 0, 100)
    assert [r["badge"] for r in b2._transit[0]] == ["R7", "R6", "R5", "R4", "R0"], b2._transit[0]
    b3, s3 = make()
    s3.answer = (200, transit_reply(many, checkinSeconds=600))
    run(b3, 0, 100)
    assert [r["badge"] for r in b3._transit[0]] == ["R0", "R4", "R5", "R6", "R7"], b3._transit[0]



@test
def transit_clock_shows_with_4_rows_or_fewer_ticks_each_minute_and_gives_way_to_a_5th_row():
    four = [arrival("RED", 300, 340, "Ashmont"), arrival("OR", 400, 440, "Oak Grove", color=(237, 139, 0)),
            arrival("39", 500, 500, "Forest Hills", bus=True, color=(255, 199, 44)), arrival("RED", 600, 640, "Alewife")]
    five = four + [arrival("GLE", 700, 720, "Heath Street", color=(0, 132, 61))]
    b, s = make()
    s.answer = (200, transit_reply(four, checkinSeconds=600))
    b.checkin_ms = 600000

    def drawn_right(t):
        rows = b.transit[0]["rows"]
        want = transit_screen(rows, t - b.transit[1], b.clock_text(t) if len(screens.transit_rows(b.transit[0], t - b.transit[1])) < 5 else "")
        assert b.fb.canvas.pixels == want, "at %d ms" % t

    run(b, 0, 100)
    assert b.screen(0)[2] == "7:42 AM", b.screen(0)
    drawn_right(0)
    run(b, 100, 61000)  # the minute ticks over at 60 s: only the clock's row is redrawn
    assert b.screen(60900)[2] == "7:43 AM", b.screen(60900)
    drawn_right(60900)
    s.answer = (200, transit_reply(five, checkinSeconds=600))
    b.next_checkin_at = 61000
    run(b, 61000, 61200)
    assert b.screen(61100)[2] == "" and len(b._transit[0]) == 5, b.screen(61100)
    drawn_right(61100)
    s.answer = (200, transit_reply(four, checkinSeconds=600))
    b.next_checkin_at = 70000
    run(b, 70000, 70200)
    assert b.screen(70100)[2] == b.clock_text(70100) != "", b.screen(70100)  # back with 4 rows (the fake server says 12:42 again)
    drawn_right(70100)

# ---------- update screen (owner, 2026-12-17) ----------

INSTALLED = {"kind": "installed", "release": 11, "was": 10, "files": 11, "kb": 194, "start": "RELOAD", "startS": 6, "rssi": -44, "memKb": 1650}


@test
def update_screen_shows_for_10_seconds_over_the_pages_then_the_pages_come_back():
    b, s = make()
    run(b, 0, 1000)
    assert b.screen(900)[0] == "page"
    b.show_update(INSTALLED, 1000)
    run(b, 1000, 10900)
    assert b.screen(10900)[0] == "update"
    run(b, 10900, 11200)
    assert b.update is None and b.screen(11200)[0] == "page", b.screen(11200)
    want = pixels.Framebuffer(128, 64)
    screens.draw_page(want, b.pages[b.page_index], b.page_index, len(b.pages))
    assert bytes(b.fb.canvas.pixels) == bytes(want.canvas.pixels), "the page is drawn in full again"


@test
def update_screen_is_drawn_once_then_only_its_countdown_line():
    b, s = make()
    run(b, 0, 1000)
    calls = {"full": 0, "line": 0}
    full, line = screens.draw_update, screens.draw_update_countdown

    def count_full(*a):
        calls["full"] += 1
        return full(*a)

    def count_line(*a):
        calls["line"] += 1
        return line(*a)
    screens.draw_update, screens.draw_update_countdown = count_full, count_line
    try:
        b.show_update(INSTALLED, 1000)
        drew = run(b, 1000, 11000)
    finally:
        screens.draw_update, screens.draw_update_countdown = full, line
    assert calls["full"] == 1, calls
    assert 90 <= calls["line"] <= 128, calls  # the 128-pixel line shrinks a pixel at a time, at most once a frame
    assert len(drew) == calls["line"], (len(drew), calls)  # every drawing, full or not, draws the line once


@test
def update_screen_partial_drawing_matches_a_full_drawing():
    b, s = make()
    run(b, 0, 1000)
    b.show_update({"kind": "failed", "release": 12, "now": 11, "why": "restarted before its first check-in"}, 1000)
    t = 1000
    for end in (3600, 8400, 10950):
        run(b, t, end)
        last = end - (end - t) % board_app.FRAME_MS if (end - t) % board_app.FRAME_MS else end - board_app.FRAME_MS
        t = last + board_app.FRAME_MS
        want = pixels.Framebuffer(128, 64)
        screens.draw_update(want, b.update, b.update_until - last)
        assert bytes(b.fb.canvas.pixels) == bytes(want.canvas.pixels), "at %d ms" % last


@test
def check_ins_go_on_while_the_update_screen_shows():
    b, s = make()
    run(b, 0, 59000)
    n = len(s.requests)
    b.show_update(INSTALLED, 59000)
    run(b, 59000, 61000)
    assert len(s.requests) == n + 1, "the check-in at 60 s still happened"
    assert b.screen(60500)[0] == "update"


@test
def a_dark_board_does_not_light_up_for_the_update_screen():
    b, s = make()
    s.answer = (200, reply([player(1, 1)], on=False))
    run(b, 0, 1000)
    b.show_update(INSTALLED, 1000)
    run(b, 1000, 2000)
    assert b.screen(1900) == ("off",)


# ---------- color test (owner, 2026-12-17; server/src/palette.js) ----------

def colortest_reply(family="green", picked=0, n=5):
    r = reply([player(1, 1)], state="colortest", checkinSeconds=5)
    r["display"]["colorTest"] = {"id": family, "name": family.title(), "picked": picked, "n": n, "count": 19,
                                 "shades": [[70, 230, 90], [0, 230, 40], [40, 200, 0], [0, 170, 70]]}
    return r


@test
def color_test_shows_the_family_reports_it_and_checks_in_every_5_seconds():
    b, s = make()
    s.answer = (200, colortest_reply())
    run(b, 0, 12000)
    want = pixels.Framebuffer(128, 64)
    screens.draw_color_test(want, b.display["colorTest"])
    assert bytes(b.fb.canvas.pixels) == bytes(want.canvas.pixels)
    assert len(s.requests) == 3, len(s.requests)  # 0, 5 and 10 s
    assert "page=colortest" in s.requests[-1][0], s.requests[-1][0]


@test
def color_test_redraws_only_when_the_family_or_pick_changes_then_pages_come_back():
    b, s = make()
    s.answer = (200, colortest_reply())
    run(b, 0, 1000)
    assert run(b, 1000, 9900) == [], "same family and pick: nothing to redraw"
    s.answer = (200, colortest_reply(picked=3))
    drew = run(b, 9900, 10200)
    assert drew, "a new pick redraws"
    s.answer = (200, reply([player(1, 1)]))
    run(b, 10200, 16000)
    assert b.screen(16000)[0] == "page", b.screen(16000)


# ---------- the song's clock with slow check-ins (owner, 2026-12-17: the seconds stuttered) ----------

def iso_at(ms_of_day):
    ms_of_day %= 86400000
    h, rest = divmod(ms_of_day, 3600000)
    m, rest = divmod(rest, 60000)
    s, ms = divmod(rest, 1000)
    return "2026-12-16T%02d:%02d:%02d.%03dZ" % (h, m, s, ms)


def play_with_slow_checkins(minutes=1.0, block_ms=800, song=None, events=None, board=None):
    """The board playing a song while each check-in blocks its clock for block_ms (0.8 s on the S3),
    and the server's Spotify readings are up to 4 s old and a few tenths of a second off, like the
    real ones. events: {board ms: function(state)} to change the song (seek, pause, next song).
    Returns (board, frames [(ms after drawing, shown second, true second)], check-ins [(start ms,
    the board's song position then)])."""
    T0 = 10 * 3600000  # the server's time of day at board time 0
    # 437 ms into a second at board time 0: the song's ticks fall between the board's planned
    # check-ins, as they do on the real board (with 0 they would line up by chance)
    st = {"start": 60437, "since": 0, "playing": True, "item": dict(song or LONG)}  # position start at board time since
    clock = [0]
    starts = []
    n = [0]

    def true_pos(at):
        return st["start"] + (at - st["since"] if st["playing"] else 0)

    def checkin(rssi, report):
        start = clock[0]
        mine = holder[0].spotify if holder else None
        starts.append((start, screens.spotify_position(mine[0], mine[1], start) if mine else None))
        clock[0] += block_ms
        k = n[0]
        n[0] += 1
        server = start + block_ms // 2
        age = (k * 1300) % 4000             # the server's reading: 0 to 4 s old
        jitter = ((k * 7) % 7 - 3) * 100    # Spotify's position: -0.3 s to +0.3 s off
        read = server - age
        item = dict(st["item"], progressMs=max(0, true_pos(read) + jitter), playing=st["playing"])
        r = spotify_reply(item, checkinSeconds=5)
        r["serverTime"] = iso_at(T0 + server)
        r["spotify"]["readAt"] = iso_at(T0 + read)
        return r

    holder = []
    b = board or board_app.Board(pixels.Framebuffer(128, 64), checkin)
    holder.append(b)
    frames = []
    t = 0
    while t < minutes * 60000:
        for at in sorted(list((events or {}).keys())):
            if at <= t:
                events.pop(at)(st, t)
        clock[0] = t
        b.step(t, clock=lambda: clock[0])
        if b._drawn and b._drawn[0] == "spotify":
            frames.append((clock[0], b._drawn[2], true_pos(clock[0]) // 1000))
        t = clock[0] + board_app.FRAME_MS
    return b, frames, starts


def seconds_shown(frames):
    """[(second, ms it was on screen)] in order: from when it was drawn until the next one was (the
    panels keep showing the last picture while a check-in blocks the board)."""
    firsts = []
    for at, sec, _ in frames:
        if not firsts or firsts[-1][0] != sec:
            firsts.append((sec, at))
    return [(sec, nxt - at) for (sec, at), (_, nxt) in zip(firsts, firsts[1:])]


@test
def song_seconds_tick_steadily_through_slow_check_ins():
    for block in (800, 1000):  # the median check-in on the S3, and about its slowest tenth
        b, frames, starts = play_with_slow_checkins(minutes=1.0, block_ms=block)
        steady_ticks(frames, starts)


def steady_ticks(frames, starts):
    shown = seconds_shown(frames)[3:]
    secs = [s for s, _ in shown]
    assert all(b2 - a == 1 for a, b2 in zip(secs, secs[1:])), "a second was skipped or shown twice: %s" % secs
    lengths = [ms for _, ms in shown]
    assert max(lengths) <= 1300 and min(lengths) >= 700, lengths
    assert all(abs(sec - true) <= 1 for _, sec, true in frames[30:]), "the shown time drifted from the song"
    assert len(starts) >= 10, starts


@test
def spotify_check_ins_start_just_after_a_tick():
    """While a song plays, each check-in starts while the shown second is young (within
    TICK_WINDOW_MS of its tick, give or take a frame), so its freeze falls between two ticks."""
    b, frames, starts = play_with_slow_checkins(minutes=1.0)
    late = [(s, pos % 1000) for s, pos in starts[1:] if pos is not None and pos % 1000 > board_app.TICK_WINDOW_MS + board_app.FRAME_MS]
    assert not late, late


@test
def a_seek_a_pause_and_a_new_song_move_the_song_clock():
    def seek(st, t):
        st["start"] = 150000  # jumped ahead by about a minute and a half
        st["since"] = t

    def pause(st, t):
        st["start"] = st["start"] + (t - st["since"])
        st["since"] = t
        st["playing"] = False

    def next_song(st, t):
        st["item"] = dict(SONG, title="Another Song")
        st["start"] = 0
        st["since"] = t
        st["playing"] = True
    b, frames, _ = play_with_slow_checkins(minutes=0.75, events={10000: seek, 25000: pause, 35000: next_song})
    near = lambda at: [f for f in frames if at <= f[0] <= at + 8000][-1]
    assert abs(near(10000)[1] - near(10000)[2]) <= 1, near(10000)  # followed the seek
    paused = [f[1] for f in frames if 32000 <= f[0] <= 35000]
    assert len(set(paused)) == 1, paused  # stands still while paused
    after = [f for f in frames if f[0] >= 43000]
    assert after and after[-1][1] <= 10 and b.spotify[0]["title"] == "Another Song", after[-1:]


# ---------- start-up: dark, the sunrise, black, then the board state (owner, 2026-12-17) ----------

INTRO_MS = (sunrise.TICKS + 1) * sunrise.TICK_MS   # the sunrise's steps
INTRO_END = INTRO_MS + sunrise.BLACK_MS           # and the black after it


@test
def start_up_is_dark_then_the_sunrise_then_black_then_the_board_state():
    s = FakeServer()
    s.answer = (200, reply([player(1, 1), player(2, 2), player(3, 3), player(4, 4), player(5, 5)], brightness=0.5))
    s.down = True
    b, _ = make(s, intro=True)
    run(b, 0, 1000)
    assert b.screen(900) == ("loading",) and not any(b.fb.canvas.pixels), "dark until a check-in works"
    s.down = False
    run(b, 60000, 60100)
    t0 = b.intro_at
    assert t0 == 60000, t0
    kinds = []
    t = 60100
    while t < t0 + INTRO_END + 60000:
        b.step(t)
        kind = b.screen(t)[0]
        kinds.append((t - t0, kind))
        if kind == "intro":
            want = pixels.Framebuffer(128, 64)
            want.brightness = 0.5
            sunrise.Sunrise(b.intro.seed).draw(want, (t - t0) // sunrise.TICK_MS)
            assert bytes(b.fb.canvas.pixels) == bytes(want.canvas.pixels), "sunrise step %d" % ((t - t0) // 100)
        elif kind == "intro_black":
            assert not any(b.fb.canvas.pixels), "black after the sunrise"
        t += board_app.FRAME_MS
    for at, kind in kinds:
        want = "intro" if at < INTRO_MS else "intro_black" if at < INTRO_END else "page"
        assert kind == want, "%d ms after the start: %s, want %s" % (at, kind, want)
    first_page = min(at for at, kind in kinds if kind == "page")
    assert INTRO_END <= first_page < INTRO_END + board_app.FRAME_MS, first_page
    assert b.page_started is not None


@test
def pages_start_fresh_after_the_sunrise():
    s = FakeServer()
    s.answer = (200, reply([player(i, i) for i in range(1, 9)], pageSeconds=8))
    b, _ = make(s, intro=True)
    run(b, 0, INTRO_END + 7900)
    assert b.page_index == 0, "the first page gets its full 8 s after the sunrise"
    run(b, INTRO_END + 7900, INTRO_END + 8300)
    assert b.page_index == 1


@test
def no_check_ins_while_the_sunrise_plays():
    s = FakeServer()
    s.answer = (200, reply([player(1, 1)], checkinSeconds=5))
    b, _ = make(s, intro=True)
    got = times_of_requests(b, s, 0, 20000)
    assert got[0] == 0, got
    assert all(not (0 < t < INTRO_END) for t in got), got
    assert INTRO_END <= got[1] < INTRO_END + board_app.FRAME_MS, got
    assert all(4900 <= b2 - a <= 5100 for a, b2 in zip(got[1:], got[2:])), got


@test
def an_update_screen_at_the_start_shows_first_then_the_sunrise():
    b, s = make(intro=True)
    b.show_update(INSTALLED, 0)  # like app.py's pending update after going back from a failed release
    run(b, 0, 9900)
    assert b.screen(9800)[0] == "update" and b.intro is None
    run(b, 9900, 10100)
    assert b.screen(10000)[0] == "intro", b.screen(10000)
    run(b, 10100, 10000 + INTRO_END + 200)
    assert b.screen(10000 + INTRO_END + 100)[0] == "page"


@test
def an_update_screen_during_the_sunrise_comes_first_and_the_sunrise_plays_after():
    b, s = make(intro=True)
    run(b, 0, 2000)
    assert b.intro is not None
    b.show_update(INSTALLED, 2000)
    run(b, 2000, 11900)
    assert b.screen(11800)[0] == "update" and b.intro is None
    run(b, 11900, 12200)
    assert b.screen(12100)[0] == "intro" and b.intro_at == 12000, (b.screen(12100), b.intro_at)


@test
def a_dark_board_skips_the_sunrise_and_it_never_plays_later():
    s = FakeServer()
    s.answer = (200, reply([player(1, 1)], on=False))
    b, _ = make(s, intro=True)
    run(b, 0, 1000)
    assert b.screen(900) == ("off",) and b.intro is None
    s.answer = (200, reply([player(1, 1)]))
    run(b, 1000, 60200)
    assert b.screen(60100)[0] == "page" and b.intro is None


@test
def the_sunrise_plays_once_and_each_start_gets_its_own():
    seeds = set()
    for start in (0, 1234, 98765, 5000000):
        b, s = make(intro=True)
        run(b, start, start + 200)
        seeds.add(b.intro.seed)
        drew = [b.screen(t)[0] for t in range(start + INTRO_END, start + 180000, 5000) if b.step(t) or True]
        assert "intro" not in drew and b.intro is None, drew
    assert len(seeds) == 4, seeds


@test
def spotify_check_ins_start_while_the_scrolling_lines_rest():
    """Owner, 2026-12-17: a check-in pauses the drawing; with a scrolling line the board starts it while
    every line rests (looking ahead up to SCROLL_WAIT_MS), still just after a tick and still every ~5 s."""
    song = {"kind": "track", "title": "Bohemian Rhapsody", "artists": ["Queen"], "album": "A Night at the Opera (2011 Remaster)",
            "durationMs": 354000, "progressMs": 0, "playing": True}
    b, frames, starts = play_with_slow_checkins(minutes=2.0, block_ms=600, song=song)
    lay = screens.spotify_layout(b.fb, song, False)
    assert any(screens._line_width(b.fb, l) > l["w"] for l in lay["lines"]), "the album should scroll"
    timed = [(at, pos) for at, pos in starts[2:] if pos is not None]
    resting = [at for at, pos in timed if screens.spotify_still_for(b.fb, lay, pos) >= board_app.STILL_GUARD_MS]
    assert len(resting) >= 0.7 * len(timed), (len(resting), len(timed))
    steady_ticks(frames, starts)
    gaps = [b2 - a for (a, _), (b2, _) in zip(timed, timed[1:])]
    assert max(gaps) <= 5000 + 600 + board_app.SCROLL_WAIT_MS + board_app.TICK_WAIT_MS, gaps


def main():
    failed = 0
    for fn in TESTS:
        try:
            fn()
            print("PASS  " + fn.__name__.replace("_", " "))
        except AssertionError as err:
            failed += 1
            print("FAIL  " + fn.__name__.replace("_", " ") + ("  " + str(err) if str(err) else ""))
    print("all passed" if not failed else "%d FAILED" % failed)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
