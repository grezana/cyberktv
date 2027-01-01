const fs = require('node:fs');
const path = require('node:path');
const TTL = 12 * 60 * 60 * 1000;
const interval = 5 * 60 * 1000;

function parseSnapshot(body) {
  const rows = JSON.parse(body);
  if (!Array.isArray(rows) || !rows.every(r => r && typeof r.code === 'string' &&
    typeof r.token === 'string' && Number.isFinite(r.expires) &&
    ['members','queue','recent','performances'].every(k => Array.isArray(r[k])))) {
    throw Error('Invalid room snapshot');
  }
  return rows;
}

function atomic(file, body) {
  fs.writeFileSync(file+'.tmp',body,{mode:0o600});
  fs.renameSync(file+'.tmp',file);
}

// Keep a current mirror and six earlier checkpoints outside the static site.
function openStore(rooms, filename) {
  const status = { saved: null, backup: null, recovered: false, error: null };
  if (!filename) return { save() {}, flush() {}, status };
  fs.mkdirSync(path.dirname(filename), {recursive:true});
  const mirror = filename+'.bak';
  const older = Array.from({length:6},(_,i)=>mirror+'.'+i);
  const sources = [filename,mirror,...older].filter(f=>fs.existsSync(f));
  if (sources.length) {
    let rows;
    for (const source of sources) {
      try {
        rows = parseSnapshot(fs.readFileSync(source,'utf8'));
        status.recovered = source !== filename;
        break;
      } catch { console.warn('Unreadable session file:',path.basename(source)); }
    }
    if (!rows) throw Error('No readable snapshot. Preserve the data directory and restore a backup.');
    for (const room of rows) {
      if (room.expires <= Date.now()) continue;
      delete room.theme;
      room.clientCount = 0;
      room.tvSocketId = null;
      rooms.set(room.code,room);
    }
  }
  let pending;
  let archived = fs.existsSync(older[0]) ? fs.statSync(older[0]).mtimeMs : 0;
  const transient = new Set(['socketId','tvSocketId','pair','cleanup','advanceTimer']);
  function flush(purgeCode) {
    clearTimeout(pending);
    pending = null;
    const now = Date.now();
    const data = [...rooms.values()].map(room=>({
      ...room, expires: room.tvSocketId ? now+TTL : room.expires
    }));
    try {
      const body = JSON.stringify(data,(key,value)=>transient.has(key) ? undefined : value);
      atomic(filename,body);
      status.saved = now;
      atomic(mirror,body);
      status.backup = now;
      if (purgeCode) {
        for (const file of older) {
          if (!fs.existsSync(file)) continue;
          let rows;
          try { rows = parseSnapshot(fs.readFileSync(file,'utf8')); } catch { rows = []; }
          atomic(file, JSON.stringify(rows.filter(r=>r.code!==purgeCode && r.expires>now)));
        }
      }
      if (now - archived >= interval) {
        for (let i=older.length-1;i>0;i--) {
          if (fs.existsSync(older[i-1])) fs.renameSync(older[i-1],older[i]);
        }
        atomic(older[0],body);
        archived = now;
      }
      status.error = null;
    } catch (err) {
      status.error = err.code || 'Write failed';
      console.error('Room snapshot failed:',err.message);
    }
  }
  function save() {
    if (!pending) pending = setTimeout(flush,300).unref();
  }
  const timer = setInterval(flush,30000).unref();
  const exit = () => flush();
  process.once('exit',exit);
  flush();
  return { save, flush, status, close() {
    clearInterval(timer);
    clearTimeout(pending);
    process.off('exit',exit);
  }};
}
module.exports = { openStore, TTL };
