/* Service worker : appli installable, fonctionnement hors ligne de l'interface,
 * réception des notifications push. */
'use strict';

const CACHE = 'brodeuses-v1.0.0';
const SHELL = [
  './',
  'index.html',
  'style.css',
  'app.js',
  'manifest.json',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/badge-96.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Interface : réseau d'abord (toujours la dernière version), cache si hors ligne.
// L'API (api/...) n'est jamais mise en cache.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.includes('/api/')) {
    return;
  }
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('index.html')))
  );
});

// Notification reçue
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { title: 'Brodeuses', body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'Brodeuses';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || '',
      tag: data.tag || 'brodeuses',
      renotify: true,
      requireInteraction: !!data.machine,
      icon: 'icons/icon-192.png',
      badge: 'icons/badge-96.png',
      vibrate: [300, 150, 300, 150, 300],
      timestamp: (data.ts || Math.floor(Date.now() / 1000)) * 1000,
      data: { url: data.url || './', machine: data.machine || null },
    })
  );
});

// Appui sur la notification : ouvre (ou ramène) le dashboard sur la bonne machine
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const info = event.notification.data || {};
  const target = new URL(info.url || './', self.registration.scope).href;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of all) {
      if (client.url.startsWith(self.registration.scope)) {
        await client.focus();
        client.postMessage({ type: 'open-machine', machine: info.machine });
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});
