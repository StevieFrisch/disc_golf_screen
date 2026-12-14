/*
 * Test pattern for hardware day: screens that each check one thing on the real panels.
 * Drawn only with Framebuffer primitives so board/lib/test_pattern.py can match it pixel for
 * pixel (board/tests/test_patterns.py checks that).
 *
 *   panels      which panel is which: big A (the panel the S3 plugs into) and B, each outlined
 *   colors      red, green, blue and white bands: catches panels that swap color channels
 *   rows        eight numbered bands of 8 rows in different colors plus a border: if the
 *               address E line is not connected, the lower bands repeat the upper ones
 *   brightness  the same score text at 100% down to 5%: pick the lowest level still readable
 *   speed       how long the board takes to draw an event page and an idle frame
 *   network     Wi-Fi, signal, server check-in: the last check before the scoreboard runs
 *
 * The speed and network screens show results measured on the board; the page shows examples.
 */
var TestPattern = (function () {
  var WHITE = [235, 235, 235], DIM = [120, 120, 120], AMBER = [255, 176, 0];
  var GREEN = [70, 230, 90], RED = [255, 60, 60], OFF = [45, 45, 45];

  /* Text drawn s times bigger, like drawScaled in screens.js. Unknown characters are skipped. */
  function big(fb, text, x, y, s, c) {
    var f = fb.font, t = String(text).toUpperCase();
    for (var i = 0; i < t.length; i++) {
      var g = f.glyphs[t[i]];
      if (!g) continue;
      for (var r = 0; r < f.height; r++) {
        for (var k = 0; k < f.width; k++) {
          if (g[r][k] === "#") fb.fillRect(x + (i * f.advance + k) * s, y + r * s, s, s, c);
        }
      }
    }
  }

  function outline(fb, x, y, w, h, c) {
    fb.fillRect(x, y, w, 1, c);
    fb.fillRect(x, y + h - 1, w, 1, c);
    fb.fillRect(x, y, 1, h, c);
    fb.fillRect(x + w - 1, y, 1, h, c);
  }

  /* Text centered inside the columns x .. x + w - 1. */
  function centerIn(fb, text, x, w, y, c) {
    fb.drawText(text, x + Math.floor((w - fb.textWidth(text)) / 2), y, c);
  }

  function panels(fb) {
    var halves = [["A", "S3 HERE", WHITE], ["B", "SECOND", AMBER]];
    for (var i = 0; i < 2; i++) {
      var x = i * 64, h = halves[i];
      outline(fb, x, 0, 64, 64, h[2]);
      big(fb, h[0], x + 26, 12, 4, h[2]);
      centerIn(fb, "PANEL " + h[0], x, 64, 40, h[2]);
      centerIn(fb, h[1], x, 64, 48, DIM);
    }
  }

  function colors(fb) {
    var bands = [["RED", [255, 0, 0]], ["GREEN", [0, 255, 0]], ["BLUE", [0, 0, 255]], ["WHITE", [255, 255, 255]]];
    for (var i = 0; i < 4; i++) {
      var x = i * 32;
      centerIn(fb, bands[i][0], x, 32, 2, bands[i][1]);
      fb.fillRect(x + 2, 10, 28, 54, bands[i][1]);
    }
  }

  var ROW_COLORS = [[255, 60, 60], [255, 176, 0], [230, 230, 60], [70, 230, 90], [60, 220, 220], [70, 130, 255], [190, 100, 255], [235, 235, 235]];

  function rows(fb) {
    for (var i = 0; i < 8; i++) {
      var y = i * 8, c = ROW_COLORS[i];
      fb.fillRect(0, y, fb.width, 8, [Math.round(c[0] * 0.25), Math.round(c[1] * 0.25), Math.round(c[2] * 0.25)]);
      fb.drawText("ROW " + y, 3, y + 2, c);
      fb.drawTextRight(i < 4 ? "TOP HALF" : "BOTTOM HALF", fb.width - 4, y + 2, c);
    }
    outline(fb, 0, 0, fb.width, fb.height, WHITE);
  }

  var LEVELS = [100, 50, 25, 15, 10, 5];

  function brightness(fb) {
    var saved = fb.brightness;
    for (var i = 0; i < LEVELS.length; i++) {
      var x = i * 21 + 1;
      fb.brightness = 1;
      centerIn(fb, String(LEVELS[i]), x, 21, 2, DIM);
      fb.brightness = LEVELS[i] / 100;
      centerIn(fb, "LEE", x, 21, 12, WHITE);
      centerIn(fb, "-3", x, 21, 20, GREEN);
      centerIn(fb, "+2", x, 21, 28, RED);
      centerIn(fb, "T4", x, 21, 36, AMBER);
      centerIn(fb, "F", x, 21, 44, DIM);
    }
    fb.brightness = 1;
    fb.drawTextCenter("PICK LOWEST READABLE", 57, DIM);
    fb.brightness = saved;
  }

  /* results: [[label, value text, ok]] measured on the board. */
  function report(fb, title, results) {
    fb.fillRect(0, 0, fb.width, 9, [28, 28, 28]);
    fb.drawText(title, 2, 2, WHITE);
    for (var i = 0; i < results.length && i < 6; i++) {
      var r = results[i], y = 12 + i * 8;
      fb.drawText(r[0], 2, y, DIM);
      fb.drawTextRight(fb.fit(r[1], 70), fb.width - 3, y, r[2] === false ? RED : r[2] === true ? GREEN : WHITE);
    }
  }

  /* Example results for the page; the board shows its own measurements. */
  var EXAMPLES = {
    speed: [["EVENT PAGE", "350 MS", null], ["IDLE FRAME", "90 MS", true], ["SHOW FRAME", "12 MS", null], ["FREE MEMORY", "1900 KB", null]],
    network: [["WI-FI", "CONNECTED", true], ["SIGNAL", "-58 DBM", true], ["SERVER", "OK 420 MS", true], ["EVENTS", "0 LIVE", null], ["SOFTWARE", "PY-V1", null]]
  };

  var SCREENS = [
    { id: "panels", title: "1. Which panel is which", draw: panels },
    { id: "colors", title: "2. Colors", draw: colors },
    { id: "rows", title: "3. Every row (address E)", draw: rows },
    { id: "brightness", title: "4. Brightness", draw: brightness },
    { id: "speed", title: "5. Drawing speed", draw: function (fb, results) { report(fb, "DRAWING SPEED", results || EXAMPLES.speed); } },
    { id: "network", title: "6. Wi-Fi and server", draw: function (fb, results) { report(fb, "WI-FI AND SERVER", results || EXAMPLES.network); } }
  ];

  return { screens: SCREENS, examples: EXAMPLES, levels: LEVELS, big: big };
})();
