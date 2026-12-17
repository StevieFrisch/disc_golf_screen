"""
Copies the scoreboard onto the Matrix Portal S3's CIRCUITPY drive (plug the S3 into the laptop
with a data cable first). Run from the repo root.

    python3 board/tools/copy_to_board.py --make-settings
        Creates board/settings.toml (git-ignored) with the production server address and board
        token from server/PRODUCTION-SECRETS.local.md. Then open it and type the Wi-Fi name and
        password. Never overwrites an existing file.

    python3 board/tools/copy_to_board.py
        Copies the starter (boot.py, code.py, lib/updater.py), the board's program as version 0
        (versions/0/: every other file in board/lib) and board/settings.toml to the drive, then
        checks that the two Adafruit libraries are there. Cloud updates (board/tools/publish.py)
        replace version 0 later; copying again starts over from version 0.

        The board must be in LAPTOP MODE: hold UP while plugging it in (otherwise the board may
        write to its drive and the laptop cannot).

    python3 board/tools/copy_to_board.py --test-pattern on   (or off)
        Same, and switches the board to the hardware-day test pattern (or back to the scoreboard).
    python3 board/tools/copy_to_board.py --flash-test on   (or off)
        Same, and starts a new run of the flash write test (lib/flash_test.py), or turns it off.

Options: --drive PATH if the drive is not at /Volumes/CIRCUITPY. Secrets are never printed.
"""

import argparse
import json
import os
import re
import shutil
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
BOARD = os.path.dirname(HERE)
ROOT = os.path.dirname(BOARD)
STARTER_LIBS = ("updater.py",)
OLD_LIBS = ("font3x5.py", "pixels.py", "screens.py", "board_app.py", "checkin.py", "test_pattern.py", "app.py")
ADAFRUIT_LIBS = ("adafruit_requests", "adafruit_connection_manager")
SETTINGS = os.path.join(BOARD, "settings.toml")
SECRETS = os.path.join(ROOT, "server", "PRODUCTION-SECRETS.local.md")


def make_settings():
    if os.path.exists(SETTINGS):
        print("board/settings.toml already exists; not touching it.")
        return 0
    try:
        doc = open(SECRETS).read()
    except OSError:
        print("No server/PRODUCTION-SECRETS.local.md: deploy the server first.")
        return 1
    url = re.search(r'SCOREBOARD_URL = "([^"]+)"', doc)
    token = re.search(r'BOARD_TOKEN = "([^"]+)"', doc)
    if not url or not token:
        print("Could not find SCOREBOARD_URL and BOARD_TOKEN in the secrets file.")
        return 1
    text = open(os.path.join(BOARD, "settings.toml.example")).read()
    text = re.sub(r'SCOREBOARD_URL = ".*"', 'SCOREBOARD_URL = "%s"' % url.group(1), text)
    text = re.sub(r'BOARD_TOKEN = ".*"', 'BOARD_TOKEN = "%s"' % token.group(1), text)
    fd = os.open(SETTINGS, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write(text)
    print("Created board/settings.toml with the server address and board token.")
    print("Now open it and replace the Wi-Fi name and password (CIRCUITPY_WIFI_SSID, CIRCUITPY_WIFI_PASSWORD).")
    return 0


def set_line(path, name, value):
    """Sets NAME = value in the drive's settings.toml (never prints the file)."""
    text = open(path).read()
    line = "%s = %s" % (name, value)
    pattern = r"^%s\s*=.*$" % name
    if re.search(pattern, text, re.M):
        text = re.sub(pattern, line, text, flags=re.M)
    else:
        text = text.rstrip("\n") + "\n" + line + "\n"
    with open(path, "w") as f:
        f.write(text)


def set_test_pattern(path, on):
    set_line(path, "TEST_PATTERN", 1 if on else 0)


def set_flash_test(path, on):
    """A new run id (the time) starts a new run; 0 turns the test off."""
    set_line(path, "FLASH_TEST", '"%d"' % int(time.time()) if on else 0)


def copy(drive, test_pattern, flash_test=None):
    if not os.path.isdir(drive):
        print("No board drive at %s. Plug the S3 into the laptop with a data cable (it shows up as CIRCUITPY)." % drive)
        return 1
    if not os.path.exists(os.path.join(drive, "boot_out.txt")):
        print("%s does not look like a CircuitPython drive (no boot_out.txt). Install CircuitPython first." % drive)
        return 1
    problems = 0
    lib = os.path.join(drive, "lib")
    try:
        os.makedirs(lib, exist_ok=True)
        probe = os.path.join(drive, ".write-test")
        with open(probe, "w") as f:
            f.write("ok")
        os.remove(probe)
    except OSError:
        print("The board's drive is read-only: the board is not in laptop mode.")
        print("Unplug it, hold the UP button, plug it in again (keep holding a second), then run this again.")
        return 1
    for name in STARTER_LIBS:
        shutil.copyfile(os.path.join(BOARD, "lib", name), os.path.join(lib, name))
    for name in OLD_LIBS:  # from before cloud updates: they would hide the versioned files
        if os.path.exists(os.path.join(lib, name)):
            os.remove(os.path.join(lib, name))
    versions = os.path.join(drive, "versions")
    if os.path.isdir(versions):
        # macOS makes and removes its own "._name" files on the drive; one can vanish mid-delete.
        def gone_already(func, path, exc_info):
            if not isinstance(exc_info[1], FileNotFoundError):
                raise exc_info[1]
        shutil.rmtree(versions, onerror=gone_already)
    v0 = os.path.join(versions, "0")
    os.makedirs(v0)
    app_files = sorted(n for n in os.listdir(os.path.join(BOARD, "lib")) if n.endswith(".py") and n not in STARTER_LIBS)
    for name in app_files:
        shutil.copyfile(os.path.join(BOARD, "lib", name), os.path.join(v0, name))
    with open(os.path.join(versions, "state.json"), "w") as f:
        json.dump({"current": 0, "good": 0, "trying": None, "trialBoots": 0, "failed": [], "report": None}, f)
    print("Copied the starter (lib/updater.py) and version 0: " + ", ".join(app_files))

    if os.path.exists(SETTINGS):
        text = open(SETTINGS).read()
        if "friend's Wi-Fi" in text:
            print("board/settings.toml still has the example Wi-Fi name: fill it in, then run this again.")
            problems += 1
        shutil.copyfile(SETTINGS, os.path.join(drive, "settings.toml"))
        print("Copied settings.toml")
    elif not os.path.exists(os.path.join(drive, "settings.toml")):
        print("No settings.toml yet: run with --make-settings first.")
        problems += 1
    if test_pattern is not None and os.path.exists(os.path.join(drive, "settings.toml")):
        set_test_pattern(os.path.join(drive, "settings.toml"), test_pattern == "on")
        print("Test pattern " + ("ON: the board shows the test screens" if test_pattern == "on" else "OFF: the board runs the scoreboard"))
    if flash_test is not None and os.path.exists(os.path.join(drive, "settings.toml")):
        set_flash_test(os.path.join(drive, "settings.toml"), flash_test == "on")
        print("Flash test " + ("ON: a new run starts when the board starts (results stay on the panels)" if flash_test == "on"
                               else "OFF: the board runs the scoreboard"))

    for name in ADAFRUIT_LIBS:
        if not (os.path.exists(os.path.join(lib, name + ".mpy")) or os.path.isdir(os.path.join(lib, name))):
            print("Missing Adafruit library: lib/%s (see board/README.md, 'Libraries')." % name)
            problems += 1

    # code.py last: the board restarts when it changes, so everything else is in place by then.
    shutil.copyfile(os.path.join(BOARD, "boot.py"), os.path.join(drive, "boot.py"))
    shutil.copyfile(os.path.join(BOARD, "code.py"), os.path.join(drive, "code.py"))
    print("Copied boot.py and code.py. Unplug the board and plug it in WITHOUT holding UP to run it.")
    print("Done." if not problems else "Done, with %d thing(s) to fix above." % problems)
    return 1 if problems else 0


def main():
    ap = argparse.ArgumentParser(description="Copy the scoreboard onto the board's CIRCUITPY drive.")
    ap.add_argument("--drive", default="/Volumes/CIRCUITPY")
    ap.add_argument("--make-settings", action="store_true", help="create board/settings.toml from the production secrets")
    ap.add_argument("--test-pattern", choices=("on", "off"))
    ap.add_argument("--flash-test", choices=("on", "off"))
    args = ap.parse_args()
    if args.make_settings:
        return make_settings()
    return copy(args.drive, args.test_pattern, args.flash_test)


if __name__ == "__main__":
    sys.exit(main())
