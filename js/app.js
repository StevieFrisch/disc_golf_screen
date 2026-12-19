/*
 * Simulator loop: fetch scores, build pages, cycle them, draw the board.
 * Data comes from the built-in sample (ScoreSource) or, in "Local server" mode, from the
 * server (ServerSource), in which case the server's display settings are followed too.
 */
(function () {
  var SAMPLE_PAGE_MS = 8000;
  var PAGE_MS = SAMPLE_PAGE_MS;

  /*
   * Power estimate, a rough guide for picking a 5 V supply. LED current is taken as
   * proportional to how bright each color channel is, so all LEDs at full white on one
   * panel draw FULL_WHITE_AMPS (the panel makers' 5 V / 4 A rating). DARK_AMPS is an
   * assumed draw for the panel's driver chips with nothing lit. Not measured.
   */
  var FULL_WHITE_AMPS = 4;
  var DARK_AMPS = 0.2;
  var VOLTS = 5;

  var $ = function (id) { return document.getElementById(id); };
  var canvas = $("board");
  var fb = new Framebuffer(128, 64, FONT_3X5);
  fb.brightness = Number($("brightness").value) / 100;
  var led = new LedRenderer(canvas, fb);
  if ($("look").value !== led.look) led.setLook($("look").value);

  var state = {
    snapshot: null,
    pages: [],
    pageIndex: 0,
    pageStarted: Date.now(),
    paused: false,
    frame: 0,
    pollMs: Number($("speed").value),
    pollTimer: null,
    error: null,
    peakAmps: 0,
    powerText: "",
    mode: "sample",
    display: null,
    requestId: 0
  };

  function source() {
    return state.mode === "server" ? ServerSource : ScoreSource;
  }

  /* In server mode, follow what the phone settings say; in sample mode, the page controls. */
  function applyDisplay() {
    var reply = state.mode === "server" ? ServerSource.lastReply() : null;
    state.display = reply ? reply.display : null;
    if (state.display) {
      fb.brightness = state.display.brightness;
      PAGE_MS = state.display.pageSeconds * 1000;
    } else {
      fb.brightness = Number($("brightness").value) / 100;
      PAGE_MS = SAMPLE_PAGE_MS;
    }
  }

  function estimateAmps() {
    var px = fb.pixels, sum = 0;
    for (var i = 0; i < px.length; i++) sum += px[i];
    var panels = fb.width * fb.height / 4096;
    var lit = sum / (255 * px.length);
    return panels * (DARK_AMPS + FULL_WHITE_AMPS * lit);
  }

  function setStat(id, amps) {
    $(id).textContent = amps.toFixed(1) + " A";
    $(id + "-w").textContent = Math.round(amps * VOLTS) + " W";
  }

  function resetPeak() {
    state.peakAmps = 0;
  }

  /* Text changes at most once a second so the numbers are readable. */
  function updatePower() {
    var amps = estimateAmps();
    state.peakAmps = Math.max(state.peakAmps, amps);
    if (state.frame % 10 !== 0 && state.powerText) return;
    var panels = fb.width * fb.height / 4096;
    state.powerText = "shown";
    setStat("power-now", amps);
    setStat("power-peak", state.peakAmps);
    setStat("power-max", panels * (DARK_AMPS + FULL_WHITE_AMPS));
  }

  /* Board layout: from the phone settings in server mode, else the page's Layout menu. */
  function layout() {
    return state.display && state.display.layout ? state.display.layout : $("layout").value;
  }

  function rebuildPages() {
    if (!state.snapshot) return;
    state.pages = Screens.buildPages(state.snapshot, Screens.rowsPerPage(fb.height), layout());
    state.pageIndex = 0;
    state.pageStarted = Date.now();
    updateStatus();
  }

  function refresh() {
    var id = ++state.requestId;
    return source().fetchSnapshot().then(function (snap) {
      if (id !== state.requestId) return;
      var current = state.pages[state.pageIndex];
      state.snapshot = snap;
      state.error = null;
      applyDisplay();
      state.pages = Screens.buildPages(snap, Screens.rowsPerPage(fb.height), layout());
      var keep = current ? state.pages.map(function (p) { return p.key; }).indexOf(current.key) : -1;
      if (keep === -1) { state.pageIndex = 0; state.pageStarted = Date.now(); }
      else state.pageIndex = keep;
      updateStatus();
    }).catch(function (err) {
      if (id !== state.requestId) return;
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

  /* Idle screen: from the phone settings in server mode, else the page's Idle screen menu. */
  function idleScreen() {
    return state.display && state.display.idle ? state.display.idle : $("idle-screen").value;
  }

  /* Game of Life: one tick per Life.TICK_MS while it is on screen, with this computer's clock. */
  function stepLife(now) {
    if ((state.display && !state.display.on) || !state.snapshot || state.pages.length || idleScreen() !== "life") {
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

  /* Another idle animation (js/idles.js), the same way. */
  function stepAnim(now) {
    var name = idleScreen();
    if ((state.display && !state.display.on) || !state.snapshot || state.pages.length || Idles.NAMES.indexOf(name) === -1) {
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

  function render() {
    stepLife(Date.now());
    stepAnim(Date.now());
    fb.clear();
    if (state.display && !state.display.on) { /* quiet hours, turned off: leave the board dark */ }
    else if (!state.snapshot) Screens.drawLoading(fb);
    else if (state.life) Life.draw(fb, state.life, Life.clockText(Date.now(), -new Date().getTimezoneOffset()), state.display && state.display.lifeColor);
    else if (state.anim) Idles.draw(fb, state.anim, Life.clockText(Date.now(), -new Date().getTimezoneOffset()));
    else if (!state.pages.length) Screens.drawIdle(fb, state.snapshot, state.frame);
    else Screens.drawPage(fb, state.pages[state.pageIndex], state.pageIndex, state.pages.length);
    led.draw(Boolean(state.life));
    updatePower();
  }

  function tick() {
    state.frame++;
    if (!state.paused && state.pages.length > 1 && Date.now() - state.pageStarted >= PAGE_MS) goTo(1);
    render();
  }

  function updateStatus() {
    var text;
    var server = state.mode === "server";
    if (state.error) {
      text = (server ? "Local server: " : "") + "Could not load scores. " + state.error.message;
    } else if (!state.snapshot) {
      text = server ? "Connecting to the local server." : "Loading sample scores.";
    } else if (state.display && !state.display.on) {
      text = "Board off for quiet hours (set on the phone settings page).";
    } else if (!state.pages.length) {
      text = "Idle screen: no followed players at a live event." + (state.life
        ? " Game of Life, generation " + state.life.gen + (state.life.fade >= 0 ? ", fading out for a fresh start" : "") + "." : "");
    } else {
      var page = state.pages[state.pageIndex];
      var labels = { SF: "semifinals", F: "finals", PO: "playoff" };
      var roundOf = function (ev) { return ev.roundLabel ? (labels[ev.roundLabel] || ev.roundLabel) : "round " + ev.round; };
      var events;
      if (page.kind === "highlight") {
        var f = page.featured;
        events = "Highlights: " + f.name + " at " + page.event.name + (f.division ? " " + f.division : "") +
          " (" + roundOf(page.event) + ")" + (f.lastHole ? ", last hole " + f.lastHole : "") +
          ". Right side: other players, square = their last hole";
      } else if (page.kind === "results") {
        events = (page.event.status === "complete" ? "Final results: " : "Results after round " + page.rounds + ": ") + page.event.name +
          (page.division ? " " + page.division : "") + (page.parts > 1 ? ", part " + (page.part + 1) + " of " + page.parts : "") +
          ". Columns: place, name, each round (best one bright and underlined), total";
      } else if (page.kind === "event" || page.kind === "big") {
        events = page.event.name + (page.division ? " " + page.division : "") + " (" + roundOf(page.event) + ")" +
          (page.parts > 1 ? ", part " + (page.part + 1) + " of " + page.parts : "") +
          (page.leader ? ". Leader: " + page.leader.name + (page.leaderIsFavorite ? " (a favorite)" : "") : ". Leader not known") +
          ". Columns: place, name, total, this round, holes";
      } else {
        events = page.events.map(function (ev) {
          return Screens.eventCode(ev) + " = " + ev.name + " (" + roundOf(ev) + ")";
        }).join(", ");
      }
      text = "Page " + (state.pageIndex + 1) + " of " + state.pages.length + ". " + events +
        ". " + (server ? "Server" : "Sample") + " data updated " + new Date(state.snapshot.updatedAt).toLocaleTimeString() + ".";
    }
    if (server && state.display && !state.error) {
      text += " From the phone settings: brightness " + Math.round(state.display.brightness * 100) + "%, " +
        state.display.pageSeconds + " s per page" + (state.display.quiet ? ", quiet hours" : "") + ".";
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
      var id = this.value;
      resetPeak();
      if (state.mode === "server") {
        ServerSource.setScenario(id).then(refresh, function (err) { state.error = err; updateStatus(); });
        return;
      }
      ScoreSource.setScenario(id);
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
  function setMode(mode) {
    state.mode = mode;
    state.snapshot = null;
    state.pages = [];
    state.error = null;
    state.display = null;
    state.requestId++;
    applyDisplay();
    resetPeak();
    state.powerText = "";
    var server = mode === "server";
    $("server-panel").hidden = !server;
    $("brightness").disabled = server;
    $("layout").disabled = server;
    $("idle-screen").disabled = server;
    updateStatus();
    refresh();
  }

  var cfg = ServerSource.config();
  $("server-url").value = cfg.url;
  $("server-token").value = cfg.token;
  $("server-tick").checked = cfg.tick;
  $("source").addEventListener("change", function () { setMode(this.value); });
  $("server-connect").addEventListener("click", function () {
    ServerSource.configure({ url: $("server-url").value, token: $("server-token").value, tick: $("server-tick").checked });
    setMode("server");
  });
  $("server-tick").addEventListener("change", function () { ServerSource.configure({ tick: this.checked }); });

  $("layout").addEventListener("change", rebuildPages);
  $("brightness").addEventListener("change", function () {
    fb.brightness = Number(this.value) / 100;
    resetPeak();
    state.powerText = "";
    render();
  });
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
