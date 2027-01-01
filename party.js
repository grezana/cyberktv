const { randomUUID, randomInt } = require('node:crypto');

const controls = new Set(['place-song','move-song','play-pause','next-song','seek','volume-change',
  'set-display-mode','toggle-playlist','toggle-qr-room','toggle-song-details','mute-toggle']);
const settings = ['managed','locked','fair','voting'];

function defaults() {
  return { members: [], managed: false, locked: false, fair: false, voting: true, performances: [] };
}

function rotate(room) {
  if (!room.fair) return;
  const groups = new Map();
  const key = song => song.singerName.trim().toLowerCase();
  for (const song of room.queue) {
    if (!groups.has(key(song))) groups.set(key(song), []);
    groups.get(key(song)).push(song);
  }
  const order = [...groups.keys()];
  const current = room.currentSong && key(room.currentSong);
  if (groups.has(current)) order.push(...order.splice(order.indexOf(current), 1));
  const result = [];
  while (result.length < room.queue.length) {
    for (const singer of order) {
      const song = groups.get(singer).shift();
      if (song) result.push(song);
    }
  }
  room.queue = result;
}

function record(room) {
  if (!room.voting) return;
  const { id, singerName, title } = room.currentSong;
  room.performances.unshift({ id, singerName, title, until: Date.now() + 60000, votes: {} });
}

function summary(room) {
  const totals = new Map();
  for (const p of room.performances) {
    const key = p.singerName.toLowerCase();
    const row = totals.get(key) || { name: p.singerName, sum: 0, votes: 0 };
    for (const stars of Object.values(p.votes)) {
      row.sum += stars;
      row.votes++;
    }
    if (row.votes) totals.set(key, row);
  }
  const leaders = [...totals.values()].sort((a,b) => b.sum/b.votes - a.sum/a.votes || b.votes-a.votes);
  const latest = room.performances[0];
  const poll = room.voting && latest && latest.until > Date.now()
    ? { id: latest.id, singer: latest.singerName, title: latest.title, remaining: latest.until-Date.now() } : null;
  return { leaders, poll, managed: room.managed, locked: room.locked, fair: room.fair, voting: room.voting };
}

function install(io, socket, getRoom, closeRoom) {
  const error = message => socket.emit('request-error', { error: message, event: 'party' });
  const active = room => room.members.filter(m => m.socketId);
  function publish(room) {
    const common = summary(room);
    const roster = active(room).map(({id,name,role}) => ({id,name,role}));
    for (const m of active(room)) {
      io.to(m.socketId).emit('party', { ...common, id: m.id, role: m.role,
        voted: !!common.poll && !!room.performances[0].votes[m.id],
        roster: m.role === 'host' ? roster : [] });
    }
  }
  function refreshQueue(room) {
    rotate(room);
    io.to(room.code).emit('queue-update', { queue: room.queue });
  }
  function admit(room, token, name) {
    let member = room.members.find(m => m.token === token && typeof token === 'string');
    if (member?.removed || (!member && room.locked)) return null;
    if (!member) {
      member = { id: randomUUID(), token: randomUUID(), role: 'guest' };
      room.members.push(member);
    }
    if (member.socketId && member.socketId !== socket.id) {
      const old = io.sockets.sockets.get(member.socketId);
      old?.emit('room-closed');
      old?.disconnect(true);
    }
    Object.assign(member, { socketId: socket.id, name });
    socket.data.member = member;
    return member;
  }

  socket.use(([event, data, ack], next) => {
    const room = getRoom();
    const user = socket.data.member;
    if (!room || socket.id === room.tvSocketId) return next();
    const own = ['remove-song','update-singer'].includes(event);
    const song = own && [room.currentSong, ...room.queue].find(s => s?.id === data?.songId);
    if (room.managed && user?.role === 'guest' &&
      (controls.has(event) || (own && song?.owner !== user.id))) return error('Only the host or a DJ can do that.');
    if (room.fair && ['place-song','move-song'].includes(event)) return error('Turn off fair rotation to reorder songs.');
    next();
  });

  socket.on('tv-unlock', () => {
    const room = getRoom();
    if (room?.tvSocketId !== socket.id) return;
    room.locked = false;
    delete room.pair;
    publish(room);
    socket.emit('host-paired');
  });
  socket.on('host-pin', () => {
    const room = getRoom();
    if (room?.tvSocketId !== socket.id) return;
    room.pair = { pin: String(randomInt(100000,1000000)), expires: Date.now()+60000, attempts: 5 };
    socket.emit('host-pin', room.pair.pin);
  });
  socket.on('claim-host', pin => {
    const room = getRoom();
    const user = socket.data.member;
    if (!room || !user) return;
    const pair = room.pair;
    if (!pair || pair.expires < Date.now() || pair.attempts-- <= 0 || pin !== pair.pin)
      return error('Invalid or expired PIN. Generate a new PIN on the TV.');
    delete room.pair;
    for (const m of room.members) if (m.role === 'host') m.role = 'guest';
    user.role = 'host';
    io.to(room.tvSocketId).emit('host-paired');
    publish(room);
  });
  socket.on('manage', data => {
    const room = getRoom();
    if (!room || socket.data.member?.role !== 'host') return error('Host access required.');
    const { action, value, id } = data || {};
    if (action === 'end') return closeRoom(room);
    if (settings.includes(action) && typeof value === 'boolean') {
      room[action] = value;
      if (action === 'fair') refreshQueue(room);
      if (action === 'voting' && !value && room.performances[0]) room.performances[0].until = 0;
    } else {
      const target = room.members.find(m => m.id === id && m.role !== 'host' && m.socketId);
      if (!target) return error('Guest is no longer available.');
      if (action === 'remove') {
        target.removed = true;
        const other = io.sockets.sockets.get(target.socketId);
        other?.emit('removed');
        other?.leaveParty();
      } else if (action === 'dj' || action === 'guest') target.role = action;
    }
    publish(room);
  });
  socket.on('rate', data => {
    const room = getRoom();
    const user = socket.data.member;
    const poll = room?.performances[0];
    if (!user || !room?.voting || !poll || poll.id !== data?.id || poll.until <= Date.now()
        || ![1,2,3,4,5].includes(data.stars) || poll.votes[user.id]) return error('Vote closed or already counted.');
    poll.votes[user.id] = data.stars;
    publish(room);
  });
  return { publish, admit, refreshQueue };
}
module.exports = { install, defaults, rotate, record };
