const { randomUUID, randomInt } = require('node:crypto');

const controls = new Set(['place-song','move-song','play-pause','next-song','seek','volume-change','song-gap','idle-settings',
  'set-display-mode','toggle-playlist','toggle-qr-room','toggle-song-details','mute-toggle']);
const settings = ['managed','locked','fair','voting','blockSelf'];

function defaults() {
  return { members: [], managed: false, locked: false, fair: false, voting: true, blockSelf:false, minVotes:1, performances: [] };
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
  if (!room.voting && room.performances[0]) room.performances[0].until = 0;
  const { id, singerName, title } = room.currentSong;
  const excluded = room.blockSelf ? room.members.filter(m=>sameSinger(m,singerName)).map(m=>m.id) : [];
  room.performances.unshift({ id, singerName, title, excluded, blockSelf:!!room.blockSelf, until: room.voting ? room.nextAt : 0, votes: {} });
}

function sameSinger(member, name) {
  return member.name.trim().toLowerCase() === name.trim().toLowerCase();
}

// Bind exclusions to tickets, including singers who reconnect during the break.
function excluded(performance, member) {
  return performance.blockSelf && (performance.excluded.includes(member.id) ||
    sameSinger(member,performance.singerName));
}

function audience(room) {
  const p = room.performances[0];
  if (!p || room.ending !== p.id || !p.until) return null;
  const scores = Object.values(p.votes);
  // Retain ballots already cast if a phone leaves. Only count each ticket once.
  const eligible = new Set(Object.keys(p.votes));
  for (const m of room.members) {
    if (m.socketId && !m.removed && !excluded(p,m)) eligible.add(m.id);
  }
  return {id:p.id, singer:p.singerName, title:p.title, count:scores.length,
    eligible:eligible.size, average:scores.length ? scores.reduce((a,b)=>a+b,0)/scores.length : null};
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
  let poll = null;
  const now = Date.now();
  if (room.voting && latest && room.ending === latest.id && latest.until > now) {
    poll = { ...audience(room), remaining:latest.until-now };
  }
  return { leaders, poll, blockSelf:!!room.blockSelf, minVotes:room.minVotes ?? 1, managed: room.managed, locked: room.locked, fair: room.fair, voting: room.voting };
}

function recap(room) {
  const singers = new Map();
  for (const {singerName} of room.performances) {
    const key = singerName.trim().toLowerCase();
    const singer = singers.get(key) || {name:singerName, count:0};
    singer.count++;
    singers.set(key,singer);
  }
  const leaders = summary(room).leaders;
  const awards = [];
  function award(label, rows, score, detail) {
    if (!rows.length) return;
    const best = rows.reduce((n,r)=>Math.max(n,score(r)),0);
    const names = rows.filter(r=>score(r)===best).map(r=>r.name);
    awards.push({label,names,detail:detail(best)});
  }
  award('Audience choice',leaders.filter(r=>r.votes >= (room.minVotes ?? 1)),r=>r.sum/r.votes,n=>n.toFixed(1)+' / 5');
  award('Stage star',[...singers.values()],r=>r.count,n=>n+(n===1?' song':' songs'));
  return {
    songs:room.performances.length, singers:singers.size, awards,
    stars:leaders.slice(0,3), votes:leaders.reduce((n,r)=>n+r.votes,0),
    reactions:room.reactions || 0, highlights:[...singers.values()].sort((a,b)=>b.count-a.count).slice(0,3)
  };
}
// Cues follow the live assignment. Never persist socket IDs or notify every
// guest who happens to have the same display name.
const cues = new WeakMap();
function cue(io, room) {
  const next = room.queue[0];
  const left = room.duration - room.currentTime;
  const due = room.ending || (room.duration > 0 && left > 0 && left <= 25);
  let target;
  if (next && room.currentSong && due) {
    const matches = room.members.filter(m => !m.removed && (m.socketId || m.push) && m.name.toLowerCase() === next.singerName.toLowerCase());
    const singer = matches.find(m => m.id === next.owner) || (matches.length === 1 && matches[0]);
    if (singer?.socketId) target = { socketId: singer.socketId, songId: next.id };
    if (singer?.push && (!singer.socketId || singer.background) && room.tvSocketId && !room.ending) {
      io.pushService?.send(room, singer, next);
    }
  }
  const prior = cues.get(room);
  if (prior?.socketId === target?.socketId && prior?.songId === target?.songId) return;
  if (prior) io.to(prior.socketId).emit('singer-cue', null);
  if (target) io.to(target.socketId).emit('singer-cue', { songId: next.id, title: next.title });
  cues.set(room, target);
}

function install(io, socket, getRoom, closeRoom) {
  const error = message => socket.emit('request-error', { error: message, event: 'party' });
  const active = room => room.members.filter(m => m.socketId);
  function publish(room) {
    cue(io, room);
    const current = room.performances[0];
    if (current?.blockSelf && current.id===room.ending) {
      for (const m of active(room)) {
        if (sameSinger(m,current.singerName) && !current.excluded.includes(m.id)) current.excluded.push(m.id);
      }
    }
    const common = summary(room);
    if (room.tvSocketId && room.ending && !room.result) {
      io.to(room.tvSocketId).emit('audience-update',common.poll);
    }
    const roster = active(room).map(({id,name,role}) => ({id,name,role}));
    for (const m of active(room)) {
      io.to(m.socketId).emit('party', { ...common, id: m.id, role: m.role,
        birthday: m.role === 'host' ? room.birthday : undefined,
        ineligible: !!common.poll && excluded(room.performances[0],m),
        rating: common.poll ? room.performances[0].votes[m.id] : undefined,
        voted: !!common.poll && !!room.performances[0].votes[m.id],
        roster: m.role === 'host' ? roster : [] });
    }
  }
  function refreshQueue(room) {
    rotate(room);
    io.to(room.code).emit('queue-update', { queue: room.queue });
    cue(io, room);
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
    if (action === 'minVotes') {
      if (!Number.isInteger(value) || value < 1 || value > 10) return error('Choose 1 to 10 votes.');
      room.minVotes = value;
    } else if (settings.includes(action) && typeof value === 'boolean') {
      room[action] = value;
      if (action === 'fair') refreshQueue(room);
      if (action === 'voting' && !value && room.performances[0]) room.performances[0].until = 0;
    } else {
      const target = room.members.find(m => m.id === id && m.role !== 'host' && m.socketId);
      if (!target) return error('Guest is no longer available.');
      if (action === 'remove') {
        target.removed = true;
        delete target.push;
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
    if (!user || !room?.voting || !poll || room.ending !== poll.id || poll.id !== data?.id || poll.until <= Date.now()
        || ![1,2,3,4,5].includes(data.stars) || poll.votes[user.id]) return error('Vote closed or already counted.');
    if (excluded(poll,user)) return error('Singers cannot rate their own performance.');
    poll.votes[user.id] = data.stars;
    publish(room);
  });
  return { publish, admit, refreshQueue };
}
module.exports = { install, defaults, rotate, record, cue, recap, audience };
