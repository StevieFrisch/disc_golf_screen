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
  loading screen shows until a check-in works, like board-sim.html.
- Pages change every pageSeconds; after a check-in the page on screen stays if it still exists.
- Screens: event pages, idle (no live rounds, animated at 10 frames a second), loading, dark.

Unlike the browser, the board only redraws when what is on screen changes, because drawing
in Python on the S3 is slow: event pages are drawn once, the idle animation every frame.
"""

import life
import screens

FIRMWARE = "py-v5"
FASTEST_CHECKIN_MS = 5000  # never faster than this, whatever the server asks
SONG_END_GRACE_MS = 1500   # check in this long after a song should have ended, for the next one
LAYOUTS_SUPPORTED = ("events", "highlights", "list", "results")
CHECKIN_MS = 60000
DEFAULT_PAGE_MS = 8000
FRAME_MS = 100
RESTART_AFTER_FAILURES = 5


class Board:
    def __init__(self, fb, checkin, restart=None, checkin_ms=CHECKIN_MS, rssi=None):
        """
        fb: pixels.Framebuffer. checkin: callable(rssi, report) returning the server's reply or
        raising; report is {"page": key, "age": ms} for the page on screen, or None.
        restart: called after too many failed check-ins (code.py passes a full reset).
        rssi: optional callable returning the Wi-Fi signal, sent with each check-in.
        """
        self.fb = fb
        self.checkin = checkin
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
        self.boot()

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
        self.life = None        # Game of Life idle screen, while it is on screen
        self.life_at = None     # when its last tick was due
        self.time_base = None   # (ms of day UTC from the server, our ms then), for the clock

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
        if self.pages and self.page_started is not None:
            report = {"page": self.pages[self.page_index]["key"], "age": now - self.page_started}
        elif self.spotify_shown():
            report = {"page": "spotify", "age": now - self.spotify[1]}
        elif self.life is not None:
            report = {"page": "life:%d:%d" % (self.life.seed, self.life.tick), "age": now - self.life_at}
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
        self.last_checkin_ms = (clock() - now) if clock else None
        self.check_ins += 1
        self.failures_in_row = 0
        self.last_error = None
        self.last_ok_at = now
        self.apply(reply, now)
        return True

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
        self.spotify = None
        sp = reply.get("spotify")
        if sp and sp.get("item"):
            # How old Spotify's reading was when the server replied (times of day; across midnight too).
            read = life.ms_of_day(sp.get("readAt") or "")
            age = 0 if (t is None or read is None) else (t - read) % 86400000
            if age > 86400000 - 60000:  # read a moment after the reply's time (not a day ago)
                age = 0
            self.spotify = (sp["item"], now - age)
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

    def spotify_shown(self):
        return self.spotify is not None and self.is_on() and bool(self.snapshot) and not self.pages

    # ---------- the loop ----------

    def step(self, now, clock=None):
        """
        Call every FRAME_MS with the time in ms. Checks in when due, moves pages on and draws.
        Returns True when the framebuffer changed (the display needs refreshing).
        """
        if self.started_at is None:
            self.started_at = now
            self.page_started = now
        if self.next_checkin_at is None or now >= self.next_checkin_at:
            self.do_checkin(now, clock)
        self.frame += 1
        self.step_life(now)
        if len(self.pages) > 1 and now - self.page_started >= self.page_ms():
            self.page_index = (self.page_index + 1) % len(self.pages)
            # A fixed schedule: no drift, so the phone's mirror stays in step. After a long stall, start fresh.
            if now - self.page_started >= 2 * self.page_ms():
                self.page_started = now
            else:
                self.page_started += self.page_ms()
        return self.draw(clock, now)

    def idle_screen(self):
        return "life" if self.display and self.display.get("idle") == "life" else "basket"

    def step_life(self, now):
        """Game of Life: one tick per life.TICK_MS while it is on screen (a few at most per frame)."""
        if not (self.is_on() and self.snapshot and not self.pages and not self.spotify_shown() and self.idle_screen() == "life"):
            self.life = None
            return
        if self.life is None:
            self.life = life.Life(now)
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
        if not self.snapshot:
            return ("loading",)
        if self.spotify_shown():
            # Redrawn once a second: the time shows whole seconds and the bar moves at most a pixel or two.
            t = now if now is not None else self.spotify[1]
            pos = screens.spotify_position(self.spotify[0], self.spotify[1], t)
            return ("spotify", self.data_version, pos // 1000, self.fb.brightness)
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
        if kind == "life":
            # Only the cells that changed, unless something else was on screen or the brightness changed.
            before = self._drawn
            full = not (before and before[0] == "life" and before[4] == want[4])
            self.life.draw(fb, want[3], want[5], full)
            self._drawn = want
            if clock:
                self.last_draw_ms = clock() - started
            return True
        fb.clear()
        if kind == "loading":
            screens.draw_loading(fb)
        elif kind == "idle":
            screens.draw_idle(fb, self.snapshot, self.frame)
        elif kind == "spotify":
            screens.draw_spotify(fb, self.spotify[0], want[2] * 1000)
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
            "lastDrawMs": self.last_draw_ms,
            "askedLayout": self.asked_layout,
            "layout": self.layout(),
            "screen": kind,
            "frame": self.frame,
            "life": [self.life.seed, self.life.tick, self.life.gen] if self.life is not None else None,
            "pageIndex": self.page_index if page else None,
            "pageCount": len(self.pages),
            "pageKey": page["key"] if page else None,
            "pageMs": self.page_ms(),
            "nextPageInMs": max(0, self.page_ms() - (now - self.page_started)) if len(self.pages) > 1 else None,
            "brightness": self.fb.brightness,
        }
