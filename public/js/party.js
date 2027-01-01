let access = {};
let pollTimer;

function applyPermissions() {
  const limited = access.managed && access.role === 'guest';
  byId('restricted').hidden = !limited;
  const controls = '#idle-settings,#gap-controls,#reaction-controls,#mini-play,#mini-next,#ctrl-play,#ctrl-next,#ctrl-vol,#ctrl-mute,#ctrl-scrubber,#modes,.tgl-row[data-evt],#track-tools';
  document.querySelectorAll(controls).forEach(el => el.inert = !!limited);
  byId('edit-current').inert = !!limited && appState.currentSong?.owner !== access.id;
  const sorting = !!limited || !!access.fair;
  if (window.Sortable) Sortable.get(byId('queue-list'))?.option('disabled', sorting);
  document.querySelectorAll('#queue-list .q-item').forEach((row,i) => {
    const other = limited && appState.queue[i]?.owner !== access.id;
    row.querySelector('.q-singer-lbl').disabled = !!other;
    row.querySelector('.del').hidden = !!other;
    row.querySelectorAll('[data-dir]').forEach(btn => btn.hidden = sorting);
    const handle = row.querySelector('.q-num');
    handle.textContent = sorting ? String(i+1) : '⠿\n' + (i+1);
    handle.title = sorting ? 'Queue position' : 'Drag to move';
    handle.style.cursor = sorting ? 'default' : 'grab';
  });
  byId('queue-summary').textContent = (access.fair ? 'Rotation' : 'Up next') + ' · ' + appState.queue.length;
}

function manage(action, id, value) {
  socket.emit('manage', { action, id, value });
}
byId('claim').onsubmit = e => {
  e.preventDefault();
  socket.emit('claim-host', byId('pin').value);
  byId('pin').value = '';
};
document.querySelectorAll('[data-option]').forEach(el => {
  el.onchange = () => manage(el.dataset.option, null, el.checked);
});
byId('end-room').onclick = () => {
  if (confirm('End this session for everyone? This erases the room queue and audience results.')) manage('end');
};

function actionButton(label, action) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.onclick = action;
  return button;
}
function line(container, label) {
  const row = document.createElement('div');
  row.className = 'party-line';
  const text = document.createElement('span');
  text.textContent = label;
  row.append(text);
  container.append(row);
  return row;
}
function renderParty(data) {
  const rosterChanged = JSON.stringify(access.roster) !== JSON.stringify(data.roster);
  access = data;
  const host = data.role === 'host';
  byId('my-role').textContent = {host:'Host',guest:'Guest',dj:'DJ'}[data.role];
  byId('room-mode').textContent = (data.locked ? 'Locked · ' : '') + (data.managed ? 'Host & DJ' : 'Open controls');
  byId('pairing').hidden = host;
  byId('admin').hidden = !host;
  document.querySelectorAll('[data-option]').forEach(el => el.checked = data[el.dataset.option]);
  if (rosterChanged) {
    byId('roster').replaceChildren();
    for (const member of data.roster) {
      const row = line(byId('roster'), member.name + (member.id === data.id ? ' · You' : ''));
      if (member.id === data.id) continue;
      const dj = member.role === 'dj';
      row.append(actionButton(dj ? 'Revoke DJ' : 'Make DJ', () => manage(dj ? 'guest' : 'dj', member.id)),
        actionButton('Remove', () => {
          if (confirm('Remove ' + member.name + '? Lock the room to prevent new joins.')) manage('remove', member.id);
        }));
    }
  }
  byId('leaders').textContent = data.leaders.length ? '' : 'No votes yet';
  data.leaders.forEach((entry,i) => {
    const row = line(byId('leaders'), (i+1) + '. ' + entry.name);
    row.append('★ ' + (entry.sum / entry.votes).toFixed(1) + ' · ' + entry.votes + (entry.votes === 1 ? ' vote' : ' votes'));
  });
  clearTimeout(pollTimer);
  const poll = byId('poll');
  poll.hidden = !data.poll;
  if (data.poll) {
    const {id,singer,title,remaining} = data.poll;
    poll.textContent = (data.voted ? 'Vote counted · ' : 'Rate ') + singer + ' · ' + title;
    if (!data.voted) {
      const buttons = document.createElement('div');
      buttons.className = 'party-line';
      for (let stars=1; stars<=5; stars++) buttons.append(actionButton(stars+' ★', () => socket.emit('rate',{id,stars})));
      poll.append(buttons);
    }
    pollTimer = setTimeout(() => poll.hidden = true, remaining);
  }
  applyPermissions();
}
socket.on('party', renderParty);
socket.on('removed', () => {
  resetAndShowJoin();
  showErr('The host removed this phone from the room.');
});
function resetParty() {
  access = {};
  clearTimeout(pollTimer);
  byId('poll').hidden = true;
  byId('pairing').open = false;
  byId('lists').close();
}
byId('language').onchange = () => {
  const query = byId('search-input').value.trim();
  if (query || byId('language').value) doSearch(query || 'popular');
  else { searchResults = []; selectSource('search'); }
};

// Playlists belong to this browser. Reuse video metadata, never room IDs or old guest credentials.
const playlistKey = 'cyberktv.playlists';
let playlists = [];
try {
  const saved = JSON.parse(localStorage.getItem(playlistKey));
  if (Array.isArray(saved)) playlists = saved.filter(list => list && Array.isArray(list.songs));
} catch {}
function persistLists(next) {
  try { localStorage.setItem(playlistKey, JSON.stringify(next)); }
  catch { alert('Storage is unavailable. No changes were saved.'); return; }
  playlists = next;
  renderLists();
}
function currentList() {
  return [appState.currentSong, ...appState.queue].filter(Boolean)
    .map(({videoId,title,duration,channel,thumbnail}) => ({videoId,title,duration,channel,thumbnail}));
}
function renderLists() {
  const saved = byId('saved');
  saved.textContent = playlists.length ? '' : 'No saved playlists yet.';
  for (const list of playlists) {
    const row = line(saved, list.name + ' · ' + list.songs.length);
    row.append(actionButton('Queue', () => queueList(list)), actionButton('Delete', () => {
      if (confirm('Delete ' + list.name + ' from this device?')) persistLists(playlists.filter(item => item !== list));
    }));
  }
}
function openLists() {
  renderLists();
  byId('lists').showModal();
}
byId('save-list').onclick = () => currentList().length ? openLists() : toast('Add a song first.');
byId('open-lists').onclick = openLists;
byId('close-lists').onclick = () => byId('lists').close();
byId('save-form').onsubmit = e => {
  e.preventDefault();
  const name = byId('list-name').value.trim();
  const songs = currentList();
  if (!name || !songs.length) return alert('Provide a name and add at least one song.');
  if (playlists.some(l => l.name === name) && !confirm('Replace this playlist?')) return;
  persistLists([{name,songs}, ...playlists.filter(l => l.name !== name)]);
  byId('list-name').value = '';
};
async function queueList(list) {
  const seen = new Set(currentList().map(v => v.videoId));
  let duplicates = 0;
  for (const song of list.songs) {
    if (seen.has(song.videoId)) duplicates++;
    seen.add(song.videoId);
  }
  const message = 'Add ' + list.songs.length + ' songs as ' + myName + '?' +
    (duplicates ? ' Includes ' + duplicates + ' repeat(s).' : '');
  if (!confirm(message)) return;
  byId('lists').close();
  const connection = socket.id;
  const targetRoom = roomCode;
  let added = 0;
  try {
    for (const song of list.songs) {
      if (!socket.connected || socket.id !== connection || roomCode !== targetRoom) break;
      const reply = await socket.timeout(6000).emitWithAck('add-song', {...song, singerName: myName});
      if (!reply?.id) break;
      added++;
    }
  } catch { /* Report only confirmed requests. */ }
  toast(added + ' of ' + list.songs.length + ' songs confirmed.');
}
