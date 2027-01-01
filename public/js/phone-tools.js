const idleVolume = byId('idle-volume');
const ambient = byId('ambient');
function idleUI({idleVolume:level,ambient:motion}) {
  idleVolume.value = level;
  byId('idle-percent').value = level+'%';
  ambient.checked = motion;
}
function updateIdle() {
  socket.emit('idle-settings',{volume:Number(idleVolume.value),ambient:ambient.checked});
}
idleVolume.oninput = () => byId('idle-percent').value = idleVolume.value+'%';
idleVolume.onchange = ambient.onchange = updateIdle;
socket.on('idle-settings',idleUI);

const dateField = byId('birthday-date');
const birthdayName = byId('birthday-name');
const now = new Date();
dateField.value = new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
byId('birthday-set').onclick = () => {
  if (!birthdayName.value.trim() || !dateField.value) return toast('Enter a name and date.');
  socket.emit('birthday',{name:birthdayName.value.trim(),date:dateField.value});
};
byId('birthday-clear').onclick = ()=>socket.emit('birthday',null);
socket.on('party',({birthday})=>{
  byId('birthday-status').textContent = !birthday ? 'No celebration scheduled' :
    birthday.name+' · '+birthday.date+(birthday.played ? ' · Celebrated' : ' · Scheduled');
  byId('birthday-clear').hidden = !birthday;
});
socket.on('celebrate',({name})=>toast('Happy birthday, '+name+'!',5500));

const pushSwitch = byId('push-switch');
const pushNote = byId('push-note');
let pushKey, enrolled;
function pushStatus(message) {
  pushSwitch.disabled = false;
  pushSwitch.textContent = enrolled ? 'Disable notifications' : 'Enable notifications';
  let reason;
  if (!isSecureContext) reason = 'Use an HTTPS room link to enable alerts on a locked phone.';
  else if (!('serviceWorker' in navigator) || !window.PushManager || !window.Notification)
    reason = 'Push unavailable here. On iPhone, install on the Home Screen and open from there.';
  else if (!pushKey) reason = 'Push service is unavailable on this server.';
  else if (Notification.permission === 'denied') reason = 'Allow notifications in browser settings first.';
  pushSwitch.disabled = !!reason && !enrolled;
  pushNote.textContent = message || reason || (enrolled ? 'Enabled for this room on this device.' :
    'Optional. Shows your next song on the lock screen and remembers this room on this phone.');
}
function visibility() {
  if (roomCode && socket.connected) socket.emit('visibility',document.hidden);
}
document.addEventListener('visibilitychange',visibility);
const savedAlert = 'cyberktv.alert-room';
function forgetAlert() {
  try {
    const saved = JSON.parse(localStorage.getItem(savedAlert));
    if (saved?.code === activePushRoom) localStorage.removeItem(savedAlert);
  } catch {}
}
let activePushRoom;
socket.on('room-joined',packet=>{
  activePushRoom = packet.state.roomCode;
  history.replaceState(null,'','/mobile.html?room='+activePushRoom);
  idleUI(packet.state);
  pushKey = packet.pushKey;
  enrolled = packet.subscribed;
  visibility();
  pushStatus();
});
for (const event of ['removed','quit-confirmed','room-closed']) socket.on(event,()=>{
  forgetAlert();
  if (event !== 'quit-confirmed') history.replaceState(null,'','/mobile.html');
});
pushSwitch.onclick = async () => {
  if (!socket.connected) return pushStatus('Wait for the room to reconnect.');
  const code = roomCode;
  pushSwitch.disabled = true;
  try {
    if (enrolled) {
      const reply = await socket.timeout(5000).emitWithAck('push-subscribe',null);
      if (!reply.ok) throw Error();
      enrolled = false;
      forgetAlert();
    } else {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') return pushStatus('Permission was not granted. In-app alerts still work.');
      const reg = await Promise.race([navigator.serviceWorker.ready,
        new Promise((_,reject)=>setTimeout(reject,8000))]);
      const key = Uint8Array.from(atob(pushKey.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
      let sub = await reg.pushManager.getSubscription();
      if (sub && String(new Uint8Array(sub.options.applicationServerKey)) !== String(key)) {
        await sub.unsubscribe();
        sub = null;
      }
      sub ||= await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
      if (code !== roomCode || !socket.connected) throw Error();
      const reply = await socket.timeout(5000).emitWithAck('push-subscribe',sub.toJSON());
      if (!reply.ok) throw Error();
      enrolled = true;
      try { localStorage.setItem(savedAlert,JSON.stringify({code,name:myName,ticket:tickets.get(code)})); } catch {}
      visibility();
    }
    pushStatus();
  } catch { pushStatus('Could not update notifications. Check your connection and browser permissions.'); }
};
if (urlParams.get('alert') === '1') {
  try {
    const saved = JSON.parse(localStorage.getItem(savedAlert));
    if (saved && saved.code === urlParams.get('room')) {
      tickets.set(saved.code,saved.ticket);
      myName = saved.name;
      socket.once('connect',()=>joinParty(saved.code,saved.name));
    }
  } catch {}
}
