/*
 * When the board will check in next, as board_app.py plan_next_checkin decides it from this reply:
 * every 60 s, or the reply's checkinSeconds (5 s at the least) when that is sooner; a playing song
 * also gets one check-in 1.5 s after it should end, if that comes first. Within a second or so of
 * the board's own clock; a failed check-in waits the normal minute, which the server cannot know.
 */
export function nextCheckinAt(reply, now) {
  let every = 60000;
  const fast = reply && reply.display && reply.display.checkinSeconds;
  if (typeof fast === "number" && fast > 0) every = Math.min(every, Math.max(5000, Math.floor(fast * 1000)));
  let next = now + every;
  const sp = reply && reply.spotify && reply.spotify.item;
  const readAt = reply && reply.spotify ? Date.parse(reply.spotify.readAt) : NaN;
  if (sp && sp.playing && sp.durationMs > 0 && Number.isFinite(readAt)) {
    const end = readAt + sp.durationMs - (sp.progressMs || 0) + 1500;
    if (end > now && end < next) next = end;
  }
  return next;
}

/*
 * The check-in rate (seconds) for a reply (owner, 2026-12-17): at most ROUTINE_CHECKIN_SECONDS on the
 * screens that hold still, so a change on the phone reaches the board within that. Screens that move keep
 * the rate they had before (the owner: animations come first), since each check-in pauses the board about
 * a second and an animation would stop for it: the idle screens, the weather with its living scene among
 * the pages or nothing to show yet, the departure board's one-train views, an empty departure list and
 * Spotify with nothing playing (both show an idle animation). Returns display.checkinSeconds unchanged
 * for those (undefined: once a minute).
 */
export const ROUTINE_CHECKIN_SECONDS = 10;

export function moves(display, extra) {
  const state = display && display.state;
  if (state === "idle") return true;
  if (state === "weather") {
    const w = extra && extra.weather;
    return !w || !w.ready || !Array.isArray(w.layouts) || w.layouts.includes("scene");
  }
  if (state === "transit") {
    const t = extra && extra.transit;
    return !t || Boolean(t.one) || !(t.rows || []).some((r) => (r.next || []).length > 0);
  }
  if (state === "spotify") return !(extra && extra.spotify && extra.spotify.item);
  return false;
}

export function routineCheckin(display, extra) {
  if (moves(display, extra)) return display.checkinSeconds;
  return Math.min(display.checkinSeconds || ROUTINE_CHECKIN_SECONDS, ROUTINE_CHECKIN_SECONDS);
}
