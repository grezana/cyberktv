const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
const { io: connect } = require('socket.io-client');
const { server, io } = require('../server');

before(() => new Promise(resolve => server.listen(0, '127.0.0.1', resolve)));
after(() => new Promise(resolve => io.close(resolve)));

function client(t) {
  const socket = connect('http://127.0.0.1:' + server.address().port, { forceNew: true });
  t.after(() => socket.disconnect());
  return socket;
}

function receive(socket, event, timeout = 3000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Missing ' + event)), timeout);
    socket.once(event, value => { clearTimeout(timer); resolve(value); });
  });
}

async function room(t) {
  const tv = client(t);
  tv.emit('create-room');
  const { roomCode: code, token } = await receive(tv, 'room-created');
  const phone = client(t);
  const initial = receive(tv, 'client-count');
  await join(phone, code);
  assert.equal((await initial).count, 1);
  return { tv, phone, code, token };
}

async function join(phone, code) {
  phone.emit('join-room', { code, name: 'Alex' });
  return (await receive(phone, 'room-joined')).state;
}

const videoId = 'abcdefghijk';
async function add(phone, title) {
  const result = await phone.timeout(3000).emitWithAck('add-song', { videoId, title });
  assert.ok(result.id);
  return result.id;
}

test('TV recovery preserves settings, position, queue and private session', async t => {
  const { tv, phone, code, token } = await room(t);
  const songId = await add(phone, 'First');
  const next = await add(phone, 'Second');
  phone.emit('volume-change', { volume: 34 });
  phone.emit('mute-toggle');
  phone.emit('toggle-playlist');
  phone.emit('set-display-mode', { mode: 'cinema' });
  phone.emit('play-pause');
  const snapshot = await join(phone, code);
  assert.equal(snapshot.token, undefined);
  tv.emit('time-update', { songId, currentTime: 42, duration: 150 });
  await receive(phone, 'time-update');
  tv.disconnect();
  const fresh = client(t);
  fresh.emit('create-room', { code, token: 'invalid' });
  assert.notEqual((await receive(fresh, 'room-created')).roomCode, code);
  const replacement = client(t);
  replacement.emit('create-room', { code, token });
  const restored = await receive(replacement, 'room-created');
  assert.equal(restored.resumed, true);
  assert.equal(restored.count, 1);
  assert.deepEqual(restored.state, { ...snapshot, currentTime: 42, duration: 150 });
  assert.equal(restored.state.queue[0].id, next);
});

test('concurrent moves preserve additions and never resurrect deleted entries', async t => {
  const { phone, code } = await room(t);
  const other = client(t);
  await join(other, code);
  await add(phone, 'Playing');
  const a = await add(phone, 'A');
  const b = await add(phone, 'B');
  const pending = add(other, 'C');
  phone.emit('move-song', { songId: b, delta: -1 });
  const c = await pending;
  const ids = async () => (await join(phone, code)).queue.map(s => s.id);
  assert.deepEqual(await ids(), [b, a, c]);
  phone.emit('remove-song', { songId: b });
  phone.emit('move-song', { songId: b, delta: 1 });
  phone.emit('reorder-queue', { queue: [] });
  assert.deepEqual(await ids(), [a, c]);
});

test('duplicate end, manual next, stale next and delayed timers advance once', async t => {
  const { tv, phone, code } = await room(t);
  const songId = await add(phone, 'Same');
  const second = await add(phone, 'Same');
  await add(phone, 'Last');
  let scores = 0;
  phone.on('score-reveal', () => scores++);
  tv.emit('song-ended', { songId });
  tv.emit('song-ended', { songId });
  await receive(phone, 'transition');
  phone.emit('next-song', { songId });
  phone.emit('next-song', { songId });
  assert.equal((await receive(phone, 'state-update')).currentSong.id, second);
  await wait(4700);
  assert.equal(scores, 0);
  assert.equal((await join(phone, code)).currentSong.id, second);
});

test('playback error notifies phones and clears final track without a score', async t => {
  const { tv, phone } = await room(t);
  const songId = await add(phone, 'Unavailable');
  tv.emit('song-error', { songId });
  assert.equal((await receive(phone, 'playback-error')).title, 'Unavailable');
  const state = await receive(phone, 'state-update');
  assert.equal(state.currentSong, null);
  assert.equal(state.isPlaying, false);
  assert.equal(state.currentTime + state.duration, 0);
});

test('sync, quit and disconnect maintain guest counts', async t => {
  const { tv, phone, code } = await room(t);
  await join(phone, code);
  const other = client(t);
  const count = async () => (await receive(tv, 'client-count')).count;
  const joined = count();
  await join(other, code);
  assert.equal(await joined, 2);
  phone.emit('quit-room');
  assert.equal(await count(), 1);
  other.disconnect();
  assert.equal(await count(), 0);
});

test('invalid packets are rejected and song confirmations reflect admission', async t => {
  const { phone, code } = await room(t);
  for (const event of ['add-song', 'volume-change', 'seek', 'move-song', 'join-room', 'emoji-reaction']) {
    phone.emit(event, null);
    assert.equal((await receive(phone, 'request-error')).event, event);
  }
  const bad = await phone.timeout(2000).emitWithAck('add-song', { videoId, singerName: 42 });
  assert.ok(bad.error);
  assert.equal((await join(phone, code)).currentSong, null);
  await add(phone, 'Valid');
  phone.emit('quit-room');
  await receive(phone, 'quit-confirmed');
  assert.ok((await phone.timeout(2000).emitWithAck('add-song', { videoId })).error);
});

test('automatic transition keeps identical videos as distinct requests', async t => {
  const { tv, phone } = await room(t);
  const songId = await add(phone, 'Repeat');
  const nextId = await add(phone, 'Repeat');
  tv.emit('song-ended', { songId });
  const state = await receive(phone, 'state-update', 6000);
  assert.equal(state.currentSong.id, nextId);
  assert.equal(state.currentSong.videoId, videoId);
  assert.equal(state.queue.length, 0);
  assert.equal(state.isPlaying, true);
});

test('relative placements preserve other requests and singer edits', async t => {
  const { phone, code } = await room(t);
  const current = await add(phone, 'Current');
  const first = await add(phone, 'A');
  const second = await add(phone, 'B');
  const third = await add(phone, 'C');
  phone.emit('place-song', { songId: third, beforeId: first });
  phone.emit('update-singer', { songId: second, singerName: 'Sam' });
  phone.emit('update-singer', { songId: current, singerName: 'Chris' });
  const state = await join(phone, code);
  assert.deepEqual(state.queue.map(s => s.id), [third, first, second]);
  assert.equal(state.queue[2].singerName, 'Sam');
  assert.equal(state.currentSong.singerName, 'Chris');
  phone.emit('place-song', { songId: third, beforeId: null });
  phone.emit('place-song', { songId: second, beforeId: 'removed' });
  assert.deepEqual((await join(phone, code)).queue.map(s => s.id), [first, second, third]);
});

test('seek clamps to duration and ignores stale track controls', async t => {
  const { tv, phone, code } = await room(t);
  const songId = await add(phone, 'First');
  await add(phone, 'Second');
  tv.emit('time-update', { songId, currentTime: 95, duration: 100 });
  await receive(phone, 'time-update');
  phone.emit('seek', { songId, time: 105 });
  assert.equal((await receive(tv, 'do-seek')).time, 100);
  phone.emit('next-song', { songId });
  phone.emit('seek', { songId, time: 50 });
  const state = await join(phone, code);
  assert.equal(state.currentTime, 0);
  assert.equal(state.recent[0].title, 'First');
});

test('display presets synchronize and preserve manual preferences', async t => {
  const { phone, tv, code } = await room(t);
  const initial = await join(phone,code);
  assert.equal(initial.displayMode,'standard');
  for (const key of ['showPlaylist','showSongDetails','showRoomCode','showQR']) assert.equal(initial[key],true);
  phone.emit('toggle-playlist');
  for (const mode of ['cinema', 'clean', 'standard']) {
    phone.emit('set-display-mode', { mode });
    assert.equal((await receive(tv, 'display-mode')).mode, mode);
    const state = await join(phone, code);
    assert.equal(state.displayMode, mode);
    assert.equal(state.showPlaylist, false);
  }
});

async function pair(tv, phone) {
  tv.emit('host-pin');
  const pin = await receive(tv, 'host-pin');
  phone.emit('claim-host', pin);
  const party = await receive(phone, 'party');
  assert.equal(party.role, 'host');
  return pin;
}

test('only paired hosts can lock, delegate, revoke access and end sessions', async t => {
  const { tv, phone, code } = await room(t);
  const pin = await pair(tv, phone);
  const guest = client(t);
  const roster = receive(phone, 'party');
  guest.emit('join-room', { code, name: 'DJ' });
  const { ticket } = await receive(guest, 'room-joined');
  const id = (await roster).roster.find(m => m.name === 'DJ').id;
  guest.emit('claim-host', pin);
  assert.match((await receive(guest, 'request-error')).error, /PIN/);
  guest.emit('manage', { action: 'end' });
  assert.match((await receive(guest, 'request-error')).error, /Host/);
  phone.emit('manage', { action: 'managed', value: true });
  await receive(guest, 'party');
  const songId = await add(phone, 'Host song');
  guest.emit('next-song', { songId });
  await receive(guest, 'request-error');
  guest.emit('update-singer', {songId, singerName: 'Someone'});
  await receive(guest, 'request-error');
  const own = await add(guest, 'Guest song');
  guest.emit('remove-song', {songId: own});
  assert.equal((await join(guest, code)).queue.length, 0);
  phone.emit('manage', { action: 'dj', id });
  assert.equal((await receive(guest, 'party')).role, 'dj');
  guest.emit('play-pause');
  assert.equal((await receive(phone, 'playback-update')).isPlaying, false);
  phone.emit('manage', { action: 'locked', value: true });
  await receive(guest, 'party');
  guest.disconnect();
  const returning = client(t);
  returning.emit('join-room', {code, ticket});
  assert.equal((await receive(returning, 'party')).role, 'dj');
  phone.emit('manage', {action:'remove', id});
  await receive(returning, 'removed');
  for (const key of [ticket, undefined]) {
    returning.emit('join-room', {code, ticket:key});
    await receive(returning, 'join-error');
  }
  phone.emit('manage', {action:'end'});
  await receive(tv, 'room-closed');
  returning.emit('join-room', {code});
  await receive(returning, 'join-error');
});

test('fair rotation alternates named singers, retaining order within each singer', async t => {
  const {tv, phone, code} = await room(t);
  await pair(tv, phone);
  phone.emit('manage', { action: 'fair', value: true });
  await receive(phone, 'party');
  for (const name of ['A','A','A','B','B','C']) {
    await phone.timeout(2000).emitWithAck('add-song', {videoId,singerName:name});
  }
  const state = await join(phone, code);
  assert.deepEqual(state.queue.map(s => s.singerName), ['B','C','A','B','A']);
  phone.emit('next-song', {songId: state.currentSong.id});
  const next = await receive(phone, 'state-update');
  assert.equal(next.currentSong.singerName, 'B');
  assert.deepEqual(next.queue.map(s=>s.singerName), ['C','A','B','A']);
});

test('audience ratings count one vote per ticket and exclude random party scores', async t => {
  const {tv, phone, code} = await room(t);
  const guest = client(t);
  await join(guest, code);
  const songId = await add(phone, 'Song');
  tv.emit('song-ended', {songId});
  const party = await receive(guest, 'party');
  assert.equal(party.poll.id, songId);
  assert.deepEqual(party.leaders, []);
  guest.emit('rate', {id:songId,stars:5});
  assert.equal((await receive(guest, 'party')).voted, true);
  guest.emit('rate', {id:songId,stars:1});
  await receive(guest, 'request-error');
  phone.emit('rate', {id:songId,stars:3});
  assert.deepEqual((await receive(guest, 'party')).leaders, [{name:'Alex',sum:8,votes:2}]);
  phone.emit('next-song', {songId});
  await receive(phone, 'state-update');
});

test('server process restart restores playback, host ticket and locked queue', async t => {
  const { spawn } = require('node:child_process');
  const { once } = require('node:events');
  const fs = require('node:fs');
  const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'cyberktv-test-'));
  const file = path.join(dir, 'rooms.json');
  let child;
  async function start() {
    child = spawn(process.execPath, [require.resolve('../server')], {
      env: {...process.env, PORT:'0', CYBERKTV_HOST:'127.0.0.1', CYBERKTV_DATA:dir},
      windowsHide:true, stdio:['ignore','pipe','inherit']
    });
    let stdout = '';
    const timeout = setTimeout(() => child.kill(), 7000);
    try {
      for await (const chunk of child.stdout.iterator({destroyOnReturn:false})) {
        stdout += chunk;
        const match = stdout.match(/localhost:(\d+)/);
        if (match) return 'http://127.0.0.1:' + match[1];
      }
      throw Error('Server did not start');
    } finally { clearTimeout(timeout); }
  }
  async function stop() {
    if (!child || child.exitCode !== null || child.signalCode) return;
    const exited = once(child, 'exit');
    child.kill();
    await exited;
  }
  const clients = [];
  function open(url) {
    const socket = connect(url, {reconnection:false,forceNew:true});
    clients.push(socket);
    return socket;
  }
  t.after(async () => {
    clients.forEach(c=>c.disconnect());
    await stop();
    for (const f of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir,f));
    fs.rmdirSync(dir);
  });
  const url = await start();
  const tv = open(url);
  tv.emit('create-room');
  const { roomCode: code, token } = await receive(tv, 'room-created');
  const phone = open(url);
  phone.emit('join-room', { code, name:'Alex' });
  const { ticket } = await receive(phone, 'room-joined');
  await pair(tv, phone);
  phone.emit('manage', {action:'locked',value:true});
  const songId = await add(phone,'First');
  const next = await add(phone,'Next');
  phone.emit('set-display-mode',{mode:'clean'});
  phone.emit('reaction-volume',{volume:0});
  phone.emit('song-gap',{ms:8000});
  phone.emit('play-pause');
  await receive(phone, 'playback-update');
  tv.emit('time-update',{songId,currentTime:65,duration:250});
  await receive(phone,'time-update');
  for (let i=0; i<40; i++) {
    if (fs.existsSync(file) && JSON.parse(fs.readFileSync(file,'utf8'))[0]?.currentTime===65) break;
    await wait(100);
  }
  assert.ok(fs.existsSync(file));
  await stop();
  const restored = await start();
  const newTV = open(restored);
  newTV.emit('create-room', {code,token});
  const result = await receive(newTV, 'room-created');
  assert.equal(result.resumed,true);
  assert.equal(result.state.currentTime,65);
  assert.equal(result.state.currentSong.id,songId);
  assert.equal(result.state.queue[0].id,next);
  assert.equal(result.state.displayMode,'clean');
  assert.equal(result.state.gapMs,8000);
  assert.equal(result.state.reactionVolume,100);
  assert.equal(result.state.isPlaying,false);
  const newPhone = open(restored);
  newPhone.emit('join-room', {code,ticket,name:'Alex'});
  const party = await receive(newPhone, 'party');
  assert.equal(party.role,'host');
  assert.equal(party.locked,true);
  assert.equal(party.roster.length,1);
});

test('handoff timing is permission checked and reaction level is fixed', async t => {
  const {tv,phone,code} = await room(t);
  await pair(tv,phone);
  const guest = client(t);
  await join(guest,code);
  phone.emit('manage', {action:'managed',value:true});
  await receive(guest,'party');
  for (const [event,payload,bad] of [
    ['song-gap',{ms:8000},{ms:-2}]
  ]) {
    guest.emit(event,payload);
    assert.match((await receive(guest,'request-error')).error,/host/);
    phone.emit(event,bad);
    await receive(phone,'request-error');
    phone.emit(event,payload);
    assert.deepEqual(await receive(tv,event),payload);
  }
  const snapshot = await join(guest,code);
  assert.equal(snapshot.reactionVolume,100);
  assert.equal(snapshot.volume,80);
  assert.equal(snapshot.gapMs,8000);
});

test('cue goes to assigned singer at 25 seconds and clears on seek and queue changes', async t => {
  const {tv,phone,code} = await room(t);
  const sam = client(t);
  sam.emit('join-room',{code,name:'Sam'});
  await receive(sam,'room-joined');
  const current = await add(phone,'First');
  const {id} = await phone.timeout(2000).emitWithAck('add-song',{videoId,title:'Second',singerName:'Sam'});
  const wrong = [];
  phone.on('singer-cue', data => wrong.push(data));
  const cues = [];
  sam.on('singer-cue',data=>cues.push(data));
  function tick(currentTime) { tv.emit('time-update',{songId:current,currentTime,duration:100}); }
  tick(74);
  await receive(sam,'time-update');
  assert.equal(cues.length,0);
  tick(75);
  assert.deepEqual(await receive(sam,'singer-cue'),{songId:id,title:'Second'});
  tick(76);
  phone.emit('seek',{songId:current,time:5});
  assert.equal(await receive(sam,'singer-cue'),null);
  assert.equal(cues.length,2);
  tick(85);
  await receive(sam,'singer-cue');
  assert.equal(wrong.length,0);
  const alert = receive(phone,'singer-cue');
  const cancel = receive(sam,'singer-cue');
  phone.emit('update-singer',{songId:id,singerName:'Alex'});
  assert.equal(await cancel,null);
  assert.equal((await alert).songId,id);
  phone.emit('remove-song',{songId:id});
  assert.equal(await receive(phone,'singer-cue'),null);
});

test('short handoff has a live queue, remaining time on sync and one advance', async t => {
  const {tv,phone,code} = await room(t);
  const songId = await add(phone,'First');
  const next = await add(phone,'Next');
  const last = await add(phone,'Last');
  phone.emit('song-gap',{ms:2000});
  await receive(tv,'song-gap');
  tv.emit('song-ended',{songId});
  assert.deepEqual(await receive(phone,'transition'),{songId,ms:2000});
  phone.emit('remove-song',{songId:next});
  const state = await join(phone,code);
  assert.ok(state.transitionMs>0 && state.transitionMs<=2000);
  assert.equal(state.queue[0].id,last);
  const playing = await receive(phone,'state-update');
  assert.equal(playing.currentSong.id,last);
  assert.equal(playing.transitionMs,0);
});

function scratch(t) {
  const fs = require('node:fs');
  const dir = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'ktv-test-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}

test('damaged primary recovers from mirror and ended rooms leave all checkpoints', t=>{
  const fs = require('node:fs');
  const file = scratch(t)+'/rooms.json';
  const {openStore} = require('../sessions');
  const rooms = new Map([['TEST',{code:'TEST',token:'a',tvSocketId:'x',members:[],queue:[],recent:[],performances:[]}]]);
  openStore(rooms,file).close();
  fs.writeFileSync(file,'[');
  rooms.clear();
  const store = openStore(rooms,file);
  t.after(()=>store.close());
  assert.ok(store.status.recovered);
  assert.ok(rooms.has('TEST'));
  rooms.clear();
  store.flush('TEST');
  for (const suffix of ['','.bak','.bak.0']) assert.deepEqual(JSON.parse(fs.readFileSync(file+suffix)),[]);
});

test('push creates one signed request per song without contacting a provider',async t=>{
  const webpush = require('web-push');
  const {createPush} = require('../push');
  const member = {};
  const room = {code:'TEST',members:[member]};
  const requests = [];
  const service = createPush(scratch(t),new Map([['TEST',room]]),{save(){}},{
    async sendNotification(...args){requests.push(webpush.generateRequestDetails(...args));}
  });
  const keys = {auth:require('node:crypto').randomBytes(16).toString('base64url'),p256dh:webpush.generateVAPIDKeys().publicKey};
  assert.equal(service.subscribe(member,{endpoint:'https://localhost/',keys}),false);
  assert.ok(service.subscribe(member,{endpoint:'https://fcm.googleapis.com/fcm/send/fixture',keys}));
  for(let i=0;i<2;i++) await service.send(room,member,{id:'1',title:'Song'});
  assert.equal(requests.length,1);
  assert.equal(Number(requests[0].headers.TTL),25);
});

test('only dormant TVs with valid credentials appear in recovery',async t=>{
  const {tv,code,token} = await room(t);
  const picker = client(t);
  const lookup = token=>picker.timeout(2000).emitWithAck('saved-rooms',[{code,token}]);
  assert.deepEqual(await lookup(token),[]);
  tv.disconnect();
  await wait(100);
  assert.deepEqual(await lookup('invalid'),[]);
  assert.equal((await lookup(token))[0].code,code);
});

test('birthday plays once per plan and idle settings reach the TV',async t=>{
  const {tv,phone} = await room(t);
  await pair(tv,phone);
  phone.emit('idle-settings',{volume:9,ambient:false});
  assert.deepEqual(await receive(tv,'idle-settings'),{idleVolume:9,ambient:false});
  phone.emit('birthday',{name:'Sam',date:'2027-01-01'});
  const plan = await receive(tv,'birthday-plan');
  let count = 0;
  tv.on('celebrate',()=>count++);
  tv.emit('birthday-due',plan.id);
  tv.emit('birthday-due',plan.id);
  assert.equal((await receive(tv,'celebrate')).name,'Sam');
  await wait(100);
  assert.equal(count,1);
});

test('awards honor ties, count completed songs without votes and skip empty categories',()=>{
  const {recap} = require('../party');
  const room = {performances:[]};
  assert.deepEqual(recap(room).awards,[]);
  room.performances.push({singerName:'Sam',votes:{}},{singerName:'Alex',votes:{}});
  assert.deepEqual(recap(room).awards,[{label:'Stage star',names:['Sam','Alex'],detail:'1 song'}]);
  room.performances[0].votes = {a:5};
  room.performances.push({singerName:'Alex',votes:{a:5,b:5}});
  const result = recap(room);
  assert.deepEqual(result.awards[0].names.sort(),['Alex','Sam']);
  assert.deepEqual(result.awards[1].names,['Alex']);
  assert.equal(result.votes,3);
});

test('kiss reaction reaches the TV',async t=>{
  const {tv,phone}=await room(t);
  phone.emit('emoji-reaction',{emoji:'💋'});
  assert.equal((await receive(tv,'emoji-reaction')).emoji,'💋');
});

test('TV, remote and install icons resolve with the declared dimensions', async ()=>{
  const origin = 'http://127.0.0.1:'+server.address().port;
  const manifest = await (await fetch(origin+'/manifest.json')).json();
  assert.equal(manifest.start_url,'/mobile.html');
  assert.ok(manifest.icons.some(icon=>icon.purpose==='maskable'));
  for (const page of ['/tv.html','/mobile.html']) {
    const html = await (await fetch(origin+page)).text();
    assert.match(html,/rel="icon" href="\/icon.svg"/);
    assert.match(html,/rel="apple-touch-icon"[^>]+icon-180.png/);
  }
  const svg = await fetch(origin+'/icon.svg');
  assert.ok(svg.ok && svg.headers.get('content-type').startsWith('image/svg+xml'));
  for (const {src,sizes} of [...manifest.icons,{src:'/icon-32.png',sizes:'32x32'},{src:'/icon-180.png',sizes:'180x180'}]) {
    const response = await fetch(origin+src);
    assert.ok(response.ok && response.headers.get('content-type').startsWith('image/png'));
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.equal(bytes.readUInt32BE(16)+'x'+bytes.readUInt32BE(20),sizes);
  }
});

test('ballot follows the TV break for all members and closes on manual advance', async t=>{
  const {tv,phone,code}=await room(t);
  const songId=await add(phone,'First');
  const next=await add(phone,'Next');
  phone.emit('song-gap',{ms:8000});
  await receive(tv,'song-gap');
  tv.emit('song-ended',{songId});
  const {poll}=await receive(phone,'party');
  assert.equal(poll.title,'First');
  assert.ok(poll.remaining>7000 && poll.remaining<=8000);
  const other=client(t);
  const sync=receive(other,'party');
  await join(other,code);
  assert.equal((await sync).poll.id,songId);
  const closed=receive(other,'party');
  phone.emit('next-song',{songId});
  assert.equal((await receive(phone,'state-update')).currentSong.id,next);
  assert.equal((await closed).poll,null);
  other.emit('rate',{id:songId,stars:4});
  assert.match((await receive(other,'request-error')).error,/closed/);
});

test('final song has a bounded ballot and disabled voting stays closed',async t=>{
  const {tv,phone}=await room(t);
  await pair(tv,phone);
  phone.emit('song-gap',{ms:2000});
  await receive(tv,'song-gap');
  const songId=await add(phone,'Final');
  tv.emit('song-ended',{songId});
  const {poll}=await receive(phone,'party');
  assert.ok(poll.remaining>0 && poll.remaining<=2000);
  assert.equal((await receive(phone,'party')).poll,null);
  phone.emit('rate',{id:songId,stars:5});
  await receive(phone,'request-error');
  phone.emit('manage',{action:'voting',value:false});
  await receive(phone,'party');
  const again=await add(phone,'Encore');
  tv.emit('song-ended',{songId:again});
  assert.equal((await receive(phone,'party')).poll,null);
});

test('TV final score uses real votes, freezes and advances once',async t=>{
  const {tv,phone,code}=await room(t);
  const other=client(t);
  await join(other,code);
  phone.emit('song-gap',{ms:2000});
  await receive(tv,'song-gap');
  const songId=await add(phone,'Song');
  const second=await add(phone,'Next');
  tv.emit('song-ended',{songId});
  const open=await receive(phone,'party');
  assert.equal(open.poll.eligible,2);
  assert.equal(open.poll.average,null);
  phone.emit('rate',{id:songId,stars:4});
  await receive(phone,'party');
  const updated=receive(tv,'audience-update');
  other.emit('rate',{id:songId,stars:5});
  const live=await updated;
  assert.equal(live.count,2);
  assert.equal(live.average,4.5);
  const result=await receive(tv,'score-reveal');
  assert.equal(result.average,4.5);
  assert.equal(result.final,true);
  const late=client(t);
  const snapshot=await join(late,code);
  assert.deepEqual(snapshot.audience,result);
  late.emit('rate',{id:songId,stars:1});
  await receive(late,'request-error');
  assert.equal((await receive(tv,'state-update')).currentSong.id,second);
});

test('host-only fairness settings exclude singer tickets, keep the requester and enforce award minimum',async t=>{
  const {tv,phone,code}=await room(t);
  await pair(tv,phone);
  const other=client(t);
  const joined=receive(phone,'party');
  other.emit('join-room',{code,name:'Sam'});
  const {ticket}=await receive(other,'room-joined');
  await joined;
  other.emit('manage',{action:'blockSelf',value:true});
  await receive(other,'request-error');
  phone.emit('manage',{action:'minVotes',value:0});
  await receive(phone,'request-error');
  phone.emit('manage',{action:'blockSelf',value:true});
  await receive(phone,'party');
  phone.emit('manage',{action:'minVotes',value:2});
  await receive(phone,'party');
  const {id}=await phone.timeout(2000).emitWithAck('add-song',{videoId,title:'Song',singerName:'sAM'});
  tv.emit('song-ended',{songId:id});
  const open=await receive(other,'party');
  assert.equal(open.ineligible,true);
  assert.equal(open.poll.eligible,1);
  other.emit('rate',{id,stars:5});
  await receive(other,'request-error');
  const left=receive(phone,'party');
  other.disconnect();
  await left;
  const back=client(t);
  const returned=receive(phone,'party');
  const rejoined=receive(back,'party');
  back.emit('join-room',{code,name:'Another name',ticket});
  await returned;
  assert.equal((await rejoined).ineligible,true);
  back.emit('rate',{id,stars:5});
  await receive(back,'request-error');
  phone.emit('rate',{id,stars:4});
  const vote=await receive(phone,'party');
  assert.equal(vote.rating,4);
  phone.emit('manage',{action:'end'});
  const recap=await receive(phone,'room-closed');
  assert.equal(recap.votes,1);
  assert.deepEqual(recap.awards.map(a=>a.label),['Stage star']);
});
