const diagnostics = document.getElementById('diagnostics');
const recovery = document.getElementById('recovery');
let pickTimer, suggested;
function savedTVs() {
  try {
    const values = JSON.parse(localStorage.getItem('ktv-tvs')) || [];
    if (session?.previous) values.unshift(session);
    return [...new Map(values.filter(x=>x?.code && x.token).map(x=>[x.code,x])).values()].slice(0,12);
  } catch { return []; }
}
function saveTVs(values) {
  try { localStorage.setItem('ktv-tvs',JSON.stringify(values.slice(0,12))); } catch {}
}
function chooseRoom(value) {
  clearTimeout(pickTimer);
  recovery.close();
  if (socket.connected) socket.emit('create-room', value ? {...value,previous:true} : {});
}
function recover() {
  if (session && !session.previous) return socket.emit('create-room',session);
  const stored = savedTVs();
  if (!stored.length) return chooseRoom();
  const connection = socket.id;
  socket.timeout(4000).emit('saved-rooms',stored,(error,rows)=>{
    if (connection !== socket.id) return;
    if (error) return chooseRoom(session);
    if (!rows.length) return chooseRoom();
    const options = document.getElementById('room-options');
    options.replaceChildren();
    suggested = stored.find(s=>s.code===rows[0].code);
    for (const {code,song,queued} of rows) {
      const button = document.createElement('button');
      button.textContent = code + ' · ' + (song || 'Idle') + ' · ' + queued + ' queued';
      button.onclick = () => chooseRoom(stored.find(s=>s.code===code));
      options.append(button);
    }
    recovery.showModal();
    const start = performance.now();
    function countdown() {
      const left = Math.ceil(6-(performance.now()-start)/1000);
      if (left <= 0) return chooseRoom(suggested);
      document.getElementById('auto-resume').textContent = 'Resuming ' + suggested.code + ' in ' + left + ' s';
      pickTimer = setTimeout(countdown,250);
    }
    countdown();
  });
}
document.getElementById('fresh-room').onclick = () => chooseRoom();
recovery.oncancel = e => {e.preventDefault();chooseRoom(suggested);};
socket.on('connect',recover);
socket.on('disconnect',()=>{clearTimeout(pickTimer);recovery.close();});
socket.on('room-created', ({roomCode:code,token,resumed})=>{
  saveTVs([{code,token},...savedTVs().filter(x=>x.code!==code)]);
  if (resumed) showToast('✓','Room ' + code + ' restored');
});
function rememberRecap(data) {
  saveTVs(savedTVs().filter(x=>x.code!==roomCode));
  try { if (data) sessionStorage.setItem('ktv-recap',JSON.stringify(data)); } catch {}
}
try {
  const summaryData = JSON.parse(sessionStorage.getItem('ktv-recap'));
  sessionStorage.removeItem('ktv-recap');
  if (summaryData) {
    displayRecap(summaryData);
    setTimeout(()=>document.getElementById('recap').close(),30000);
  }
} catch {}
socket.on('state-update',s=>{if (s.currentSong) document.getElementById('recap').close();});

function report(server) {
  const body = document.getElementById('checks');
  body.replaceChildren();
  const row = (name, value) => {
    const dt = document.createElement('dt'), dd = document.createElement('dd');
    dt.textContent = name;
    dd.textContent = value;
    body.append(dt,dd);
  };
  row('Room server',socket.connected ? latency : 'Offline · reconnect to the server');
  row('Joined phones',server?.guests ?? 'Unavailable');
  row('YouTube player',playerReady ? 'Ready' : 'Waiting · check internet and video restrictions');
  row('Search module',server?.search ? 'Loaded' : 'Unavailable · paste a link');
  row('TV audio',audioCtx?.state === 'running' ? 'Enabled' : 'Select Test sound');
  row('Idle music',lounge.mode || 'Stopped');
  row('Fullscreen',document.fullscreenElement || document.webkitFullscreenElement ? 'On' : 'Off');
  row('Keep screen awake',wakeLock ? 'Active' : 'Inactive');
  row('Phone link',joinUrl || 'Waiting for room');
  row('Push setup',!server?.push ? 'Unavailable' : joinUrl.startsWith('https://') ? 'Server ready' : 'Phones need HTTPS');
  const store = server?.store;
  row('Session backup',store?.error || (store?.backup ? new Date(store.backup).toLocaleTimeString() : 'Not yet saved'));
  if (store?.recovered) row('Recovery','Restored from backup at startup');
}
function checkTV() {
  measure();
  if (!socket.connected || !roomCode) return report();
  socket.timeout(3000).emit('diagnostics',(err,data)=>report(err ? null : data));
}
function toggleChecks() {
  if (diagnostics.open) return diagnostics.close();
  if (recovery.open) return;
  diagnostics.showModal();
  checkTV();
}
document.getElementById('check-tv').onclick = toggleChecks;
document.getElementById('close-checks').onclick = ()=>diagnostics.close();
document.getElementById('test-sound').onclick = ()=>{playReaction('🔥'); checkTV();};
document.getElementById('recheck').onclick = checkTV;
document.getElementById('reconnect-tv').onclick = ()=>{socket.connect();checkTV();};
document.getElementById('reload-tv').onclick = ()=>location.reload();
window.addEventListener('keydown',e=>{
  if (e.key.toLowerCase()==='d' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) toggleChecks();
});
setInterval(()=>{if (diagnostics.open) checkTV();},5000);

const safeArea = document.getElementById('safe-area');
function fitScreen() {
  document.body.style.setProperty('--inset', safeArea.value+'vmin');
  document.getElementById('safe-value').value = safeArea.value+'%';
}
try { safeArea.value = localStorage.getItem('ktv-edge') || '0'; } catch {}
fitScreen();
safeArea.oninput = () => {
  fitScreen();
  try { localStorage.setItem('ktv-edge',safeArea.value); } catch {}
};
