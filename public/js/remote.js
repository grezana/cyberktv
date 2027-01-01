const byId = id => document.getElementById(id);
let dragging = false;
let source = 'search';
let searchResults = [];
let favorites = [];
const favoritesKey = 'cyberktv.favorites';
try {
  const saved = JSON.parse(localStorage.getItem(favoritesKey));
  if (Array.isArray(saved)) favorites = saved.filter(v => v && typeof v.videoId === 'string');
} catch {} // Private browsing can disable storage.

function showMini(tab = document.querySelector('.tab-btn.active').dataset.tab) {
  byId('mini').hidden = !appState.currentSong || tab === 'control';
}

function renderTrack() {
  const song = appState.currentSong;
  showMini();
  for (const button of document.querySelectorAll('#panel-control .tools button')) button.disabled = !song;
  applyPermissions();
  if (!song) return;
  document.querySelector('#mini-track strong').textContent = song.title;
  document.querySelector('#mini-track small').textContent = song.singerName;
  paintFavorite(byId('save-current'), song);
}
byId('mini-track').onclick = () => document.querySelector('[data-tab="control"]').click();
byId('mini-play').onclick = () => byId('ctrl-play').click();
byId('mini-next').onclick = () => byId('ctrl-next').click();

function seekTo(time) {
  const song = appState.currentSong;
  if (!song || !socket.connected) return;
  socket.emit('seek', { songId: song.id, time: Math.max(0, time) });
}
byId('restart').onclick = () => seekTo(0);
byId('back').onclick = () => seekTo(appState.currentTime - 10);
byId('forward').onclick = () => seekTo(appState.currentTime + 10);
byId('ctrl-scrubber').addEventListener('keyup', e => {
  if (['Home','End','PageUp','PageDown'].includes(e.key) || e.key.startsWith('Arrow')) {
    seekTo(Number(e.target.value) * appState.duration / 1000);
  }
});

function setMode(mode = 'standard') {
  appState.displayMode = mode;
  document.querySelectorAll('#modes button').forEach(btn =>
    btn.setAttribute('aria-pressed', btn.dataset.mode === mode));
  byId('mode-hint').textContent = {
    standard: 'Choose what shows on the TV. Next singer appears with 25 seconds left.',
    cinema: 'Brief intro and next singer in the last 25 seconds.',
    clean: 'Only audience reactions and the next singer appear during playback.'
  }[mode];
  document.querySelectorAll('.tgl-row[data-evt]').forEach(el => el.hidden = mode !== 'standard');
}
document.querySelectorAll('#modes button').forEach(btn =>
  btn.onclick = () => socket.emit('set-display-mode', { mode: btn.dataset.mode }));
socket.on('display-mode', ({ mode }) => setMode(mode));

function secondsFor(song) {
  const parts = String(song?.duration || '').split(':');
  return parts.length > 1 && parts.every(n => /^\d+$/.test(n))
    ? parts.reduce((sum,n) => sum * 60 + Number(n), 0) : 0;
}
function updateWait() {
  if (dragging) return;
  const {queue, currentSong, duration, currentTime} = appState;
  let elapsed = currentSong ? Math.max(0, (duration || secondsFor(currentSong) || 240) - currentTime) : 0;
  const labels = document.querySelectorAll('#queue-list .eta');
  const approx = seconds => seconds < 60 ? '<1 min' : '~' + Math.ceil(seconds / 60) + ' min';
  queue.forEach((song, i) => {
    if (labels[i]) labels[i].textContent = approx(elapsed);
    elapsed += (secondsFor(song) || 240) + (appState.gapMs || 4500) / 1000;
  });
  byId('queue-summary').textContent = (access.fair ? 'Rotation' : 'Up next') + ' · ' + queue.length;
  byId('wait').textContent = queue.length ? approx(elapsed) + ' left' : '';
  byId('wait').title = 'Includes the current song. Unknown lengths count as four minutes.';
}

if (window.Sortable) Sortable.create(byId('queue-list'), {
  handle: '.q-num', draggable: '.q-item', animation: 130,
  onStart() { dragging = true; },
  onEnd({ item, oldIndex, newIndex }) {
    dragging = false;
    if (oldIndex !== newIndex && socket.connected) {
      socket.emit('place-song', { songId: item.dataset.id, beforeId: item.nextElementSibling?.dataset.id || null });
    }
    // Use the latest server copy even if another guest edited during the drag.
    updateQueue();
  }
});

function editSinger(song) {
  if (!song) return;
  const dialog = byId('singer-dialog');
  byId('edit-track').textContent = song.title;
  byId('edit-name').value = song.singerName;
  dialog.returnValue = '';
  const room = roomCode;
  dialog.onclose = () => {
    const singerName = byId('edit-name').value.trim();
    if (room === roomCode && dialog.returnValue === 'save' && singerName) {
      socket.emit('update-singer', { songId: song.id, singerName });
    }
  };
  dialog.showModal();
  byId('edit-name').select();
}
byId('cancel-edit').onclick = () => byId('singer-dialog').close('cancel');
byId('edit-current').onclick = () => editSinger(appState.currentSong);

function paintFavorite(button, video) {
  const saved = favorites.some(v => v.videoId === video.videoId);
  button.setAttribute('aria-pressed', saved);
  button.textContent = (saved ? '♥' : '♡') + (button.id ? ' Favorite' : '');
}
function toggleFavorite(video) {
  const index = favorites.findIndex(v => v.videoId === video.videoId);
  if (index >= 0) favorites.splice(index, 1);
  else {
    const {videoId,title,thumbnail,channel,duration} = video;
    favorites.unshift({videoId,title,thumbnail,channel,duration});
  }
  try { localStorage.setItem(favoritesKey, JSON.stringify(favorites)); }
  catch { toast('Favorites available for this session only.'); }
  renderTrack();
  refreshLibrary();
}
byId('save-current').onclick = () => toggleFavorite(appState.currentSong);

function emptyMessage() {
  if (source === 'favorites') return 'Tap ♡ to save songs on this device.';
  if (source === 'recent') return 'Songs played in this room will appear here.';
  return byId('search-input').value.trim() ? 'No results found.' : 'Search by title or artist, or paste a YouTube link.';
}
function refreshLibrary() {
  const items = source === 'favorites' ? favorites : source === 'recent' ? appState.recent || [] : searchResults;
  renderResults(items);
}
function selectSource(next) {
  source = next;
  showQueries();
  clearTimeout(srchDebounce);
  searchId++;
  document.querySelectorAll('#library button').forEach(btn =>
    btn.setAttribute('aria-pressed', btn.dataset.source === source));
  refreshLibrary();
}
document.querySelectorAll('#library button').forEach(btn => btn.onclick = () => selectSource(btn.dataset.source));
function resetLibrary() {
  searchResults = [];
  byId('search-input').value = '';
  byId('url-input').value = '';
  byId('singer-dialog').close();
  byId('mini').hidden = true;
  closeDetail();
  byId('qr-close').click();
  selectSource('search');
}

for (const el of document.querySelectorAll('.tgl-row[data-evt],#share-qr-btn,#quit-btn')) {
  el.tabIndex = 0;
  el.setAttribute('role', 'button');
}
document.addEventListener('keydown', e => {
  if (byId('poll').open) return;
  if (e.key === 'Tab') {
    const modal = document.querySelector('#detail-modal.show,#qr-modal.show');
    if (!modal) return;
    const fields = [...modal.querySelectorAll('input,button:enabled')];
    const index = fields.indexOf(document.activeElement);
    e.preventDefault();
    fields[(index + (e.shiftKey ? -1 : 1) + fields.length) % fields.length].focus();
  }
  if (e.key === 'Escape') {
    closeDetail();
    byId('qr-close').click();
  }
  if (e.target.matches('[role="button"]') && ['Enter', ' '].includes(e.key)) {
    e.preventDefault();
    e.target.click();
  }
});

document.addEventListener('error', event => {
  const img = event.target;
  if (img.matches?.('.q-thumb,.r-thumb,#ctrl-np-thumb,#modal-thumb') && !img.src.endsWith('/mic.svg')) {
    img.src = '/mic.svg';
  }
}, true);

byId('room-chip').onclick = () => byId('share-qr-btn').click();
byId('queue-list').addEventListener('click', e => {
  if (e.target.matches('.find-song')) {
    document.querySelector('[data-tab="search"]').click();
    byId('search-input').focus();
  }
});
socket.on('disconnect', () => byId('room-chip').classList.add('offline'));
socket.on('room-joined', () => byId('room-chip').classList.remove('offline'));

byId('full-queue').onclick = () => document.querySelector('[data-tab="queue"]').click();
function renderPreview() {
  const songs = appState.queue.slice(0, 3);
  byId('preview-list').innerHTML = songs.map((song,i) =>
    `<div class="preview"><span>${i + 1}</span><div><strong>${esc(song.title)}</strong>
      <small>${esc(song.singerName)}</small></div><time>${esc(song.duration)}</time></div>`
  ).join('') || '<button class="find-song">Add a song</button>';
}
byId('preview-list').onclick = event => {
  if (event.target.matches('.find-song')) document.querySelector('[data-tab="search"]').click();
};

function renderHome() {
  const {currentSong:song, queue, isPlaying} = appState;
  byId('live-status').textContent = song ? (isPlaying ? 'On stage' : 'Paused') : 'Stage open';
  byId('panel-home').classList.toggle('singing', !!song && isPlaying);
  byId('live-title').textContent = song?.title || 'Your turn to sing';
  byId('live-name').textContent = song?.singerName || 'Pick the first song of the night.';
  const rows = queue.slice(0,5).map((track,i) =>
    `<div class="preview"><span>${String(i+1).padStart(2,'0')}</span>
      <div><strong>${esc(track.title)}</strong><small>${esc(track.singerName)}</small></div></div>`);
  byId('lineup-list').innerHTML = rows.join('') ||
    '<p>Queue a song to take the next spot.</p>';
}
function goToLibrary(section) {
  document.querySelector('[data-tab="search"]').click();
  selectSource(section);
  byId('panel-search').scrollTop = 0;
  if (section === 'search') byId('search-input').focus();
}
byId('discover').onclick = () => goToLibrary('search');
byId('home-liked').onclick = () => goToLibrary('favorites');
byId('home-history').onclick = () => goToLibrary('recent');
byId('home-lists').onclick = () => byId('open-lists').click();
byId('home-queue').onclick = () => document.querySelector('[data-tab="queue"]').click();

byId('invite').onclick = () => byId('room-chip').click();
byId('party-shortcut').onclick = () => {
  document.querySelector('[data-tab="profile"]').click();
  byId('my-role').closest('section').scrollIntoView({block:'start'});
};

// Keep recent queries only for the lifetime of this remote session.
let recentQueries = [];
function showQueries() {
  const area = byId('queries');
  area.hidden = source !== 'search' || !recentQueries.length;
  area.replaceChildren();
  if (area.hidden) return;
  for (const query of recentQueries) {
    const chip = document.createElement('button');
    chip.textContent = query;
    chip.onclick = () => {
      byId('search-input').value = query;
      doSearch(query);
    };
    area.append(chip);
  }
}

// Horizontal swipe opens the existing editor. Drag handles retain sorting.
let swipe;
const queueListEl = byId('queue-list');
queueListEl.addEventListener('touchstart',event=>{
  swipe = null;
  if (event.touches.length !== 1 || !event.target.closest('.q-info,.q-thumb')) return;
  const row = event.target.closest('.q-item');
  if (row) swipe = {row,x:event.touches[0].clientX,y:event.touches[0].clientY};
},{passive:true});
queueListEl.addEventListener('touchcancel',()=>{swipe=null;});
queueListEl.addEventListener('touchend',event=>{
  const start = swipe;
  swipe = null;
  if (!start?.row.isConnected || dragging) return;
  const touch = event.changedTouches[0];
  if (start.x-touch.clientX > 56 && Math.abs(touch.clientY-start.y)<30)
    start.row.querySelector('.q-singer-lbl').click();
},{passive:true});

for (const original of document.querySelectorAll('#panel-control [data-emoji]')) {
  const button = document.createElement('button');
  button.textContent = original.dataset.emoji;
  button.setAttribute('aria-label',original.querySelector('.emoji-lbl').textContent);
  button.onclick = () => {
    original.click();
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
      button.animate([{transform:'scale(.92)'},{transform:'translateY(-7px) scale(1.2)'},{transform:'none'}],300);
  };
  document.querySelector('#home-reactions div').append(button);
}

const offlineNotice = byId('remote-offline');
offlineNotice.hidden = navigator.onLine;
socket.on('connect_error',()=>offlineNotice.hidden=false);
socket.on('connect',()=>offlineNotice.hidden=true);
socket.on('disconnect',()=>offlineNotice.hidden=false);
