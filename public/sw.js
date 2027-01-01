const CACHE = 'cyberktv-v9';
const STATIC = [
  '/mobile.html',
  '/session.css',
  '/stage.css',
  '/js/stage.js',
  '/js/session-ui.js',
  '/js/phone-tools.js',
  '/mic.svg',
  '/remote.css',
  '/layout.css',
  '/js/remote.js',
  '/js/party.js',
  '/js/performance.js',
  '/js/qrcode.min.js',
  '/manifest.json',
  '/icon.svg',
  '/js/Sortable.min.js',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(STATIC)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  // Network-first for socket.io and API calls
  if (e.request.url.includes('/socket.io') || e.request.url.includes('/search')) {
    return;
  }
  e.respondWith(
    fetch(e.request).catch(() => caches.match(e.request))
  );
});

self.addEventListener('push', event => {
  const data = event.data?.json();
  if (!data || data.expires < Date.now()) return;
  event.waitUntil(self.registration.showNotification('CyberKTV · You’re up next', {
    body: data.title, tag: 'ktv-turn-'+data.room, icon: '/icon-192.png',
    data: {room:data.room}
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const room = event.notification.data.room;
  const url = new URL('/mobile.html',self.location.origin);
  url.searchParams.set('room',room);
  url.searchParams.set('alert','1');
  event.waitUntil((async()=>{
    const tabs = await clients.matchAll({type:'window',includeUncontrolled:true});
    const tab = tabs.find(c => {
      const page = new URL(c.url);
      return page.pathname === '/mobile.html' && page.searchParams.get('room') === room;
    });
    return tab ? tab.focus() : clients.openWindow(url.href);
  })());
});
