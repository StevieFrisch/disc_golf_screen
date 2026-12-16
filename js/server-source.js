/*
 * Server data source: makes the simulator behave like the real board.
 *
 * It checks in with the server (server/) exactly the way the board will:
 *   GET <server>/api/board?fw=simulator   with header  Authorization: Bearer <BOARD_TOKEN>
 * and gets back { v, serverTime, source, display, snapshot }. fetchSnapshot() returns the
 * snapshot (same shape as js/data-source.js); lastReply() has the rest, such as
 * display.on, display.brightness and display.pageSeconds from the phone settings page.
 *
 * Only used when "Local server" is picked on the page, so the simulator still works from
 * file:// with the built-in sample data and no network.
 *
 * Local testing extras (server must run with DEV=1):
 *   tick: before each check-in, POST /dev/tick to move the server's sample rounds forward,
 *         because a local server does not run its every-minute job on its own.
 *   setScenario(id): POST /dev/scenario?id=multi|single|idle
 */
var ServerSource = (function () {
  var STORE_KEY = "scoreboard.server";
  var config = { url: "http://127.0.0.1:8787", token: "", tick: true };
  var last = null;

  try {
    var saved = JSON.parse(localStorage.getItem(STORE_KEY) || "{}");
    if (saved && typeof saved === "object") {
      if (typeof saved.url === "string" && saved.url) config.url = saved.url;
      if (typeof saved.token === "string") config.token = saved.token;
      if (typeof saved.tick === "boolean") config.tick = saved.tick;
    }
  } catch (e) { /* storage unavailable: keep defaults */ }

  function base() {
    return config.url.replace(/\/+$/, "");
  }

  function reachError() {
    return new Error("Could not reach the server at " + base() + ". Is it running (cd server, npm run dev)?");
  }

  function post(path) {
    return fetch(base() + path, { method: "POST", cache: "no-store" }).then(function (res) {
      if (!res.ok) throw new Error("Server said " + res.status + " to " + path + ". Is DEV=1 set in server/.dev.vars?");
      return res.json();
    }, function () { throw reachError(); });
  }

  /* opts.fw: what to report as the firmware (default "simulator"); the board page sends its version.
     opts.query: more check-in values, like the board's page and how long it has shown it. */
  function fetchSnapshot(opts) {
    var fw = opts && opts.fw ? String(opts.fw) : "simulator";
    var extra = "";
    if (opts && opts.query) Object.keys(opts.query).forEach(function (k) {
      if (opts.query[k] != null) extra += "&" + encodeURIComponent(k) + "=" + encodeURIComponent(opts.query[k]);
    });
    if (!config.token) {
      return Promise.reject(new Error("Enter the board token (BOARD_TOKEN in server/.dev.vars)."));
    }
    var before = config.tick ? post("/dev/tick").catch(function () {}) : Promise.resolve();
    return before.then(function () {
      return fetch(base() + "/api/board?fw=" + encodeURIComponent(fw) + extra, {
        headers: { Authorization: "Bearer " + config.token },
        cache: "no-store"
      }).catch(function () { throw reachError(); });
    }).then(function (res) {
      if (res.status === 401) throw new Error("The server did not accept the board token.");
      if (!res.ok) throw new Error("The server returned an error (" + res.status + ").");
      return res.json();
    }).then(function (reply) {
      if (!reply || !reply.snapshot || !reply.display) throw new Error("The server's reply was not in the expected shape.");
      last = reply;
      return reply.snapshot;
    });
  }

  /* The album cover a Spotify reply names (GET /api/board/art), as { id, size, palette, index }. */
  function fetchArt(id) {
    return fetch(base() + "/api/board/art?id=" + encodeURIComponent(id), {
      headers: { Authorization: "Bearer " + config.token },
      cache: "no-store"
    }).then(function (res) {
      if (!res.ok) throw new Error("Cover download returned an error (" + res.status + ").");
      return res.json();
    }).then(decodeArt);
  }

  function decodeArt(a) {
    var raw = atob(a.pixels), index = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) index[i] = raw.charCodeAt(i);
    if (!(a.size > 0 && a.size <= 64) || index.length !== a.size * a.size) throw new Error("Cover has the wrong size.");
    return { id: a.id, size: a.size, palette: a.palette, index: index };
  }

  function configure(next) {
    if (typeof next.url === "string") config.url = next.url.trim() || "http://127.0.0.1:8787";
    if (typeof next.token === "string") config.token = next.token.trim();
    if (typeof next.tick === "boolean") config.tick = next.tick;
    try { localStorage.setItem(STORE_KEY, JSON.stringify(config)); } catch (e) { /* ignore */ }
  }

  return {
    fetchSnapshot: fetchSnapshot,
    setScenario: function (id) { return post("/dev/scenario?id=" + encodeURIComponent(id)); },
    configure: configure,
    config: function () { return { url: config.url, token: config.token, tick: config.tick }; },
    lastReply: function () { return last; },
    fetchArt: fetchArt,
    decodeArt: decodeArt
  };
})();
