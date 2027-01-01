// Room-wide playback preferences. Singer alert preferences stay on this phone.
const level = byId('reaction-level');
let lastLevel = 65;
let sliderTimer;
function showLevel(volume) {
  if (volume > 0) lastLevel = volume;
  level.value = volume;
  byId('reaction-value').value = volume + '%';
  byId('reaction-mute').textContent = volume ? 'Mute' : 'Unmute';
  byId('reaction-mute').setAttribute('aria-pressed', String(volume === 0));
}
function sendLevel() {
  clearTimeout(sliderTimer);
  sliderTimer = null;
  if (socket.connected) socket.emit('reaction-volume', {volume: Number(level.value)});
}
level.oninput = () => {
  showLevel(Number(level.value));
  clearTimeout(sliderTimer);
  sliderTimer = setTimeout(sendLevel, 75);
};
byId('reaction-mute').onclick = () => {
  showLevel(Number(level.value) ? 0 : lastLevel);
  sendLevel();
};
byId('song-gap').onchange = e => socket.emit('song-gap', {ms: Number(e.target.value)});
socket.on('reaction-volume', ({volume}) => {
  if (!sliderTimer) showLevel(volume);
});
socket.on('song-gap', ({ms}) => {
  appState.gapMs = ms;
  byId('song-gap').value = ms;
  updateWait();
});

const alertsEnabled = byId('turn-enabled');
const vibrate = byId('turn-buzz');
byId('buzz-row').hidden = !navigator.vibrate;
for (const input of [alertsEnabled, vibrate]) {
  try {
    const saved = localStorage.getItem('cyberktv.' + input.id);
    if (saved !== null) input.checked = saved === 'true';
  } catch {}
  input.onchange = () => {
    try { localStorage.setItem('cyberktv.' + input.id, input.checked); } catch {}
    if (input === alertsEnabled) renderCue();
  };
}

let cue = null;
let dismissed, buzzed;
let deadline = 0;
let countdown;
function renderCue() {
  vibrate.disabled = !alertsEnabled.checked;
  const visible = alertsEnabled.checked && cue && cue.songId !== dismissed;
  byId('turn-alert').hidden = !visible;
  if (!visible) return;
  const remaining = Math.ceil((deadline - performance.now()) / 1000);
  const heading = deadline ? (remaining > 0 ? 'Your turn in ' + remaining + ' s' : 'Your turn') : 'You’re up next';
  if (byId('turn-heading').textContent !== heading) byId('turn-heading').textContent = heading;
  if (byId('turn-song').textContent !== cue.title) byId('turn-song').textContent = cue.title;
  if (buzzed !== cue.songId && vibrate.checked && navigator.vibrate && !document.hidden) {
    buzzed = cue.songId;
    navigator.vibrate([150, 90, 150]);
  }
}
byId('turn-dismiss').onclick = () => {
  dismissed = cue?.songId;
  renderCue();
};
document.addEventListener('visibilitychange', renderCue);
socket.on('singer-cue', data => {
  cue = data;
  renderCue();
});

function setBreak(ms) {
  clearInterval(countdown);
  deadline = ms ? performance.now() + ms : 0;
  for (const id of ['ctrl-play','mini-play','ctrl-scrubber','restart','back','forward']) {
    byId(id).disabled = !!ms || !appState.currentSong;
  }
  if (ms) countdown = setInterval(renderCue, 250);
  else byId('ctrl-score').style.display = 'none';
  renderCue();
}
function resetPerformance() {
  clearTimeout(sliderTimer);
  sliderTimer = null;
  cue = null;
  dismissed = buzzed = null;
  setBreak(0);
}
socket.on('room-joined', ({state}) => {
  showLevel(state.reactionVolume);
  byId('song-gap').value = state.gapMs;
  setBreak(state.transitionMs);
});
socket.on('transition', ({songId, ms}) => {
  if (appState.currentSong?.id === songId) setBreak(ms);
});
socket.on('state-update', state => {
  cue = null;
  dismissed = buzzed = null;
  setBreak(state.transitionMs);
});
socket.on('disconnect', resetPerformance);
