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

## Feature 3: Spotify "now playing" (planned 2026-12-15, all four steps built; complete for now, owner 2026-12-16)

Owner's choices (2026-12-15):
- The friend registers the Spotify developer app on his own Spotify account, which must keep
  Premium (Spotify's rule for personal apps; the app stops working without it). He signs in
  with that same account, so nobody has to be added in Spotify's User Management.
- A new board state next to Disc golf, Idle and Off: Spotify. In that state the board shows what
  he is playing, and the idle screen when nothing is playing. No golf in that state.
- Text first: song, artist, album and a progress bar. Album art (about 48 x 48 pixels) is a
  later step.
- Its own fourth tab on the phone page: Spotify.

What Spotify allows (checked 2026-12-15 on developer.spotify.com): personal-tier apps keep
"Get Currently Playing Track" and "Get Playback State"; the Authorization Code flow with the
client secret on a server is allowed; redirect URIs must be HTTPS (the workers.dev address is);
sign-ins (refresh tokens) expire 180 days after he signs in, however often they are used, so he
signs in again twice a year; request limits are not published, and a 429 answer means stop and
wait for Retry-After.

Board screen (sketch: `spotify-sketches.png`): a dim green band with "NOW PLAYING ON SPOTIFY"
(amber "PAUSED ON SPOTIFY" when paused), the song at 2x when it fits (16 letters) or on up to two lines at 1x,
artist, album, a green progress bar and elapsed / total time at the bottom. The bar and time
move on the board itself between check-ins, from the song's position and length.

Steps:
1. Server: `server/src/spotify.js` holds every Spotify call (like `sources/pdga.js` for PDGA).
   Secrets SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET (from his developer app; the owner stores
   them with `wrangler secret put`, they never go through Claude or the repo). Sign-in: the phone
   page's button goes to Spotify, which comes back to a fixed address `/spotify/callback` (no
   secret link in Spotify's dashboard; a one-time code saved in D1 proves the sign-in started on
   the phone page). The refresh token and its sign-in date stay in D1; the access token is
   renewed as needed, a new refresh token replaces the old one when Spotify sends one. The
   every-minute job asks Spotify what is playing only while the board state is Spotify and the
   board is on (not in quiet hours when off). The board's reply gets `spotify` (song, artists,
   album, length, position, playing or paused, when it was read) and `display.state` "spotify".
   Fake-Spotify tests like `test_search.mjs`.
2. Board: the Spotify screen in `js/screens.js` and `board/lib/screens.py`, pixel tests in
   `test_screens.py`, the loop moving the progress bar, the mirror drawing it, board version 4.
   Older boards show their idle screen in the Spotify state.
3. Phone: the Spotify tab (signed in or not, Sign in / Sign out, when the sign-in runs out with
   a warning two weeks before, what is playing now) and Spotify as the fourth board state on the
   Board tab.
4. A short setup page for the friend: create the developer app, enter the callback address, send
   the Client ID and secret to the owner.

Rules check (2026-12-15, Spotify's design guidelines, developer policy and terms): Spotify content
must be shown with the Spotify logo (the icon alone when there is no room, at least 21 px), with
a link back to Spotify; metadata may be shortened if the whole text can be seen somewhere;
artwork may be resized but not cropped or changed; nothing may be stored beyond what the screen
needs right now; sign out must delete his data. The terms license personal use on "Approved
Devices" (computers, tablets, phones "and other similar devices"), so whether an LED board counts
is the open question. The owner is asking Spotify (whether the board is allowed, whether the word
or a small pixel icon is enough on 128 x 64, whether a link on the phone page meets the link
rule). Step 1 (server only) was built meanwhile; the board screen waits for the answer.

Spotify's answer (owner, 2026-12-16): a custom electronics device falls in the hobby category,
which is allowed, and the text "Spotify" or "on Spotify" somewhere on the screen is enough
attribution (no logo needed on the board). So the board header reads "NOW PLAYING ON SPOTIFY"
("PAUSED ON SPOTIFY" when paused). The phone tab still gets an "Open Spotify" link.

Step 1 built (2026-12-15): `server/src/spotify.js` and the routes above, tested against a fake
Spotify (`server/tests/test_spotify.mjs`) and end to end on a local server with a fake Spotify.

Step 2 built (2026-12-16): the screen in `js/screens.js` and `board/lib/screens.py` (board version
4), drawn pixel for pixel the same; the board moves the bar and time itself, redrawing once a
second, and stops at the end of the song until the next check-in brings the next one. Accented
letters are sent to the board without accents ("Beyonce"), since its font has plain capitals
only; letters it still cannot draw show as "?". Boards on version 3 show their idle screen in
the Spotify state.

Step 3 built (2026-12-16; changed the same day, owner: the board state is only chosen on the Board
tab, so the "Show Spotify on the board" switch and the "On the board" section are gone, and "Show
album cover" sits under Playing now): the Spotify tab on the phone page. Account (signed in as, when the
sign-in runs out, highlighted two weeks before), Sign in with Spotify / Sign out, "Show Spotify
on the board" (switching it off goes back to disc golf), what is playing in full with the time
moving and an "Open this song in Spotify" link (Spotify's link-back rule), and a Spotify credit.
Spotify joins Disc golf, Idle and Off on the Board tab once the Client ID and secret are stored.
Before that, the tab says Spotify is not set up yet.

Step 4 built (2026-12-16): the setup page for the friend, `/spotify/setup` on the server (public:
it holds no secrets). What he needs (Premium), creating the app in the Spotify Developer
Dashboard (name without "Spotify", the redirect address with a Copy button), where the Client ID
and "View client secret" are, sending both to the owner in a private message, then signing in
from the Spotify tab. The Spotify tab links to it with a Share button while Spotify is not set up.

To switch it on, the owner:
1. Sends the friend the setup link (Spotify tab, "Share link").
2. Stores what the friend sends: `npx wrangler secret put SPOTIFY_CLIENT_ID`, then
   `npx wrangler secret put SPOTIFY_CLIENT_SECRET` (in `server/`, pasting each when asked).
3. Tells the friend to sign in from the Spotify tab and switch it on.

The order does not matter (2026-12-16): a sign-in belongs to the app it was made with, so storing
another app's Client ID ends the old sign-in at once and the Spotify tab asks for a new one. The
owner can test with his own Premium account first, then store the friend's values. A new secret
for the same app keeps the sign-in; a wrong one shows a note on the Spotify tab.
Later: album art.

### Faster updates (2026-12-16, owner: "every 5 s")

Every second was ruled out: on the S3 each check-in is a blocking HTTPS request (probably 0.5 to 2
s), the free Cloudflare plan allows 100,000 requests and 100,000 writes a day, and Spotify does not
publish its limits. Built instead: in the Spotify state (signed in, board on) the server asks the
board to check in every 5 seconds (`display.checkinSeconds`, board version 5), and the board also
checks in 1.5 s after a playing song should end. Each check-in (and the phone's mirror, which now
refreshes as often) gets a Spotify reading at most 4 s old; they share one read. About 17,000
check-ins and Spotify reads a day while Spotify shows; nothing changes in the other states. On the
laptop board new songs showed after 0.5 to 3.9 s. On hardware day: check that 5 s check-ins do
not make the screen stutter; if they do, set `FAST_CHECKIN_SECONDS` to 10 in `server/src/spotify.js`.

### Album cover (planned and built 2026-12-16)

The owner asked for the album cover on the left of the song title. Sketch: `spotify-art-sketches.png`
(a made-up cover): A. 48 x 48 cover under the full-width "NOW PLAYING ON SPOTIFY" band, text on
the right (19 letters a line), bar and time on the right. B. the cover fills the left panel
(64 x 64), everything else on the right panel (15 letters a line, "NOW PLAYING" / "ON SPOTIFY" on
two lines). C. 32 x 32 cover next to the title, bar and time full width as now.

How the picture gets to the board (recommended):
1. Spotify's reply lists the cover in several sizes (read the sizes at run time; usually 640, 300
   and 64 px JPEG, to confirm on the first real read). The server fetches the smallest one that is
   at least the size on the board, once per album.
2. The server decodes the JPEG (plain JavaScript; needs a JPEG decoder file in `server/src`, see
   below), shrinks it to the board size by averaging, cuts colors to the panel's 5 bits and to at
   most 200 colors (the board's 256-color palette also holds the text colors), always the same
   way, so the board and the mirror get identical pixels.
3. The result (a palette plus one byte per pixel: about 2.9 KB at 48 x 48, 4.7 KB at 64 x 64) is
   kept in D1 for the current album only (Spotify allows temporary copies, no history) and served
   at `/api/board/art?id=` (board token) and to the mirror. The song in the board's reply carries
   only `art` (a short id); the board downloads the cover only when that id changes.
4. Board (version 6): draws the cover once per album and after that redraws only the text, bar and
   time once a second (drawing 2,300 to 4,100 pixels every second may be too slow in Python on the
   S3). No cover (some podcasts, a failed download): today's text-only screen.
5. Tests: the pixel test compares browser and Python drawing with covers; server tests for the
   decoding, shrinking and color steps on fixed test images; check on the laptop board, then the
   S3's drawing time on hardware day.

Other ways looked at: the board decoding the JPEG itself (`jpegio` exists for the Matrix Portal S3)
would need it to download pictures (it only talks to the owner's server, which would have to pass
them on), shrinks only by halves (64, 32), draws outside the board's palette, and the mirror could
not match it pixel for pixel. Cloudflare's own image resizing is free up to 5,000 new pictures a
month, but it returns compressed images (AVIF, WebP, JPEG), not pixels, so a decoder is needed
anyway.

Owner's choices (2026-12-16): layout A (48 x 48 cover under the full-width band), and a small,
widely used open-source JPEG decoder copied into `server/src` as one file (its license kept with
it; nothing to install).

Built (2026-12-16), with two more owner's requests: a "Show album cover" switch on the Spotify
tab (`settings.spotifyCover`, on by default; off sends no cover, the board shows the text screen),
and text too long for its space scrolls instead of being cut: still for 2 s, one pixel every
100 ms until its end shows, still for 2 s, back to the start, timed by the song's position so the
board and the mirror scroll alike and paused text stands still. (Version 6 made the title without a
cover always 2x and scrolling; version 8 brought the two lines back, see below.) Board version 6 redraws only the parts
that change (a scrolled line, the bar and times once a second); the cover is drawn once per album.
Without a cover, a small record (9 x 9) turns just above the right end of the bar (owner,
2026-12-16, board version 7, moved up from the corner in version 8), timed by the song position, so
it stands still when paused. Without a cover a title too wide for 2x goes on two lines again,
split between whole words; only the second line scrolls, and only if the rest is still too wide
(owner, 2026-12-16, board version 8).
Still to check on hardware day: drawing time on the S3 (the cover is 2,304 pixels; a scrolled line
about 380).

Still open:
- Spotify's rules allow resizing a cover but not cropping or changing it; shrinking to a few dozen
  pixels and 5-bit color is not mentioned. Spotify answered quickly about the text attribution;
  the owner may want to ask the same about the cover.

## Feature 4: MBTA next arrivals (planned 2026-12-16; all three steps built)

Owner's choices (2026-12-16):
- Plan for subway and bus stops (which ones is not known yet; he picks them on the phone).
  Commuter rail can come later (it shows clock times and track numbers, not minutes).
- A new board state on the Board tab: Disc golf / Idle / Spotify / Transit / Off. No schedule
  for now.
- No service alerts for now.
- MassDOT credit only on the phone page (like PDGA), none on the board.
- Screen A, one list soonest first (owner, 2026-12-16), with up to 3 stops mixed into it.
- Late at night when nothing is running: the idle screen until arrivals come back.
- Destinations too long for a row are cut to fit, not scrolled.

What the MBTA offers (checked 2026-12-16 on mbta.com/developers and against the live API):
- The V3 API at api-v3.mbta.com: public, no sign-in. A free key (requested at api-v3.mbta.com)
  allows 1,000 requests a minute; without one, 20 a minute by IP address. Predictions update
  about every 12 seconds. `Last-Modified` / `If-Modified-Since` give 304 answers that do not
  count against the limit (only for the main resource, not included data); gzip cuts sizes
  about 10 times; `fields[...]` trims attributes.
- `/stops?filter[latitude]=..&filter[longitude]=..&filter[radius]=..` lists stops near a place
  (radius in degrees; 0.004 around Downtown Crossing gave 25 subway and bus stops).
- `/predictions?filter[stop]=<id>&include=route,trip` gives each coming vehicle's route, its
  trip's headsign (where it is going), `arrival_time`, `departure_time`, `direction_id`,
  `status`, `schedule_relationship` (checked: 20 predictions at Downtown Crossing, to the
  second). Route colors come with the route.
- License (MassDOT Developers License Agreement, read in full): free rights to use, reproduce
  and redistribute the data and combine it with other data. Must clearly acknowledge MassDOT as
  the provider; no MBTA or MassDOT logos or trademarks (so no "T" symbol); never suggest the
  board is official or a partner; do not misrepresent the data. As is, may change or stop
  without notice.
- MBTA real-time display guidelines: minutes rounded to the nearest (up when exactly half);
  subway "ARR" at 30 s or less and "BRD" while stopped at the platform; bus "Now" at 30 s or
  less; hide predictions whose departure time is missing or past (the last stop of a trip has no
  departure); when nothing is predicted, the next scheduled time, or "Service ended".

Board screen (sketch: `mbta-sketches.png`; the owner picked A on 2026-12-16):
- A. One list, soonest first: up to 6 rows of a colored line badge (RED, OR, BL, GL, the bus
  number), where it is going, and minutes (ARR / BRD in amber). Header "NEXT ARRIVALS" and the
  clock.
- B. A row per line and direction with the next three times; the stop's name in the header;
  more rows go to a second page.
- C. One line and direction per page, the next arrival at 5x with the following two under it,
  and the next other arrival along the bottom.
Countdowns run on the board itself between check-ins, from the arrival times and the reply's
`serverTime` (like the Spotify bar).

Steps:
1. Server: `server/src/mbta.js` holds every MBTA call (like `sources/pdga.js`). Secret
   MBTA_API_KEY (the owner requests the free key and stores it with `wrangler secret put`).
   Settings: chosen stops, each with the routes and directions to show. While the board is in
   the Transit state and on, the server reads predictions for those stops on a check-in when its
   reading is 20 s old or more (one shared read, like Spotify), with If-Modified-Since, and the
   every-minute job as a fallback. The board's reply gets `transit` (arrivals as times, line
   badge text and color, headsign) and `display.state` "transit" with a faster check-in (about
   20 s). Tests with a fake MBTA.
   Built 2026-12-16: `server/src/mbta.js`; settings `transit.stops` (up to 3, each { id, name,
   routes?, directions? }, a station id covers its platforms); board state "transit" (hidden from
   the phone's switch until step 3 unless it is already chosen). One request reads all stops
   (`filter[stop]=a,b,c`, include route, trip, vehicle, stop). The board gets `transit.arrivals`
   (at most 12, soonest first): `in` and `out` (seconds after `serverTime` until arrival and
   departure, so it can count down and drop a train once it leaves), `badge` (RED, OR, BL, GLB to
   GLE, MAT, or the bus number cut to 3), `color` and `textColor` (the route's own), `headsign`
   (in the board's font), `bus`, `boarding`; `readAt`; `display.checkinSeconds` 20. The key is
   optional (without it the MBTA allows 20 requests a minute by IP; this makes about 3), never
   leaves the server. A 429 waits until the limit resets, at least a minute. DEV-only
   `MBTA_API_BASE` for a fake MBTA. Test: `node server/tests/test_mbta.mjs` (17 rules, one with
   a real recorded MBTA answer in `server/tests/fixtures/`). Checked locally against a fake MBTA
   with the Python board: check-ins every 20 s, one MBTA read per 20 s shared by the board and
   the mirror, If-Modified-Since on every read after the first, no reads in other states, and
   today's board (version 8) shows its idle screen in the Transit state.
2. Board: the chosen screen in `js/screens.js` and `board/lib/screens.py`, pixel tests, the loop
   counting down, the mirror drawing it, a new board version. Older boards show their idle
   screen in the Transit state.
   Built 2026-12-16, board version 9 ("py-v9", "web-v9"): `Screens.drawTransit` /
   `screens.draw_transit` (pixel map in screens.js): dim gray band "NEXT ARRIVALS" with the clock,
   6 rows 9 px apart from y 9 (badge x 0-14 in the route's colors, where it goes at x 18 cut to
   fit, the time right edge x 126). Times count down on the board from the reply's time: "BRD"
   while a subway train boards, "ARR" or "NOW" (bus) at 30 s or less, else minutes rounded half up
   ("1H 5M" from an hour); amber for ARR, BRD and NOW; a trip is dropped once its departure has
   passed; no arrivals left: the idle screen. Every arrival is listed soonest first (as sketched),
   empty rows stay blank. The board reports its page as "transit" and redraws only the rows that
   changed and the band when the clock's minute changes. The mirror and the phone's "Board now"
   draw it too. board-sim `?transit=1` shows made-up arrivals. Tests: `test_screens.py` checks 18
   Transit screens and 240 time labels against the browser; `test_loop.py` 4 rules. Checked on the
   laptop board against a fake MBTA: 10 of 10 frames identical, check-ins every 20 s, the mirror
   showing the same rows and clock.
3. Phone: a Transit tab (or a section on the Board tab): find stops near him (the phone asks
   for its location once, or he types an address or a stop name), pick the lines and directions
   at each, see the next arrivals in full; Transit on the Board tab's switch; MassDOT credit and
   a link to mbta.com.
   Built 2026-12-16: a fifth tab, Transit (like Spotify's own tab). "Your stops" (up to 3, each
   with Change); "Add a stop": "Find stops near me" (the phone's location, rounded to about
   100 m on the phone and again on the server, never stored; stations group their platforms,
   nearest first, at most 15 within about half a kilometer; outside the MBTA area is refused
   without asking the MBTA), or one box for a subway station name (every word typed must start a
   word of the name; the MBTA has no name search, so the station list is kept a day in D1
   `mbta_stations`) or a bus stop number (on every MBTA bus stop sign). A card for the stop: its
   subway, light rail and bus lines as switches (all on = no filter, so new lines are included),
   and Both directions or one, named by where the chosen lines go ("Toward Alewife"); Remove
   when changing. "Next arrivals" in full (destination, stop, minutes, the same rules as the
   board), counting down, refreshed every 30 s. Transit is now on the Board tab's switch (five
   choices with Spotify; fits at 375 px). MassDOT credit, link to mbta.com, "not made or endorsed
   by the MBTA or MassDOT", and the location note. Routes `GET /s/<token>/api/mbta/near`,
   `/find`, `/stop` (120 an hour, D1 `mbta_lookup_count`; nothing stored). An arrival must belong
   to one of his stops or its station (a fallback that credited everything to a single stop was
   found on the phone and removed). Test: `test_mbta.mjs` now 25 rules. Checked at 375 px against
   a fake MBTA: near me, search by name and number, the card with keyboard, Escape, Change keeps
   the choices, Remove moves focus to the heading, Transit on the Board tab. Checked on production
   against the real MBTA (2026-12-16): near Downtown Crossing gave 15 places (the station at 13 m,
   then bus stops and Park Street), "park st" found Park Street, "harvard" found Harvard and
   Harvard Avenue, bus stop 16538 found Chauncy St @ Summer St, Park Street's lines were Red and
   Green B to E with their destinations, and New York was refused as outside the MBTA area.

Changed 2026-12-16 (owner, after adding Porter and finding no way to pick its commuter rail;
board version 10, "py-v10" / "web-v10"; live icon sketch `mbta-live-sketches.png`):
- He follows directions, not stops: each stop's card lists every direction that serves it (from
  its route patterns: typical ones only, so no detours, shuttles or ferries) as a switch, named
  "Red Line toward Alewife". Commuter rail is in now (badge "CR", owner's choice), for finding
  stations too. A bus stop lists only the directions that stop there.
- Up to 10 followed directions (`settings.transit.follow`, in his order); up to 6 starred.
  Older settings (stops) start empty: he picks again.
- The board shows one row per followed direction with its next departure (the headsign of that
  trip, so "Braintree" or "Ashmont"). More than 6 with something coming: starred ones first, then
  the soonest of the rest (owner's choice). Then the rows go in his order or soonest on top, a
  choice on the phone ("Row order on the board", `settings.transit.order`, default his order;
  the owner first chose his order, then asked for both).
- Live or scheduled: a direction with any live prediction shows predictions only (white time, live
  icon to the left of the time, owner's look B); one with none shows the timetable's next
  departure (gray, no icon), for example commuter rail before it leaves its terminal. The
  timetable for the next 3 hours is read every 10 minutes (`/schedules`, D1 `mbta_sched`;
  Boston service day, before 3 AM counts as the day before).
- Phone: Following list (star, move up, move down), row order switch, Your stops with Change,
  Next departures for every followed direction ("Nothing in the next 3 hours" when empty).
- Rows with nothing coming are left out; the rest move up (no blank rows in between).
- Checked against the real MBTA at Porter (10:17 AM): Red both ways live, Fitchburg to North
  Station live, to Wachusett from the timetable (23 min); the 77, 83 and 96 stop on Mass Ave
  offered one direction each. Phone checked at 375 px: card switches, star, arrows with focus
  kept, the limit of 10 (other switches locked, stars capped at 6), both row orders.
  `test_mbta.mjs` 28 rules; `test_screens.py` 2,702 screens; `test_loop.py` 1 new rule.

Address search (added 2026-12-16, owner's request): the same box takes a street address ("12 Elm
St, Somerville") and lists the stops nearest to it, with distances from the address. The server
looks it up with the US Census Bureau's free geocoder (no key, no sign-up, US government data so
no credit line needed; chosen over OpenStreetMap's, which also knows landmarks but needs a credit
and has stricter use rules). Street addresses only, Massachusetts only (the MBTA area box reaches
into New Hampshire, found in testing); ", MA" is added when nothing matches without it; an address
in several towns asks for the town ("100 Main St" matches 50). Words with a number try the address
first, then station names ("Route 128"); plain numbers stay bus stop numbers. The phone shows the
matched address with its ZIP code, since a street can exist twice in one city ("24 Beacon St,
Boston" matched Hyde Park, 02136, not the State House). Not stored; only the place rounded to
about 100 m goes to the MBTA. Counts toward the 120 searches an hour. `test_mbta.mjs` 31 rules.
Checked with the real Census and MBTA: 1890 Mass Ave, Cambridge gave a bus stop at 4 m and Porter
at 37 m.

Editing and combining (owner, 2026-12-16; board version 11, "py-v11" / "web-v11"):
- Bus numbers were lit for a while (white text on the yellow at 45%); the owner reverted it the same
  day: buses are black numbers (unlit pixels) on full yellow again, the MBTA's own colors.
- Following list like a phone's own list: an Edit button right of the "Following" heading (Done to
  leave). In Edit mode each row has a trash can (delete at once) on the left and a handle on the
  right: drag it to move the row (the others slide apart), or hold it over the middle of another row
  (that row lights up amber, the dragged one shrinks) and let go to combine them. Keyboard: arrows
  on the handle move, Shift and an arrow combine with the row above or below. Combined rows have
  Split (one row per line again). Stars only outside Edit mode.
- A row can hold several directions (`settings.transit.follow`: [{ star, dirs: [...] }]; the old
  one-direction entries are read as rows): it shows whichever leaves next, with that line's badge
  (each departure in the board reply carries its own badge, colors and bus). Still 10 directions in
  all; stars are per row. Reordering, starring or combining does not make a new MBTA request.
- "Your stops" removed. A stop's card lists its directions with a + each (follows it at once, as
  its own row; a checkmark once followed; Done closes it). Removing is the trash in Edit mode.
- Checked at 375 px against the real MBTA: + on the 77 and 96 at Mass Ave @ Porter, a mouse drag
  moving Alewife to the top, dropping the 96 on the 77 (one row "77 96"), Split, Shift+arrow,
  trash, focus kept on the moved row's handle each time; the mirror showed the combined row as
  "96" with lit digits. `test_mbta.mjs` 33 rules; `test_screens.py` 2,705 screens.
- Next two departures (owner, same day, still version 11): a switch "Show the next two departures"
  in the Transit tab's "On the board" section (`settings.transit.two`, default off, for every row or
  none; the reply's `transit.two`). Each row then shows "3, 12 MIN" (the first's MIN dropped when
  both are minutes; "ARR, 6 MIN"; "47 MIN, 1H 47M"), each part in its own color (white live, gray
  timetable, amber ARR/BRD/NOW); the live icon is for the first only. Destinations are cut shorter
  to fit. The phone's Next departures shows both too ("1 min, 4 min"). `test_screens.py` 2,722
  screens (two times in every case); checked on the phone and the mirror with real data.
- Live icon optional (owner, same day, still version 11): a switch "Show the live icon" under
  "On the board" (`settings.transit.liveIcon`, default on; the reply's `transit.liveIcon`). Off:
  no icon and no space kept for it, live times told apart only by their brighter white (timetable
  gray). The phone's Next departures follows it too. `test_screens.py` 2,730 screens.

One train (owner, 2026-12-16; board version 12, "py-v12" / "web-v12"):
- Sketches in `single-train-sketches.png` (A big countdown, E split-flap, B line strip, C platform,
  D map); the owner picked B and C as the two views.
- Phone: "What the board shows" at the top of the Transit tab: All rows / One train. One train lists
  every direction he follows (one to pick) and the view: Line (B) or Platform (C). The "On the
  board" switches (order, two departures, live icon) are for All rows and hide in One train.
  Settings `transit.one` = { on, key ("stop|route|dir", a followed direction, else his first), view }.
- Server: the board reply's `transit` has that direction as its only row plus `transit.one`
  (stations, here, more, trains). Each reading also asks where that direction's trains are
  (`/vehicles`, one more request, D1 `mbta_trains`); the stations in order come from its most
  typical route pattern through his stop, once a day (D1 `mbta_line`). A train between stations is
  placed by projecting its position between them. 7 stations, at most 4 before his.
- Line view: the strip with his stop outlined, trains as small cars (the next one full color with an
  amber headlight, others dimmer), a train with a prediction at his stop sliding toward it between
  check-ins; the next time at 2x, "THEN 9, 16 MIN" after it.
- Platform view: the stop name and "TO ..." on a dark band, the next time at 2x on a tiled wall, a
  headlight glowing in the tunnel from 90 s out, the train pulling in over the last 30 s (slowing
  down), doors open and "MIND THE GAP" while it boards, pulling out over 6 s after it leaves.
- Found with real data: at Porter (two stops from Alewife) the next trains toward Ashmont/Braintree
  are often still riding toward Alewife, so they only appear on the strip once they turn around.
- `test_screens.py` 2,845 screens (123 one-train screens through a whole arrival, buses, odd data);
  `test_loop.py` checks that the board redraws as the train moves and matches a full drawing;
  `test_mbta.mjs` 36 rules. Speed on the S3 not measured: the platform redraws the whole screen
  about 4 times a second while a train pulls in.

One train, round 2 (owner, same day, still version 12):
- Its own list: `transit.one.list` (up to 10 directions, apart from Following), `key` picks the one
  shown, `on` is the mode (on with an empty list: the board shows his rows until he adds one).
  Phone: in One train mode the tab shows "Your trains" (a radio per train, a trash can each) and
  the view; Following and its switches hide; the stop card's + adds to the list of the mode shown.
  While it is on, only that direction is read from the MBTA (`boardFollow`), and the phone's Next
  departures shows it.
- Platform: three cars (the front one still stops at x 70, fully on screen; the last is cut by the
  left edge), the tunnel and its headlight glow removed (tiles fill the wall), the clock bottom
  right instead of "THEN ...", "MIND THE GAP" centered while the doors are open.
- No rolling back: the board remembers the train (`transitOneStep` / `transit_one_step`, by trip
  id; timetable departures by their time): once it started to pull in it never moves back (a later
  prediction holds it where it is until the curve catches up), and once at the platform it stays
  with open doors and "BOARDING" until that trip is gone from the departures, then pulls out. The
  server keeps a subway train still standing at his platform after its departure time listed as
  boarding (a minute ahead each reading) until the MBTA shows it has left. Board, simulator and
  mirror each keep this memory.
- Line view going north (the last station shown is further north than the first): drawn right to
  left, trains facing left (`one.flip`), so Alewife stays on the left both ways.
- Checked with real data: a late Braintree train (its prediction slipped from 34 to 21 s over half
  a minute) pulled in, boarded with "MIND THE GAP" and the clock, and stayed until the MBTA dropped
  it. `test_screens.py` 3,329 screens (with 484 frame-by-frame memory steps compared between the
  browser and Python), `test_mbta.mjs` 37 rules.
- Then (owner): no "MIND THE GAP" on the platform and no "THEN ..." on the line view; both show
  only the clock (bottom right).
- Then (owner): short names, never the word "station" (`shortName` in `mbta.js`, for `one.stop`
  and `one.to`): a bus stop's street only (before " @ ", " opp ", " before ", " after ", " at ",
  " near "), Massachusetts as MASS, Avenue as AVE, Street as ST, no "Station"/"Sta", no " via ..."
  tail. The platform header has no "TO": "MASS AVE" left, "HARVARD" right (checked with the real
  77 at Massachusetts Ave opp Beech St toward Harvard Station). North Station reads "NORTH".
- Then (owner): the line view for a bus has no stop codes under the dots (bus stop names make poor
  3-letter codes); trains keep theirs.

ARR rolling back to "1 MIN" (owner saw it often on All rows, 2026-12-16):
- Recorded 6 minutes of real Red Line predictions (Porter, Harvard, Downtown Crossing, both ways,
  every 5 s) and replayed them the way the board shows them. Cause: as a train nears the platform
  it slows, and the MBTA's predicted arrival slips later, about 1 s every 5 s; the board reads every
  20 s and counts down at full speed in between, so it reached ARR, then the next reading put it
  back to "1 MIN" (4 times in 6 minutes; all with the train already incoming, none held at an
  earlier station).
- Fix on the server (`keepArriving` in `mbta.js`, so it works for every board version, the mirror
  and the phone): a trip whose earlier arrival is already within 30 s keeps that time when a new
  reading says it is later, unless the new time is more than 90 s away (a real delay shows again).
  Replayed on the same data: 0 roll-backs. `test_mbta.mjs` 38 rules.

## Feature 5: home page layout (owner's spec, 2026-12-16; built)

The tab bar is gone. The page is called le_matrix. Design language comes later; this is the layout.

Header and home (`#home`):
- Title "le_matrix" with an on/off switch beside it (`settings.power`; off keeps the chosen state, on returns to it). The old Off board state became this switch (an old saved "off" turns into power off).
- The board status line ("Board online, last check-in ...") links home.
- The sample-data banner stays (before PDGA is connected), then Board updates (patch notes) at the top.
- Board state: one card per state, in this order and with these names: PDGA Leaderboard, Spotify Now Playing, MBTA Tracker, Clock, Idle Animation. Each card has a thumbnail of the board screen and a cog in the bottom right that opens that state's settings page; the rest of the card picks the state. Spotify can't be picked until it is set up on the server, but its cog still opens the setup.
- Display: brightness, and seconds per page as a number box (3 to 120).
- Quiet hours: as before, plus a dim brightness slider (5% to 50%, `quiet.dim`, 10% to start) between "During quiet hours" and "Time zone", shown when Dim is chosen.
- A link to the full-size mirror, then Data attribution (PDGA, Spotify, MBTA/MassDOT credits together).
- Board now (the live mirror on the phone) is removed.

PDGA Leaderboard (`#golf`):
- Layout: During round (dropdown and thumbnail); Between rounds (transition buffer, layout between rounds: Results, Idle Animation, MBTA Tracker, Clock, or Spotify Now Playing once set up); After event (transition buffer, Results or Idle Animation); Between events (a switch and a layout: Idle Animation, MBTA Tracker, Clock, Spotify; until the next event starts; switched off, the board goes dark between events). Server: `golfShows` in `phases.js`, `settings.betweenEvents` {on, show}; the board gets that state's reply, so no new board software.
- Players: one search box ("Name or PDGA #") with a Search button; still grouped under tag headings with a count and an all-on switch. Each player: a tag color dot (tap to change the tag), name, PDGA number and current or next event, an on switch with no label text, and a trash can. "6 of 9 players on the board" under the list. The search popup card and "Player data provided by PDGA" under results stay. The sample-player picker shows only before PDGA is connected.
- Tags: an Edit button across from the title. Tags show color and name and drag by their handle to reorder (arrow keys on the handle too). In Edit mode each has a trash can, and tapping one opens the tag card to rename or recolor it. "Add tag" below the list opens the same card for a new tag. Deleting a tag with players asks where they go.
- Demo mode moved here.
- The explanatory notes are gone.

Spotify Now Playing (`#spotify`): Spotify account as before; Layout = the old "Playing now" (song, "From Spotify", "Open this song in Spotify", Show album cover).

MBTA Tracker (`#transit`):
- Layout: Departure Board / Single Train (no notes under it).
- Departure Board: Following (unchanged) with "Stars get priority when over 6 directions are selected."; Data: Departure list order (Custom / Soonest, with its description), Show next two departures, Show live icon; Add stop; Next departures (with the Live note).
- Rule change: a starred direction whose next departure is more than 20 minutes away is sent to the board without its star, so a sooner unstarred one can take its row (`STAR_WITHIN_S` in `mbta.js`).
- Single Train: the train list (no "Your trains" heading), Layout (Line / Platform dropdown with thumbnail), Add stop, Next departures.

Clock (`#clock`) and Idle Animation (`#idle`): the same choices, each with a thumbnail instead of a description. Idle keeps the Game of Life colors (shown when Game of Life is picked) and one note that it also shows when the other states have nothing.

Thumbnails: `js/thumbs.js` draws each one once with the board's own code (screens.js, life.js) from fixed made-up data, at the phone's pixel size, only on the page in view; served to the phone like the mirror files.

## Feature 6: Weather (planned and built 2026-12-16)

The owner's picks, from the sketches on `weather-ideas.html` (2026-12-16):
- A sixth board state, "Weather", with its own card on the home page and its own page (`#weather`).
- Layouts he wants as options (sketch numbers): 1 Right now, 2 Now and the next hours, 3 Five days, 4 The next 24 hours as a graph, 5 A living scene, 9 UV through the day, 12 Wind today, 13 Wind this week (Friday to Sunday marked), 14 Disc golf forecast. Not taken: 6 Rain or snow soon, 7 One panel each, 8 UV gauge, 10 Wind compass, 11 Wind flow.
- Most important to him: UV for the day, wind for the day and for the week, especially into the weekend.
- Most layouts can show the place name (a switch on the phone).
- The disc golf forecast: the coming Friday, Saturday and Sunday (conditions, high, low, wind with gusts and direction, UV) at a place he sets apart from home (a course).
- Units: Fahrenheit and mph (suggested, owner said go ahead).

### How it works (decided with the owner's "plan and build")
- Source: Open-Meteo (free with no key for non-commercial use, data under CC BY 4.0, so the phone page credits it with a link). Only the server asks, in `server/src/weather.js` (the only file that calls it). One request per place gives now, 8 days by the hour and 8 days by the day, already in Fahrenheit and mph. Weather codes (WMO) are turned into seven kinds: clear, partly cloudy, cloudy, fog, rain, snow, storm (clear and partly cloudy have a night version with a moon).
- Places: his home place and the course, each found by the place search on the phone (ZIP code or town, US only; Open-Meteo's geocoding, called only from `weather.js`). Only the chosen name and its latitude and longitude are kept. Nothing is read until a place is set.
- When: the server reads the weather for a place at most every 10 minutes, and only while the Weather state is on screen (or is what Disc golf shows between rounds or events); the board's reply carries a small summary, never the raw reply.
- The board cycles through the layouts he switches on, one per page, every "seconds per page" (one layout on: it stays). The living scene moves 10 times a second, drawn from the server's time so the mirror shows the same frame.
- Board version 15 ("py-v15", "web-v15"); the font gets a degree sign.

### Phone page (`#weather`)
- Place (home): the place name with a Change button that opens a search box (ZIP code or town) and a list of matches; Show the place on the board (switch).
- Layouts: a switch and a thumbnail for each of the nine, in the order above (the board shows them in that order).
- Disc golf forecast, renamed "Weekend Ahead" by the owner (2026-12-16; id `discgolf` unchanged): its own place (same search), used only by that layout.
- Data attribution on the home page gets "Weather data by Open-Meteo.com" with its link.

## Feature 7: Board colors (owner's spec, 2026-12-17; built)

A color panel for picking the board's true palette by eye on the LEDs ("maybe 4 shades of each color
intended to be shown on the board and then I can select which ones look the best").

Owner's choices: picked on the phone page; core colors plus the MBTA lines; shade 1 is today's color
and 2 to 4 are alternatives.

- Phone: a "Board colors" link on home (with "n of 19 picked") opens `#colors`: a switch "Show colors
  on the board", then one row per color family (name, what it is used for, a Show button, 4 square
  shades numbered "1 now", 2, 3, 4). Tapping Show turns the test on with that family; tapping a shade
  saves the pick and, while the test is on, shows that family. The family on the board has the dotted
  amber outline and its button reads "Showing".
- Server (`server/src/palette.js`): 19 families (12 core: white, warm white, gray, dark gray, green,
  Spotify green, red, dark red, amber, blue, yellow, pink; 7 MBTA: Red, Orange, Green, Blue, Commuter
  Rail, Silver, Bus). Settings `palette` (family -> 1 to 4) and `colorTest` {on, family, until}: on for
  30 minutes from turning it on or changing the family. While on, the board reply's display is state
  "colortest" with `colorTest` {id, name, shades, picked, n, count}, the board on at his normal
  brightness (not quiet hours), check-ins every 5 s.
- Board (version 18): `Screens.drawColorTest` / `screens.draw_color_test`: four 32 px columns, each the
  shade's number at 2x, a 24 x 12 swatch, "ABC" and "-12", a line, and NOW under shade 1 or PICK under
  his pick. The mirror and board-sim draw it too (board-sim preview `?colortest=1`).
- More options (owner, 2026-12-17, while picking): Spotify green, the Red Line and the Green Line have 8
  shades (their first 4 unchanged, so picks keep their meaning; the new ones include his pick for the
  main Green or Red). With more than 4 shades the board's columns are 16 px wide (board version 19).
- Built in (2026-12-17, his first round: 16 picks; gray, Blue Line and Silver Line kept): the picked
  colors replaced today's in js/screens.js and board/lib/screens.py (green under par 40,200,0; red over
  par 255,0,0; amber 255,140,0; pink disc 255,40,90; dark red 180,20,0; blue eagle, rain and wind
  0,110,255; Spotify green 0,255,0; warm clock digits and train lamp 255,190,120; lightning and the
  sun icon 230,160,0), js/wxicons.js (sun, rain), and mbta.js BOARD_LINE_COLORS for the board's line
  colors (Red 255,0,0; Orange 255,100,0; Green 0,255,0; Commuter Rail 180,0,200; Bus 255,220,0; the
  phone keeps the MBTA's). In palette.js each pick became shade 1, the old color shade 2; his picks
  were cleared. Board version 20. Idle animations keep their own colors (not in this round).

## Later (not started)

Ideas raised, to take one at a time:
- Faster response while the phone page is open (board checks in every 10 s).
- Instant actions: next page, spotlight a player, custom message, off until morning.
- Home screen app icon.
- The S3's UP and DOWN buttons on the board.
- Board offline notice; changing the board's Wi-Fi without a laptop.
- Tags changing what the board shows (order, markers, fewer pages for some tags).
