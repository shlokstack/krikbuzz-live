// Offline scorecard (bonus): try the network first, and keep the last good copy for when there is none.
const CACHE = 'krikbuzz-v3';
const SHELL = ['/', '/styles.css', '/app.js', '/fx.js', '/manifest.webmanifest', '/icon-192.png', '/icon.svg', '/api/matches/demo'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  // Only public, read-only pages and data are stored. Nothing that needs a login.
  if (e.request.method !== 'GET' || url.origin !== location.origin || !SHELL.includes(url.pathname)) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          e.waitUntil(caches.open(CACHE).then((c) => c.put(url.pathname, copy)));
        }
        return res;
      })
      .catch(async () => (await caches.match(url.pathname)) ?? Response.error()),
  );
});

self.addEventListener('push', (e) => {
  const data = e.data?.json() ?? { title: 'Krikbuzz Live' };
  e.waitUntil(self.registration.showNotification(data.title, { body: data.body, icon: '/icon-192.png', tag: 'wicket', renotify: true }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.openWindow('/'));
});
