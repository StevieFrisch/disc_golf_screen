/*
 * Board-only page (board.html): the scoreboard running on its own, nothing else on screen.
 *
 * It behaves like the real board:
 * - If the simulator's "Local server" mode has a board token saved in this browser, it checks
 *   in with that server every 60 s (like the board) and follows the phone settings: layout,
 *   brightness, seconds per page, quiet hours and which players are on the board.
 * - Otherwise it runs on the built-in sample data (no network), Scores layout, full brightness.
 * Optional address extras, for the owner only: ?source=sample or ?source=server, and
 * ?layout=events|highlights|list for sample mode.
 *
 * Under the board, an always-open debug panel shows what the board received: connection and
 * check-in times, the display settings, the page on screen, events, players and the raw
 * reply. The board token is never shown.
 */
(function () {
  var params = new URLSearchParams(location.search);
  var serverCfg = ServerSource.config();
  var mode = params.get("source") === "sample" ? "sample"
    : params.get("source") === "server" || serverCfg.token ? "server" : "sample";
  var sampleLayout = ["events", "highlights", "list"].indexOf(params.get("layout")) !== -1 ? params.get("layout") : "events";

  var POLL_MS = mode === "server" ? 60000 : 4000;  /* the real board checks in about once a minute */
  var SAMPLE_PAGE_MS = 8000;

  var canvas = document.getElementById("board");
  var fb = new Framebuffer(128, 64, FONT_3X5);
  var led = new LedRenderer(canvas, fb);
  var source = mode === "server" ? ServerSource : ScoreSource;

  var state = { snapshot: null, display: null, pages: [], pageIndex: 0, pageStarted: Date.now(), frame: 0, layout: null };
  var dbg = { checkIns: 0, failures: 0, lastTry: null, lastOk: null, lastError: null, nextAt: Date.now(), raw: null };

  function pageMs() { return state.display ? state.display.pageSeconds * 1000 : SAMPLE_PAGE_MS; }
  function layout() { return state.display && state.display.layout ? state.display.layout : sampleLayout; }

  function refresh() {
    dbg.lastTry = new Date();
    dbg.nextAt = Date.now() + POLL_MS;
    source.fetchSnapshot().then(function (snap) {
      dbg.checkIns++;
      dbg.lastOk = new Date();
      dbg.lastError = null;
      var current = state.pages[state.pageIndex];
      state.snapshot = snap;
      var reply = mode === "server" ? ServerSource.lastReply() : null;
      state.display = reply ? reply.display : null;
      fb.brightness = state.display ? state.display.brightness : 1;
      state.pages = Screens.buildPages(snap, Screens.rowsPerPage(fb.height), layout());
      var keep = current ? state.pages.map(function (p) { return p.key; }).indexOf(current.key) : -1;
      if (keep === -1) { state.pageIndex = 0; state.pageStarted = Date.now(); }
      else state.pageIndex = keep;
      dbg.raw = mode === "server" ? ServerSource.lastReply() : { source: "built-in sample", snapshot: snap };
      renderData();
    }, function (err) {
      /* Like the board: keep showing the last scores and try again at the next check-in. */
      dbg.failures++;
      dbg.lastError = err && err.message ? err.message : String(err);
      renderStatus();
    });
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

  /* Every second: connection timing and what is on screen. */
  function renderStatus() {
    var secs = Math.max(0, Math.round((dbg.nextAt - Date.now()) / 1000));
    fillKv("dbg-connection", [
      ["Source", mode === "server" ? "Server (like the real board)" : "Built-in sample data (no server token saved)"],
      ["Server", mode === "server" ? ServerSource.config().url : "none"],
      ["Check-in every", POLL_MS / 1000 + " s"],
      ["Last check-in", time(dbg.lastOk), dbg.lastOk ? "ok" : "warn"],
      ["Next check-in", "in " + secs + " s"],
      ["Successful", String(dbg.checkIns)],
      ["Failed", String(dbg.failures), dbg.failures ? "bad" : ""],
      ["Last problem", dbg.lastError || "none", dbg.lastError ? "bad" : ""],
      ["Data updated", state.snapshot && state.snapshot.updatedAt ? new Date(state.snapshot.updatedAt).toLocaleTimeString() : "not yet"]
    ]);
    var d = state.display;
    fillKv("dbg-display", d ? [
      ["Board", d.on ? "on" : "off (quiet hours)", d.on ? "ok" : "warn"],
      ["Brightness", Math.round(d.brightness * 100) + "%"],
      ["Seconds per page", d.pageSeconds + " s"],
      ["Layout", d.layout],
      ["Quiet hours now", d.quiet ? "yes" : "no"]
    ] : [
      ["Board", "on"], ["Brightness", "100% (sample default)"], ["Seconds per page", SAMPLE_PAGE_MS / 1000 + " s"],
      ["Layout", sampleLayout + " (sample default or ?layout=)"]
    ]);
    var page = state.pages[state.pageIndex];
    var what = !state.snapshot ? "loading screen"
      : state.display && !state.display.on ? "nothing (board off)"
      : !page ? "idle screen (nobody followed is at a live event)"
      : page.kind === "event" ? page.event.name + (page.division ? " " + page.division : "") + (page.parts > 1 ? ", part " + (page.part + 1) + " of " + page.parts : "")
      : page.kind === "highlight" ? "featuring " + page.featured.name
      : "list page";
    var left = page ? Math.max(0, Math.round((pageMs() - (Date.now() - state.pageStarted)) / 1000)) : 0;
    fillKv("dbg-page", [
      ["Layout", layout()],
      ["Page", state.pages.length ? (state.pageIndex + 1) + " of " + state.pages.length : "none"],
      ["Showing", what],
      ["Next page in", state.pages.length > 1 ? left + " s" : "stays"]
    ]);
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
    $("dbg-raw").textContent = JSON.stringify(dbg.raw, null, 2);
    renderStatus();
  }

  function tick() {
    state.frame++;
    if (state.pages.length > 1 && Date.now() - state.pageStarted >= pageMs()) {
      state.pageIndex = (state.pageIndex + 1) % state.pages.length;
      state.pageStarted = Date.now();
    }
    fb.clear();
    if (state.display && !state.display.on) { /* quiet hours, turned off: dark */ }
    else if (!state.snapshot) Screens.drawLoading(fb);
    else if (!state.pages.length) Screens.drawIdle(fb, state.snapshot, state.frame);
    else Screens.drawPage(fb, state.pages[state.pageIndex], state.pageIndex, state.pages.length);
    led.draw();
  }

  renderStatus();
  refresh();
  setInterval(refresh, POLL_MS);
  setInterval(tick, 100);
  setInterval(renderStatus, 1000);
})();
