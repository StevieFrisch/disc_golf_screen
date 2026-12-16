/*
 * Which part of a tournament day the board is in, and what it shows then (owner's rules,
 * PHONE-FEATURES.md, feature 2 step 2):
 *
 *   round     someone on the board is on the course: the chosen round layout
 *   cooldown  everyone has just finished: the round layout with the finished scores, for the
 *             chosen minutes (one setting after a round, another after the event)
 *   between   an event is still going but none of his players is on the course: the round
 *             results page ("AFTER R2/4") or the idle screen
 *   after     every event is over: the final results page or the idle screen, for the hours he
 *             chose ("Keep for", settings.afterKeep, owner 2026-12-16), counted from when the event
 *             was first seen finished; with Keep for off this phase is skipped (straight to between
 *             events). Settings without afterKeep keep the old rule: until midnight (his time zone)
 *             the day after the event finished
 *   none      nothing live or just finished: the idle screen
 *
 * Live wins: while anyone plays, finished events wait. Between rounds only when nothing is
 * live; final results only when every event is done.
 *
 * notePhase() runs after every refresh and keeps a small memo in D1: when an on-board player
 * was last seen playing, and a copy of each finished event with its players (PDGA drops an
 * event from the data the day after it ends, but the final results stay a little longer).
 * boardView() turns the snapshot, settings and memo into what the board gets.
 */

export const COOLDOWNS = [0, 5, 10, 15, 30, 60, 90, 120];
/* Between rounds: the round results, or another board screen while nobody plays. */
export const BETWEEN_CHOICES = ["results", "idle", "transit", "clock", "spotify", "weather"];
export const AFTER_CHOICES = ["results", "idle"];
/* "Keep for" after an event, in whole hours. Finished events are remembered at least this long. */
export const AFTER_KEEP_HOURS = [1, 72];
const HOUR = 60 * 60 * 1000;
/* Between events (nothing live, nothing just finished), until the next event starts: another board screen, or dark.
   "nextup" is the disc golf screen with no live rounds and the next event (the basket screen, owner 2026-12-16). */
export const BETWEEN_EVENT_CHOICES = ["nextup", "idle", "transit", "clock", "spotify", "weather"];

/*
 * In the Disc golf state, the board state shown in this phase: "golf" for the round layouts and
 * results, another state between rounds or events, or "dark" (between events switched off).
 */
export function golfShows(settings, phase) {
  if (phase === "between" && settings.betweenRounds !== "results") return BETWEEN_CHOICES.includes(settings.betweenRounds) ? settings.betweenRounds : "idle";
  if (phase === "none") {
    const be = settings.betweenEvents || {};
    if (be.on === false) return "dark";
    return BETWEEN_EVENT_CHOICES.includes(be.show) ? be.show : "nextup";
  }
  return "golf";
}
const MINUTE = 60 * 1000;

export function dayIn(timeZone, ms) {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
  } catch (e) {
    return new Date(ms).toISOString().slice(0, 10);
  }
}

function nextDay(day) {
  const d = new Date(day + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/* Is this event over for the players on the board? */
export function isFinished(ev, players) {
  if (ev.status === "complete" || ev.finished) return true;
  if (ev.status !== "live" || !ev.round || !ev.totalRounds || ev.round < ev.totalRounds) return false;
  const here = players.filter((p) => p.eventId === ev.id);
  return here.length > 0 && here.every((p) => p.status === "finished" || p.status === "dnf");
}

function emptyMemo(source) {
  return { source: source || null, lastPlayingAt: 0, finished: {} };
}

/* After each refresh. `snapshot` holds only the players on the board. */
export function notePhase(memo, snapshot, timeZone, now) {
  const m = memo && memo.source === (snapshot.source || null)
    ? { source: memo.source, lastPlayingAt: memo.lastPlayingAt || 0, finished: { ...(memo.finished || {}) } }
    : emptyMemo(snapshot.source);
  const events = snapshot.events || [];
  const players = snapshot.players || [];
  const today = dayIn(timeZone, now);
  const live = (p) => events.some((e) => e.id === p.eventId && e.status === "live");
  if (players.some((p) => p.status === "playing" && live(p))) m.lastPlayingAt = now;
  events.forEach((ev) => {
    const here = players.filter((p) => p.eventId === ev.id);
    if (!here.length) return;
    if (isFinished(ev, players)) {
      /* The newest copy (scores can still be corrected), dated by the first day it was seen finished. */
      const was = m.finished[ev.id];
      m.finished[ev.id] = { day: was ? was.day : today, at: was ? was.at || now : now, event: { ...ev, status: "complete" }, players: here };
    } else if (ev.status === "live") {
      delete m.finished[ev.id];  // started again (demo restarts its rounds)
    }
  });
  /* Forgotten after midnight the day after, and not before the longest Keep for. */
  Object.keys(m.finished).forEach((id) => {
    const f = m.finished[id];
    if (today > nextDay(f.day) && (!f.at || now - f.at > AFTER_KEEP_HOURS[1] * HOUR)) delete m.finished[id];
  });
  return m;
}

/*
 * What the board gets. `snapshot` holds only the players on the board; `onBoard(p)` says
 * whether a kept copy's player is still on it. Returns { phase, layout, until, snapshot }.
 */
export function boardView(snapshot, settings, memo, now, onBoard) {
  const m = memo && memo.source === (snapshot.source || null) ? memo : emptyMemo();
  const keep = onBoard || (() => true);
  const events = snapshot.events || [];
  const players = snapshot.players || [];
  const upcoming = events.filter((e) => e.status === "upcoming");
  const withPlayers = (ev) => players.some((p) => p.eventId === ev.id);
  const liveEvents = events.filter((e) => e.status === "live" && withPlayers(e) && !m.finished[e.id] && !isFinished(e, players));
  const at = (evs) => players.filter((p) => evs.some((e) => e.id === p.eventId));
  const view = (phase, layout, shown, shownPlayers, until) => ({
    phase,
    layout,
    until: until ? new Date(until).toISOString() : null,
    snapshot: { updatedAt: snapshot.updatedAt, events: upcoming.concat(shown), players: shownPlayers }
  });
  const roundLayout = settings.layout;

  if (at(liveEvents).some((p) => p.status === "playing")) return view("round", roundLayout, liveEvents, at(liveEvents));

  if (liveEvents.length) {
    const until = (m.lastPlayingAt || 0) + (settings.cooldownRound || 0) * MINUTE;
    if (now < until) return view("cooldown", roundLayout, liveEvents, at(liveEvents), until);
    if (settings.betweenRounds === "idle") return view("between", roundLayout, [], []);
    return view("between", "results", liveEvents, at(liveEvents));
  }

  const done = Object.values(m.finished || {})
    .map((d) => ({ event: d.event, day: d.day, at: d.at, players: d.players.filter(keep) }))
    .filter((d) => d.players.length);
  if (done.length) {
    const donePlayers = [].concat(...done.map((d) => d.players));
    const until = (m.lastPlayingAt || 0) + (settings.cooldownEvent || 0) * MINUTE;
    /* The round layouts show live events only, so the finished ones are marked live for the cooldown. */
    if (now < until) return view("cooldown", roundLayout, done.map((d) => ({ ...d.event, status: "live" })), donePlayers, until);
    const ak = settings.afterKeep;
    const kept = !ak ? done.filter((d) => dayIn(settings.timeZone, now) <= nextDay(d.day))
      : ak.on === false ? [] : done.filter((d) => now < (d.at || 0) + ak.hours * HOUR);
    if (kept.length) {
      const keptUntil = ak ? Math.max(...kept.map((d) => (d.at || 0) + ak.hours * HOUR)) : null;
      if (settings.afterEvent === "idle") return view("after", roundLayout, [], [], keptUntil);
      return view("after", "results", kept.map((d) => d.event), [].concat(...kept.map((d) => d.players)), keptUntil);
    }
  }

  return view("none", roundLayout, [], []);
}
