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

## Feature 1: adding and organizing players (built and deployed 2026-12-15)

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

## Feature 2: the tabbed phone page (owner's spec, 2026-12-15; steps 1 to 4 built)

The page is split into tabs, switched from a floating tab bar at the bottom of the screen.

Board Home tab (the live board):
- The live board (mirror).
- First section: the active board state, a multiple choice checklist with the names of the
  possible board states.
- Second section: visual settings: brightness, and seconds per page (for anything with several
  pages).
- Third section: quiet hours, everything the current page offers.

Idle tab:
- Choose the active idle screen. First new one: Conway's Game of Life; more later, once the core
  is done.

Disc Golf tab:
- Top: layout options. One layout while a followed, on-board player has an active round; one
  between rounds; one when all rounds are finished (statistics or the idle screen). For both
  changes there is an optional cooldown in minutes, during which the board keeps showing the
  leaderboard with the finished scores.
- Second: followed players, split by tag. Each player shows name, PDGA number, and tag name and
  color, with a show/hide on board switch. Each tag header can show or hide the whole tag. At the
  top, search a PDGA number to add a player; a popup card shows the player's data, with a tag
  choice and "show on board" (on by default).
- Third: tag settings: add tags with a name and a color. No two tags may share a color.
- Last: credit to the PDGA for the API.

Decided (2026-12-15):
- Board state: exactly one at a time, shown all the time: Disc golf, Idle, Off. Disc golf decides
  for itself what to show between and after rounds (Disc Golf tab). Idle shows the screen chosen
  on the Idle tab. Off keeps the panels dark (besides quiet hours).
- Tag colors: chosen from 10 colors that look distinct on the panels; a color another tag uses is
  greyed out, so at most 10 tags.
- Kept from today's page: demo mode and patch notes on Board Home; the "Playing now / Next" line
  on player rows (besides name, PDGA number and tag); the board status line on every tab.
- Player search: use the PDGA REST API. The owner stores the PDGA login on the server himself
  with one `wrangler secret put` command (it never passes through Claude or the repo). Until then
  search keeps using the live data.
- "Statistics" after all rounds: a final results page from data the server already has (final
  place, total, each round, best round). No new PDGA calls.
- Build order: (1) tab bar, with Board Home and Disc Golf holding today's controls plus board
  state, tag colors, hide/show per tag, PDGA number on rows and the popup card; (2) the new board
  behavior (layouts between and after rounds, cooldowns, final results page); (3) Game of Life
  on the Idle tab; (4) REST API search once the login is stored.

Step 2 decisions (2026-12-15):
- During a round: one of the three layouts (as today). Between rounds: stats from the round
  just played (a round results page) or the idle screen. After all rounds: the final results
  page or the idle screen.
- Final results (or idle) stay until midnight in his time zone the day after the event ends.
- Cooldowns: a menu of Off, 5, 10, 15, 30, 60, 90, 120 minutes; default 15 after a round and 30
  after the event. During a cooldown the board keeps the round layout with the finished scores.
- Players at different events in different phases: live wins. If anyone on the board is on the
  course, the during-round layout for all live events; otherwise between rounds; only when all
  are done, final results.

Results page (decided 2026-12-15, sketch A of results-sketches.png): one page per event and
division, header with the event, division and "FINAL" or "AFTER R2/4"; column labels R1 to R4
and TOT; the division leader on top in amber, then his on-board players by place, five rows per
page; each round's score dimmed except the best round (bright and underlined), total in par
colors. The best round stands out on both versions.

Step 4 built (2026-12-15): player search by name through the PDGA REST API. Owner's choices: one
box that takes a name ("McBeth", "Paul McBeth", "McBeth, Paul") or a PDGA number; the server keeps
one PDGA login session and reuses it. Results show name, number, location, rating, Pro or Am and an
expired membership, each with a link to the player's PDGA page; picking one opens the same add card.
It switches on once the owner stores his PDGA login as the secrets PDGA_USERNAME and PDGA_PASSWORD.

Step 3 built and deployed (2026-12-15): Game of Life on the Idle tab (owner's choices: 1-pixel
cells, a clock at the bottom, cells colored by age, a fresh start when it gets stuck). The Idle tab
chooses Game of Life or the disc and basket for both the Idle state and "nothing live" in Disc golf.
Changed the same day (owner): one color instead of colors by age, the color picked on the Idle tab,
default red. Only live cells light up (a dim trail of once-lived cells was tried and dropped).

Step 2 built (2026-12-15): server `server/src/phases.js` (round, cooldown, between,
after, none), settings `cooldownRound`, `betweenRounds`, `cooldownEvent`, `afterEvent`; the board's
Results layout (`results`, board version 3) in `js/screens.js` and `board/lib/screens.py`; each
player's `rounds` from the sample data and the PDGA source; the Disc golf tab's Layout section
with the four new choices and a "Now:" line saying which part of the day the board is in.
The demo shows its final results for the event cooldown plus 10 minutes, then starts again.

Step 1 built (2026-12-15): tab bar (Board, Idle, Disc golf; arrow keys move between tabs, the
address remembers the tab). Board: live board, board state (Disc golf, Idle, Off; settings
`state`, Idle sends the board no rounds so it shows its idle screen, Off turns the panels off),
demo mode, brightness, seconds per page, quiet hours, patch notes. Idle: today's disc and basket
as the only choice, with a note that Game of Life is coming. Disc golf: layout during a round,
search by PDGA number opening a popup card (player data, tag, show on board on by default),
players by tag with PDGA number, tag color and name, now or next event, on board switch, tag
menu and Remove; an "All on board" box per tag (mixed when some are on); tags with one of 10
colors (`TAG_COLORS`, unique, colors in use greyed out, so at most 10 tags); PDGA credit.

## Page style (2026-12-15)

The owner compared three styles of the Board tab (grouped list, scoreboard, light) and picked the
grouped list for the whole page: dark, small headings over rounded groups of rows, switches for
on/off settings, a three-way switch for the board state, menus shown as values on the right.

## Later (not started)

Ideas raised, to take one at a time:
- Faster response while the phone page is open (board checks in every 10 s).
- Instant actions: next page, spotlight a player, custom message, off until morning.
- Home screen app icon.
- The S3's UP and DOWN buttons on the board.
- Board offline notice; changing the board's Wi-Fi without a laptop.
- Tags changing what the board shows (order, markers, fewer pages for some tags).
