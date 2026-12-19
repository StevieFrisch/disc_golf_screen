/*
 * Simulated board (board-sim.html): the board's software, version 2, running in the browser.
 *
 * This is the reference for the CircuitPython code in board/: the same loop, timings and
 * rules, so the page is a working board before the hardware arrives. Version 2 shows every
 * layout (Scores, Highlights, One list), the idle screen and, at start-up, the sunrise.
 *
 * What it does, like the real board will:
 * - Checks in every 60 s: GET /api/board with the board token (saved in this browser by the
 *   simulator's "Local server" mode), reporting its firmware version. With no token saved
 *   it runs on the built-in sample data instead (no network).
 * - Follows the phone settings: layout, brightness, seconds per page, quiet hours, active
 *   players, demo mode. An unknown layout falls back to Scores.
 * - Reports the page on screen and how long it has been up at each check-in, so the phone's
 *   live mirror can follow it.
 * - A failed check-in keeps the last scores on screen. After RESTART_AFTER_FAILURES failures
 *   in a row it restarts (like the controller's watchdog would): scores are dropped and
 *   the board is dark until a check-in works.
 * - Start-up: dark until a check-in brings something to show, then the sunrise (js/sunrise.js),
 *   black for a quarter second, then the board state.
 * - Shows colors as the panels will: brightness scales colors, then each color channel is cut
 *   to the panel's color depth (BIT_DEPTH bits; red and blue have at most 5, green 6), so
 *   very dim pixels can go black, as on the real LEDs.
 *
 * Owner-only address extras: ?source=sample|server, ?bits=1..6 (color depth to simulate),
 * ?weather=<layout>|all (made-up weather), ?layout=events|big|highlights|list|results, ?idle=basket|life|night|rain|warp|fish|fire|snake|maze|ants, ?spotify=1, ?transit=1 and ?clock=digits|analog|words|binary|sun|edge|corner|world
 * (the world clock with ?world=1..4 made-up cities, default 2)
 * (sample data only; with a server the phone decides).
 *
 * ?source=python shows the board's real Python code instead (board/tools/run_on_laptop.py,
 * address ?board=, default http://127.0.0.1:8770): its pixels, its debug information, and
 * for every new frame whether the browser code draws exactly the same for the same data.
 * The debug panel under the board shows everything it received and decided. Never the token.
 */
(function () {
  /* ---------- the board's settings (settings.toml / code.py constants on the S3) ---------- */
  var FIRMWARE = "web-v24";  // 24: Big scores layout (2026-12-18); 23: the panel test; 22: the world clock
  var FASTEST_CHECKIN_MS = 5000;  /* never faster, whatever the server asks */
  var SONG_END_GRACE_MS = 1500;   /* check in this long after a song should have ended */
  var SONG_CLOCK_SLACK_MS = 1500; /* a new reading moves the song's clock only when further off (a seek) */

  /* The song keeps its own clock between check-ins, like board_app.py keep_song_clock (owner,
     2026-12-17: following each reading made the seconds stutter). A new song, a pause or start, or a
     reading more than SONG_CLOCK_SLACK_MS away moves it; else the new reading rides on the old clock. */
  function keepSongClock(old, next, now) {
    if (!old) return next;
    var a = old.item, b = next.item;
    var same = ["kind", "title", "album", "durationMs", "playing"].every(function (k) { return a[k] === b[k]; }) &&
      JSON.stringify(a.artists || []) === JSON.stringify(b.artists || []);
    if (!same || !b.playing) return next;
    var was = Screens.spotifyPosition(a, old.base, now);
    if (Math.abs(Screens.spotifyPosition(b, next.base, now) - was) > SONG_CLOCK_SLACK_MS) return next;
    return { item: b, base: now - (was - (b.progressMs || 0)) };
  }
  /* ?spotify=1 (sample data only): a made-up song, as in the Spotify board state. */
  var SAMPLE_SONG = { kind: "track", title: "Everybody Wants to Rule the World", artists: ["Tears for Fears"],
    album: "Songs from the Big Chair", durationMs: 251000, progressMs: 61000, playing: true };
  var LAYOUTS_SUPPORTED = ["events", "big", "highlights", "list", "results"];
  /* ?transit=1 (sample data only): made-up followed directions whose departures repeat, as in the Transit board state
     (?order=soonest for soonest on top). Each: badge, color, where it goes, offset s, every s, bus, live, star. */
  var SAMPLE_LINES = [["RED", [218, 41, 28], "Alewife", 25, 360, false, true, true], ["RED", [218, 41, 28], "Braintree", 140, 420, false, true, false],
    ["CR", [128, 39, 108], "Wachusett", 900, 3600, false, false, false], ["77", [255, 199, 44], "Harvard Station", 100, 600, true, true, false],
    ["83", [255, 199, 44], "Rindge Ave", 200, 1200, true, false, false], ["OR", [237, 139, 0], "Forest Hills", 70, 300, false, true, false],
    ["CR", [128, 39, 108], "North Station", 1500, 3600, false, true, true]];
  function sampleTransit(nowMs) {
    var s = Math.floor(nowMs / 1000);
    return { order: params.get("order") === "soonest" ? "soonest" : "fixed", rows: SAMPLE_LINES.map(function (l) {
      var first = (l[4] - ((s - l[3]) % l[4] + l[4]) % l[4]) % l[4], next = [];
      for (var k = 0; k < 3; k++) {
        var at = first + k * l[4];
        next.push({ in: at, out: at + (l[5] ? 0 : 40), headsign: l[2], live: l[6], boarding: !l[5] && at <= 30 });
      }
      return { badge: l[0], color: l[1], textColor: l[5] ? [0, 0, 0] : [255, 255, 255], bus: l[5], star: l[7], next: next };
    }) };
  }
  var CHECKIN_MS = 60000;            /* the real board checks in about once a minute */
  var SAMPLE_CHECKIN_MS = 4000;      /* sample data only: move the invented rounds faster */
  var DEFAULT_PAGE_MS = 8000;        /* until the first check-in says otherwise */
  var FRAME_MS = 100;                /* 10 frames a second, for the idle animation */
  var RESTART_AFTER_FAILURES = 5;
  var CHANNEL_BITS = [5, 6, 5];      /* RGB565: what the panel driver gets from the display */

  var params = new URLSearchParams(location.search);
  var serverCfg = ServerSource.config();
  var mode = params.get("source") === "python" ? "python"
    : params.get("source") === "sample" ? "sample"
    : params.get("source") === "server" || serverCfg.token ? "server" : "sample";
  var PY_URL = (params.get("board") || "http://127.0.0.1:8770").replace(/\/+$/, "");
  var BIT_DEPTH = Math.min(6, Math.max(1, parseInt(params.get("bits"), 10) || 5));

  var POLL_MS = mode === "server" ? CHECKIN_MS : SAMPLE_CHECKIN_MS;
  var canvas = document.getElementById("board");
  var fb = new Framebuffer(128, 64, FONT_3X5);
  var led = new LedRenderer(canvas, fb);

  var state, dbg = {
    checkIns: 0, failures: 0, failuresInRow: 0, restarts: 0, lastOk: null, lastError: null,
    lastMs: null, nextAt: Date.now(), raw: null, lost: 0, lit: 0, askedLayout: null, bootedAt: new Date()
  };

  function boot() {
    state = { snapshot: null, display: null, pages: [], pageIndex: 0, pageStarted: Date.now(), frame: 0,
      life: null, lifeAt: 0, anim: null, weather: null, animName: null, animAt: 0, timeBase: null, spotify: null, art: null, artFailed: null, transit: null,
      intro: null, introAt: 0, introPending: true };
    fb.brightness = 1;
  }

  function pageMs() { return state.display ? state.display.pageSeconds * 1000 : DEFAULT_PAGE_MS; }

  /* The layout to draw: what the phone asked for (sample data: ?layout=), if this version has it, else Scores. */
  function layout() {
    var asked = state.display ? state.display.layout : mode === "sample" ? params.get("layout") : null;
    return asked && LAYOUTS_SUPPORTED.indexOf(asked) !== -1 ? asked : "events";
  }

  /* What the board reports about its screen at a check-in (for the phone's live mirror). */
  function screenReport() {
    var page = state.pages[state.pageIndex];
    if (page) return { page: page.key, age: Date.now() - state.pageStarted };
    if (clockShown()) return { page: "clock", age: 0 };
    if (weatherShown()) return { page: "weather:" + weatherNow(Date.now()).layout, age: 0 };
    if (spotifyShown()) return { page: "spotify", age: Date.now() - state.spotify.base };
    if (transitShown(Date.now())) return { page: "transit", age: Date.now() - state.transit.base };
    if (state.life) return { page: "life:" + state.life.seed + ":" + state.life.tick, age: Date.now() - state.lifeAt };
    if (state.anim) return { page: "anim:" + state.animName + ":" + state.anim.seed + ":" + state.anim.tick, age: Date.now() - state.animAt };
    return null;
  }

  /* Clock state: display.clock from the server, or ?clock=<style> with sample data (sunrise 7:07, sunset 4:13). */
  function clockInfo() {
    if (state.display) return state.display.state === "clock" && state.display.clock ? state.display.clock : null;
    if (mode !== "sample" || !params.get("clock")) return null;
    var d = new Date(), pad = function (n) { return (n < 10 ? "0" : "") + n; };
    var info = { style: params.get("clock"), date: d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()), wd: d.getDay(), rise: 427, set: 973 };
    if (info.style === "world") {
      var n = Math.max(1, Math.min(4, parseInt(params.get("world"), 10) || 2)), MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
      info.world = [{ label: "LONDON", offset: 0, rise: 484, set: 953 }, { label: "TOKYO", offset: 540, rise: 405, set: 990 },
        { label: "SYDNEY", offset: 660, rise: 342, set: 1200 }, { label: "KOLKATA", offset: 330, rise: 370, set: 1015 }].slice(0, n);
      info.days = [-2, -1, 0, 1, 2].map(function (k) { var x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + k); return MON[x.getMonth()] + " " + x.getDate(); });
    }
    return info;
  }
  function clockShown() {
    return Boolean(clockInfo() && !(state.display && !state.display.on) && state.snapshot && !state.pages.length && (state.timeBase || mode === "sample"));
  }
  function clockNow(now) { return state.timeBase ? state.timeBase[0] + now - state.timeBase[1] : now; }

  /* Weather state: reply.weather from the server, or ?weather=<layout> (or all) with made-up weather. */
  function weatherShown() {
    return Boolean(state.weather && !(state.display && !state.display.on) && state.snapshot && !state.pages.length && (state.timeBase || mode === "sample"));
  }
  /* The page and the scene's frame come from the server's time of day, like the board (and the mirror). */
  function weatherNow(now) {
    var ms = ((clockNow(now) % 86400000) + 86400000) % 86400000;
    var layout = Screens.weatherPage(state.weather, ms, pageMs()) || "now";
    return { layout: layout, clock: Screens.WEATHER_CLOCK.indexOf(layout) !== -1 ? lifeClock(now) : "", t: layout === "scene" ? Math.floor(ms / 100) : 0 };
  }
  function clockOffset() { return state.display ? state.display.utcOffset || 0 : -new Date().getTimezoneOffset(); }

  /* Idle screen: what the phone picked (sample data: ?idle=). */
  function idleScreen() {
    var asked = state.display ? state.display.idle : mode === "sample" ? params.get("idle") : null;
    return asked === "life" || Idles.NAMES.indexOf(asked) !== -1 ? asked : "basket";
  }

  /* Spotify state: the song, with the board time at which its position was progressMs (like the board). */
  /* The cover, if it is the one the song names (downloaded once per album, like the board). */
  function shownArt() {
    return state.art && state.spotify && state.spotify.item.art === state.art.id ? state.art : null;
  }

  function spotifyShown() {
    return Boolean(state.spotify && !(state.display && !state.display.on) && state.snapshot && !state.pages.length);
  }

  /* Transit state: the reply's arrivals and the board time of that reply (their seconds count from it). */
  function transitRows(now) {
    return state.transit ? Screens.transitRows(state.transit.data, now - state.transit.base) : [];
  }
  function transitShown(now) {
    return Boolean(state.transit && !(state.display && !state.display.on) && state.snapshot && !state.pages.length &&
      !spotifyShown() && transitRows(now).length);
  }
  function transitText(rows) {
    return rows && rows.length ? "MBTA departures: " + rows.map(function (r) { return r.badge + " " + r.headsign + " " + r.label + (r.live ? " (live)" : " (scheduled)"); }).join(", ") : "MBTA arrivals";
  }

  /* Start-up (owner, 2026-12-17; like the board): dark until a check-in brings something to show, then
     the sunrise (js/sunrise.js, a new seed each start), black for Sunrise.BLACK_MS, then the board state.
     No check-ins while it plays; an update screen shows first; a dark board skips it. */
  function introEnd() { return state.introAt + (Sunrise.TICKS + 1) * Sunrise.TICK_MS + Sunrise.BLACK_MS; }
  function stepIntro(now) {
    if (state.intro) {
      if (now >= introEnd()) { state.intro = null; state.pageStarted = now; }
      return;
    }
    if (!state.introPending || !state.snapshot || updateShown(now)) return;
    state.introPending = false;
    if (state.display && !state.display.on) return;
    var base = state.timeBase ? state.timeBase[0] + now - state.timeBase[1] : 0;
    state.intro = Sunrise.make(Sunrise.h32((base + now) >>> 0));
    state.introAt = now;
  }

  /* Game of Life: one tick per Life.TICK_MS while it is on screen, a few at most per frame (like the board). */
  function stepLife(now) {
    if ((state.display && !state.display.on) || state.intro || !state.snapshot || state.pages.length || clockShown() || weatherShown() || spotifyShown() || transitShown(now) || idleScreen() !== "life") {
      state.life = null;
      return;
    }
    if (!state.life) { state.life = Life.start(Life.seedFor(now)); state.lifeAt = now; return; }
    for (var done = 0; now - state.lifeAt >= Life.TICK_MS && done < 3; done++) {
      Life.tick(state.life);
      state.lifeAt += Life.TICK_MS;
    }
    if (now - state.lifeAt >= 2000) state.lifeAt = now;
  }

  /* The clock: the server's time moved on (sample data: this computer's time and zone). */
  /* Another idle animation (js/idles.js): one tick per Idles.TICK_MS while it is on screen (like the board). */
  function stepAnim(now) {
    var name = idleScreen();
    if ((state.display && !state.display.on) || state.intro || !state.snapshot || state.pages.length || clockShown() || weatherShown() || spotifyShown() || transitShown(now) || Idles.NAMES.indexOf(name) === -1) {
      state.anim = null;
      return;
    }
    if (!state.anim || state.animName !== name) { state.anim = Idles.make(name, now); state.animName = name; state.animAt = now; return; }
    for (var done = 0; now - state.animAt >= Idles.TICK_MS && done < 3; done++) {
      state.anim.step();
      state.animAt += Idles.TICK_MS;
    }
    if (now - state.animAt >= 2000) state.animAt = now;
  }

  function lifeClock(now) {
    if (state.timeBase) return Life.clockText(state.timeBase[0] + now - state.timeBase[1], state.display ? state.display.utcOffset : 0);
    return mode === "sample" ? Life.clockText(now, -new Date().getTimezoneOffset()) : "";
  }

  /* One line describing a page of any layout, for the debug panel. */
  function spotifyText(sp) {
    if (!sp) return "Spotify";
    return (sp.playing ? "Spotify, now playing: " : "Spotify, paused: ") + sp.title + (sp.artists.length ? " by " + sp.artists.join(", ") : "");
  }

  function describe(page) {
    if (page.kind === "event" || page.kind === "big") return page.event.name + (page.division ? " " + page.division : "") +
      (page.parts > 1 ? ", part " + (page.part + 1) + " of " + page.parts : "") + (page.leader ? ", leader " + page.leader.name : "");
    if (page.kind === "highlight") return page.featured.name + " at " + page.event.name;
    return "One list: " + page.rows.map(function (r) { return r.player.name; }).join(", ");
  }

  /* After a good check-in: faster while the server asks (Spotify state), and one just after a
     playing song should end, so the next song shows at once (like the board). */
  function planNextCheckIn(started) {
    var every = POLL_MS, fast = state.display && state.display.checkinSeconds;
    if (typeof fast === "number" && fast > 0) every = Math.min(every, Math.max(FASTEST_CHECKIN_MS, fast * 1000));
    dbg.every = every;
    var next = started + every, sp = state.spotify && state.spotify.item;
    if (sp && sp.playing && sp.durationMs > 0 && mode === "server") {
      var end = state.spotify.base + sp.durationMs - (sp.progressMs || 0) + SONG_END_GRACE_MS;
      if (end > started && end < next) next = end;
    }
    dbg.nextAt = next;
  }

  var checking = false;
  function checkIn() {
    var started = Date.now();
    checking = true;
    dbg.nextAt = started + POLL_MS;
    var fetching = mode === "server" ? ServerSource.fetchSnapshot({ fw: FIRMWARE, query: screenReport() }) : ScoreSource.fetchSnapshot();
    fetching.then(function (snap) {
      dbg.lastMs = Date.now() - started;
      dbg.checkIns++;
      dbg.failuresInRow = 0;
      dbg.lastOk = new Date();
      dbg.lastError = null;
      var current = state.pages[state.pageIndex];
      var reply = mode === "server" ? ServerSource.lastReply() : null;
      state.display = reply ? reply.display : null;
      state.timeBase = reply && reply.serverTime ? [Date.parse(reply.serverTime), Date.now()] : null;
      var sp = reply && reply.spotify;
      if (sp && sp.item) state.spotify = keepSongClock(state.spotify, { item: sp.item, base: Date.now() - Math.max(0, Date.parse(reply.serverTime) - Date.parse(sp.readAt)) }, Date.now());
      if (state.spotify && state.spotify.item.art && (!state.art || state.art.id !== state.spotify.item.art) && mode === "server") {
        var wantArt = state.spotify.item.art;
        if (!state.artFailed || state.artFailed[0] !== wantArt || Date.now() - state.artFailed[1] >= 60000) {
          ServerSource.fetchArt(wantArt).then(function (a) { state.art = a; state.artFailed = null; },
            function () { state.art = null; state.artFailed = [wantArt, Date.now()]; });
        }
      }
      else if (mode === "sample" && params.get("spotify")) state.spotify = state.spotify || { item: SAMPLE_SONG, base: Date.now() };
      else state.spotify = null;
      if (state.spotify && mode === "sample") snap = { updatedAt: snap.updatedAt, events: [], players: [] };
      if (reply && reply.weather && reply.display && reply.display.state === "weather") state.weather = reply.weather;
      else if (mode === "sample" && params.get("weather") && typeof Thumbs !== "undefined") {
        var wl = params.get("weather");
        state.weather = JSON.parse(JSON.stringify(Thumbs.WEATHER));
        if (wl !== "all") state.weather.layouts = [wl];
        snap = { updatedAt: snap.updatedAt, events: [], players: [] };
      }
      else state.weather = null;
      if (reply && reply.transit && Array.isArray(reply.transit.rows)) state.transit = { data: reply.transit, base: Date.now() };
      else if (mode === "sample" && params.get("transit") && !state.spotify) state.transit = { data: sampleTransit(Date.now()), base: Date.now() };
      else state.transit = null;
      if ((state.transit || (mode === "sample" && params.get("clock"))) && mode === "sample") snap = { updatedAt: snap.updatedAt, events: snap.events.filter(function (e) { return e.status === "upcoming"; }), players: [] };
      planNextCheckIn(started);
      checking = false;
      state.snapshot = snap;
      dbg.askedLayout = state.display ? state.display.layout : null;
      fb.brightness = state.display ? state.display.brightness : 1;
      state.pages = Screens.buildPages(snap, Screens.rowsPerPage(fb.height), layout());
      var keep = current ? state.pages.map(function (p) { return p.key; }).indexOf(current.key) : -1;
      if (keep === -1) { state.pageIndex = 0; state.pageStarted = Date.now(); }
      else state.pageIndex = keep;
      dbg.raw = mode === "server" ? reply : { source: "built-in sample", snapshot: snap };
      renderData();
    }, function (err) {
      dbg.lastMs = Date.now() - started;
      dbg.failures++;
      dbg.failuresInRow++;
      dbg.lastError = err && err.message ? err.message : String(err);
      dbg.every = POLL_MS;
      checking = false;
      if (dbg.failuresInRow >= RESTART_AFTER_FAILURES) {
        dbg.restarts++;
        dbg.failuresInRow = 0;
        dbg.raw = null;
        boot();
        renderData();
      }
      renderStatus();
    });
  }

  /* Cuts each channel to the panel's color depth; counts lit pixels that end up black. */
  function toPanelColors() {
    var px = fb.pixels, lost = 0, lit = 0;
    for (var i = 0; i < px.length; i += 3) {
      var was = px[i] || px[i + 1] || px[i + 2], now = 0;
      for (var c = 0; c < 3; c++) {
        var b = Math.min(BIT_DEPTH, CHANNEL_BITS[c]);
        var level = px[i + c] >> (8 - b);
        px[i + c] = Math.round(level * 255 / ((1 << b) - 1));
        if (level) now = 1;
      }
      if (was) { lit++; if (!now) lost++; }
    }
    dbg.lost = lost;
    dbg.lit = lit;
  }

  /* ?update=installed|failed|error (sample mode): the update screen (board/lib/app.py shows it for
     10 s after an install, a failed one or a failed download), 10 s out of every 20 s. */
  var UPDATE_SAMPLES = {
    installed: { kind: "installed", release: 11, was: 10, files: 11, kb: 194, start: "RELOAD", startS: 6, rssi: -44, memKb: 1650 },
    failed: { kind: "failed", release: 12, now: 11, why: "restarted before its first check-in" },
    error: { kind: "error", release: 12, now: 11, why: "screens.py: fingerprint does not match" }
  };
  var SIM_STARTED = Date.now();

  /* The phone's color test (server mode: the server's display.colorTest); ?colortest=1 in sample mode shows a made-up family. */
  var SAMPLE_COLOR_TEST = { id: "green", name: "Green", shades: [[70, 230, 90], [0, 230, 40], [40, 200, 0], [0, 170, 70]], picked: 3, n: 5, count: 19 };
  function colorTestShown() {
    if (state.display && state.display.state === "colortest" && state.display.colorTest) return state.display.colorTest;
    return mode === "sample" && params.get("colortest") ? SAMPLE_COLOR_TEST : null;
  }
  function updateShown(now) {
    var u = mode === "sample" ? UPDATE_SAMPLES[params.get("update")] : null;
    if (!u) return null;
    var t = (now - SIM_STARTED) % 20000;
    return t < Screens.UPDATE_MS ? { u: u, left: Screens.UPDATE_MS - t } : null;
  }

  function tick() {
    state.frame++;
    var now = Date.now();
    if (state.pages.length > 1 && now - state.pageStarted >= pageMs()) {
      state.pageIndex = (state.pageIndex + 1) % state.pages.length;
      /* Pages keep a fixed schedule (no drift, so the phone's mirror stays in step); after a long stall, start fresh. */
      state.pageStarted = now - state.pageStarted >= 2 * pageMs() ? now : state.pageStarted + pageMs();
    }
    stepIntro(now);
    stepLife(now);
    stepAnim(now);
    fb.clear();
    var shownUpdate = updateShown(now);
    if (state.display && !state.display.on) { /* quiet hours, turned off: dark */ }
    else if (shownUpdate) Screens.drawUpdate(fb, shownUpdate.u, shownUpdate.left);
    else if (!state.snapshot) Screens.drawLoading(fb);
    else if (state.intro) {
      var it = now - state.introAt;
      if (it < (Sunrise.TICKS + 1) * Sunrise.TICK_MS) Sunrise.draw(fb, state.intro, Math.floor(it / Sunrise.TICK_MS));
    }
    else if (colorTestShown()) Screens.drawColorTest(fb, colorTestShown());
    else if (clockShown()) Screens.drawClock(fb, clockInfo(), clockNow(now), clockOffset());
    else if (weatherShown()) { var wn = weatherNow(now); Screens.drawWeather(fb, state.weather, wn.layout, wn.clock, wn.t); }
    else if (spotifyShown()) Screens.drawSpotify(fb, state.spotify.item, Screens.spotifyPosition(state.spotify.item, state.spotify.base, now), shownArt());
    else if (transitShown(now)) {
      var tr = state.transit.data, el = now - state.transit.base;
      /* One train, platform: the train it is drawing, kept from frame to frame like the board. */
      state.oneMem = tr.one && tr.one.view === "platform" ? Screens.transitOneStep(state.oneMem || null, tr, el, now) : null;
      Screens.drawTransit(fb, tr, el, lifeClock(now), state.oneMem);
    }
    else if (state.life) Life.draw(fb, state.life, lifeClock(now), state.display && state.display.lifeColor);
    else if (state.anim) Idles.draw(fb, state.anim, lifeClock(now));
    else if (!state.pages.length) Screens.drawIdle(fb, state.snapshot, state.frame);
    else Screens.drawPage(fb, state.pages[state.pageIndex], state.pageIndex, state.pages.length);
    toPanelColors();
    led.draw(Boolean(state.life));
  }

  /* ---------- debug panel ---------- */

  var $ = function (id) { return document.getElementById(id); };
  function time(d) { return d ? d.toLocaleTimeString() : "never"; }
  function par(n) { return n == null ? "" : n < 0 ? String(n) : n === 0 ? "E" : "+" + n; }

  function fillKv(id, rows) {
    var dl = $(id);
    dl.textContent = "";
    rows.forEach(function (r) {
      var div = document.createElement("div");
      var dt = document.createElement("dt");
      var dd = document.createElement("dd");
      dt.textContent = r[0];
      dd.textContent = r[1];
      if (r[2]) dd.className = r[2];
      div.appendChild(dt);
      div.appendChild(dd);
      dl.appendChild(div);
    });
  }

  function fillTable(id, head, rows) {
    var table = $(id);
    table.textContent = "";
    var tr = document.createElement("tr");
    head.forEach(function (h) { var th = document.createElement("th"); th.scope = "col"; th.textContent = h; tr.appendChild(th); });
    table.appendChild(tr);
    if (!rows.length) {
      var empty = document.createElement("tr"), td = document.createElement("td");
      td.colSpan = head.length;
      td.textContent = "None";
      empty.appendChild(td);
      table.appendChild(empty);
    }
    rows.forEach(function (cells) {
      var row = document.createElement("tr");
      cells.forEach(function (c) {
        var td = document.createElement("td");
        if (c && c.node) td.appendChild(c.node);
        else td.textContent = c == null ? "" : String(c);
        if (c && c.className) td.className = c.className;
        row.appendChild(td);
      });
      table.appendChild(row);
    });
  }

  function swatch(color, text) {
    var span = document.createElement("span"), sw = document.createElement("span");
    sw.className = "swatch";
    if (color) sw.style.background = "rgb(" + color.join(",") + ")";
    span.appendChild(sw);
    span.appendChild(document.createTextNode(text));
    return { node: span };
  }

  /* Every second: board, connection timing and what is on screen. */
  function ago(ms) { return ms == null ? "never" : Math.round(ms / 1000) + " s ago"; }
  function secs(ms) { return ms == null ? "-" : Math.round(ms / 1000) + " s"; }
  function duration(s) { return s < 120 ? s + " s" : Math.round(s / 60) + " min"; }

  function renderPythonStatus() {
    var st = py.status && py.status.status;
    if (!st) {
      fillKv("dbg-board", [["Python board", py.error || "connecting to " + PY_URL, py.error ? "bad" : "warn"]]);
      fillKv("dbg-connection", []);
      fillKv("dbg-page", []);
      return;
    }
    var fellBack = st.askedLayout && LAYOUTS_SUPPORTED.indexOf(st.askedLayout) === -1;
    fillKv("dbg-board", [
      ["Software", st.firmware + " (the board's Python code, running on the laptop)"],
      ["Reachable", py.error || "yes, " + PY_URL, py.error ? "bad" : "ok"],
      ["Same as browser", py.compared ? py.matched + " of " + py.compared + " frames identical" + (py.lastDiff ? "; last difference: " + py.lastDiff : "")
        : "waiting for a frame", py.compared && py.matched === py.compared ? "ok" : py.compared ? "bad" : "warn"],
      ["Layout asked for", st.askedLayout ? st.askedLayout + (fellBack ? ": not in this version, showing Scores" : "") : "none yet", fellBack ? "warn" : ""],
      ["Running for", duration(Math.round(st.uptimeMs / 1000))],
      ["Restarts", st.restarts + " (after " + st.restartAfter + " failed check-ins in a row)", st.restarts ? "warn" : ""],
      ["Last drawing took", st.lastDrawMs == null ? "-" : st.lastDrawMs + " ms on the laptop (the S3 will be slower)"],
      ["Color depth", BIT_DEPTH + " bits"],
      ["Dim pixels lost", dbg.lit ? dbg.lost + " of " + dbg.lit + " lit pixels go black at this brightness" : "none lit", dbg.lost ? "warn" : "ok"]
    ]);
    fillKv("dbg-connection", [
      ["Source", "Python board on the laptop" + (py.status.networkDown ? " (network cut for testing)" : ""), py.status.networkDown ? "bad" : ""],
      ["Server", py.status.server + (py.status.tick ? " (moving sample rounds)" : "")],
      ["Check-in every", secs(st.checkinEveryMs)],
      ["Last check-in", ago(st.lastOkAgoMs), st.lastOkAgoMs == null ? "warn" : "ok"],
      ["Took", st.lastCheckinMs == null ? "-" : st.lastCheckinMs + " ms"],
      ["Next check-in", "in " + secs(st.nextCheckinInMs)],
      ["Successful", String(st.checkIns)],
      ["Failed", st.failures + " (" + st.failuresInRow + " in a row)", st.failures ? "bad" : ""],
      ["Last problem", st.lastError || "none", st.lastError ? "bad" : ""],
      ["Data updated", state.snapshot && state.snapshot.updatedAt ? new Date(state.snapshot.updatedAt).toLocaleTimeString() : "not yet"]
    ]);
    var page = null;
    if (st.pageKey && state.snapshot) {
      Screens.buildPages(state.snapshot, Screens.rowsPerPage(fb.height), st.layout).forEach(function (p) { if (p.key === st.pageKey) page = p; });
    }
    var what = st.screen === "loading" ? "dark until the first check-in" : st.screen === "intro" || st.screen === "intro_black" ? "the sunrise (start-up)" : st.screen === "off" ? "nothing (board off)"
      : st.screen === "idle" ? "idle screen (nobody followed is at a live event)"
      : st.screen === "spotify" ? spotifyText(py.status.reply && py.status.reply.spotify && py.status.reply.spotify.item)
      : st.screen === "transit" ? "MBTA arrivals (Transit state)"
      : st.screen === "clock" ? "the clock (Clock state)"
      : st.screen === "weather" ? "weather: " + (st.weather || "")
      : st.screen === "anim" ? "idle animation: " + (st.anim ? st.anim[0] + ", step " + st.anim[2] : "")
      : page ? describe(page) : st.pageKey;
    fillKv("dbg-page", [
      ["Layout", st.layout],
      ["Page", st.pageCount ? (st.pageIndex + 1) + " of " + st.pageCount : "none"],
      ["Showing", what],
      ["Next page in", st.nextPageInMs == null ? "stays" : secs(st.nextPageInMs)]
    ]);
  }

  function renderStatus() {
    if (mode === "python") { renderPythonStatus(); renderDisplay(); return; }
    var up = Math.round((Date.now() - dbg.bootedAt) / 1000);
    var asked = dbg.askedLayout;
    var fellBack = asked && LAYOUTS_SUPPORTED.indexOf(asked) === -1;
    fillKv("dbg-board", [
      ["Software", FIRMWARE + " (browser version of the S3 code)"],
      ["Layouts it has", "Scores, Highlights, One list, Results, idle (disc and basket, Game of Life, night sky, digital rain, warp, aquarium, campfire, snake, maze, ants), the sunrise at start-up"],
      ["Layout asked for", asked ? asked + (fellBack ? ": not in this version, showing Scores" : "") : "none yet", fellBack ? "warn" : ""],
      ["Demo mode", dbg.raw && dbg.raw.demo ? "on: made-up rounds" : "off", dbg.raw && dbg.raw.demo ? "warn" : ""],
      ["Running for", up < 120 ? up + " s" : Math.round(up / 60) + " min"],
      ["Restarts", dbg.restarts + " (after " + RESTART_AFTER_FAILURES + " failed check-ins in a row)", dbg.restarts ? "warn" : ""],
      ["Color depth", BIT_DEPTH + " bits (" + (1 << Math.min(BIT_DEPTH, 5)) + " red/blue levels, " + (1 << BIT_DEPTH) + " green)"],
      ["Dim pixels lost", dbg.lit ? dbg.lost + " of " + dbg.lit + " lit pixels go black at this brightness" : "none lit", dbg.lost ? "warn" : "ok"]
    ]);
    var secs = Math.max(0, Math.round((dbg.nextAt - Date.now()) / 1000));
    fillKv("dbg-connection", [
      ["Source", mode === "server" ? "Server (like the real board)" : "Built-in sample data" + (params.get("source") === "sample" ? " (?source=sample)" : " (no server token saved)")],
      ["Server", mode === "server" ? ServerSource.config().url : "none"],
      ["Check-in every", (dbg.every || POLL_MS) / 1000 + " s" + (dbg.every && dbg.every < POLL_MS ? " (the server asked)" : "")],
      ["Last check-in", time(dbg.lastOk), dbg.lastOk ? "ok" : "warn"],
      ["Took", dbg.lastMs == null ? "-" : dbg.lastMs + " ms"],
      ["Next check-in", "in " + secs + " s"],
      ["Successful", String(dbg.checkIns)],
      ["Failed", dbg.failures + " (" + dbg.failuresInRow + " in a row)", dbg.failures ? "bad" : ""],
      ["Last problem", dbg.lastError || "none", dbg.lastError ? "bad" : ""],
      ["Data updated", state.snapshot && state.snapshot.updatedAt ? new Date(state.snapshot.updatedAt).toLocaleTimeString() : "not yet"]
    ]);
    renderDisplay();
    var page = state.pages[state.pageIndex];
    var what = !state.snapshot ? "dark until the first check-in"
      : state.intro ? "the sunrise (start-up)"
      : state.display && !state.display.on ? "nothing (board off)"
      : spotifyShown() ? spotifyText(state.spotify.item)
      : transitShown(Date.now()) ? transitText(transitRows(Date.now()))
      : !page ? "idle screen (nobody followed is at a live event)"
      : describe(page);
    var left = page ? Math.max(0, Math.round((pageMs() - (Date.now() - state.pageStarted)) / 1000)) : 0;
    fillKv("dbg-page", [
      ["Layout", layout()],
      ["Page", state.pages.length ? (state.pageIndex + 1) + " of " + state.pages.length : "none"],
      ["Showing", what],
      ["Next page in", state.pages.length > 1 ? left + " s" : "stays"]
    ]);
  }

  /* Display settings from the phone, as last received. */
  function renderDisplay() {
    var d = state.display;
    fillKv("dbg-display", d ? [
      ["Board", d.on ? "on" : "off (quiet hours)", d.on ? "ok" : "warn"],
      ["Brightness", Math.round(d.brightness * 100) + "%"],
      ["Seconds per page", d.pageSeconds + " s"],
      ["Layout", d.layout],
      ["Quiet hours now", d.quiet ? "yes" : "no"]
    ] : [
      ["Board", "on"], ["Brightness", "100% (default)"], ["Seconds per page", DEFAULT_PAGE_MS / 1000 + " s (default)"]
    ]);
  }

  /* ---------- ?source=python: the board's Python code, running on the laptop ---------- */

  var py = { status: null, version: null, seq: -1, compared: 0, matched: 0, lastDiff: null, error: null, busy: false };
  var ref = new Framebuffer(128, 64, FONT_3X5);

  function pyGet(path) {
    return fetch(PY_URL + path, { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    });
  }

  function unreachable() {
    py.error = "cannot reach " + PY_URL + ". Start it: python3 board/tools/run_on_laptop.py";
  }

  /* Draws the same screen with the browser code and compares it with the Python board's pixels. */
  function compareFrame(f, got) {
    if (f.screen !== "loading" && f.screen !== "off" && f.dataVersion !== py.version) return; /* data not here yet */
    ref.brightness = f.brightness;
    ref.clear();
    var snap = state.snapshot;
    if (f.screen === "loading") Screens.drawLoading(ref);
    else if (f.screen === "intro" && f.intro) Sunrise.draw(ref, Sunrise.make(f.intro[0]), f.intro[1]);
    else if (f.screen === "intro_black") { /* black between the sunrise and the board state */ }
    else if (f.screen === "spotify" && f.spotify) {
      if (f.spotify[2] && (!py.art || py.art.id !== f.spotify[2])) { loadPyArt(); return; }  /* cover not here yet */
      Screens.drawSpotify(ref, f.spotify[0], f.spotify[1], f.spotify[2] ? py.art : null);
    }
    else if (f.screen === "clock" && f.clock) Screens.drawClock(ref, f.clock[0], f.clock[1], f.clock[2]);
    else if (f.screen === "weather" && f.weather && py.status && py.status.reply) Screens.drawWeather(ref, py.status.reply.weather, f.weather[0], f.weather[1], f.weather[2]);
    else if (f.screen === "transit" && f.transit) Screens.drawTransit(ref, f.transit[0], f.transit[1], f.transit[2], f.transit.length > 3 ? f.transit[3] : undefined);
    else if (f.screen === "life" && f.life) Life.draw(ref, Life.advance(Life.start(f.life[0]), f.life[1]), f.life[2], f.life[3]);
    else if (f.screen === "anim" && f.anim) Idles.draw(ref, Idles.make(f.anim[0], f.anim[1]).advance(f.anim[2]), f.anim[3]);
    else if (f.screen === "idle") Screens.drawIdle(ref, snap, f.frame);
    else if (f.screen === "page") {
      var pages = Screens.buildPages(snap, Screens.rowsPerPage(ref.height), py.status ? py.status.status.layout : "events");
      var p = pages[f.pageIndex];
      if (!p || p.key !== f.pageKey || pages.length !== f.pageCount) {
        py.compared++;
        py.lastDiff = "different pages (Python " + f.pageKey + ", browser " + (p ? p.key : "none") + ")";
        return;
      }
      Screens.drawPage(ref, p, f.pageIndex, pages.length);
    }
    var diff = 0, first = -1;
    for (var i = 0; i < got.length; i++) if (got[i] !== ref.pixels[i]) { diff++; if (first < 0) first = i; }
    py.compared++;
    if (!diff) py.matched++;
    else {
      var px = Math.floor(first / 3);
      py.lastDiff = diff + " values differ on the " + f.screen + " screen, first at x=" + (px % 128) + " y=" + Math.floor(px / 128);
    }
  }

  var pyArtBusy = false;
  function loadPyArt() {
    if (pyArtBusy) return;
    pyArtBusy = true;
    pyGet("/art").then(function (a) { pyArtBusy = false; py.art = a ? ServerSource.decodeArt(a) : null; },
      function () { pyArtBusy = false; });
  }

  function pollFrame() {
    if (py.busy) return;
    py.busy = true;
    pyGet("/frame").then(function (f) {
      py.busy = false;
      py.error = null;
      var got = new Uint8ClampedArray(fb.pixels.length);
      for (var i = 0; i < got.length; i++) got[i] = parseInt(f.pixels.substr(i * 2, 2), 16);
      if (f.seq !== py.seq) { py.seq = f.seq; compareFrame(f, got); }
      fb.pixels.set(got);
      toPanelColors();
      led.draw(f.screen === "life");
    }, function () { py.busy = false; unreachable(); });
  }

  function pollStatus() {
    pyGet("/status").then(function (s) {
      py.error = null;
      py.status = s;
      if (s.dataVersion !== py.version || !s.reply !== !dbg.raw) {
        py.version = s.dataVersion;
        state.snapshot = s.reply ? s.reply.snapshot : null;
        state.display = s.reply ? s.reply.display : null;
        dbg.raw = s.reply;
        renderData();
      } else renderStatus();
    }, function () { unreachable(); renderStatus(); });
  }

  /* After each check-in: events, players and the raw reply. */
  function renderData() {
    var snap = state.snapshot || { events: [], players: [] };
    var events = {};
    snap.events.forEach(function (e) { events[e.id] = e; });
    fillTable("dbg-events", ["Event", "Status", "Round", "Leaders", "Starts"], snap.events.map(function (e) {
      var leaders = e.leaders ? Object.keys(e.leaders).map(function (d) {
        var l = e.leaders[d];
        return d + ": " + l.name + " " + par(l.toPar);
      }).join(", ") : "";
      var round = e.roundLabel || (e.round ? "R" + e.round + (e.totalRounds ? "/" + e.totalRounds : "") : "");
      return [swatch(e.color, e.name + (e.code ? " (" + e.code + ")" : "")), e.status, round, leaders, e.startDate || ""];
    }));
    fillTable("dbg-players", ["Player", "Event", "Div", "Place", "Total", "Round", "Thru", "Status", "Last hole", "Holes (strokes - par)"],
      snap.players.map(function (p) {
        var ev = events[p.eventId];
        var lh = p.lastHole && p.holes && p.pars && p.holes[p.lastHole - 1] != null
          ? "H" + p.lastHole + ": " + p.holes[p.lastHole - 1] + " on par " + p.pars[p.lastHole - 1] : "";
        var holes = p.holes && p.pars ? p.holes.map(function (h, i) {
          return h == null ? "." : (h - p.pars[i] === 0 ? "0" : h - p.pars[i] > 0 ? "+" + (h - p.pars[i]) : String(h - p.pars[i]));
        }).join(" ") : "";
        return [p.name + " (#" + p.id + ")", swatch(ev && ev.color, ev ? (ev.code || ev.name) : p.eventId), p.division || "",
          (p.tied && p.place < 100 ? "T" : "") + (p.place == null ? "" : p.place), par(p.toPar), par(p.roundToPar), p.thru,
          p.status, lh, { node: document.createTextNode(holes), className: "holes" }];
      }));
    $("dbg-raw").textContent = dbg.raw ? JSON.stringify(dbg.raw, null, 2) : "Nothing received since the last restart.";
    renderStatus();
  }

  boot();
  if (mode === "python") {
    renderStatus();
    pollStatus();
    setInterval(pollFrame, FRAME_MS);
    setInterval(pollStatus, 1000);
  } else {
    renderStatus();
    checkIn();
    setInterval(function () { if (!checking && !state.intro && Date.now() >= dbg.nextAt) checkIn(); }, 100);
    setInterval(tick, FRAME_MS);
    setInterval(renderStatus, 1000);
  }
})();
