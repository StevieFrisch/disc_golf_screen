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
    """up: the starter's updater (lib/updater.py).

    Order matters (found on the real board, 2026-12-17): reading or writing the flash (settings.toml,
    imports, files) just after the panels start restarted the chip (a watchdog reset) in about 3 of 4
    starts. So everything that comes from the drive is read first and the panels start last, and the
    updater turns them off before it touches the drive (panels_off, up.before_flash)."""
    def setting(name, default=None):
        value = os.getenv(name)
        return default if value is None or value == "" else value

    # ---------- everything from the drive, before the panels start ----------

    BIT_DEPTH = int(setting("BIT_DEPTH", 5))
    SERVER = setting("SCOREBOARD_URL", "")
    TOKEN = setting("BOARD_TOKEN", "")
    TEST_PATTERN = setting("TEST_PATTERN", 0) in (1, "1", True)
    FLASH_TEST = setting("FLASH_TEST", 0)
    FLASH_TEST_RELEASE = int(setting("FLASH_TEST_RELEASE", 7))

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

    try:
        import adafruit_requests
    except ImportError:
        adafruit_requests = None

    # Update screen (owner, 2026-12-17): what the drive says about the last update, read now.
    def report_parts(report):
        """"failed:12:why" -> ("failed", 12, "why")."""
        parts = str(report or "").split(":", 2)
        try:
            version = int(parts[1])
        except (IndexError, ValueError):
            version = None
        return parts[0], version, parts[2] if len(parts) > 2 else ""

    pending_update = None
    kind, version, detail = report_parts(up.state.get("report"))
    if kind == "failed":  # the board went back from a release that failed
        pending_update = {"kind": "failed", "release": version, "now": up.version(), "why": detail}
    trial_files = None  # (files, KB) of a release on trial, for the screen when it passes
    if up.in_trial():
        try:
            folder = up.folder(up.version())
            names = [n for n in os.listdir(folder) if n.endswith(".py")]
            trial_files = (len(names), sum(os.stat(folder + "/" + n)[6] for n in names) // 1024)
        except OSError:
            pass

    flash_test = None
    flash_run = 0
    if str(FLASH_TEST).strip() not in ("", "0"):  # loaded only when on (saves memory)
        try:
            import flash_test
            flash_run = flash_test.run_id_of(FLASH_TEST)
        except ImportError:
            print("FLASH_TEST is on but lib/flash_test.py is missing")

    # ---------- panels: two 64x64 panels side by side, 128 x 64 ----------

    # The picture lives in one bitmap for the whole run; the panels can be stopped and started
    # again around flash access and keep showing it.
    # Colors straight in the bitmap as RGB565 (no palette, so no limit on colors: the warp animation
    # needs up to 435; owner, 2026-12-17). The panels show exactly what the palette gave them.
    bitmap = displayio.Bitmap(WIDTH, HEIGHT, 65536)
    shader = displayio.ColorConverter(input_colorspace=displayio.Colorspace.RGB565)
    group = displayio.Group()
    group.append(displayio.TileGrid(bitmap, pixel_shader=shader))
    fb = pixels.Framebuffer(WIDTH, HEIGHT, canvas=pixels.Rgb565Canvas(bitmap))
    panels = [None, None]  # the running display and its RGBMatrix, or None while the panels are off
    # Panel test (owner, 2026-12-18: the album cover shimmers several times a second): the phone picks the
    # shades per color (the RGBMatrix bit depth: fewer shades, a faster panel refresh) and whether Wi-Fi
    # saves power (the radio then sleeps and wakes several times a second). Applied after each reply
    # (apply_panel); the start uses BIT_DEPTH from settings.toml and CircuitPython's own power saving.
    panel_now = {"depth": BIT_DEPTH, "save": True}

    def panels_on():
        """Starts the panels (they refresh by themselves from now on) with the current picture."""
        if panels[0] is not None:
            return
        displayio.release_displays()
        matrix = rgbmatrix.RGBMatrix(
            width=WIDTH,
            height=HEIGHT,
            bit_depth=panel_now["depth"],
            rgb_pins=[board.MTX_R1, board.MTX_G1, board.MTX_B1, board.MTX_R2, board.MTX_G2, board.MTX_B2],
            addr_pins=[board.MTX_ADDRA, board.MTX_ADDRB, board.MTX_ADDRC, board.MTX_ADDRD, board.MTX_ADDRE],
            clock_pin=board.MTX_CLK,
            latch_pin=board.MTX_LAT,
            output_enable_pin=board.MTX_OE,
            doublebuffer=True,
        )
        shown = framebufferio.FramebufferDisplay(matrix, auto_refresh=False)
        shown.root_group = group
        panels[0], panels[1] = shown, matrix
        shown.refresh(minimum_frames_per_second=0)

    def panels_off():
        """Stops the panels (dark) so the flash can be read or written safely. On the board
        (CircuitPython 11, 2026-12-17) release_displays() alone leaves the RGBMatrix holding its
        pins (a new one then fails with "MTX_CLK in use"), so the matrix is shut down too."""
        displayio.release_displays()
        if panels[1] is not None:
            try:
                panels[1].deinit()
            except Exception as err:  # noqa: BLE001
                print("Panels did not stop:", err)
        panels[0] = panels[1] = None

    def show():
        if panels[0] is not None:
            panels[0].refresh(minimum_frames_per_second=0)

    def power_saving():
        """Wi-Fi power saving as the radio has it: 1 on, 0 off, -1 when this CircuitPython cannot tell."""
        try:
            return 0 if wifi.radio.power_management == wifi.PowerManagement.NONE else 1
        except Exception:  # noqa: BLE001
            return -1

    def apply_panel(want):
        """The phone's panel test choice from a reply (display.panel {depth, save}); changes only what differs."""
        if not isinstance(want, dict):
            return
        depth = want.get("depth")
        if depth in (4, 5, 6) and depth != panel_now["depth"]:
            panel_now["depth"] = depth
            print("Panels now", depth, "bits a color")
            if panels[0] is not None:
                panels_off()  # a new RGBMatrix with the other bit depth, the same picture
                panels_on()
        save = want.get("save")
        if save in (True, False) and save != panel_now["save"]:
            panel_now["save"] = save  # tried once per change, even if this CircuitPython cannot do it
            try:
                wifi.radio.power_management = wifi.PowerManagement.MIN if save else wifi.PowerManagement.NONE
                print("Wi-Fi power saving", "on" if save else "off")
            except Exception as err:  # noqa: BLE001
                print("Wi-Fi power saving cannot be changed:", err)

    up.before_flash = panels_off  # the updater calls it before it touches the drive


    # ---------- Wi-Fi and the server ----------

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
            # Where it went (2026-12-17): ms until the server's answer, ms reading it, 1 for a new connection.
            tm = getattr(ask_server, "timing", None) if ask_server else None
            if tm:
                q["ckw"] = tm["wait"]
                q["ckr"] = tm["read"]
                if tm["new"] is not None:
                    q["ckn"] = tm["new"]
            if s.last_draw_ms is not None:
                q["dr"] = s.last_draw_ms
            q["fl"] = s.failures
        q["pd"] = panel_now["depth"]  # panel test: the bit depth running, and Wi-Fi power saving (1, 0, -1 unknown)
        q["ps"] = power_saving()
        q["fmax"] = frames[0]
        q["slow"] = frames[1]
        frames[0] = frames[1] = 0
        return q


    def show_message(*lines):
        fb.clear()
        y = (HEIGHT - len(lines) * 8) // 2
        for line in lines:
            fb.draw_text_center(line, y, (235, 235, 235))
            y += 8
        show()
        print(" ".join(lines))


    if adafruit_requests:
        pool = socketpool.SocketPool(wifi.radio)
        session = adafruit_requests.Session(pool, ssl.create_default_context())
        ask_server = Checkin(session, SERVER, TOKEN, FIRMWARE, extra=checkin_extra)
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


    # ---------- flash write test (FLASH_TEST = "<run id>" in settings.toml, lib/flash_test.py) ----------

    if flash_run and ask_server:
        def radio(on):
            if on:
                wifi.radio.enabled = True
                connect_wifi()
            else:
                wifi.radio.enabled = False

        def new_fetch():
            fresh = adafruit_requests.Session(socketpool.SocketPool(wifi.radio), ssl.create_default_context())
            return Checkin(fresh, SERVER, TOKEN, FIRMWARE).fetch_file

        def arm():
            microcontroller.watchdog.timeout = WATCHDOG_S
            microcontroller.watchdog.mode = WatchDogMode.RESET

        def make_panels():
            panels_on()
            return panels[0], fb

        flash_test.run(flash_run, microcontroller.nvm, why, make_panels, panels_off, radio, new_fetch,
                       (arm, microcontroller.watchdog.feed), release=FLASH_TEST_RELEASE)

    # ---------- the panels start: nothing reads the drive from here on ----------

    screens.draw_loading(fb)
    panels_on()
    print("Scoreboard", FIRMWARE)

    # ---------- test pattern (TEST_PATTERN = 1 in settings.toml) ----------

    if TEST_PATTERN:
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

    def show_update(info):
        if board_app_ref:
            board_app_ref[0].show_update(info, now_ms())

    def mem_kb():
        try:
            gc.collect()
            return gc.mem_free() // 1024
        except Exception:  # noqa: BLE001
            return None

    def checkin(signal, report=None):
        try:
            connect_wifi()
        except Exception as err:  # noqa: BLE001
            raise Exception("Wi-Fi: " + str(err))
        reply = ask_server(signal, report)
        try:
            apply_panel((reply.get("display") or {}).get("panel"))
        except Exception as err:  # noqa: BLE001 - the panels stay as they are
            print("Panel test:", err)
        try:
            was_trial = up.in_trial()
            up.checked_in()  # a new version passes its trial here (the updater may turn the panels off)
            if was_trial and not up.in_trial():
                show_update({"kind": "installed", "release": up.version(), "was": up.state.get("previous"),
                             "files": trial_files[0] if trial_files else None, "kb": trial_files[1] if trial_files else None,
                             "start": why, "startS": (now_ms() - started_ms) // 1000, "rssi": signal, "memKb": mem_kb()})
            before = up.state.get("report")
            # Cloud update: download into memory (the screen keeps its last picture), write it with the
            # panels off, then switch to it.
            if up.offer(reply.get("update"), not live_round(reply), ask_server.fetch_file, now_ms(), feed=watchdog.feed):
                switch.append("New version downloaded: starting it")
            else:
                after = up.state.get("report")
                kind, version, detail = report_parts(after)
                if after != before and kind == "error":  # this download failed; it is tried again later
                    show_update({"kind": "error", "release": version, "now": up.version(), "why": detail})
        finally:
            if not switch:
                panels_on()  # back on with the same picture, if the updater turned them off
        return reply


    def switch_version(why):
        """Start the program again on the version the updater chose (a new one, or back to the last
        working one) WITHOUT resetting the chip. On the real board (2026-12-17) the start right after
        microcontroller.reset() died to a watchdog reset in 2 of 3 installs, one second into the program,
        while starts after power-on or a watchdog reset were fine. supervisor.reload() restarts only the
        program (like Control-D): code.py runs again and the updater picks the version; the chip, Wi-Fi
        and the drive's writable mode from boot.py stay as they are. The panels go off first: the new
        program reads its code from the drive, and flash access with the panels running restarted
        the chip (2026-12-17)."""
        print(why)
        panels_off()  # the next program reads its code from the drive: the panels must be off
        try:
            watchdog.deinit()
        except Exception:  # noqa: BLE001 - it raises on the board (2026-12-17); the reload stops it anyway
            pass
        supervisor.reload()
        time.sleep(5)  # the reload stops the program during this wait
        microcontroller.reset()  # only if it did not


    def restart():
        print("Too many failed check-ins: restarting")
        panels_off()
        time.sleep(1)
        microcontroller.reset()


    app = Board(fb, checkin, restart=restart, rssi=rssi, fetch_art=ask_server.fetch_art)
    board_app_ref.append(app)
    if pending_update:  # went back from a failed release: say so from the start
        app.show_update(pending_update, now_ms())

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
