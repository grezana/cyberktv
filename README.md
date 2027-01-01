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

After a song finishes, **Control** accepts one audience rating per room
ticket for 60 seconds or until the next performance finishes. Skips and
playback errors do not start a poll. **Profile** ranks singers by their
average rating across all votes, breaking ties by vote count. The existing
random party score is independent of the ratings.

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
the tab's room. A new TV tab can resume the last disconnected room stored
in that browser. Disconnected rooms expire after 12 hours. Phone tickets
are tab-specific. Use the TV to pair again if browser storage is cleared.

Optional settings include `PORT` (default 3000), `CYBERKTV_HOST` for the
listen address, and `PUBLIC_URL` for the base address in QR codes.

## TV and remote

Tap or press a key on the TV once per page load to enable Web Audio.
The five remote reactions trigger distinct sounds and animations in all
three display modes. The remote volume and mute controls affect the
YouTube player. The reactions use a separate audio path.

During the final 25 seconds of a video with known duration, the TV shows
the next singer and title at the top. Oversized titles scroll horizontally.
The queue sidebar starts hidden in new rooms. Enable it under Remote →
TV display → Standard. Tablets use side navigation and a queue preview
on the Remote screen.
