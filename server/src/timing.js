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
