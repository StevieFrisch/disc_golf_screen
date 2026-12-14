"""
Copies the scoreboard onto the Matrix Portal S3's CIRCUITPY drive (plug the S3 into the laptop
with a data cable first). Run from the repo root.

    python3 board/tools/copy_to_board.py --make-settings
        Creates board/settings.toml (git-ignored) with the production server address and board
        token from server/PRODUCTION-SECRETS.local.md. Then open it and type the Wi-Fi name and
        password. Never overwrites an existing file.

    python3 board/tools/copy_to_board.py
        Copies code.py, our lib/ files and board/settings.toml to the drive, then checks that the
        two Adafruit libraries are there.

    python3 board/tools/copy_to_board.py --test-pattern on   (or off)
        Same, and switches the board to the hardware-day test pattern (or back to the scoreboard).

Options: --drive PATH if the drive is not at /Volumes/CIRCUITPY. Secrets are never printed.
"""

import argparse
import os
import re
import shutil
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
BOARD = os.path.dirname(HERE)
ROOT = os.path.dirname(BOARD)
OUR_LIBS = ("font3x5.py", "pixels.py", "screens.py", "board_app.py", "checkin.py", "test_pattern.py")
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


def set_test_pattern(path, on):
    text = open(path).read()
    line = "TEST_PATTERN = %d" % (1 if on else 0)
    if re.search(r"^TEST_PATTERN\s*=.*$", text, re.M):
        text = re.sub(r"^TEST_PATTERN\s*=.*$", line, text, flags=re.M)
    else:
        text = text.rstrip("\n") + "\n" + line + "\n"
    with open(path, "w") as f:
        f.write(text)


def copy(drive, test_pattern):
    if not os.path.isdir(drive):
        print("No board drive at %s. Plug the S3 into the laptop with a data cable (it shows up as CIRCUITPY)." % drive)
        return 1
    if not os.path.exists(os.path.join(drive, "boot_out.txt")):
        print("%s does not look like a CircuitPython drive (no boot_out.txt). Install CircuitPython first." % drive)
        return 1
    problems = 0
    lib = os.path.join(drive, "lib")
    os.makedirs(lib, exist_ok=True)
    for name in OUR_LIBS:
        shutil.copyfile(os.path.join(BOARD, "lib", name), os.path.join(lib, name))
    print("Copied lib/: " + ", ".join(OUR_LIBS))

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

    for name in ADAFRUIT_LIBS:
        if not (os.path.exists(os.path.join(lib, name + ".mpy")) or os.path.isdir(os.path.join(lib, name))):
            print("Missing Adafruit library: lib/%s (see board/README.md, 'Libraries')." % name)
            problems += 1

    # code.py last: the board restarts when it changes, so everything else is in place by then.
    shutil.copyfile(os.path.join(BOARD, "code.py"), os.path.join(drive, "code.py"))
    print("Copied code.py: the board restarts and runs it now.")
    print("Done." if not problems else "Done, with %d thing(s) to fix above." % problems)
    return 1 if problems else 0


def main():
    ap = argparse.ArgumentParser(description="Copy the scoreboard onto the board's CIRCUITPY drive.")
    ap.add_argument("--drive", default="/Volumes/CIRCUITPY")
    ap.add_argument("--make-settings", action="store_true", help="create board/settings.toml from the production secrets")
    ap.add_argument("--test-pattern", choices=("on", "off"))
    args = ap.parse_args()
    if args.make_settings:
        return make_settings()
    return copy(args.drive, args.test_pattern)


if __name__ == "__main__":
    sys.exit(main())
