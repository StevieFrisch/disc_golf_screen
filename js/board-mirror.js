/*
 * Live mirror of the real board, for the phone settings page ("Board now") and the full mirror
 * page (/s/<token>/board). Plain browser script (lives in js/ so wrangler can serve it as text),
 * served at /s/<token>/js/mirror.js;
 * needs font.js, display.js and screens.js (the board's own drawing code) loaded first.
 *
 * How it works: every 15 s it asks the server for /s/<token>/api/view, which is exactly what the
 * board gets at its check-in, plus what the board reported about itself (the page on screen and
 * how long it had been up, at its last check-in). It then draws that page with the board's code
 * and moves on by seconds per page, like the board does. The board never sends pixels, so this
 * rebuilds the screen: the same pixels as long as the board runs current software.
 *
 *   var m = BoardMirror.start({ canvas, base: "/s/<token>", onFrame(info), onView(view) });
 *   m.refresh();   // ask again now (after a settings change)
 */
var BoardMirror = (function () {
  var POLL_MS = 15000;

  /* One line describing a page of any layout. */
  function describe(page) {
    if (page.kind === "event" || page.kind === "big") return page.event.name + (page.division ? " " + page.division : "") +
      (page.parts > 1 ? ", part " + (page.part + 1) + " of " + page.parts : "");
    if (page.kind === "highlight") return page.featured.name + " at " + page.event.name;
    if (page.kind === "results") return (page.event.status === "complete" || page.event.finished ? "Final results: " : "Results after round " + page.rounds + ": ") +
      page.event.name + (page.division ? " " + page.division : "") + (page.parts > 1 ? ", part " + (page.part + 1) + " of " + page.parts : "");
    return "One list: " + page.rows.map(function (r) { return r.player.name; }).join(", ");
  }

  /* Colors as the panels show them: 5 bits per color (the board's BIT_DEPTH). */
  function toPanelColors(px) {
    for (var i = 0; i < px.length; i++) px[i] = Math.round((px[i] >> 3) * 255 / 31);
  }

  function start(opts) {
    var fb = new Framebuffer(128, 64, FONT_3X5);
    var led = new LedRenderer(opts.canvas, fb);
    var view = null, pages = [], clockOffset = 0, ownStart = Date.now(), frame = 0;
    var life = null, lifeSeed = null, lifeTicks = 0;  /* Game of Life: the run being shown, ticks since it started */

    /*
     * The Game of Life the board shows: rebuilt from the "life:<seed>:<tick>" it reported at its
     * last check-in, moved on by one tick per Life.TICK_MS. Without a recent report the mirror
     * runs its own, with the next of Life.SEEDS every 10 minutes of server time.
     */
    function lifeNow(serverNow) {
      var st = view.status, seed, target;
      var m = st && st.page ? /^life:(\d+):(\d+)$/.exec(st.page) : null;
      var since = m && st.lastSeen && st.pageAge != null ? serverNow - (Date.parse(st.lastSeen) - st.pageAge) : -1;
      if (m && since >= 0 && since < 15 * 60000) {
        seed = Number(m[1]);
        target = Number(m[2]) + Math.floor(since / Life.TICK_MS);
      } else {
        var slot = Math.floor(serverNow / 600000);
        seed = Life.seedFor(slot);
        target = Math.floor((serverNow - slot * 600000) / Life.TICK_MS);
      }
      if (!life || lifeSeed !== seed || lifeTicks > target + 50) {
        life = Life.start(seed);
        lifeSeed = seed;
        lifeTicks = 0;
      }
      if (target > lifeTicks) { Life.advance(life, target - lifeTicks); lifeTicks = target; }
      return life;
    }

    /*
     * Another idle animation (js/idles.js), rebuilt the same way from the "anim:<name>:<seed>:<tick>"
     * the board reported, moved on by one tick per Idles.TICK_MS; without a recent report for this
     * animation the mirror runs its own, with a new seed every 10 minutes of server time.
     */
    var anim = null, animKey = null, animTicks = 0;
    function animNow(name, serverNow) {
      var st = view.status, seed, target;
      var m = st && st.page ? /^anim:([a-z]+):(\d+):(\d+)$/.exec(st.page) : null;
      var since = m && m[1] === name && st.lastSeen && st.pageAge != null ? serverNow - (Date.parse(st.lastSeen) - st.pageAge) : -1;
      if (since >= 0 && since < 15 * 60000) {
        seed = Number(m[2]);
        target = Number(m[3]) + Math.floor(since / Idles.TICK_MS);
      } else {
        var slot = Math.floor(serverNow / 600000);
        seed = (slot % 4294967295) + 1;
        target = Math.floor((serverNow - slot * 600000) / Idles.TICK_MS);
      }
      var key = name + ":" + seed;
      if (!anim || animKey !== key || animTicks > target + 50) {
        anim = Idles.make(name, seed);
        animKey = key;
        animTicks = 0;
      }
      if (target > animTicks) { anim.advance(target - animTicks); animTicks = target; }
      return anim;
    }

    /* The album cover the song names, downloaded once per album (like the board); none while it loads. */
    var cover = null, coverBusy = null, coverFailed = null;
    function coverFor(sp) {
      if (!sp.art) return null;
      if (cover && cover.id === sp.art) return cover;
      if (coverBusy !== sp.art && !(coverFailed && coverFailed[0] === sp.art && Date.now() - coverFailed[1] < 60000)) {
        var id = coverBusy = sp.art;
        fetch(opts.base + "/api/art?id=" + encodeURIComponent(id), { cache: "no-store" }).then(function (r) {
          if (!r.ok) throw new Error("HTTP " + r.status);
          return r.json();
        }).then(function (a) {
          var raw = atob(a.pixels), index = new Uint8Array(raw.length);
          for (var i = 0; i < raw.length; i++) index[i] = raw.charCodeAt(i);
          cover = { id: a.id, size: a.size, palette: a.palette, index: index };
          coverBusy = null;
        }).catch(function () { coverBusy = null; coverFailed = [id, Date.now()]; });
      }
      return null;
    }

    function refresh() {
      return fetch(opts.base + "/api/view", { cache: "no-store" }).then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      }).then(function (v) {
        view = v;
        clockOffset = Date.parse(v.serverTime) - Date.now();
        pages = Screens.buildPages(v.snapshot, Screens.rowsPerPage(64), v.display.layout);
        if (opts.onView) opts.onView(v, pages);
      }, function (err) {
        if (opts.onError) opts.onError(err);
      });
    }

    /* Which page the board is on, and since when: from the page it reported at its last
       check-in, moved on by seconds per page. Without a report the mirror cycles on its own. */
    function where() {
      var ms = view.display.pageSeconds * 1000;
      if (!pages.length) return null;
      var st = view.status, start = ownStart, first = 0, following = false;
      if (st && st.page && st.lastSeen && st.pageAge != null) {
        for (var i = 0; i < pages.length; i++) {
          if (pages[i].key === st.page) {
            first = i;
            start = Date.parse(st.lastSeen) - st.pageAge - clockOffset;
            following = true;
          }
        }
      }
      var elapsed = Math.max(0, Date.now() - start);
      return {
        index: (first + Math.floor(elapsed / ms)) % pages.length,
        nextInMs: ms - (elapsed % ms),
        following: following
      };
    }

    var oneMem = null;  /* one train, platform view: the train being drawn (Screens.transitOneStep) */

    function draw() {
      if (!view) return;
      frame++;
      fb.clear();
      var d = view.display, at = null, screen, shownLife = null, shownAnim = null, shownWeather = null;
      fb.brightness = d.brightness;
      if (!d.on) screen = "off";
      else {
        at = where();
        if (d.state === "colortest" && d.colorTest && Screens.drawColorTest) {
          /* The phone's color test (server/src/palette.js): one color family's 4 shades. */
          at = null;
          screen = "colortest";
          Screens.drawColorTest(fb, d.colorTest);
        } else if (!at && d.state === "clock" && d.clock && Screens.drawClock) {
          /* Clock state: the board's clock, from the server's time like the board. */
          screen = "clock";
          Screens.drawClock(fb, d.clock, Date.now() + clockOffset, d.utcOffset || 0);
        } else if (!at && d.state === "weather" && view.weather && Screens.drawWeather) {
          /* Weather state: the page and the scene's frame from the server's time of day, like the board. */
          screen = "weather";
          var wms = (((Date.now() + clockOffset) % 86400000) + 86400000) % 86400000;
          var wl = Screens.weatherPage(view.weather, wms, d.pageSeconds * 1000) || "now";
          shownWeather = wl;
          Screens.drawWeather(fb, view.weather, wl, Screens.WEATHER_CLOCK.indexOf(wl) !== -1 && typeof Life !== "undefined" ? Life.clockText(Date.now() + clockOffset, d.utcOffset) : "", wl === "scene" ? Math.floor(wms / 100) : 0);
        } else if (!at && view.spotify && view.spotify.item && Screens.drawSpotify) {
          /* Spotify state: the song where it is now (Spotify's reading moved on by the time since, whole seconds like the board). */
          screen = "spotify";
          var sp = view.spotify.item;
          var pos = Screens.spotifyPosition(sp, Date.parse(view.spotify.readAt), Date.now() + clockOffset);
          Screens.drawSpotify(fb, sp, pos, coverFor(sp));
        } else if (!at && view.transit && Screens.drawTransit &&
            Screens.transitRows(view.transit, Date.now() + clockOffset - Date.parse(view.serverTime)).length) {
          /* Transit state: the MBTA arrivals counted down from the reply's time, like the board. */
          screen = "transit";
          var nowS = Date.now() + clockOffset;
          var tel = nowS - Date.parse(view.serverTime);
          /* One train, platform: the train it is drawing, kept from frame to frame like the board. */
          oneMem = view.transit.one && view.transit.one.view === "platform" && Screens.transitOneStep ? Screens.transitOneStep(oneMem, view.transit, tel, Date.now()) : null;
          Screens.drawTransit(fb, view.transit, tel, typeof Life !== "undefined" ? Life.clockText(nowS, d.utcOffset) : "", oneMem);
        } else if (!at) {
          screen = "idle";
          if (d.idle === "life" && typeof Life !== "undefined") {
            var serverNow = Date.now() + clockOffset;
            shownLife = lifeNow(serverNow);
            Life.draw(fb, shownLife, Life.clockText(serverNow, d.utcOffset), d.lifeColor);
          } else if (typeof Idles !== "undefined" && Idles.NAMES.indexOf(d.idle) !== -1 && typeof Life !== "undefined") {
            var serverNow2 = Date.now() + clockOffset;
            shownAnim = animNow(d.idle, serverNow2);
            Idles.draw(fb, shownAnim, Life.clockText(serverNow2, d.utcOffset));
          } else {
            Screens.drawIdle(fb, view.snapshot, frame);
          }
        } else {
          screen = "page";
          Screens.drawPage(fb, pages[at.index], at.index, pages.length);
        }
      }
      toPanelColors(fb.pixels);
      led.draw(Boolean(shownLife));
      if (opts.onFrame) {
        opts.onFrame({
          view: view, pages: pages, screen: screen,
          spotify: screen === "spotify" ? view.spotify.item : null,
          transit: screen === "transit" ? Screens.transitRows(view.transit, Date.now() + clockOffset - Date.parse(view.serverTime)) : null,
          life: shownLife ? { seed: shownLife.seed, tick: shownLife.tick, gen: shownLife.gen, fading: shownLife.fade >= 0 } : null,
          anim: shownAnim ? { name: d.idle, seed: shownAnim.seed, tick: shownAnim.tick } : null,
          weather: shownWeather,
          index: at ? at.index : -1, page: at ? pages[at.index] : null,
          nextInMs: at ? at.nextInMs : null, following: at ? at.following : false
        });
      }
    }

    /* As often as the board checks in: every few seconds while it shows Spotify, else every POLL_MS. */
    function later() {
      var fast = view && view.display && view.display.checkinSeconds;
      setTimeout(function () {
        (document.visibilityState === "visible" ? refresh() : Promise.resolve()).then(later, later);
      }, typeof fast === "number" && fast >= 5 ? fast * 1000 : POLL_MS);
    }
    refresh().then(later, later);
    setInterval(draw, 100);
    return { refresh: refresh };
  }

  return { start: start, describe: describe };
})();
