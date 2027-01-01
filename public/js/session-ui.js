// Both screens measure the round trip to this room server, not YouTube bandwidth.
let latency = 'Connecting…';
function quality(ms) {
  latency = ms === null ? 'Offline' : ms < 0 ? 'Slow response' :
    (ms < 120 ? 'Good' : ms < 350 ? 'Fair' : 'Slow') + ' · ' + ms + ' ms';
  const status = document.getElementById('network');
  status.textContent = latency;
  status.dataset.level = ms === null || ms < 0 || ms >= 350 ? 'bad' : ms >= 120 ? 'fair' : 'good';
}
function measure() {
  if (!socket.connected) return quality(null);
  const start = performance.now();
  const id = socket.id;
  socket.timeout(3500).emit('ping-room', error => {
    if (socket.id === id) quality(error ? -1 : Math.round(performance.now()-start));
  });
}
socket.on('connect',measure);
socket.on('disconnect',()=>quality(null));
setInterval(measure,8000);
document.addEventListener('visibilitychange',()=>{if (!document.hidden) measure();});

function displayRecap(data) {
  if (!data) return;
  const dialog = document.getElementById('recap');
  const stats = dialog.querySelector('.totals');
  stats.replaceChildren();
  for (const [label,value] of [['Songs',data.songs],['Singers',data.singers],['Votes',data.votes],['Reactions',data.reactions]]) {
    const item = document.createElement('div');
    const number = document.createElement('strong');
    number.textContent = value;
    item.append(number,label);
    stats.append(item);
  }
  const lines = dialog.querySelector('.highlights');
  lines.replaceChildren();
  for (const award of data.awards || []) {
    const card = document.createElement('div');
    card.className = 'award';
    const label = document.createElement('strong');
    label.textContent = award.label;
    const names = document.createElement('b');
    names.textContent = award.names.join(' · ');
    const detail = document.createElement('span');
    detail.textContent = award.detail;
    card.append(label,names,detail);
    lines.append(card);
  }
  function add(label,value) {
    const row = document.createElement('p');
    const caption = document.createElement('strong');
    caption.textContent = label;
    row.append(caption,value);
    lines.append(row);
  }
  if (data.highlights.length) add('On stage',data.highlights.map(r=>r.name+' × '+r.count).join('  ·  '));
  if (data.stars.length) add('Audience favorites',data.stars.map(r=>r.name+' ★ '+(r.sum/r.votes).toFixed(1)).join('  ·  '));
  dialog.showModal();
}
document.getElementById('recap').querySelector('button').onclick = () => document.getElementById('recap').close();
