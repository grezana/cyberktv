const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { v4: uuidv4 } = require('uuid');
const path = require('path');
const os = require('os');

// Detect LAN IP (prefer Wi-Fi / Ethernet over virtual adapters)
function getLanIP() {
  const nets = os.networkInterfaces();
  const candidates = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === 'IPv4' && !net.internal) {
        const priority = /wi.fi|ethernet|en\d|eth\d|wlan/i.test(name) ? 0 : 1;
        candidates.push({ ip: net.address, priority });
      }
    }
  }
  candidates.sort((a, b) => a.priority - b.priority);
  return candidates[0]?.ip || 'localhost';
}
const LAN_IP = getLanIP();

// PUBLIC_URL is set in production (e.g. Railway, Render).
// When set, QR codes and join links use this instead of the LAN IP.
const PUBLIC_URL = process.env.PUBLIC_URL
  ? process.env.PUBLIC_URL.replace(/\/$/, '')   // strip trailing slash
  : null;

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  pingTimeout: 5000,   // detect dead connections within ~5s (default is 20s)
  pingInterval: 3000,
});

app.use(express.static(path.join(__dirname, 'public')));
app.get('/', (req, res) => res.redirect('/tv.html'));

// Try to load youtube-sr for search
let YouTube = null;
try {
  YouTube = require('youtube-sr').default;
} catch (e) {
  console.warn('youtube-sr unavailable — search disabled, URL paste still works');
}

// In-memory room store
const rooms = new Map();
const party = require('./party');
const { openStore, TTL } = require('./sessions');
const dataDir = path.resolve(process.env.CYBERKTV_DATA || path.join(__dirname,'.sessions'));
const publicRoot = path.resolve(__dirname,'public');
const relativeData = path.relative(publicRoot,dataDir);
if (relativeData !== '..' && !relativeData.startsWith('..'+path.sep) && !path.isAbsolute(relativeData)) {
  throw Error('Keep CYBERKTV_DATA outside public');
}
const store = openStore(rooms, require.main === module ? path.join(dataDir,'rooms.json') : null);
if (require.main === module) io.pushService = require('./push').createPush(dataDir, rooms, store);
app.get('/health', (req,res) => res.json({app:'CyberKTV',ready:true}));

function closeRoom(room) {
  clearTimeout(room.advanceTimer);
  clearTimeout(room.cleanup);
  rooms.delete(room.code);
  io.to(room.code).emit('room-closed', party.recap(room));
  for (const client of io.sockets.sockets.values()) {
    if (client.rooms.has(room.code)) client.resetRoom();
  }
  store.flush(room.code);
}
function expireLater(room) {
  clearTimeout(room.cleanup);
  room.cleanup = setTimeout(() => closeRoom(room), Math.max(0, room.expires-Date.now())).unref();
}
for (const room of rooms.values()) expireLater(room);

function generateCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do {
    code = Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  } while (rooms.has(code));
  return code;
}

function newRoom(code) {
  return {
    code,
    tvSocketId: null,
    queue: [],
    ...party.defaults(),
    recent: [],
    displayMode: 'standard',
    currentSong: null,
    isPlaying: false,
    currentTime: 0,
    duration: 0,
    volume: 80,
    idleVolume: 22,
    ambient: true,
    reactionVolume: 65,
    gapMs: 4500,
    showPlaylist: false,
    showQR: true,
    showRoomCode: true,
    showSongDetails: true,
    isMuted: false,
    clientCount: 0,
  };
}

function publicState(room) {
  return {
    roomCode: room.code,
    queue: room.queue,
    recent: room.recent,
    displayMode: room.displayMode,
    currentSong: room.currentSong,
    isPlaying: room.isPlaying,
    currentTime: room.currentTime,
    duration: room.duration,
    volume: room.volume,
    idleVolume: room.idleVolume ?? 22,
    ambient: room.ambient ?? true,
    reactionVolume: room.reactionVolume ?? 65,
    gapMs: room.gapMs ?? 4500,
    transitionMs: room.ending ? Math.max(0, room.nextAt - Date.now()) : 0,
    showPlaylist: room.showPlaylist,
    showQR: room.showQR,
    showRoomCode: room.showRoomCode,
    showSongDetails: room.showSongDetails,
    isMuted: room.isMuted,
  };
}

function extractVideoId(input) {
  if (!input) return null;
  const patterns = [
    /[?&]v=([a-zA-Z0-9_-]{11})/,
    /youtu\.be\/([a-zA-Z0-9_-]{11})/,
    /embed\/([a-zA-Z0-9_-]{11})/,
    /shorts\/([a-zA-Z0-9_-]{11})/,
    /^([a-zA-Z0-9_-]{11})$/,
  ];
  for (const p of patterns) {
    const m = input.trim().match(p);
    if (m) return m[1];
  }
  return null;
}

const short = (v, n = 256) => typeof v === 'string' && v.length <= n;
const seconds = v => Number.isFinite(v) && v >= 0 && v <= 604800;
const songRef = p => short(p.songId);
const checks = new Map(Object.entries({
  'join-room': p => short(p.code, 16) && short(p.name ?? ''),
  'search-songs': p => short(p.query) && short(p.language ?? '', 32) && p.query.trim() && Number.isSafeInteger(p.requestId),
  'get-video-info': p => short(p.url, 4096),
  'add-song': p => short(p.videoId, 11) && /^[\w-]{11}$/.test(p.videoId)
    && short(p.title ?? '', 512) && short(p.singerName ?? '') && short(p.channel ?? '')
    && short(p.duration ?? '', 32) && short(p.thumbnail ?? '', 2048),
  'set-display-mode': p => ['standard', 'cinema', 'clean'].includes(p.mode),
  'place-song': p => songRef(p) && (p.beforeId === null || short(p.beforeId)),
  'move-song': p => songRef(p) && [-1, 1].includes(p.delta),
  'remove-song': songRef,
  'update-singer': p => songRef(p) && short(p.singerName),
  'seek': p => songRef(p) && seconds(p.time),
  'volume-change': p => Number.isFinite(p.volume),
  'reaction-volume': p => Number.isInteger(p.volume) && p.volume >= 0 && p.volume <= 100,
  'song-gap': p => [2000, 4500, 8000, 12000].includes(p.ms),
  'emoji-reaction': p => ['👏','❤️','💋','🔥','😂','⭐'].includes(p.emoji),
  'time-update': p => songRef(p) && seconds(p.currentTime) && seconds(p.duration),
  'next-song': songRef,
  'song-ended': songRef,
  'song-error': songRef,
}));

function validate(socket, [event, data, ack], next) {
  const check = checks.get(event);
  if (!check || (data && typeof data === 'object' && check(data))) return next();
  const error = 'Invalid request. Check your input.';
  if (typeof ack === 'function') ack({ error });
  else socket.emit('request-error', { error, event });
}

io.on('connection', (socket) => {
  let roomCode = null;
  let userName = 'Guest';
  let isTV = false;

  socket.use((packet, next) => validate(socket, packet, next));

  const { publish, admit, refreshQueue } = party.install(io, socket, () => rooms.get(roomCode), closeRoom);
  socket.onAny(event => {
    if (!['ping-room','diagnostics','saved-rooms','visibility'].includes(event) && event !== 'time-update' && event !== 'search-songs' && event !== 'emoji-reaction') store.save();
  });
  socket.resetRoom = () => {
    socket.leave(roomCode);
    roomCode = null;
    socket.data.member = null;
    isTV = false;
  };

  function leaveGuest(disconnected = false) {
    const room = rooms.get(roomCode);
    if (!roomCode || isTV) return;
    socket.leave(roomCode);
    if (room) {
      if (socket.data.member) {
        delete socket.data.member.socketId;
        if (!disconnected) delete socket.data.member.push;
      }
      socket.data.member = null;
      publish(room);
      room.clientCount = Math.max(0, room.clientCount - 1);
      io.to(roomCode).emit('client-count', { count: room.clientCount });
      io.to(room.tvSocketId).emit('client-left', { name: userName });
    }
    roomCode = null;
  }

  socket.leaveParty = leaveGuest;

  socket.on('ping-room', ack => { if (typeof ack === 'function') ack(); });
  socket.on('diagnostics', ack => {
    if (!isTV || typeof ack !== 'function') return;
    ack({store:store.status, search:!!YouTube, push:!!io.pushService, guests:rooms.get(roomCode)?.clientCount});
  });
  socket.on('saved-rooms', (list, ack) => {
    if (roomCode || !Array.isArray(list) || typeof ack !== 'function') return;
    const found = [];
    for (const entry of list.slice(0,12)) {
      const room = rooms.get(entry?.code);
      if (!room || room.tvSocketId || room.token !== entry.token || room.expires <= Date.now()) continue;
      found.push({code:room.code, song:room.currentSong?.title, queued:room.queue.length, expires:room.expires});
    }
    ack(found.sort((a,b)=>b.expires-a.expires));
  });
  socket.on('push-subscribe', (subscription, ack) => {
    if (typeof ack !== 'function') return;
    const ok = !!io.pushService?.subscribe(socket.data.member, subscription);
    ack({ok});
  });
  socket.on('visibility', hidden => {
    if (!socket.data.member || typeof hidden !== 'boolean') return;
    socket.data.member.background = hidden;
    party.cue(io,rooms.get(roomCode));
  });
  socket.on('idle-settings', data => {
    const room = rooms.get(roomCode);
    if (!room || !data || !Number.isInteger(data.volume) || data.volume < 0 || data.volume > 100 ||
        typeof data.ambient !== 'boolean') return;
    room.idleVolume = data.volume;
    room.ambient = data.ambient;
    io.to(roomCode).emit('idle-settings', {idleVolume:room.idleVolume, ambient:room.ambient});
  });
  socket.on('birthday', data => {
    const room = rooms.get(roomCode);
    if (!room || socket.data.member?.role !== 'host') return;
    if (data === null) room.birthday = null;
    else {
      if (!short(data?.name,40) || !data.name.trim() || !short(data.date,10) ||
          !/^\d{4}-\d{2}-\d{2}$/.test(data.date) || !Number.isFinite(Date.parse(data.date)) ||
          new Date(data.date).toISOString().slice(0,10) !== data.date) return;
      room.birthday = {name:data.name.trim(),date:data.date,id:uuidv4()};
    }
    io.to(room.tvSocketId).emit('birthday-plan',room.birthday);
    publish(room);
  });
  socket.on('birthday-due', id => {
    const room = rooms.get(roomCode);
    if (!isTV || !room?.birthday || room.currentSong || room.birthday.id !== id || room.birthday.played) return;
    room.birthday.played = true;
    io.to(roomCode).emit('celebrate', {name:room.birthday.name});
    publish(room);
  });

  socket.on('create-room', session => {
    if (roomCode) return;
    let room = rooms.get(session?.code);
    if (session?.previous && room?.tvSocketId) room = null;
    const resumed = !!room && room.token === session?.token;
    if (resumed) {
      clearTimeout(room.cleanup);
      const old = io.sockets.sockets.get(room.tvSocketId);
      room.tvSocketId = socket.id;
      old?.disconnect(true);
    } else {
      room = newRoom(generateCode());
      room.token = uuidv4();
      rooms.set(room.code, room);
    }
    room.tvSocketId = socket.id;
    roomCode = room.code;
    if (room.ending && !room.advanceTimer) advanceQueue(roomCode, room.ending);
    isTV = true;
    socket.join(roomCode);
    socket.emit('room-created', { roomCode, token: room.token, resumed, birthday:room.birthday,
      state: publicState(room), count: room.clientCount, advancing: !!room.advanceTimer,
      lanIP: LAN_IP, port: PORT, publicUrl: PUBLIC_URL });
  });

  socket.on('join-room', ({ code, name, ticket }) => {
    if (isTV) return;
    const upper = (code || '').toUpperCase().trim();
    const room = rooms.get(upper);
    if (!room) {
      socket.emit('join-error', { message: 'Room not found. Check the code and try again.' });
      return;
    }
    const isRejoin = roomCode === upper; // same socket already counted — sync button or re-emit
    const displayName = (name || 'Guest').trim().slice(0, 20) || 'Guest';
    if (!isRejoin) {
      leaveGuest();
      if (!admit(room, ticket, displayName)) {
        socket.emit('join-error', { message: 'Room locked or access removed. Ask the host.' });
        return;
      }
    }
    roomCode = upper;
    userName = displayName;
    socket.data.member.name = userName;
    socket.data.member.background = false;
    isTV = false;
    socket.join(roomCode);
    if (!isRejoin) room.clientCount++;
    socket.emit('room-joined', { pushKey:io.pushService?.publicKey, subscribed:!!socket.data.member.push, ticket: socket.data.member.token, state: publicState(room), lanIP: LAN_IP, port: PORT, publicUrl: PUBLIC_URL });
    publish(room);
    if (!isRejoin) io.to(room.tvSocketId).emit('client-joined', { name: userName });
    if (!isRejoin) io.to(roomCode).emit('client-count', { count: room.clientCount });
    console.log(`[${roomCode}] ${userName} ${isRejoin ? 're-synced' : 'joined'} (${room.clientCount} guests)`);
  });

  // ── Search songs ──────────────────────────────────────────────
  socket.on('search-songs', async ({ query, requestId, language }) => {
    if (!YouTube) {
      socket.emit('search-results', { requestId, results: [], error: 'Search unavailable on this server. Paste a YouTube URL below.' });
      return;
    }
    try {
      const results = await YouTube.search([query, language, 'karaoke'].filter(Boolean).join(' '), { limit: 12, type: 'video' });
      socket.emit('search-results', {
        requestId,
        results: results.map(v => ({
          videoId: v.id,
          title: v.title,
          thumbnail: v.thumbnail?.url || `https://img.youtube.com/vi/${v.id}/mqdefault.jpg`,
          duration: v.durationFormatted || '',
          channel: v.channel?.name || '',
        })),
      });
    } catch (e) {
      console.error('Search error:', e.message);
      socket.emit('search-results', { requestId, results: [], error: 'Search failed. Try pasting a YouTube URL instead.' });
    }
  });

  // ── Fetch video info from URL ─────────────────────────────────
  socket.on('get-video-info', async ({ url }) => {
    const videoId = extractVideoId(url);
    if (!videoId) {
      socket.emit('video-info-result', { error: 'Invalid YouTube URL or video ID.' });
      return;
    }
    try {
      const res = await fetch(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`);
      if (!res.ok) throw new Error('oEmbed failed');
      const data = await res.json();
      socket.emit('video-info-result', {
        videoId,
        title: data.title,
        thumbnail: `https://img.youtube.com/vi/${videoId}/mqdefault.jpg`,
        channel: data.author_name || '',
        duration: '',
      });
    } catch (e) {
      socket.emit('video-info-result', { error: 'Could not fetch video info. Check the URL and try again.' });
    }
  });

  // ── Add song to queue ─────────────────────────────────────────
  socket.on('add-song', ({ videoId, title, thumbnail, singerName, duration, channel }, ack) => {
    const reply = data => { if (typeof ack === 'function') ack(data); };
    const room = rooms.get(roomCode);
    if (!room) return reply({ error: 'Rejoin the room before adding songs.' });

    const song = {
      id: uuidv4(),
      videoId,
      title: title || 'Unknown Title',
      thumbnail: /^https:\/\/(?:[\w-]+\.)?(?:ytimg|youtube)\.com\//i.test(thumbnail) ? thumbnail : `https://img.youtube.com/vi/${videoId}/mqdefault.jpg`,
      singerName: (singerName || userName).trim() || 'Guest',
      duration: duration || '',
      channel: channel || '',
      addedBy: userName,
      owner: socket.data.member?.id,
    };
    if (!room.currentSong) {
      room.currentSong = song;
      room.isPlaying = true;
      room.currentTime = 0;
      room.duration = 0;
      io.to(roomCode).emit('state-update', publicState(room));
    } else {
      room.queue.push(song);
      refreshQueue(room);
    }
    reply({ id: song.id });
    io.to(room.tvSocketId).emit('song-added', { title: song.title, singerName: song.singerName });
  });

  // Move relative to an existing entry so a drag never replaces concurrent edits.
  socket.on('place-song', ({ songId, beforeId }) => {
    const room = rooms.get(roomCode);
    if (!room || songId === beforeId) return;
    const q = room.queue;
    const from = q.findIndex(s => s.id === songId);
    if (from < 0 || (beforeId !== null && !q.some(s => s.id === beforeId))) return;
    const [song] = q.splice(from, 1);
    q.splice(beforeId === null ? q.length : q.findIndex(s => s.id === beforeId), 0, song);
    io.to(roomCode).emit('queue-update', { queue: q });
    party.cue(io, room);
  });

  socket.on('set-display-mode', ({ mode }) => {
    const room = rooms.get(roomCode);
    if (!room) return;
    room.displayMode = mode;
    io.to(roomCode).emit('display-mode', { mode });
  });

  socket.on('move-song', ({ songId, delta }) => {
    const room = rooms.get(roomCode);
    if (!room) return;
    const q = room.queue;
    const i = q.findIndex(song => song.id === songId);
    const j = i + delta;
    if (i < 0 || !q[j]) return;
    [q[i], q[j]] = [q[j], q[i]];

    refreshQueue(room);
  });

  socket.on('remove-song', ({ songId }) => {
    const room = rooms.get(roomCode);
    if (!room) return;
    room.queue = room.queue.filter(s => s.id !== songId);
    refreshQueue(room);
  });

  socket.on('update-singer', ({ songId, singerName }) => {
    const room = rooms.get(roomCode);
    if (!room) return;
    const song = room.queue.find(s => s.id === songId);
    if (song) {
      song.singerName = (singerName || '').trim() || 'Guest';
      refreshQueue(room);
    }
    if (room.currentSong && room.currentSong.id === songId) {
      room.currentSong.singerName = (singerName || '').trim() || 'Guest';
      if (room.fair) refreshQueue(room);
      io.to(roomCode).emit('current-singer-update', { singerName: room.currentSong.singerName });
    }
  });

  // ── Playback controls ─────────────────────────────────────────
  socket.on('play-pause', () => {
    const room = rooms.get(roomCode);
    if (!room || !room.currentSong || room.advanceTimer) return;
    room.isPlaying = !room.isPlaying;
    io.to(roomCode).emit('playback-update', { isPlaying: room.isPlaying });
  });

  socket.on('next-song', ({ songId }) => advanceQueue(roomCode, songId));

  socket.on('seek', ({ time, songId }) => {
    const room = rooms.get(roomCode);
    if (room?.currentSong?.id !== songId || room.advanceTimer) return;
    time = Math.min(time, room.duration || time);
    room.currentTime = time;
    party.cue(io, room);
    io.to(room.tvSocketId).emit('do-seek', { time });
    io.to(roomCode).emit('time-update', { currentTime: time, duration: room.duration });
  });

  socket.on('reaction-volume', ({ volume }) => {
    const room = rooms.get(roomCode);
    if (!room) return;
    room.reactionVolume = volume;
    io.to(roomCode).emit('reaction-volume', { volume });
  });

  socket.on('song-gap', ({ ms }) => {
    const room = rooms.get(roomCode);
    if (!room) return;
    room.gapMs = ms;
    io.to(roomCode).emit('song-gap', { ms });
  });

  socket.on('volume-change', ({ volume }) => {
    const room = rooms.get(roomCode);
    if (!room) return;
    room.volume = Math.max(0, Math.min(100, Math.round(volume)));
    io.to(roomCode).emit('volume-sync', { volume: room.volume });
  });

  socket.on('emoji-reaction', ({ emoji }) => {
    const room = rooms.get(roomCode);
    if (!room) return;
    room.reactions = (room.reactions || 0) + 1;
    io.to(roomCode).emit('emoji-reaction', { emoji, name: userName });
  });

  socket.on('toggle-playlist', () => {
    const room = rooms.get(roomCode);
    if (!room) return;
    room.showPlaylist = !room.showPlaylist;
    io.to(roomCode).emit('playlist-visibility', { show: room.showPlaylist });
  });

  // Combined QR + room-code toggle (both always in sync)
  socket.on('toggle-qr-room', () => {
    const room = rooms.get(roomCode);
    if (!room) return;
    const newVal = !room.showRoomCode;
    room.showQR = newVal;
    room.showRoomCode = newVal;
    io.to(roomCode).emit('qr-visibility', { show: newVal });
    io.to(roomCode).emit('room-code-visibility', { show: newVal });
  });

  socket.on('toggle-song-details', () => {
    const room = rooms.get(roomCode);
    if (!room) return;
    room.showSongDetails = !room.showSongDetails;
    io.to(roomCode).emit('song-details-visibility', { show: room.showSongDetails });
  });

  socket.on('mute-toggle', () => {
    const room = rooms.get(roomCode);
    if (!room) return;
    room.isMuted = !room.isMuted;
    io.to(roomCode).emit('mute-sync', { muted: room.isMuted });
  });

  socket.on('quit-room', () => {
    if (isTV) return;
    leaveGuest();
    socket.emit('quit-confirmed');
  });

  // TV reports time progress to mobile clients
  socket.on('time-update', ({ songId, currentTime, duration }) => {
    const room = rooms.get(roomCode);
    if (!room || !isTV) return;
    if (room.currentSong?.id !== songId || room.advanceTimer) return;
    if (room.currentTime === 0 && currentTime > 0) store.save();
    room.currentTime = currentTime;
    room.duration = duration;
    party.cue(io, room);
    socket.to(roomCode).emit('time-update', { currentTime, duration });
  });

  // TV reports song finished
  socket.on('song-ended', ({ songId }) => finish(songId, false));
  socket.on('song-error', ({ songId }) => finish(songId, true));

  function finish(songId, failed) {
    const room = rooms.get(roomCode);
    if (!isTV || room?.currentSong?.id !== songId || room.advanceTimer) return;
    if (failed) {
      room.failedId = songId;
      io.to(roomCode).emit('playback-error', { title: room.currentSong.title });
    } else {
      party.record(room);
      publish(room);
      const score = Math.floor(Math.random() * 25) + 75;
      const stars = score >= 95 ? 5 : score >= 88 ? 4 : score >= 80 ? 3 : score >= 75 ? 2 : 1;
      io.to(roomCode).emit('score-reveal', {
        singerName: room.currentSong.singerName,
        songTitle: room.currentSong.title,
        score,
        stars,
      });
    }
    room.ending = songId;
    const ms = failed ? 1500 : room.queue.length ? (room.gapMs ?? 4500) : 4500;
    room.nextAt = Date.now() + ms;
    room.advanceTimer = setTimeout(() => advanceQueue(room.code, songId), ms);
    party.cue(io, room);
    io.to(roomCode).emit('transition', { songId, ms });
  }

  socket.on('disconnect', () => {
    if (!isTV) return leaveGuest(true);
    const room = rooms.get(roomCode);
    if (room?.tvSocketId !== socket.id) return;
    room.tvSocketId = null;
    delete room.pair;
    room.expires = Date.now() + TTL;
    expireLater(room);
    store.save();
  });

  function advanceQueue(code, songId) {
    const room = rooms.get(code);
    if (room?.currentSong?.id !== songId) return;
    clearTimeout(room.advanceTimer);
    room.advanceTimer = null;
    room.ending = null;
    room.nextAt = null;
    store.save();
    if (room.failedId !== songId) {
      const song = room.currentSong;
      room.recent = [song, ...room.recent.filter(s => s.videoId !== song.videoId)].slice(0, 30);
    }
    room.failedId = null;
    room.currentTime = room.duration = 0;

    if (room.queue.length > 0) {
      room.currentSong = room.queue.shift();
      party.rotate(room);
      room.isPlaying = true;
    } else {
      room.currentSong = null;
      room.isPlaying = false;
    }
    io.to(code).emit('state-update', publicState(room));
    party.cue(io, room);
  }
});

const PORT = process.env.PORT || 3000;
module.exports = { server, io };
if (require.main === module) server.listen(PORT, process.env.CYBERKTV_HOST || undefined, () => {
  const port = server.address().port;
  console.log(`\n🎤  CyberKTV is live!`);
  console.log(`    TV screen : http://localhost:${port}/tv.html`);
  console.log(`    Mobile    : http://${LAN_IP}:${port}/mobile.html`);
  console.log(`    LAN IP    : ${LAN_IP}\n`);
});
