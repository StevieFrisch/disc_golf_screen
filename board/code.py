"""
Disc golf scoreboard: the program the Matrix Portal S3 runs when it powers on (CircuitPython).

Hardware setup only; the rules live in lib/board_app.py, which is the same code the laptop
runner and the tests use. Settings come from settings.toml on the board (see
settings.toml.example): Wi-Fi, server address, board token, color depth.

NOT YET TESTED ON HARDWARE (written before the panels arrived). Things to check on hardware
day are listed in board/README.md.
"""

import os
import time

import board
import displayio
import framebufferio
import microcontroller
import rgbmatrix
import socketpool
import ssl
import wifi
from watchdog import WatchDogMode

import adafruit_requests
import pixels
import screens
from board_app import FIRMWARE, FRAME_MS, Board
from checkin import Checkin

WIDTH = 128
HEIGHT = 64
WATCHDOG_S = 120  # resets the board if the loop hangs (for example a stuck network call)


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

# ---------- watchdog ----------

watchdog = microcontroller.watchdog
watchdog.timeout = WATCHDOG_S
watchdog.mode = WatchDogMode.RESET

# ---------- Wi-Fi and the server ----------

SSID = setting("CIRCUITPY_WIFI_SSID")
PASSWORD = setting("CIRCUITPY_WIFI_PASSWORD", "")


def connect_wifi():
    if wifi.radio.connected:
        return
    print("Connecting to Wi-Fi", SSID)
    wifi.radio.connect(SSID, PASSWORD)


def rssi():
    try:
        return wifi.radio.ap_info.rssi
    except Exception:  # noqa: BLE001 - not connected
        return None


pool = socketpool.SocketPool(wifi.radio)
session = adafruit_requests.Session(pool, ssl.create_default_context())
ask_server = Checkin(session, setting("SCOREBOARD_URL", ""), setting("BOARD_TOKEN", ""), FIRMWARE)


def checkin(signal):
    try:
        connect_wifi()
    except Exception as err:  # noqa: BLE001
        raise Exception("Wi-Fi: " + str(err))
    return ask_server(signal)


def restart():
    print("Too many failed check-ins: restarting")
    time.sleep(1)
    microcontroller.reset()


def now_ms():
    return time.monotonic_ns() // 1000000


app = Board(fb, checkin, restart=restart, rssi=rssi)

# ---------- main loop: 10 frames a second ----------

last_report = 0
while True:
    started = now_ms()
    if app.step(started, now_ms):
        display.refresh(minimum_frames_per_second=0)
    watchdog.feed()
    if started - last_report >= 60000:
        last_report = started
        s = app.status(started)
        print("check-ins", s["checkIns"], "failed", s["failures"], "screen", s["screen"],
              "page", s["pageIndex"], "of", s["pageCount"], "draw ms", s["lastDrawMs"], "problem", s["lastError"])
    spare = FRAME_MS - (now_ms() - started)
    if spare > 0:
        time.sleep(spare / 1000)
