# Phone settings: features

How the friend controls the board from the phone settings page (the secret link). Worked out
feature by feature with the owner, at the owner's pace. Each feature lists what is decided,
what is still open, and whether it is built.

## Already built

- Board now: live mirror of the board, with a link to the full mirror (`<link>/board`).
- Demo mode switch: made-up rounds instead of real scores.
- Players: add by PDGA number (Look up fills in the name), tags, On board switch, remove (up to 30).
- Display: brightness, seconds per page, layout (Scores, Highlights, One list).
- Quiet hours: from, until, dim or off, time zone.
- About the data: PDGA attribution.

## Feature 1: adding and organizing players (built 2026-12-15, not deployed)

Decided (2026-12-15):
- Add by PDGA number; the name is filled in by the server. There is no PDGA name search.
  The lookup uses the private player events data (first name, last name, division, recent,
  live and upcoming events), one PDGA request per lookup, only when he asks.
- Flow: type the number, tap Look up, see a card (name, division, number, now or next event),
  then Add or Cancel.
- Players switched off the board are still looked up once a day, so their info is ready when
  he switches them on. (Players on the board keep the current timings.)
- Tags: he makes his own tags (for example "Close friends", "Friends", "Other pros").
- Each player has exactly one tag. The phone list is grouped by tag.
- Whether tags change what the board shows: later, not now.
- Starts with three tags: Close friends, Friends, Other pros. He can rename, delete and add tags.
- A new player gets their tag in the Look up card: a tag menu next to Add, remembering the last
  tag he used.
- Deleting a tag that has players: he picks which tag to move them to, then the tag is deleted.
- Order: he moves tags up and down. Inside a tag, players playing now come first, then by next
  event date, then players with nothing coming up.

- No match (the lookup finds no recent or upcoming events, so no name): show "No recent events
  found for #12345" and a name field, so he can still add them; PDGA's name replaces his once
  they play.
- Each saved player shows the name and one line: the event they are playing now ("Playing now:
  Ledgestone Open, round 2") or their next one ("Next: Ledgestone Open, Aug 7"), else "No
  upcoming events". No number, division, rating or last result on the line.

Built as designed. Extra safeguard: at most 30 lookups an hour, so a stuck page can never flood PDGA.

Data available for this (private player events data): firstName, lastName, pdgaNum, division,
averageRoundRating, and per event: officialName, tier, startDate, endDate, city, state, country.

## Later (not started)

Ideas raised, to take one at a time:
- Faster response while the phone page is open (board checks in every 10 s).
- Instant actions: next page, spotlight a player, custom message, off until morning.
- Home screen app icon.
- The S3's UP and DOWN buttons on the board.
- Board offline notice; changing the board's Wi-Fi without a laptop.
- Tags changing what the board shows (order, markers, fewer pages for some tags).
