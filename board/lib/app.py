"""
Disc golf scoreboard: the board's program (CircuitPython), run by the starter (code.py) from
versions/<n>/app.py. Everything in lib/ except updater.py is one release: it can be replaced
over the cloud (board/tools/publish.py, BOARD-UPDATES.md).

Hardware setup only; the rules live in board_app.py, which is the same code the laptop runner
and the tests use. Settings come from settings.toml on the board (see settings.toml.example):
Wi-Fi, server address, board token, color depth.

With TEST_PATTERN = 1 in settings.toml it runs the hardware-day test pattern instead
(test_pattern.py; preview on hardware-day.html).

NOT YET TESTED ON HARDWARE (written before the panels arrived). Things to check on hardware
day are listed in board/README.md.
"""

import gc
import os
import time

import board
import displayio
import framebufferio
import microcontroller
import rgbmatrix
import socketpool
import ssl
import supervisor
import wifi
from watchdog import WatchDogMode

import pixels
import screens
import test_pattern
from board_app import FIRMWARE, FRAME_MS, Board
from checkin import Checkin

WIDTH = 128
HEIGHT = 64
WATCHDOG_S = 120  # resets the board if the loop hangs (for example a stuck network call)


def reset_reason():
    """Why the program last started: RELOAD (the program restarted itself, see switch_version) or the
    chip's reset reason (POWER_ON, SOFTWARE, BROWNOUT, WATCHDOG, RESET_PIN or UNKNOWN). Sent with every
    check-in (rr), with the seconds since then (upt), so the server can list the board's restarts
    (added 2026-12-16 after an update loop on the real board)."""
    try:
        if supervisor.runtime.run_reason == supervisor.RunReason.SUPERVISOR_RELOAD:
            return "RELOAD"
    except Exception:  # noqa: BLE001 - not on every build
        pass
    try:
        return str(microcontroller.cpu.reset_reason).split(".")[-1]
    except Exception:  # noqa: BLE001 - not on every build
        return "?"




def live_round(reply):
    """True when a live round is on the board (updates marked "when idle" wait for it to end)."""
    display = reply.get("display") or {}
    if display.get("on") is False:
        return False
    snapshot = reply.get("snapshot") or {}
    live = [e.get("id") for e in snapshot.get("events") or [] if e.get("status") == "live"]
    # "live" stays on between rounds of an event, so look for players actually on the course
    return any(p.get("eventId") in live and p.get("status") == "playing" for p in snapshot.get("players") or [])


def main(up):
    """up: the starter's updater (lib/updater.py)."""
    def setting(name, default=None):
        value = os.getenv(name)
        return default if value is None or value == "" else value


    # ---------- panels: two 64x64 panels side by side, 128 x 64 ----------

    displayio.release_displays()
    matrix = rgbmatrix.RGBMatrix(
        width=WIDTH,
        height=HEIGHT,
        bit_depth=int(setting("BIT_DEPTH", 5)),
        rgb_pins=[board.MTX_R1, board.MTX_G1, board.MTX_B1, board.MTX_R2, board.MTX_G2, board.MTX_B2],
        addr_pins=[board.MTX_ADDRA, board.MTX_ADDRB, board.MTX_ADDRC, board.MTX_ADDRD, board.MTX_ADDRE],
        clock_pin=board.MTX_CLK,
        latch_pin=board.MTX_LAT,
        output_enable_pin=board.MTX_OE,
        doublebuffer=True,
    )
    display = framebufferio.FramebufferDisplay(matrix, auto_refresh=False)
    bitmap = displayio.Bitmap(WIDTH, HEIGHT, 256)
    palette = displayio.Palette(256)
    group = displayio.Group()
    group.append(displayio.TileGrid(bitmap, pixel_shader=palette))
    display.root_group = group
    fb = pixels.Framebuffer(WIDTH, HEIGHT, canvas=pixels.BitmapCanvas(bitmap, palette))

    screens.draw_loading(fb)
    display.refresh(minimum_frames_per_second=0)
    print("Scoreboard", FIRMWARE)

    # ---------- Wi-Fi and the server ----------

    # Known networks (owner, 2026-12-17: the board moves between places): settings.toml has no lists,
    # so network 1 is CIRCUITPY_WIFI_SSID / CIRCUITPY_WIFI_PASSWORD (CircuitPython also joins it by
    # itself at start-up) and networks 2 to 9 are WIFI_SSID_<n> / WIFI_PASSWORD_<n>.
    def known_networks():
        out = []
        for n in range(1, 10):
            ssid = setting("CIRCUITPY_WIFI_SSID") if n == 1 else setting("WIFI_SSID_%d" % n)
            if ssid and ssid not in [k[1] for k in out]:
                out.append((n, ssid, setting("CIRCUITPY_WIFI_PASSWORD" if n == 1 else "WIFI_PASSWORD_%d" % n, "") or ""))
        return out

    NETWORKS = known_networks()


    def network_number():
        """Which known network the board is on (its number in settings.toml), or None."""
        try:
            name = wifi.radio.ap_info.ssid
        except Exception:  # noqa: BLE001 - not connected
            return None
        for n, ssid, _ in NETWORKS:
            if ssid == name:
                return n
        return None


    def connect_wifi():
        """Joins the strongest known network in range; if the scan fails, tries them in order."""
        if wifi.radio.connected:
            return
        if not NETWORKS:
            raise Exception("no Wi-Fi network in settings.toml")
        heard = {}
        scanned = False
        try:
            for found in wifi.radio.start_scanning_networks():
                if found.ssid not in heard or found.rssi > heard[found.ssid]:
                    heard[found.ssid] = found.rssi
            scanned = True
        except Exception as err:  # noqa: BLE001 - try them all instead
            print("Wi-Fi scan failed:", err)
        finally:
            try:
                wifi.radio.stop_scanning_networks()
            except Exception:  # noqa: BLE001
                pass
        if scanned:
            order = sorted([k for k in NETWORKS if k[1] in heard], key=lambda k: -heard[k[1]])
            if not order:
                raise Exception("none of the %d known Wi-Fi networks is in range" % len(NETWORKS))
        else:
            order = NETWORKS
        problem = None
        for n, ssid, password in order:
            print("Connecting to Wi-Fi network", n)
            try:
                wifi.radio.connect(ssid, password)
                return
            except Exception as err:  # noqa: BLE001 - try the next one
                problem = err
        raise Exception("network %d: %s" % (order[-1][0], problem))


    def rssi():
        try:
            return wifi.radio.ap_info.rssi
        except Exception:  # noqa: BLE001 - not connected
            return None


    def now_ms():
        return time.monotonic_ns() // 1000000

    started_ms = now_ms()
    board_app_ref = []  # the Board, once made (for the health report)
    frames = [0, 0]  # longest loop (ms) and loops over 150 ms since the last check-in
    why = reset_reason()
    print("Started after", why)

    def checkin_extra():
        q = dict(up.query())
        q["rr"] = why
        q["upt"] = (now_ms() - started_ms) // 1000
        net = network_number()
        if net is not None:
            q["net"] = net  # which known network (its number only, never its name)
        # Health for the server's log (overnight soak test, 2026-12-17): free memory (KB), chip
        # temperature (C), the last check-in and drawing times (ms), the longest loop and the loops
        # over 150 ms since the last check-in (late frames), and failed check-ins so far.
        try:
            q["mem"] = gc.mem_free() // 1024
        except Exception:  # noqa: BLE001
            pass
        try:
            t = microcontroller.cpu.temperature
            if t is not None:
                q["tmp"] = int(t)
        except Exception:  # noqa: BLE001
            pass
        if board_app_ref:
            s = board_app_ref[0]
            if s.last_checkin_ms is not None:
                q["ck"] = s.last_checkin_ms
            if s.last_draw_ms is not None:
                q["dr"] = s.last_draw_ms
            q["fl"] = s.failures
        q["fmax"] = frames[0]
        q["slow"] = frames[1]
        frames[0] = frames[1] = 0
        return q


    def show():
        display.refresh(minimum_frames_per_second=0)


    def show_message(*lines):
        fb.clear()
        y = (HEIGHT - len(lines) * 8) // 2
        for line in lines:
            fb.draw_text_center(line, y, (235, 235, 235))
            y += 8
        show()
        print(" ".join(lines))


    try:
        import adafruit_requests
    except ImportError:
        adafruit_requests = None

    if adafruit_requests:
        pool = socketpool.SocketPool(wifi.radio)
        session = adafruit_requests.Session(pool, ssl.create_default_context())
        ask_server = Checkin(session, setting("SCOREBOARD_URL", ""), setting("BOARD_TOKEN", ""), FIRMWARE, extra=checkin_extra)
    else:
        ask_server = None


    def network_report():
        """Rows for the test pattern's network screen."""
        rows = []
        try:
            connect_wifi()
            rows.append(("WI-FI", "CONNECTED", True))
        except Exception as err:  # noqa: BLE001
            rows.append(("WI-FI", "FAILED", False))
            rows.append(("PROBLEM", str(err), False))
            return rows
        signal = rssi()
        rows.append(("SIGNAL", "-" if signal is None else str(signal) + " DBM", None if signal is None else signal > -75))
        if not ask_server:
            rows.append(("SERVER", "NO LIBRARY", False))
            rows.append(("NEEDS", "ADAFRUIT REQUESTS", False))
            return rows
        started = now_ms()
        try:
            reply = ask_server(signal)
            rows.append(("SERVER", "OK " + str(now_ms() - started) + " MS", True))
            live = [e for e in reply["snapshot"].get("events", []) if e.get("status") == "live"]
            rows.append(("EVENTS", str(len(live)) + " LIVE", None))
        except Exception as err:  # noqa: BLE001
            rows.append(("SERVER", "FAILED", False))
            rows.append(("PROBLEM", str(err), False))
        rows.append(("SOFTWARE", FIRMWARE + " R" + str(up.version()), None))
        return rows


    # ---------- test pattern (TEST_PATTERN = 1 in settings.toml) ----------

    if setting("TEST_PATTERN", 0) in (1, "1", True):
        test_pattern.run(fb, show, now_ms, network_report)

    if not ask_server:
        show_message("MISSING LIBRARY", "ADAFRUIT REQUESTS", "SEE BOARD/README")
        while True:
            time.sleep(60)

    # ---------- watchdog: resets the board if the loop hangs ----------

    watchdog = microcontroller.watchdog
    watchdog.timeout = WATCHDOG_S
    watchdog.mode = WatchDogMode.RESET


    switch = []  # set by a check-in that installed a new version; the main loop then switches to it

    def checkin(signal, report=None):
        try:
            connect_wifi()
        except Exception as err:  # noqa: BLE001
            raise Exception("Wi-Fi: " + str(err))
        reply = ask_server(signal, report)
        up.checked_in()  # a new version passes its trial here
        # Cloud update: download now (the screen keeps its last picture), then switch to it.
        if up.offer(reply.get("update"), not live_round(reply), ask_server.fetch_file, now_ms(), feed=watchdog.feed):
            switch.append("New version downloaded: starting it")
        return reply


    def switch_version(why):
        """Start the program again on the version the updater chose (a new one, or back to the last
        working one) WITHOUT resetting the chip. On the real board (2026-12-17) the start right after
        microcontroller.reset() died to a watchdog reset in 2 of 3 installs, one second into the program,
        while starts after power-on or a watchdog reset were fine. supervisor.reload() restarts only the
        program (like Control-D): code.py runs again and the updater picks the version; the chip, Wi-Fi
        and the drive's writable mode from boot.py stay as they are."""
        print(why)
        try:
            watchdog.deinit()
        except Exception:  # noqa: BLE001 - the reload stops it anyway
            pass
        supervisor.reload()
        time.sleep(5)  # the reload stops the program during this wait
        microcontroller.reset()  # only if it did not


    def restart():
        print("Too many failed check-ins: restarting")
        time.sleep(1)
        microcontroller.reset()


    app = Board(fb, checkin, restart=restart, rssi=rssi, fetch_art=ask_server.fetch_art)
    board_app_ref.append(app)

    # ---------- main loop: 10 frames a second ----------

    last_report = 0
    while True:
        started = now_ms()
        if app.step(started, now_ms):
            show()
        watchdog.feed()
        if switch:
            switch_version(switch[0])
        if up.tick(now_ms(), wifi.radio.connected):  # a new version that cannot check in goes back
            switch_version("The new version did not check in: back to the last working one")
        if started - last_report >= 60000:
            last_report = started
            s = app.status(started)
            print("check-ins", s["checkIns"], "failed", s["failures"], "screen", s["screen"],
                  "page", s["pageIndex"], "of", s["pageCount"], "draw ms", s["lastDrawMs"], "problem", s["lastError"])
        took = now_ms() - started
        if took > frames[0]:
            frames[0] = took
        if took > 150:
            frames[1] += 1
        spare = FRAME_MS - took
        if spare > 0:
            time.sleep(spare / 1000)
