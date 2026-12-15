"""
Disc golf scoreboard: runs first at every power-on (CircuitPython). Part of the starter, which
is only ever changed over USB. Design: BOARD-UPDATES.md.

Hold the UP button while plugging the board in for LAPTOP MODE: the laptop can write to the
CIRCUITPY drive and the board stays off the network. Otherwise the board's own code may write
to its drive (to install updates from the cloud), and the laptop sees the drive read-only.

NOT YET TESTED ON HARDWARE: check on hardware day that UP is board.BUTTON_UP and reads low
when pressed. If the button ever fails, CircuitPython's safe mode (press RESET again while the
light blinks yellow at start-up) skips this file, so the laptop can always write.
"""

import board
import digitalio
import storage

laptop_mode = False
try:
    button = digitalio.DigitalInOut(board.BUTTON_UP)
    button.switch_to_input(pull=digitalio.Pull.UP)
    laptop_mode = not button.value  # pressed pulls the pin low
    button.deinit()
except Exception as err:  # noqa: BLE001 - start normally; safe mode still gives the laptop access
    print("UP button not readable:", err)
    laptop_mode = False

if laptop_mode:
    print("LAPTOP MODE: the laptop can write to CIRCUITPY; the board stays offline")
else:
    storage.remount("/", readonly=False)
