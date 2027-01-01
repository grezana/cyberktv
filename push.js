const fs = require('node:fs');
const path = require('node:path');
const webpush = require('web-push');
const providers = new Set(['fcm.googleapis.com','updates.push.services.mozilla.com',
  'push.services.mozilla.com','web.push.apple.com','push.apple.com','wns2-bl2p.notify.windows.com']);

function valid(sub) {
  try {
    if (typeof sub?.endpoint !== 'string' || sub.endpoint.length > 4096) return false;
    const url = new URL(sub.endpoint);
    if (url.protocol !== 'https:' || url.port || url.username || url.password ||
        !(providers.has(url.hostname) || url.hostname.endsWith('.notify.windows.com'))) return false;
    return ['auth','p256dh'].every((key,i) => {
      const value = sub.keys?.[key];
      return typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}={0,2}$/.test(value) &&
        Buffer.from(value,'base64url').length === [16,65][i];
    });
  } catch { return false; }
}

function createPush(dir, rooms, store, transport = webpush) {
  const file = path.join(dir,'push-keys.json');
  if (!fs.existsSync(file)) fs.writeFileSync(file,JSON.stringify(webpush.generateVAPIDKeys()),{flag:'wx',mode:0o600});
  const keys = JSON.parse(fs.readFileSync(file,'utf8'));
  const vapidDetails = { ...keys, subject: process.env.VAPID_SUBJECT || 'mailto:host@cyberktv.invalid' };
  function subscribe(member, sub) {
    if (!member || member.removed || (sub !== null && !valid(sub))) return false;
    if (sub) {
      for (const room of rooms.values()) for (const m of room.members) {
        if (m.push?.endpoint === sub.endpoint) delete m.push;
      }
      member.push = {endpoint: sub.endpoint, keys:{auth:sub.keys.auth,p256dh:sub.keys.p256dh}};
    } else delete member.push;
    store.save();
    return true;
  }
  async function send(room, member, song) {
    if (!valid(member?.push) || member.removed || member.lastPush === song.id) return;
    member.lastPush = song.id;
    const sub = member.push;
    const payload = JSON.stringify({ room:room.code, title:song.title, expires:Date.now()+25000 });
    try {
      await transport.sendNotification(sub,payload,{vapidDetails, TTL:25, urgency:'high',timeout:5000});
    } catch (err) {
      if ([404,410].includes(err.statusCode) && member.push === sub) delete member.push;
      console.warn('Singer push failed:',err.statusCode || 'delivery unavailable');
    }
    store.save();
  }
  return { publicKey:keys.publicKey, subscribe, send };
}
module.exports = { createPush, valid };
