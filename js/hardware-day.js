/*
 * Hardware day page: draws each test pattern screen (js/test-pattern.js, the same screens the
 * board shows with TEST_PATTERN = 1) with what to look for. Colors are cut to 5 bits per
 * channel (red and blue 5, green 6 bits max), like board-sim.html, so dim levels look as on the LEDs.
 * Nothing here fetches anything.
 */
(function () {
  var NOTES = {
    panels: ["Big A on the panel the S3 plugs into, B on the other.", "Each panel fully outlined: white around A, amber around B."],
    colors: ["Bands read red, green, blue, white from left to right, each in its own color.", "Every band solid to the bottom edge."],
    rows: ["Eight bands, ROW 0 to ROW 56, all different colors, top to bottom.", "A white line along all four edges. If bands repeat, see address E below."],
    brightness: ["Text fades from left (100%) to right (5%).", "Note the lowest level you can still read from across the room."],
    speed: ["How long one event page and one idle frame take to draw.", "Idle frame green means the animation keeps up (under 100 ms)."],
    network: ["Wi-Fi connected and the server answered: green.", "EVENTS shows how many of your players' events are live right now."]
  };
  var BITS = [5, 6, 5];

  function toPanelColors(px) {
    for (var i = 0; i < px.length; i++) {
      var b = BITS[i % 3], level = px[i] >> (8 - b);
      px[i] = Math.round(level * 255 / ((1 << b) - 1));
    }
  }

  var grid = document.getElementById("screens");
  TestPattern.screens.forEach(function (s) {
    var fig = document.createElement("figure");
    fig.className = "final-case";
    var bezel = document.createElement("div");
    bezel.className = "bezel";
    var canvas = document.createElement("canvas");
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", "Test screen " + s.title);
    bezel.appendChild(canvas);
    var cap = document.createElement("figcaption");
    var strong = document.createElement("strong");
    strong.textContent = s.title + ". ";
    cap.appendChild(strong);
    cap.appendChild(document.createTextNode(NOTES[s.id].join(" ")));
    fig.appendChild(bezel);
    fig.appendChild(cap);
    grid.appendChild(fig);

    var fb = new Framebuffer(128, 64, FONT_3X5);
    s.draw(fb);
    toPanelColors(fb.pixels);
    new LedRenderer(canvas, fb).draw();
  });
})();
