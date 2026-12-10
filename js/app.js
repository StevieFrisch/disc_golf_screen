/* Simulator loop: fetch scores, build pages, cycle them, draw the board. */
(function () {
  var PAGE_MS = 8000;

  var fb = new Framebuffer(128, 64, FONT_3X5);
  var canvas = document.getElementById("board");
  var led = new LedRenderer(canvas, fb);
  var $ = function (id) { return document.getElementById(id); };

  var state = {
    snapshot: null,
    pages: [],
    pageIndex: 0,
    pageStarted: Date.now(),
    paused: false,
    frame: 0,
    pollMs: Number($("speed").value),
    pollTimer: null,
    error: null
  };

  function refresh() {
    return ScoreSource.fetchSnapshot().then(function (snap) {
      var current = state.pages[state.pageIndex];
      state.snapshot = snap;
      state.error = null;
      state.pages = Screens.buildPages(snap);
      var keep = current ? state.pages.map(function (p) { return p.key; }).indexOf(current.key) : -1;
      if (keep === -1) { state.pageIndex = 0; state.pageStarted = Date.now(); }
      else state.pageIndex = keep;
      updateStatus();
    }).catch(function (err) {
      state.error = err;
      updateStatus();
    });
  }

  function startPolling() {
    clearInterval(state.pollTimer);
    state.pollTimer = setInterval(refresh, state.pollMs);
  }

  function goTo(delta) {
    var n = state.pages.length;
    if (!n) return;
    state.pageIndex = (state.pageIndex + delta + n) % n;
    state.pageStarted = Date.now();
    updateStatus();
  }

  function render() {
    fb.clear();
    if (!state.snapshot) Screens.drawLoading(fb);
    else if (!state.pages.length) Screens.drawIdle(fb, state.snapshot, state.frame);
    else Screens.drawLeaderboard(fb, state.pages[state.pageIndex], state.pageIndex, state.pages.length);
    led.draw();
  }

  function tick() {
    state.frame++;
    if (!state.paused && state.pages.length > 1 && Date.now() - state.pageStarted >= PAGE_MS) goTo(1);
    render();
  }

  function updateStatus() {
    var text;
    if (state.error) {
      text = "Could not load scores: " + state.error.message;
    } else if (!state.snapshot) {
      text = "Loading sample scores.";
    } else if (!state.pages.length) {
      text = "Idle screen: no followed players at a live event.";
    } else {
      var page = state.pages[state.pageIndex];
      var events = page.events.map(function (ev) {
        return Screens.eventCode(ev) + " = " + ev.name + " (round " + ev.round + ")";
      }).join(", ");
      text = "Page " + (state.pageIndex + 1) + " of " + state.pages.length + ". " + events +
        ". Sample data updated " + new Date(state.snapshot.updatedAt).toLocaleTimeString() + ".";
    }
    $("status").textContent = text;
    var hasPages = state.pages.length > 1;
    $("prev").disabled = !hasPages;
    $("next").disabled = !hasPages;
    $("pause").disabled = !hasPages;
  }

  /* Controls */
  if (ScoreSource.scenarios) {
    ScoreSource.scenarios.forEach(function (s) {
      var opt = document.createElement("option");
      opt.value = s.id;
      opt.textContent = s.label;
      $("scenario").appendChild(opt);
    });
    $("scenario").addEventListener("change", function () {
      ScoreSource.setScenario(this.value);
      state.pages = [];
      refresh();
    });
  } else {
    $("scenario-field").hidden = true;
  }

  $("prev").addEventListener("click", function () { goTo(-1); });
  $("next").addEventListener("click", function () { goTo(1); });
  $("pause").addEventListener("click", function () {
    state.paused = !state.paused;
    state.pageStarted = Date.now();
    this.setAttribute("aria-pressed", String(state.paused));
    this.textContent = state.paused ? "Resume cycling" : "Pause cycling";
  });
  $("speed").addEventListener("change", function () {
    state.pollMs = Number(this.value);
    startPolling();
  });
  $("look").addEventListener("change", function () { led.setLook(this.value); });
  $("font").addEventListener("click", function () {
    var blob = new Blob([fontToBDF(FONT_3X5)], { type: "text/plain" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = FONT_3X5.name + ".bdf";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  });

  updateStatus();
  refresh();
  startPolling();
  setInterval(tick, 100);
})();
