const fs = require('node:fs');
const path = require('node:path');
const TTL = 12 * 60 * 60 * 1000;

// Only the server process opens the private snapshot. Never serve it via Express.
function openStore(rooms, filename) {
  if (!filename) return { save() {}, flush() {} };
  fs.mkdirSync(path.dirname(filename), {recursive: true});
  if (fs.existsSync(filename)) {
    const snapshots = JSON.parse(fs.readFileSync(filename, 'utf8'));
    for (const room of snapshots) {
      if (room.expires <= Date.now()) continue;
      delete room.theme; // Remove legacy preferences from old snapshots.
      room.clientCount = 0;
      room.tvSocketId = null;
      rooms.set(room.code, room);
    }
  }
  let pending;
  const transient = new Set(['socketId','tvSocketId','pair','cleanup','advanceTimer']);
  function flush() {
    clearTimeout(pending);
    pending = null;
    const data = [...rooms.values()].map(room => ({
      ...room, expires: room.tvSocketId ? Date.now()+TTL : room.expires
    }));
    try {
      fs.writeFileSync(filename+'.tmp', JSON.stringify(data, (key,value) =>
        transient.has(key) ? undefined : value), { mode: 0o600 });
      fs.renameSync(filename+'.tmp', filename);
    } catch (err) {
      console.error('Room snapshot failed:', err.message);
    }
  }
  function save() {
    if (!pending) pending = setTimeout(flush, 300).unref();
  }
  // Refresh expiry for idle TVs and checkpoint playback even during long songs.
  setInterval(flush, 30000).unref();
  process.once('exit', flush);
  return { save, flush };
}
module.exports = { openStore, TTL };
