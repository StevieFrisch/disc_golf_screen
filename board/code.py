"""
Disc golf scoreboard: the program the Matrix Portal S3 runs when it powers on (CircuitPython).

This is the STARTER: it is only ever changed over USB. It runs the current version of the
board's code (versions/<n>/app.py, installed over the cloud or copied over USB as version 0)
and goes back to the last working version if a new one fails (lib/updater.py, BOARD-UPDATES.md).

In laptop mode (UP held at power-on, see boot.py) it runs nothing, so the laptop can write.

NOT YET TESTED ON HARDWARE.
"""

import sys
import time

import microcontroller
import storage

import updater

if storage.getmount("/").readonly:
    print("LAPTOP MODE: copy files now (python3 board/tools/copy_to_board.py), then unplug and")
    print("plug the board in again without holding UP.")
    while True:
        time.sleep(60)

up = updater.Updater("/")
folder = up.start()
print("Scoreboard version", up.version(), "(trial)" if up.in_trial() else "")
sys.path.insert(0, folder)

try:
    import app
    app.main(up)
except KeyboardInterrupt:
    raise  # Ctrl-C on the serial console: stop and show the REPL
except Exception as err:  # noqa: BLE001
    import traceback
    traceback.print_exception(err)
    if up.crashed(err):
        print("Restarting into the last working version")
    else:
        print("Restarting in 15 seconds")
        time.sleep(15)
    microcontroller.reset()
