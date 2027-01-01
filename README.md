# CyberKTV

Run `npm ci` with Node.js 18 or later, then `npm start`. Open
http://localhost:3000/tv.html on the TV computer. Tap to enable audio.
Phones on the same network can scan the QR code or use the address
shown on the TV. Run `npm test` for the Socket.IO and recovery tests.

## Hosting

1. Join from a phone. Choose **Host PIN** on the TV or press **H**.
2. On the phone open **Profile → Party → Pair as host**. Enter the six
   digits within a minute. Pairing moves the host role to that phone.
   A PIN expires after five failed attempts or one successful pairing.
3. Use **Host and DJ controls only** to reserve playback, reordering,
   theme and display controls. Guests can request songs, edit their own
   singers, remove their own upcoming requests, react and vote.
   With this option off, playback and queue controls are shared.
4. **Lock new joins** allows already admitted phones to reconnect in the
   same tab. Removing a phone revokes that ticket. Lock the room to keep
   new browsers from entering. If the host loses their tab, choose
   **Host PIN → Unlock room** on the TV, then generate a fresh PIN.
5. **End session** clears the server's room and opens a fresh TV room.
   Local favorites and playlists remain on the phone.

**Fair singer rotation** groups requests by singer name, ignoring case.
Songs stay in request order within each singer's group. Use distinct
names for different people. The current singer goes last in the next
round. Turn rotation off to use the arrows and drag handles again.

After a completed song, all connected remotes receive a one-tap ballot during
the configured break, including the last song. Each room ticket gets one
rating. Home reopens a dismissed ballot and shows live standings. The ballot
closes at the deadline, on Next or when the host disables voting. Skips and
playback errors do not open a poll. The song average covers that performance.
Home and Profile rank singers by their average across all audience votes.
Equal averages share a rank. The TV shows the live rating and participation during the countdown. Once
voting closes, rated songs get a two-second animated reveal before playback
continues. Manual Next skips the reveal. Unrated songs receive no score.
Clean display mode keeps the overlay hidden.

Under Profile → Party, the host can block self-votes for subsequent ballots.
Phones matching the assigned singer name (ignoring case and outer spaces)
are excluded by ticket. Use distinct names. This is a room convention, not
identity verification. Participation includes eligible connected tickets
and any that already voted before leaving. The Audience Choice minimum
defaults to one vote and can be set to 1–10 total votes per singer across
the session. The leaderboard includes all rated singers. Stage Star uses
completed songs regardless of voting.

**Queue → Save playlist** stores the current and upcoming videos on the
phone. **My playlists** adds a saved list to the current room under your
name. Language categories in **Add Song** use YouTube search keywords.
Selecting a language with no query searches for popular songs in it.

## Session recovery

The server writes a private JSON snapshot in `.sessions/rooms.json`.
Use a single server process and a persistent directory outside the public
web root. Set `CYBERKTV_DATA` to change the directory. Protect this file
because it contains room credentials, names, queues and votes. Allow the
server to write to the directory. The repository ignores the default path.

Changes are batched for 300 ms. Playback checkpoints run every 30 seconds.
An abrupt power loss can roll back recent changes or playback position.
Use the same browser and site address to recover a TV. Reloading restores
the tab's room. A fresh TV tab offers up to 12 remembered rooms, excluding
active and expired rooms. Choose one or start fresh before the newest
disconnected room resumes after six seconds. Rooms expire after 12 hours
offline. Phone tickets are tab-specific unless background alerts are enabled. Use the TV to pair again if browser storage is cleared.

Optional settings include `PORT` (default 3000), `CYBERKTV_HOST` for the
listen address, and `PUBLIC_URL` for the base address in QR codes.

## TV and remote

Tap or press a key on the TV once per page load to enable Web Audio.
The five remote reactions trigger distinct sounds and animations in all
three display modes. Each reaction uses a local 1.5-second WAV clip.
Applause triggers clapping, Kiss a lip smack, Fire crowd cheering, LoL
laughter and Star a disco beat. The remote volume and mute controls affect the
YouTube player. The reactions use a separate audio path.

During the final 25 seconds of a video with known duration, the TV shows
the next singer and title at the top. Oversized titles scroll horizontally.
New rooms start in Standard mode with room code, QR, song details and
queue enabled. Change these under Remote → TV display. Tablets use side navigation and a queue preview
on the Remote screen.

Home opens on join and shows the current performer, upcoming requests,
library shortcuts, reactions and room actions. On touchscreens swipe left
on a queued title to edit its singer, or tap the singer name. Recent search
shortcuts clear when you leave. Use the device reduced motion setting to
limit stage and navigation effects. On TVs with cropped edges, press D
and set the TV edge margin. The browser remembers this adjustment.

### During a performance

- Select **Full screen** on the TV or press **F**. Press F again or Esc
  to exit. Move the pointer or tap near the upper right to reveal the
  TV controls. The TV requests a screen wake lock in fullscreen where
  available. Fullscreen and wake lock support depend on the browser.
- Reactions play at a fixed 100% level.
- **Remote → Between songs** sets the handoff and voting window to
  2, 4.5 (default), 8 or 12 seconds.
  The setting takes effect at the next finish. Next starts the queued
  request immediately, even during the countdown. Playback errors still
  advance after 1.5 seconds. Room audio and timing settings use the same
  permissions as playback controls and survive session recovery.
- **Profile → Next singer alerts** is on by default. Keep the remote
  open for the 25-second reminder and the countdown. Use distinct names.
  The assigned singer name is matched against connected phones, ignoring
  case. If several match, the requester gets the alert if their name
  matches. Otherwise ambiguous assignments are skipped. Changes to the
  queue or singer update the alert. Tap × to dismiss it.
- Vibration is optional on supported phones. YouTube buffering can affect start times.

## Hosting a party

On Windows, install Node.js 18+ with npm and double-click **Start CyberKTV.cmd**.
It installs missing dependencies on first use, starts or reuses the server
and opens the TV in your default browser. Keep the first console open.
Select the TV activation overlay to allow sound.

- **Remote → Idle music & lighting** controls the local instrumental loop and
  animated backdrop. Set idle volume to zero for silence.
- As host, open **Profile → Birthday celebration** and enter a name and date.
  One greeting runs on that date using the TV's local clock when idle and
  activated. A song takes priority. Schedule again for another greeting.
- End the room from the host controls to see the recap on connected screens.
  Completed songs count even when voting is disabled. Ratings come from guests.
  Audience Choice recognizes the highest average rating. Stage Star
  recognizes the most completed songs. Tied singers share each award.
- The connection label measures round-trip time to the room every eight
  seconds. For a buffering video check the internet connection separately.
  Press **D** on the TV for diagnostics, audio test, reconnect and reload.

## Locked-phone alerts

Serve the app on a trusted HTTPS origin through a reverse proxy that forwards
Socket.IO upgrades. Set PUBLIC_URL to that HTTPS origin for QR codes and set
VAPID_SUBJECT to a valid mailto: contact before starting. The LAN HTTP link
supports foreground reminders. On iOS/iPadOS 16.4+ install the remote on the
Home Screen and launch it there. In Profile choose **Enable notifications**
and grant permission. Use distinct singer names. The next song title may
appear on the lock screen. The browser remembers the room ticket locally.
Use Disable notifications or leave the room on shared devices.

The server sends a short-lived Web Push reminder for the assigned singer
when the remote is hidden or disconnected in the last 25 seconds. Internet
access, device notification settings and provider availability affect delivery.
Verify on a locked device before a party.

## Backups

Keep the entire data directory private, including push-keys.json and
subscription details. The server mirrors rooms.json to rooms.json.bak and
rotates six checkpoints (.bak.0 through .bak.5) at five-minute intervals.
Startup tries the mirror then checkpoints if the primary is unreadable.
Ending a room removes it from snapshots. For disk failure protection,
copy the directory to separate protected storage while the server is stopped.

### TV queue and closing ceremony

The standard TV sidebar shows the queue position, title, singer and thumbnail.
Scroll the list to see more requests. When the host ends a room with completed
performances, the TV presents the awards in sequence for ten seconds, then
opens the session summary. Press Escape or choose Skip to summary to finish
early. Phones show the summary immediately. Award music uses the TV reaction
level and respects playback mute. Reduced motion disables the confetti and
winner animations.
