/// <reference lib="webworker" />
import { precacheAndRoute, cleanupOutdatedCaches, createHandlerBoundToURL } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { runChecks, handleAction, type Show } from './lib/notify';

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: (string | { url: string; revision: string | null })[] };

cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);
try { registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html'))); } catch { /* dev */ }

self.addEventListener('message', e => {
  if (e.data === 'SKIP_WAITING') self.skipWaiting();
  if (e.data === 'check') e.waitUntil(runChecks(show));
});

const show: Show = (title, opts) => self.registration.showNotification(title, opts as NotificationOptions);
const refresh = async () => { for (const c of await self.clients.matchAll({ includeUncontrolled: true })) c.postMessage('refresh'); };

// Chrome (installed PWA): runs even when the app is closed; Chrome picks the frequency.
self.addEventListener('periodicsync', (e: Event & { tag?: string; waitUntil?: (p: Promise<unknown>) => void }) => {
  if (e.tag === 'life-os-checks') e.waitUntil!(runChecks(show));
});
self.addEventListener('push', e => {
  e.waitUntil((async () => {
    const d = e.data ? (() => { try { return e.data!.json(); } catch { return null; } })() : null;
    if (d?.title) await show(d.title, { body: d.body || '', icon: 'icons/icon-192.png' });
    else await runChecks(show);
  })());
});

self.addEventListener('notificationclick', e => {
  const n = e.notification;
  n.close();
  e.waitUntil((async () => {
    if (e.action === 'done' || e.action === 'snooze') { await handleAction(e.action, n.data); await refresh(); return; }
    const url = (n.data && n.data.url) || '#/';
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (all.length) { const c = all[0] as WindowClient; await c.focus(); c.postMessage({ navigate: url }); return; }
    await self.clients.openWindow('./' + url);
  })());
});
