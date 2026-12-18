/*
 * Thumbnails for the phone settings page: one still picture of each board screen, drawn once by
 * the board's own code (screens.js, life.js, idles.js) from fixed made-up data, so they always look like
 * the board. Cheap on purpose: a 128 x 64 framebuffer painted as dots, `pitch` canvas pixels each
 * (default 3; the phone passes its own pixel size so nothing shimmers), drawn only when its page
 * opens. Nothing here fetches anything.
 *
 * Thumbs.draw(canvas, kind, pitch): kinds are golf:events, golf:highlights, golf:list, golf:results,
 * idle:basket, idle:life[:r.g.b], idle:<one of Idles.NAMES>, spotify, transit, one:strip, one:platform, clock:<style>,
 * weather:<layout> (made-up December weather; Thumbs.WEATHER is also the simulated board's ?weather=).
 */
var Thumbs = (function () {
  var W = 128, H = 64;
  var PARS = [3, 4, 3, 3, 5, 3, 4, 3, 3, 4, 3, 3, 5, 3, 4, 3, 3, 4];
  var EVENT = { id: "cedar", code: "CRO", name: "Cedar Ridge Open", status: "live", round: 2, totalRounds: 3, color: [60, 200, 90],
    leaders: { MPO: { id: "lead", name: "David Fleck", place: 1, tied: false, toPar: -12, roundToPar: -6, thru: 11, rounds: [-6] } } };
  var NEXT_UP = { id: "winter", name: "Winter Chill Cup", status: "upcoming", startDate: "2027-01-09", color: [120, 200, 255] };

  function holes(diffs) { return PARS.map(function (p, i) { return i < diffs.length ? p + diffs[i] : null; }); }
  function pl(id, name, place, tied, toPar, today, diffs, rounds) {
    return { id: id, name: name, eventId: "cedar", division: "MPO", place: place, tied: tied, toPar: toPar, roundToPar: today,
      thru: diffs.length, status: "playing", holes: holes(diffs), pars: PARS.slice(), lastHole: diffs.length, rounds: rounds };
  }
  var PLAYERS = [
    pl("a", "Stevie Frisch", 2, false, -10, -4, [0, -1, 0, -1, 0, 0, -1, 0, 0, -1, 0], [-6]),
    pl("b", "Andrew Cochran", 4, true, -7, -3, [-1, 0, 0, 0, -1, 0, 1, -1, 0, 0, -1, 0], [-4]),
    pl("c", "Stephen Durning", 9, false, -4, -1, [0, 0, 1, -1, 0, -1, 0, 0, 0], [-3]),
    pl("d", "Kevin Shields", 15, true, -1, 1, [0, 1, 0, 0, 0, -1, 1, 0, 0, 0], [-2])
  ];
  var GOLF = { updatedAt: "2026-12-16T17:00:00Z", events: [EVENT, NEXT_UP], players: PLAYERS };
  var DONE = { updatedAt: GOLF.updatedAt, events: [{ id: "cedar", code: "CRO", name: "Cedar Ridge Open", status: "complete", round: 3, totalRounds: 3, color: [60, 200, 90],
    leaders: { MPO: { id: "lead", name: "David Fleck", place: 1, tied: false, toPar: -17, rounds: [-6, -7, -4] } } }],
    players: PLAYERS.map(function (p, i) { return { id: p.id, name: p.name, eventId: "cedar", division: "MPO", place: p.place, tied: p.tied,
      toPar: p.toPar - 3 + i, status: "finished", rounds: [p.rounds[0], p.roundToPar, -3 + i] }; }) };
  var SONG = { kind: "track", title: "Everybody Wants to Rule the World", artists: ["Tears for Fears"],
    album: "Songs from the Big Chair", durationMs: 251000, progressMs: 61000, playing: true };
  var RED = { badge: "RED", color: [218, 41, 28], textColor: [255, 255, 255], bus: false };
  var OR = { badge: "OR", color: [237, 139, 0], textColor: [255, 255, 255], bus: false };
  var B77 = { badge: "77", color: [255, 199, 44], textColor: [0, 0, 0], bus: true };
  var CR = { badge: "CR", color: [128, 39, 108], textColor: [255, 255, 255], bus: false };
  function nx(sIn, sOut, head, live, boarding) { return { in: sIn, out: sOut, headsign: head, live: live, boarding: Boolean(boarding) }; }
  function row(kind, star, next) { var r = { star: star, next: next }; for (var k in kind) r[k] = kind[k]; return r; }
  var TRANSIT = { order: "fixed", liveIcon: true, rows: [
    row(RED, true, [nx(40, 80, "Alewife", true, true)]), row(RED, false, [nx(250, 290, "Braintree", true)]),
    row(B77, false, [nx(420, 420, "Harvard Station", true)]), row(OR, false, [nx(560, 600, "Forest Hills", true)]),
    row(CR, false, [nx(1500, 1500, "Wachusett", false)]) ] };
  var ONE = { stop: "PORTER", to: "ASHMONT/BRAINTREE", stations: ["ALE", "DAV", "POR", "HAR", "CEN", "KEN", "CHA"], here: 2,
    more: { before: false, after: true }, trains: [{ p: -120, go: null, mine: false }, { p: 160, go: 40, mine: true }, { p: 437, go: null, mine: false }] };
  function one(view, next) { var o = {}; for (var k in ONE) o[k] = ONE[k]; o.view = view; return { order: "fixed", rows: [row(RED, false, next)], one: o }; }
  var AT = (20 * 3600 + 42 * 60 + 27) * 1000, OFFSET = -300;   // 3:42:27 PM in Boston
  var CLOCK = { date: "2026-12-16", wd: 3, rise: 427, set: 973,
    world: [{ label: "LONDON", offset: 0, rise: 484, set: 953 }, { label: "TOKYO", offset: 540, rise: 405, set: 990 }],   // the world clock: two cities
    days: ["DEC 14", "DEC 15", "DEC 16", "DEC 17", "DEC 18"] };
  /* Made-up weather: a December afternoon, snow on the way, windy into the weekend. */
  var WX_DAYS = [["WED", 38, 27, "snow", 1, 18, 32, 315, 80], ["THU", 31, 22, "cloudy", 2, 9, 18, 270, 20], ["FRI", 35, 24, "partly", 2, 7, 14, 225, 10],
    ["SAT", 41, 33, "rain", 1, 11, 20, 180, 60], ["SUN", 36, 25, "clear", 2, 16, 30, 315, 0], ["MON", 33, 21, "cloudy", 1, 8, 15, 0, 10], ["TUE", 37, 26, "partly", 2, 6, 12, 45, 10]];
  var WEATHER = {
    layouts: ["now", "hours", "days", "graph", "precip", "scene", "uvday", "windday", "windweek", "discgolf"], ready: true, place: "BOSTON", hourNow: 15, minuteNow: 5, wet: true,
    soon: [0, 6, 18, 34, 40, 22, 8, 0].map(function (p, i) { var m = 15 * 60 + 15 + i * 15; return { end: Math.floor(m / 60) + ":" + (m % 60 < 10 ? "0" : "") + (m % 60), p: p, s: p, k: "snow" }; }),
    now: { t: 34, feels: 27, hum: 64, k: "snow", name: "LIGHT SNOW", w: 12, g: 25, d: 315, uv: 1, hi: 38, lo: 27, p: 80 },
    hours: [34, 33, 31, 30, 29, 28, 27, 26, 25, 24, 23, 22, 21, 20, 19, 18, 19, 21, 24, 26, 28, 29, 30, 30, 31].map(function (t, i) {
      return { h: (15 + i) % 24, t: t, p: [20, 60, 80, 70, 30, 10, 5, 5, 0][i] || 0, k: i < 4 ? "snow" : i < 8 ? "cloudy" : (15 + i) % 24 < 7 ? "clearn" : "partly", uv: 0, w: 12 - (i % 5), g: 24 - (i % 7), d: 315 };
    }),
    today: [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21].map(function (h, i) {
      return { h: h, t: 27 + i, p: 20, k: "cloudy", uv: [0, 0, 0, 1, 1, 2, 2, 2, 1, 1, 0, 0, 0, 0, 0, 0][i], w: [6, 7, 8, 10, 12, 14, 15, 17, 18, 16, 12, 11, 10, 9, 8, 7][i], g: [12, 14, 16, 20, 24, 28, 30, 32, 32, 29, 25, 22, 20, 18, 16, 14][i], d: 270 + i * 4 };
    }),
    days: WX_DAYS.map(function (d, i) { return { wd: d[0], date: "2026-12-" + (16 + i), hi: d[1], lo: d[2], k: d[3], uv: d[4], w: d[5], g: d[6], d: d[7], p: d[8] }; }),
    golf: { place: "LEICESTER", days: [2, 3, 4].map(function (i) { var d = WX_DAYS[i]; return { wd: d[0], date: "2026-12-" + (16 + i), hi: d[1] + 2, lo: d[2] - 1, k: d[3], uv: d[4], w: d[5] + 2, g: d[6] + 3, d: d[7], p: d[8] }; }) }
  };

  function render(fb, kind) {
    var part = kind.split(":");
    if (part[0] === "golf") {
      var layout = part[1] || "events";
      var pages = Screens.buildPages(layout === "results" ? DONE : GOLF, Screens.rowsPerPage(H), layout);
      if (pages.length) Screens.drawPage(fb, pages[0], 0, pages.length);
    } else if (part[0] === "idle" && typeof Idles !== "undefined" && Idles.NAMES.indexOf(part[1]) !== -1) {
      /* A moment a few seconds in, when each one has something going on. */
      Idles.draw(fb, Idles.make(part[1], 7).advance({ snake: 400, maze: 90, ants: 300, fire: 60 }[part[1]] || 120), "3:42 PM");
    } else if (kind === "idle:basket") Screens.drawIdle(fb, { updatedAt: GOLF.updatedAt, events: [NEXT_UP], players: [] }, 8);
    else if (part[0] === "idle" && part[1] === "life" && typeof Life !== "undefined") {
      var rgb = part[2] ? part[2].split(".").map(Number) : [255, 0, 0];
      Life.draw(fb, Life.advance(Life.start(Life.SEEDS[0]), 40), "3:42 PM", rgb.length === 3 ? rgb : [255, 0, 0]);
    }
    else if (part[0] === "weather" && Screens.drawWeather) Screens.drawWeather(fb, WEATHER, part[1] || "now", "3:42 PM", 37);
    else if (kind === "spotify") Screens.drawSpotify(fb, SONG, SONG.progressMs, null);
    else if (kind === "transit") Screens.drawTransit(fb, TRANSIT, 0, "3:42 PM");
    else if (kind === "one:strip") Screens.drawTransit(fb, one("strip", [nx(40, 60, "Braintree", true), nx(400, 420, "Ashmont", true)]), 0, "3:42 PM");
    else if (kind === "one:platform") Screens.drawTransit(fb, one("platform", [nx(-5, 15, "Braintree", true, true), nx(500, 520, "Ashmont", true)]), 0, "3:42 PM");
    else if (part[0] === "clock") {
      var c = { style: part[1] }; for (var k in CLOCK) c[k] = CLOCK[k];
      Screens.drawClock(fb, c, AT, OFFSET);
    }
  }

  /* Paints the framebuffer as dots: each pixel a 2 x 2 dot, unlit ones faintly visible like a panel. */
  function paint(canvas, fb, PITCH) {
    canvas.width = W * PITCH;
    canvas.height = H * PITCH;
    var ctx = canvas.getContext("2d"), img = ctx.createImageData(canvas.width, canvas.height), d = img.data;
    for (var i = 0; i < d.length; i += 4) d[i + 3] = 255;
    for (var y = 0; y < H; y++) {
      for (var x = 0; x < W; x++) {
        var s = (y * W + x) * 3, r = fb.pixels[s], g = fb.pixels[s + 1], b = fb.pixels[s + 2];
        if (!(r || g || b)) { r = 18; g = 18; b = 20; }
        for (var dy = 0; dy < PITCH - 1; dy++) {
          for (var dx = 0; dx < PITCH - 1; dx++) {
            var o = (((y * PITCH + dy) * canvas.width) + x * PITCH + dx) * 4;
            d[o] = r; d[o + 1] = g; d[o + 2] = b;
          }
        }
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  function draw(canvas, kind, pitch) {
    var fb = new Framebuffer(W, H, FONT_3X5);
    try { render(fb, kind); } catch (e) { /* a thumbnail never breaks the page */ }
    paint(canvas, fb, Math.max(2, Math.min(8, Math.round(pitch) || 3)));
  }

  return { draw: draw, render: render, WEATHER: WEATHER };
})();

if (typeof globalThis !== "undefined") globalThis.Thumbs = Thumbs;
