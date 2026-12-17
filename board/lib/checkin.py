"""
The board's check-in with the server: GET <server>/api/board?fw=<version>&rssi=<signal>
with the header  Authorization: Bearer <BOARD_TOKEN>. Same request as js/server-source.js.

`session` is anything with get(url, headers=..., timeout=...) returning a response with
status_code, json() and close(): adafruit_requests.Session on the S3, a small urllib
wrapper on the laptop (board/tools/run_on_laptop.py), a fake in the tests.

It always sends its own User-Agent: Cloudflare refuses some library defaults (Python's
urllib gets "403, error code 1010"), so the board never depends on what its library sends.

Cloud updates: `extra` (optional) returns more query values for each check-in (the release
running and any update report, from the starter's updater), and fetch_file() downloads one file
of a release: GET <server>/api/board/file?v=<n>&name=<file>, same token. fetch_art() downloads
the album cover a Spotify reply names: GET <server>/api/board/art?id=<id>, same token.

Never print or log the token.
"""

import binascii
import time


def _ms():
    return time.monotonic_ns() // 1000000

TIMEOUT_S = 15


class CheckinError(Exception):
    pass


def _quote(text):
    """Minimal URL encoding for the query values (CircuitPython has no urllib)."""
    out = ""
    for ch in str(text):
        if ch.isalpha() or ch.isdigit() or ch in "-._~":
            out += ch
        else:
            for b in ch.encode("utf-8"):
                out += "%%%02X" % b
    return out


class Checkin:
    def __init__(self, session, server_url, token, firmware, extra=None):
        self.timing = None     # the last check-in: ms until the answer, ms reading it, 1 if a new connection
        self._last_sock = None
        self.session = session
        self.base = server_url.rstrip("/")
        self.token = token
        self.firmware = firmware
        self.extra = extra

    def _headers(self):
        return {"Authorization": "Bearer " + self.token, "User-Agent": "disc-golf-scoreboard/" + self.firmware}

    def fetch_file(self, version, name):
        """One file of a release, as bytes. Raises CheckinError."""
        url = self.base + "/api/board/file?v=" + _quote(version) + "&name=" + _quote(name)
        try:
            res = self.session.get(url, headers=self._headers(), timeout=TIMEOUT_S)
        except Exception as err:  # noqa: BLE001
            raise CheckinError("Could not download " + name + ": " + (str(err) or type(err).__name__))
        try:
            if res.status_code != 200:
                raise CheckinError("Download of %s returned an error (%d)" % (name, res.status_code))
            return res.content
        finally:
            try:
                res.close()
            except Exception:  # noqa: BLE001
                pass

    def fetch_art(self, art_id):
        """The album cover the reply named: {"id", "size", "palette": [(r, g, b)], "index": bytes}. Raises CheckinError."""
        url = self.base + "/api/board/art?id=" + _quote(art_id)
        try:
            res = self.session.get(url, headers=self._headers(), timeout=TIMEOUT_S)
        except Exception as err:  # noqa: BLE001
            raise CheckinError("Could not download the cover: " + (str(err) or type(err).__name__))
        try:
            if res.status_code != 200:
                raise CheckinError("Cover download returned an error (%d)" % res.status_code)
            body = res.json()
            size = int(body["size"])
            index = binascii.a2b_base64(body["pixels"])
            if size <= 0 or size > 64 or len(index) != size * size:
                raise CheckinError("Cover has the wrong size")
            palette = [tuple(int(v) for v in c[:3]) for c in body["palette"][:255]]
            return {"id": art_id, "size": size, "palette": palette, "index": index}
        except CheckinError:
            raise
        except Exception as err:  # noqa: BLE001
            raise CheckinError("Cover was not readable: " + (str(err) or type(err).__name__))
        finally:
            try:
                res.close()
            except Exception:  # noqa: BLE001
                pass

    def __call__(self, rssi=None, report=None):
        """
        Returns the server's reply (a dict with display and snapshot) or raises CheckinError.
        report: {"page": key, "age": ms} for the page on screen, for the phone's live mirror.
        """
        if not self.token:
            raise CheckinError("No BOARD_TOKEN in settings.toml")
        url = self.base + "/api/board?fw=" + _quote(self.firmware)
        if rssi is not None:
            url += "&rssi=" + _quote(rssi)
        if report:
            url += "&page=" + _quote(report["page"]) + "&age=" + _quote(int(report["age"]))
        if self.extra:
            for key, value in self.extra().items():
                url += "&" + key + "=" + _quote(value)
        started = _ms()
        try:
            res = self.session.get(url, headers=self._headers(), timeout=TIMEOUT_S)
        except Exception as err:  # noqa: BLE001 - any network problem counts as a failed check-in
            raise CheckinError("Could not reach the server: " + (str(err) or type(err).__name__))
        # Where a check-in's time goes (owner, 2026-12-17: each one pauses the drawing): until the answer
        # started, reading it, and whether the connection was the last one's (the library keeps it open).
        answered = _ms()
        sock = getattr(res, "socket", None)
        new_conn = None if sock is None else (0 if self._last_sock is not None and sock is self._last_sock else 1)
        self._last_sock = sock
        try:
            if res.status_code == 401:
                raise CheckinError("The server did not accept the board token")
            if res.status_code != 200:
                raise CheckinError("The server returned an error (%d)" % res.status_code)
            try:
                reply = res.json()
            except Exception:  # noqa: BLE001
                raise CheckinError("The server's reply was not JSON")
        finally:
            try:
                res.close()
            except Exception:  # noqa: BLE001
                pass
        self.timing = {"wait": answered - started, "read": _ms() - answered, "new": new_conn}
        if not isinstance(reply, dict) or not isinstance(reply.get("snapshot"), dict) or not isinstance(reply.get("display"), dict):
            raise CheckinError("The server's reply was not in the expected shape")
        return reply
