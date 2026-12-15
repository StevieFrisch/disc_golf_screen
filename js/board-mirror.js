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
    if (page.kind === "event") return page.event.name + (page.division ? " " + page.division : "") +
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

    function draw() {
      if (!view) return;
      frame++;
      fb.clear();
      var d = view.display, at = null, screen;
      fb.brightness = d.brightness;
      if (!d.on) screen = "off";
      else {
        at = where();
        if (!at) {
          screen = "idle";
          Screens.drawIdle(fb, view.snapshot, frame);
        } else {
          screen = "page";
          Screens.drawPage(fb, pages[at.index], at.index, pages.length);
        }
      }
      toPanelColors(fb.pixels);
      led.draw();
      if (opts.onFrame) {
        opts.onFrame({
          view: view, pages: pages, screen: screen,
          index: at ? at.index : -1, page: at ? pages[at.index] : null,
          nextInMs: at ? at.nextInMs : null, following: at ? at.following : false
        });
      }
    }

    refresh();
    setInterval(function () { if (document.visibilityState === "visible") refresh(); }, POLL_MS);
    setInterval(draw, 100);
    return { refresh: refresh };
  }

  return { start: start, describe: describe };
})();
