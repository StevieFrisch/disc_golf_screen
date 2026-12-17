"""
Runs the board's Python code on the laptop, in real time, against a server: the same
lib/board_app.py, lib/checkin.py, lib/screens.py and lib/pixels.py the S3 runs, with only the
hardware swapped out (urllib instead of Wi-Fi, an RGB array instead of the LED panels).

Watch it on the board page:  http://127.0.0.1:8766/board-sim.html?source=python
The page shows the Python board's pixels, its debug information, and whether every frame
matches what the browser code draws for the same data.

Run from the repo root:
    python3 board/tools/run_on_laptop.py [--server URL] [--port 8770] [--checkin 60] [--no-tick]

The board token comes from BOARD_TOKEN in the environment, else server/.dev.vars for a local
server or board/settings.toml for the real one. It is never printed or served.

Laptop-only extras (never on the board):
- Against a local server it asks the server to move its sample rounds forward (POST /dev/tick)
  before each check-in, like the simulator; --no-tick turns that off.
- POST http://127.0.0.1:<port>/network?down=1 (or 0) cuts the board's "network", to watch
  failed check-ins and the restart after 5 in a row.
"""

import binascii
import argparse
import json
import os
import sys
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.join(ROOT, "board", "lib"))

import board_app  # noqa: E402
import checkin  # noqa: E402
import pixels  # noqa: E402


def read_token(local):
    """A local server uses the local token (.dev.vars); the real server the board's (settings.toml)."""
    if os.environ.get("BOARD_TOKEN"):
        return os.environ["BOARD_TOKEN"]
    files = [os.path.join(ROOT, "board", "settings.toml"), os.path.join(ROOT, "server", ".dev.vars")]
    for path in (files[::-1] if local else files):
        try:
            with open(path) as f:
                for line in f:
                    name, _, value = line.partition("=")
                    if name.strip() == "BOARD_TOKEN":
                        return value.strip().strip('"').strip("'")
        except OSError:
            pass
    return ""


class Response:
    def __init__(self, status, body, content=b""):
        self.status_code = status
        self.body = body
        self.content = content

    def json(self):
        return json.loads(self.body)

    def close(self):
        pass


class LaptopSession:
    """adafruit_requests.Session's get(), with urllib. `down` simulates a dead network."""

    def __init__(self):
        self.down = False

    def get(self, url, headers=None, timeout=None):
        if self.down:
            raise OSError("network down (simulated on the laptop)")
        req = urllib.request.Request(url, headers=headers or {})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as res:
                raw = res.read()
                return Response(res.status, raw.decode("utf-8", "replace"), raw)
        except urllib.error.HTTPError as err:
            return Response(err.code, err.read().decode("utf-8", "replace"))
        except urllib.error.URLError as err:
            raise OSError(str(err.reason))


def now_ms():
    return time.monotonic_ns() // 1000000


def main():
    ap = argparse.ArgumentParser(description="Run the board's Python code on the laptop.")
    ap.add_argument("--server", default="http://127.0.0.1:8787")
    ap.add_argument("--port", type=int, default=8770)
    ap.add_argument("--checkin", type=float, default=60, help="seconds between check-ins (board: 60)")
    ap.add_argument("--no-tick", action="store_true", help="do not move a local server's sample rounds")
    args = ap.parse_args()

    local = "127.0.0.1" in args.server or "localhost" in args.server
    tick = local and not args.no_tick
    session = LaptopSession()
    ask = checkin.Checkin(session, args.server, read_token(local), board_app.FIRMWARE)

    def do_checkin(rssi, report=None):
        if tick and not session.down:
            try:
                urllib.request.urlopen(urllib.request.Request(args.server.rstrip("/") + "/dev/tick", method="POST", data=b""), timeout=10).close()
            except Exception:  # noqa: BLE001 - the check-in itself will report problems
                pass
        return ask(rssi, report)

    fb = pixels.Framebuffer(128, 64)
    app = board_app.Board(fb, do_checkin, checkin_ms=int(args.checkin * 1000), fetch_art=ask.fetch_art)
    lock = threading.Lock()
    shown = {"pixels": bytes(len(fb.canvas.pixels)), "seq": 0}
    started_wall = time.time()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def send_json(self, data, status=200):
            body = json.dumps(data).encode("utf-8")
            self.send_response(status)
            self.send_header("content-type", "application/json")
            self.send_header("cache-control", "no-store")
            self.send_header("access-control-allow-origin", "*")
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            with lock:
                now = now_ms()
                if self.path.startswith("/frame"):
                    s = app.status(now)
                    self.send_json({"seq": shown["seq"], "pixels": shown["pixels"].hex(), "dataVersion": app.data_version,
                                    "screen": s["screen"], "frame": app.frame, "pageKey": s["pageKey"],
                                    "pageIndex": s["pageIndex"], "pageCount": s["pageCount"], "brightness": s["brightness"],
                                    "life": list(shown["life"]) if shown.get("life") else None,
                                    "anim": list(shown["anim"]) if shown.get("anim") else None,
                                    "intro": list(shown["intro"]) if shown.get("intro") else None,
                                    "spotify": shown.get("spotify"), "transit": shown.get("transit"), "clock": shown.get("clock"),
                                    "weather": shown.get("weather")})
                elif self.path.startswith("/art"):
                    art = app.art
                    self.send_json(None if not art else {"id": art["id"], "size": art["size"], "palette": art["palette"],
                                                         "pixels": binascii.b2a_base64(art["index"]).decode().strip()})
                elif self.path.startswith("/status"):
                    self.send_json({"status": app.status(now), "server": args.server, "tick": tick,
                                    "networkDown": session.down, "startedAt": started_wall,
                                    "dataVersion": app.data_version, "reply": app.reply})
                else:
                    self.send_json({"error": "not found"}, 404)

        def do_POST(self):
            if self.path.startswith("/network"):
                with lock:
                    session.down = "down=1" in self.path
                self.send_json({"networkDown": session.down})
            else:
                self.send_json({"error": "not found"}, 404)

        def do_OPTIONS(self):
            self.send_response(204)
            self.send_header("access-control-allow-origin", "*")
            self.send_header("access-control-allow-methods", "GET, POST")
            self.end_headers()

    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    print("Board %s running on the laptop. Server: %s (check-in every %g s%s)." % (
        board_app.FIRMWARE, args.server, args.checkin, ", moving sample rounds" if tick else ""))
    print("Watch it: http://127.0.0.1:8766/board-sim.html?source=python   (Ctrl+C to stop)")

    last_report = 0
    try:
        while True:
            t = now_ms()
            with lock:
                if app.step(t, now_ms):
                    shown["pixels"] = bytes(fb.canvas.pixels)
                    shown["seq"] += 1
                    d = app._drawn
                    shown["life"] = (d[1], d[2], d[3], list(d[5])) if d and d[0] == "life" else None  # seed, tick, clock, color
                    shown["anim"] = (d[1], d[2], d[3], d[4]) if d and d[0] == "anim" else None  # name, seed, tick, clock
                    shown["intro"] = (d[1], d[2]) if d and d[0] == "intro" else None  # sunrise seed, step
                    art = app.shown_art() if d and d[0] == "spotify" else None
                    # song, position drawn, cover id (the cover itself from GET /art)
                    shown["spotify"] = [app.spotify[0], app._spotify_pos, art["id"] if art else None] if d and d[0] == "spotify" else None
                    # arrivals, ms since their reply, clock (and the one-train memory): what the browser needs to draw the same screen
                    shown["clock"] = [app.display["clock"], app._clock_ms, app.display.get("utcOffset") or 0] if d and d[0] == "clock" else None
                    shown["weather"] = list(app._weather) if d and d[0] == "weather" else None  # layout, clock text, scene frame
                    shown["transit"] = ([app.transit[0], app._transit[1], d[2]] if d and d[0] == "transit"
                                        else [app.transit[0], app._transit[1], d[2], app.one_mem] if d and d[0] == "transit1" else None)
                s = app.status(t)
            if t - last_report >= 60000:
                last_report = t
                print("check-ins", s["checkIns"], "failed", s["failures"], "screen", s["screen"],
                      "page", s["pageIndex"], "of", s["pageCount"], "draw ms", s["lastDrawMs"], "problem", s["lastError"])
            spare = board_app.FRAME_MS - (now_ms() - t)
            if spare > 0:
                time.sleep(spare / 1000)
    except KeyboardInterrupt:
        server.shutdown()


if __name__ == "__main__":
    main()
