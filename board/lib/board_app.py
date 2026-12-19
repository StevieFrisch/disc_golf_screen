"""
The board's main loop, version 2: the same rules as board-sim.html (js/board-sim.js).

No hardware here, so the same code runs on the Matrix Portal S3 (code.py), on the laptop
(board/tools/run_on_laptop.py) and in the tests (board/tests/test_loop.py). Time is whole
milliseconds from a monotonic clock: CircuitPython floats lose precision after days of uptime.

Rules (same as board-sim.html):
- Check in every CHECKIN_MS (60 s), the first one straight away.
- Follow the reply's display settings: on/off (quiet hours), brightness, seconds per page,
  layout (Scores, Highlights, One list; anything unknown falls back to Scores).
- Report the page on screen and how long it has been up with each check-in, so the phone's
  live mirror can follow the board.
- A failed check-in keeps the last scores. After RESTART_AFTER_FAILURES failures in a row,
  restart: on the S3 a full reset; by default (laptop, tests) scores are dropped and the
  board is dark until a check-in works, like board-sim.html.
- Start-up (owner, 2026-12-17): dark until the first check-in brings something to show, then the
  boot animation (sunrise.py, a new seed each start), black for sunrise.BLACK_MS, then the board
  state. No check-ins while it plays. An update screen due at the start shows first; a dark board
  (switched off, quiet hours off) skips it.
- Pages change every pageSeconds; after a check-in the page on screen stays if it still exists.
- Screens: event pages, idle (no live rounds, animated at 10 frames a second), the idle animations
  (Game of Life, and idles.py: night, rain, warp, fish, fire, snake, maze, ants), loading, dark.

Unlike the browser, the board only redraws when what is on screen changes, because drawing
in Python on the S3 is slow: event pages are drawn once, the idle animation every frame.
"""

import idles
import life
import screens
import sunrise

FIRMWARE = "py-v24"  # 24: Big scores layout (2026-12-18); 23: the panel test; 22: the world clock
ART_RETRY_MS = 60000  # a cover that failed to download is tried again after this
FASTEST_CHECKIN_MS = 5000  # never faster than this, whatever the server asks
SONG_END_GRACE_MS = 1500   # check in this long after a song should have ended, for the next one
# The song's clock (owner, 2026-12-17: the seconds stuttered): a new reading moves it only when it is
# further off than this (a seek), and a Spotify check-in, which blocks the S3 for about 0.8 s, waits
# up to TICK_WAIT_MS for the shown second to tick over first, so the freeze falls between two ticks.
SONG_CLOCK_SLACK_MS = 1500
TICK_WAIT_MS = 1200
TICK_WINDOW_MS = 350       # check in while the shown second is at most this old
# Spotify with a scrolling line (owner, 2026-12-17): a check-in starts only while every line will hold
# still for STILL_GUARD_MS (a check-in pauses the drawing about half a second), waiting up to
# SCROLL_WAIT_MS past its time for that (a line rests 4 s of every scroll cycle: with one scrolling line
# about 4 check-ins in 5 land in a rest; titles that scroll on and on rarely rest, and waiting longer would
# slow the 5 s song updates), then for the tick as always.
STILL_GUARD_MS = 1200
SCROLL_WAIT_MS = 2000
LAYOUTS_SUPPORTED = ("events", "big", "highlights", "list", "results")
CHECKIN_MS = 60000
DEFAULT_PAGE_MS = 8000
FRAME_MS = 100
RESTART_AFTER_FAILURES = 5


class Board:
    def __init__(self, fb, checkin, restart=None, checkin_ms=CHECKIN_MS, rssi=None, fetch_art=None, intro=True):
        """
        fb: pixels.Framebuffer. checkin: callable(rssi, report) returning the server's reply or
        raising; report is {"page": key, "age": ms} for the page on screen, or None.
        restart: called after too many failed check-ins (code.py passes a full reset).
        rssi: optional callable returning the Wi-Fi signal, sent with each check-in.
        intro: play the boot animation at start-up (the tests of the steady state leave it out).
        """
        self.play_intro = intro
        self.fb = fb
        self.checkin = checkin
        # Downloads an album cover by id (checkin.Checkin.fetch_art); without it, no covers.
        self.fetch_art = fetch_art or getattr(checkin, "fetch_art", None)
        self.restart_hook = restart
        self.checkin_ms = checkin_ms
        self.checkin_every = checkin_ms  # faster while showing Spotify (the server's display.checkinSeconds)
        self.rssi = rssi
        self.check_ins = 0
        self.failures = 0
        self.failures_in_row = 0
        self.restarts = 0
        self.last_error = None
        self.last_ok_at = None
        self.last_checkin_ms = None
        self.last_draw_ms = None
        self.next_checkin_at = None
        self.started_at = None
        self.asked_layout = None
        self.reply = None
        self.data_version = 0
        self.update = None        # the update screen's facts (screens.draw_update), while it shows
        self.update_until = None  # board ms when it goes away
        self.update_seq = 0       # counts update screens, so a new one is drawn in full
        self.boot()

    def show_update(self, info, now):
        """Show the update screen (installed, failed or download failed) for screens.UPDATE_MS from
        now, over whatever else is on screen; check-ins and pages go on underneath (owner, 2026-12-17).
        The boot animation waits for it (and starts again after it, if it was playing)."""
        self.update = info
        self.update_until = now + screens.UPDATE_MS
        self.update_seq += 1
        if self.intro is not None:
            self.intro = None
            self.intro_pending = True

    def boot(self):
        self.snapshot = None
        self.display = None
        self.pages = []
        self.page_index = 0
        self.page_started = None
        self.frame = 0
        self.fb.brightness = 1
        self._drawn = None
        self.spotify = None     # (song, board ms when its position was progressMs) in the Spotify state
        self.art = None         # the album cover ({"id", "size", "palette", "index"}), downloaded once per album
        self.art_failed = None  # (id, ms, why) of a cover that could not be downloaded
        self._spotify_lay = None  # (key, layout) of the Spotify screen
        self._spotify_pos = 0     # song position for the screen being drawn
        self.transit = None     # (the reply's transit, board ms of that reply) in the Transit state
        self.weather = None     # the reply's weather in the Weather state (server/src/weather.js)
        self._weather = None    # (layout, clock text, scene frame) of the weather screen being drawn
        self._transit = None    # (rows, elapsed ms) of the Transit screen being drawn
        self._clock_ms = 0      # the time the Clock screen was drawn for
        self.one_mem = None     # one train, platform view: the train it is drawing (screens.transit_one_step)
        self.life = None        # Game of Life idle screen, while it is on screen
        self.life_at = None     # when its last tick was due
        self.anim = None        # another idle animation (idles.py), while it is on screen
        self.anim_name = None
        self.anim_at = None     # when its last tick was due
        self._anim_drawn = None  # the animation last drawn (a new one is drawn in full)
        self.time_base = None   # (ms of day UTC from the server, our ms then), for the clock
        self.intro = None       # the boot animation (sunrise.Sunrise) while it plays, then its black
        self.intro_at = None    # board ms it started
        self.intro_pending = self.play_intro  # plays once a check-in brings something to show

    # ---------- settings from the server ----------

    def page_ms(self):
        if self.display and self.display.get("pageSeconds"):
            return int(self.display["pageSeconds"] * 1000)
        return DEFAULT_PAGE_MS

    def layout(self):
        asked = self.display.get("layout") if self.display else None
        return asked if asked in LAYOUTS_SUPPORTED else "events"

    def is_on(self):
        return not (self.display and self.display.get("on") is False)

    # ---------- check-in ----------

    def do_checkin(self, now, clock=None):
        """One check-in. clock (optional) is called again afterwards to time the request."""
        self.next_checkin_at = now + self.checkin_ms
        report = None
        if self.colortest_shown():
            report = {"page": "colortest", "age": 0}
        elif self.pages and self.page_started is not None:
            report = {"page": self.pages[self.page_index]["key"], "age": now - self.page_started}
        elif self.clock_shown():
            report = {"page": "clock", "age": 0}
        elif self.weather_shown():
            report = {"page": "weather:" + (self._weather[0] if self._weather else "now"), "age": 0}
        elif self.spotify_shown():
            report = {"page": "spotify", "age": now - self.spotify[1]}
        elif self.transit_shown(now):
            report = {"page": "transit", "age": now - self.transit[1]}
        elif self.life is not None:
            report = {"page": "life:%d:%d" % (self.life.seed, self.life.tick), "age": now - self.life_at}
        elif self.anim is not None:
            report = {"page": "anim:%s:%d:%d" % (self.anim_name, self.anim.seed, self.anim.tick), "age": now - self.anim_at}
        try:
            reply = self.checkin(self.rssi() if self.rssi else None, report)
        except Exception as err:  # noqa: BLE001 - every failure counts the same
            self.last_checkin_ms = (clock() - now) if clock else None
            self.failures += 1
            self.failures_in_row += 1
            self.last_error = str(err) or type(err).__name__
            if self.failures_in_row >= RESTART_AFTER_FAILURES:
                self.restarts += 1
                self.failures_in_row = 0
                self.reply = None
                if self.restart_hook:
                    self.restart_hook()
                self.boot()
            return False
        got = clock() if clock else now
        self.last_checkin_ms = (got - now) if clock else None
        self.check_ins += 1
        self.failures_in_row = 0
        self.last_error = None
        self.last_ok_at = now
        # The server wrote the reply about halfway through the request (it blocks the S3 for most of a
        # second), so its times are taken as that moment on our clock.
        self.apply(reply, now + (got - now) // 2)
        self.update_art(now)
        return True

    def update_art(self, now):
        """Download the album cover when the song names a different one (Spotify state)."""
        want = self.spotify[0].get("art") if self.spotify else None
        if not want:
            return
        if self.art and self.art["id"] == want:
            return
        if self.art_failed and self.art_failed[0] == want and now - self.art_failed[1] < ART_RETRY_MS:
            return
        if not self.fetch_art:
            return
        try:
            self.art = self.fetch_art(want)
            self.art_failed = None
        except Exception as err:  # noqa: BLE001 - no cover: the screen without one
            self.art = None
            self.art_failed = (want, now, str(err) or type(err).__name__)

    def shown_art(self):
        if self.art and self.spotify and self.spotify[0].get("art") == self.art["id"]:
            return self.art
        return None

    def spotify_layout(self, sp, art):
        key = (sp.get("title"), tuple(sp.get("artists") or ()), sp.get("album"), bool(sp.get("playing")),
               sp.get("durationMs"), art["id"] if art else None)
        if not self._spotify_lay or self._spotify_lay[0] != key:
            self._spotify_lay = (key, screens.spotify_layout(self.fb, sp, bool(art)))
        return self._spotify_lay

    def apply(self, reply, now):
        current = self.pages[self.page_index] if self.pages else None
        self.reply = reply
        self.snapshot = reply["snapshot"]
        self.display = reply["display"]
        self.asked_layout = self.display.get("layout")
        b = self.display.get("brightness")
        self.fb.brightness = 1 if b is None else b
        self.pages = screens.build_pages(self.snapshot, self.layout())
        keys = [p["key"] for p in self.pages]
        if current and current["key"] in keys:
            self.page_index = keys.index(current["key"])
        else:
            self.page_index = 0
            self.page_started = now
        self.data_version += 1
        t = life.ms_of_day(reply.get("serverTime") or "")
        self.time_base = None if t is None else (t, now)
        old_song = self.spotify
        self.spotify = None
        sp = reply.get("spotify")
        if sp and sp.get("item"):
            # How old Spotify's reading was when the server replied (times of day; across midnight too).
            read = life.ms_of_day(sp.get("readAt") or "")
            age = 0 if (t is None or read is None) else (t - read) % 86400000
            if age > 86400000 - 60000:  # read a moment after the reply's time (not a day ago)
                age = 0
            self.spotify = self.keep_song_clock(old_song, (sp["item"], now - age), now)
        tr = reply.get("transit")
        # MBTA departures, one row per followed direction: their seconds count from the reply's time, which is now on our clock.
        self.transit = (tr, now) if isinstance(tr, dict) and isinstance(tr.get("rows"), list) else None
        wx = reply.get("weather")
        self.weather = wx if isinstance(wx, dict) else None
        self.plan_next_checkin(now)

    def plan_next_checkin(self, now):
        """After a good check-in: the server may ask for faster check-ins (Spotify state), and a
        playing song gets one more just after it should end, so the next song shows at once."""
        every = self.checkin_ms
        fast = self.display.get("checkinSeconds") if self.display else None
        if isinstance(fast, (int, float)) and not isinstance(fast, bool) and fast > 0:
            every = min(every, max(FASTEST_CHECKIN_MS, int(fast * 1000)))
        self.checkin_every = every
        nxt = now + every
        if self.spotify and self.spotify[0].get("playing"):
            sp = self.spotify[0]
            dur = sp.get("durationMs") or 0
            if dur > 0:
                end = self.spotify[1] + dur - (sp.get("progressMs") or 0) + SONG_END_GRACE_MS
                if now < end < nxt:
                    nxt = end
        self.next_checkin_at = nxt

    def keep_song_clock(self, old, new, now):
        """The song keeps its own clock between check-ins (the board's clock is steady): Spotify's
        readings come a few tenths of a second early or late, and following each one made the seconds
        skip (owner, 2026-12-17). A new song, a pause or start, or a reading more than
        SONG_CLOCK_SLACK_MS away (a seek) moves it; else the new reading only replaces the song's
        details, on the old clock."""
        if not old:
            return new
        a, b = old[0], new[0]
        if any(a.get(k) != b.get(k) for k in ("kind", "title", "artists", "album", "durationMs", "playing")) or not b.get("playing"):
            return new
        was = screens.spotify_position(a, old[1], now)
        if abs(screens.spotify_position(b, new[1], now) - was) > SONG_CLOCK_SLACK_MS:
            return new
        return (b, now - (was - (b.get("progressMs") or 0)))

    def wait_for_tick(self, now):
        """True while a due check-in should wait: a playing song's shown second, or the seconds of a
        clock that shows them (analog, binary, edge: owner 2026-12-17, check-ins every 10 s), has not
        just ticked over (see TICK_WAIT_MS). Never past TICK_WAIT_MS, nor at the end of a song."""
        if self.next_checkin_at is None:
            return False
        late = now - self.next_checkin_at
        if late > max(SCROLL_WAIT_MS, TICK_WAIT_MS):
            return False
        if self.clock_shown() and screens.clock_style(self.display["clock"]) in screens.CLOCK_SECONDS_STYLES:
            if late > TICK_WAIT_MS:
                return False
            ms = self.clock_ms(now)
            sec = screens.clock_at(ms, self.display.get("utcOffset") or 0)[2]
            drawn = self._drawn
            ticked = drawn is not None and drawn[0] == "clock" and drawn[1][3] == sec and ms % 1000 <= TICK_WINDOW_MS
            return not ticked
        if not self.spotify_shown():
            return False
        sp, base = self.spotify
        if not sp.get("playing"):
            return False
        pos = screens.spotify_position(sp, base, now)
        dur = sp.get("durationMs") or 0
        if dur and pos >= dur:
            return False
        drawn = self._drawn
        ticked = drawn is not None and drawn[0] == "spotify" and drawn[2] == pos // 1000 and pos % 1000 <= TICK_WINDOW_MS
        lay = self._spotify_lay[1] if self._spotify_lay else None
        if lay is not None and screens.spotify_still_for(self.fb, lay, pos) < 10 ** 9:
            # Lines scroll: start just after a tick while every line rests for STILL_GUARD_MS. Such a moment
            # coming within SCROLL_WAIT_MS of the due time is waited for; none coming: the tick rule alone.
            if ticked and screens.spotify_still_for(self.fb, lay, pos) >= STILL_GUARD_MS:
                return False
            if self.rest_coming(lay, pos, SCROLL_WAIT_MS - late):
                return True
        if late > TICK_WAIT_MS:
            return False
        return not ticked

    def rest_coming(self, lay, pos, budget):
        """A moment within budget ms, just after one of the song's ticks, when every scrolling line rests
        for STILL_GUARD_MS (the song plays on, so its position then is pos + the wait)."""
        w = FRAME_MS
        while w <= budget:
            p = pos + w
            if p % 1000 <= TICK_WINDOW_MS and screens.spotify_still_for(self.fb, lay, p) >= STILL_GUARD_MS:
                return True
            w += FRAME_MS
        return False

    def clock_shown(self):
        """The Clock state (it needs the server's time to draw)."""
        d = self.display
        return (d is not None and self.is_on() and bool(self.snapshot) and d.get("state") == "clock"
                and isinstance(d.get("clock"), dict) and self.time_base is not None)

    def clock_ms(self, now):
        """The time now on the server's clock (ms; only the time of day counts)."""
        return self.time_base[0] + ((now if now is not None else self.time_base[1]) - self.time_base[1])

    def weather_shown(self):
        """The Weather state (it needs the server's time to pick the page)."""
        d = self.display
        return (d is not None and self.is_on() and bool(self.snapshot) and not self.pages and d.get("state") == "weather"
                and self.weather is not None and self.time_base is not None)

    def colortest_shown(self):
        """The phone's color test (server/src/palette.js): one color family's 4 shades."""
        return bool(self.is_on() and self.display and self.display.get("state") == "colortest" and self.display.get("colorTest"))

    def spotify_shown(self):
        return self.spotify is not None and self.is_on() and bool(self.snapshot) and not self.pages

    def transit_rows(self, now):
        if self.transit is None:
            return []
        return screens.transit_rows(self.transit[0], (now if now is not None else self.transit[1]) - self.transit[1])

    def transit_shown(self, now):
        """The Transit state with arrivals still to come (none left: the idle screen)."""
        return (self.transit is not None and self.is_on() and bool(self.snapshot) and not self.pages
                and not self.spotify_shown() and bool(self.transit_rows(now)))

    # ---------- the loop ----------

    def step(self, now, clock=None):
        """
        Call every FRAME_MS with the time in ms. Checks in when due, moves pages on and draws.
        Returns True when the framebuffer changed (the display needs refreshing).
        """
        if self.started_at is None:
            self.started_at = now
            self.page_started = now
        if self.intro is not None and now >= self.intro_end():
            self.intro = None  # the sunrise and its black are over: pages start fresh
            self.page_started = now
        if self.intro is None and (self.next_checkin_at is None or now >= self.next_checkin_at) and not self.wait_for_tick(now):
            self.do_checkin(now, clock)
            if clock:
                now = clock()  # the check-in took a while: draw what is true now
        if self.update is not None and now >= self.update_until:
            self.update = None
        self.step_intro(now)
        self.frame += 1
        self.step_life(now)
        self.step_anim(now)
        if len(self.pages) > 1 and now - self.page_started >= self.page_ms():
            self.page_index = (self.page_index + 1) % len(self.pages)
            # A fixed schedule: no drift, so the phone's mirror stays in step. After a long stall, start fresh.
            if now - self.page_started >= 2 * self.page_ms():
                self.page_started = now
            else:
                self.page_started += self.page_ms()
        return self.draw(clock, now)

    def intro_end(self):
        return self.intro_at + (sunrise.TICKS + 1) * sunrise.TICK_MS + sunrise.BLACK_MS

    def step_intro(self, now):
        """The boot animation: starts once a check-in brought something to show and no update screen
        is up (step() ends it, after its last step and the black that follows)."""
        if self.intro is not None:
            return
        if not self.intro_pending or not self.snapshot or self.update is not None:
            return
        self.intro_pending = False
        if not self.is_on():
            return  # a dark board stays dark
        base = self.time_base[0] + (now - self.time_base[1]) if self.time_base else 0
        self.intro = sunrise.Sunrise(sunrise.h32((base + now) & 0xFFFFFFFF))
        self.intro_at = now

    def idle_screen(self):
        asked = self.display.get("idle") if self.display else None
        return asked if asked == "life" or asked in idles.NAMES else "basket"

    def idle_shown(self, now):
        """The idle screen is on screen (no pages, nothing else showing)."""
        return (self.is_on() and self.snapshot and self.intro is None and not self.pages and not self.clock_shown()
                and not self.spotify_shown() and not self.transit_shown(now) and not self.weather_shown())

    def step_anim(self, now):
        """Another idle animation: one tick per idles.TICK_MS while it is on screen (a few at most per frame)."""
        name = self.idle_screen()
        if not (name in idles.NAMES and self.idle_shown(now)):
            self.anim = None
            return
        if self.anim is None or self.anim_name != name:
            self.anim = idles.make(name, now)
            self.anim_name = name
            self.anim_at = now
            return
        done = 0
        while now - self.anim_at >= idles.TICK_MS and done < 3:
            self.anim.step()
            self.anim_at += idles.TICK_MS
            done += 1
        if now - self.anim_at >= 2000:  # far behind (slow drawing): drop the backlog
            self.anim_at = now

    def step_life(self, now):
        """Game of Life: one tick per life.TICK_MS while it is on screen (a few at most per frame)."""
        if not (self.is_on() and self.snapshot and self.intro is None and not self.pages and not self.clock_shown()
                and not self.spotify_shown() and not self.transit_shown(now) and not self.weather_shown()
                and self.idle_screen() == "life"):
            self.life = None
            return
        if self.life is None:
            self.life = life.Life(life.seed_for(now))
            self.life_at = now
            return
        done = 0
        while now - self.life_at >= life.TICK_MS and done < 3:
            self.life.step()
            self.life_at += life.TICK_MS
            done += 1
        if now - self.life_at >= 2000:  # far behind (slow drawing): drop the backlog
            self.life_at = now

    def clock_text(self, now):
        if self.time_base is None or now is None:
            return ""
        offset = self.display.get("utcOffset") if self.display else 0
        return life.clock_text(self.time_base[0] + (now - self.time_base[1]), offset or 0)

    def screen(self, now=None):
        """What should be on screen, as a comparable tuple."""
        if not self.is_on():
            return ("off",)
        if self.update is not None:
            left = self.update_until - (now if now is not None else self.update_until)
            return ("update", self.update_seq, screens.update_countdown_width(self.fb, left), self.fb.brightness)
        if not self.snapshot:
            return ("loading",)
        if self.intro is not None:
            t = (now if now is not None else self.intro_at) - self.intro_at
            if t >= (sunrise.TICKS + 1) * sunrise.TICK_MS:
                return ("intro_black",)
            return ("intro", self.intro.seed, t // sunrise.TICK_MS, self.fb.brightness)
        if self.colortest_shown():
            ct = self.display["colorTest"]
            return ("colortest", ct.get("id"), ct.get("picked"), ct.get("n"), ct.get("count"),
                    tuple(tuple(c) for c in ct.get("shades") or []), self.fb.brightness)
        if self.clock_shown():
            # Changes each second for the styles that show seconds, else each minute.
            ms = self.clock_ms(now)
            self._clock_ms = ms
            return ("clock", screens.clock_state(self.display["clock"], ms, self.display.get("utcOffset") or 0), self.fb.brightness)
        if self.weather_shown():
            # The page comes from the server's time of day (the mirror does the same); the scene moves every 100 ms.
            ms = self.clock_ms(now) % 86400000
            lay = screens.weather_page(self.weather, ms, self.page_ms()) or "now"
            text = self.clock_text(now) if lay in screens.WEATHER_CLOCK else ""
            frame = ms // 100 if lay == "scene" else 0
            self._weather = (lay, text, frame)
            return ("weather", self.data_version, lay, text, frame, self.fb.brightness)
        if self.spotify_shown():
            # Changes when the song, the second or a scrolling line changes (draw() redraws only those parts).
            sp = self.spotify[0]
            t = now if now is not None else self.spotify[1]
            pos = screens.spotify_position(sp, self.spotify[1], t)
            key, lay = self.spotify_layout(sp, self.shown_art())
            self._spotify_pos = pos
            return ("spotify", key, pos // 1000, screens.spotify_scrolls(self.fb, lay, pos), self.fb.brightness)
        if self.transit_shown(now):
            # Changes when a row's time or a train comes or goes, or the clock's minute (draw() redraws only those).
            t = now if now is not None else self.transit[1]
            rows = self.transit_rows(t)
            self._transit = (rows, t - self.transit[1])
            if self.transit[0].get("one"):
                # One train: the whole screen again whenever a time, a train's place, the platform or the minute changes.
                el = t - self.transit[1]
                if (self.transit[0]["one"] or {}).get("view") == "platform":
                    if now is not None:  # one step per frame, on the board's clock
                        self.one_mem = screens.transit_one_step(self.one_mem, self.transit[0], el, t)
                else:
                    self.one_mem = None
                return ("transit1", screens.transit_one_state(self.transit[0], el, self.one_mem), self.clock_text(t), self.fb.brightness)
            # Layout F (owner, 2026-12-17): the clock only with 4 rows or fewer, in the 5th row's place.
            return ("transit", tuple((r["badge"], r["color"], r["textColor"], r["headsign"], r["label"], r["live"], r["icon"], r["label2"], r["live2"], r["soon2"], r["bus"]) for r in rows),
                    self.clock_text(t) if len(rows) < screens.TRANSIT_ROWS else "", self.fb.brightness)
        self.one_mem = None
        if not self.pages and self.anim is not None:
            return ("anim", self.anim_name, self.anim.seed, self.anim.tick, self.clock_text(now if now is not None else self.anim_at), self.fb.brightness)
        if not self.pages and self.life is not None:
            return ("life", self.life.seed, self.life.tick, self.clock_text(now if now is not None else self.life_at), self.fb.brightness,
                    life.clean_color(self.display.get("lifeColor") if self.display else None))
        if not self.pages:
            return ("idle", self.data_version, self.frame % 80, self.fb.brightness)
        return ("page", self.data_version, self.page_index, len(self.pages), self.fb.brightness)

    def draw(self, clock=None, now=None):
        want = self.screen(now)
        if want == self._drawn:
            return False
        started = clock() if clock else None
        fb = self.fb
        kind = want[0]
        if kind == "anim":
            # Only the pixels that changed, unless something else was on screen or the brightness changed.
            before = self._drawn
            full = not (before and before[0] == "anim" and self._anim_drawn is self.anim and before[5] == want[5])
            self.anim.draw(fb, want[4], full)
            self._anim_drawn = self.anim
            self._drawn = want
            if clock:
                self.last_draw_ms = clock() - started
            return True
        if kind == "life":
            # Only the cells that changed, unless something else was on screen or the brightness changed.
            before = self._drawn
            full = not (before and before[0] == "life" and before[4] == want[4])
            self.life.draw(fb, want[3], want[5], full)
            self._drawn = want
            if clock:
                self.last_draw_ms = clock() - started
            return True
        if kind == "intro":
            fb.clear()
            self.intro.draw(fb, want[2])
            self._drawn = want
            if clock:
                self.last_draw_ms = clock() - started
            return True
        if kind == "colortest":
            fb.clear()
            screens.draw_color_test(fb, self.display["colorTest"])
            self._drawn = want
            if clock:
                self.last_draw_ms = clock() - started
            return True
        if kind == "update":
            # A new update screen in full; then only the countdown line as it shrinks.
            before = self._drawn
            left = self.update_until - (now if now is not None else self.update_until)
            if before and before[0] == "update" and before[1] == want[1] and before[3] == want[3]:
                screens.draw_update_countdown(fb, left)
            else:
                fb.clear()
                screens.draw_update(fb, self.update, left)
            self._drawn = want
            if clock:
                self.last_draw_ms = clock() - started
            return True
        if kind == "weather":
            fb.clear()
            screens.draw_weather(fb, self.weather, self._weather[0], self._weather[1], self._weather[2])
            self._drawn = want
            if clock:
                self.last_draw_ms = clock() - started
            return True
        if kind == "clock":
            fb.clear()
            screens.draw_clock(fb, self.display["clock"], self._clock_ms, self.display.get("utcOffset") or 0)
            self._drawn = want
            if clock:
                self.last_draw_ms = clock() - started
            return True
        if kind == "transit1":
            fb.clear()
            screens.draw_transit(fb, self.transit[0], self._transit[1], want[2], self.one_mem)
            self._drawn = want
            if clock:
                self.last_draw_ms = clock() - started
            return True
        if kind == "transit":
            before = self._drawn
            rows = self._transit[0]
            if before and before[0] == "transit" and before[3] == want[3]:
                # Same brightness: only the rows that changed; the last row's place also when the clock
                # there changes (its minute, or rows coming and going past 4).
                last = screens.TRANSIT_ROWS - 1
                for i in range(screens.TRANSIT_ROWS):
                    old = before[1][i] if i < len(before[1]) else None
                    new = want[1][i] if i < len(want[1]) else None
                    if old != new or (i == last and before[2] != want[2]):
                        screens.draw_transit_row(fb, i, rows[i] if i < len(rows) else None)
                        if i == last and len(rows) < screens.TRANSIT_ROWS:
                            screens.draw_transit_clock(fb, want[2])
            else:
                fb.clear()
                screens.draw_transit(fb, self.transit[0], self._transit[1], want[2])
            self._drawn = want
            if clock:
                self.last_draw_ms = clock() - started
            return True
        if kind == "spotify":
            before = self._drawn
            sp, pos = self.spotify[0], self._spotify_pos
            lay = self._spotify_lay[1]
            if before and before[0] == "spotify" and before[1] == want[1] and before[4] == want[4]:
                # Same song, cover and brightness: only the lines that scrolled, and the bar and times once a second.
                for i, line in enumerate(lay["lines"]):
                    if before[3][i] != want[3][i]:
                        screens.draw_spotify_line(fb, line, pos)
                if before[2] != want[2]:
                    screens.draw_spotify_progress(fb, sp, pos, lay)
            else:
                fb.clear()
                screens.draw_spotify(fb, sp, pos, self.shown_art())
            self._drawn = want
            if clock:
                self.last_draw_ms = clock() - started
            return True
        fb.clear()
        if kind == "loading":
            screens.draw_loading(fb)
        elif kind == "idle":
            screens.draw_idle(fb, self.snapshot, self.frame)
        elif kind == "page":
            screens.draw_page(fb, self.pages[self.page_index], self.page_index, len(self.pages))
        self._drawn = want
        if clock:
            self.last_draw_ms = clock() - started
        return True

    # ---------- for the debug panel and the serial console ----------

    def status(self, now):
        page = self.pages[self.page_index] if self.pages else None
        kind = self.screen()[0]
        kind = "transit" if kind == "transit1" else kind
        return {
            "firmware": FIRMWARE,
            "uptimeMs": now - self.started_at if self.started_at is not None else 0,
            "checkIns": self.check_ins,
            "failures": self.failures,
            "failuresInRow": self.failures_in_row,
            "restarts": self.restarts,
            "restartAfter": RESTART_AFTER_FAILURES,
            "lastError": self.last_error,
            "lastOkAgoMs": None if self.last_ok_at is None else now - self.last_ok_at,
            "lastCheckinMs": self.last_checkin_ms,
            "nextCheckinInMs": None if self.next_checkin_at is None else max(0, self.next_checkin_at - now),
            "checkinEveryMs": self.checkin_every,
            "cover": self.art["id"] if self.art else None,
            "coverProblem": self.art_failed[2] if self.art_failed else None,
            "lastDrawMs": self.last_draw_ms,
            "askedLayout": self.asked_layout,
            "layout": self.layout(),
            "screen": kind,
            "frame": self.frame,
            "life": [self.life.seed, self.life.tick, self.life.gen] if self.life is not None else None,
            "anim": [self.anim_name, self.anim.seed, self.anim.tick] if self.anim is not None else None,
            "intro": [self.intro.seed, self._drawn[2]] if self.intro is not None and self._drawn and self._drawn[0] == "intro" else None,
            "weather": self._weather[0] if self.weather_shown() and self._weather else None,
            "pageIndex": self.page_index if page else None,
            "pageCount": len(self.pages),
            "pageKey": page["key"] if page else None,
            "pageMs": self.page_ms(),
            "nextPageInMs": max(0, self.page_ms() - (now - self.page_started)) if len(self.pages) > 1 else None,
            "brightness": self.fb.brightness,
        }
