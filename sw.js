importScripts('db.js');

const CACHE = 'finishit-v1';
const ASSETS = [
  './', 'index.html', 'styles.css', 'app.js', 'db.js', 'manifest.json',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/icon.svg',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

// Cache-first for the app shell; navigation falls back to index.html offline.
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const hit = await caches.match(req, { ignoreSearch: true });
    if (hit) return hit;
    try {
      const res = await fetch(req);
      if (res.ok) (await caches.open(CACHE)).put(req, res.clone());
      return res;
    } catch {
      if (req.mode === 'navigate') return caches.match('index.html');
      throw new Error('offline');
    }
  })());
});

const show = (title, opts) => self.registration.showNotification(title, opts);

async function refreshClients() {
  for (const c of await self.clients.matchAll({ includeUncontrolled: true })) c.postMessage('refresh');
}

// Periodic Background Sync (Chrome, installed PWA). Browser decides real frequency.
self.addEventListener('periodicsync', e => {
  if (e.tag === 'finishit-checks') e.waitUntil(runChecks(show));
});

// Optional Web Push: if you ever add a push server, any push just triggers the checks
// (or shows the payload if one is sent).
self.addEventListener('push', e => {
  e.waitUntil((async () => {
    const d = e.data ? e.data.json() : null;
    if (d && d.title) await show(d.title, { body: d.body || '', icon: 'icons/icon-192.png' });
    else await runChecks(show);
  })());
});

self.addEventListener('message', e => {
  if (e.data === 'check') e.waitUntil(runChecks(show));
});

self.addEventListener('notificationclick', e => {
  const n = e.notification;
  n.close();
  e.waitUntil((async () => {
    if (e.action === 'done' || e.action === 'snooze') {
      await handleAction(e.action, n.data);
      await refreshClients();
      return;
    }
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (all.length) return all[0].focus();
    return self.clients.openWindow('./#today');
  })());
});
