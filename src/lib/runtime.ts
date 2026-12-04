/* App boot: theme, first-run seeding from /source, service worker, scheduler, sync. */
import { registerSW } from 'virtual:pwa-register';
import { getSettings, getMeta, setMeta } from './db';
import { runChecks, carryOver, type Show } from './notify';
import { scheduleAutoSync, isDirty } from './backup';

export function applyTheme(theme: string) {
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#0b1020' : '#6366f1');
  localStorage.setItem('theme', JSON.stringify(theme));
}

export let swReg: ServiceWorkerRegistration | undefined;
export let updateSW: ((reload?: boolean) => Promise<void>) | undefined;
export const updateListeners = new Set<() => void>();

export async function seedIfNeeded() {
  if (await getMeta('seeded', false)) return null;
  const { importSourceFiles } = await import('./importer');
  const res = await importSourceFiles(false);
  await setMeta('seeded', Date.now());
  return res;
}

export async function requestPersistence() {
  try { return navigator.storage?.persist ? await navigator.storage.persist() : false; } catch { return false; }
}

export async function registerPeriodicSync() {
  try {
    if (!swReg || !('periodicSync' in swReg)) return false;
    const st = await navigator.permissions.query({ name: 'periodic-background-sync' as PermissionName });
    if (st.state !== 'granted') return false;
    await (swReg as unknown as { periodicSync: { register: (t: string, o: object) => Promise<void> } }).periodicSync.register('life-os-checks', { minInterval: 15 * 60 * 1000 });
    return true;
  } catch { return false; }
}

export async function askNotificationPermission() {
  if (!('Notification' in window)) return false;
  if (Notification.permission === 'default') await Notification.requestPermission();
  if (Notification.permission === 'granted') await registerPeriodicSync();
  return Notification.permission === 'granted';
}

/* In the page, prefer the SW (supports action buttons); fall back to the Notification constructor. */
export const pageShow: Show = async (title, opts) => {
  const reg = swReg ?? (navigator.serviceWorker ? await Promise.race([navigator.serviceWorker.ready, new Promise<undefined>(r => setTimeout(r, 4000))]) : undefined);
  if (reg) await reg.showNotification(title, opts as NotificationOptions);
  else { const { actions: _a, ...rest } = opts; void _a; new Notification(title, rest as NotificationOptions); }
};

let started = false;
export function startRuntime(onNavigate: (url: string) => void) {
  if (started) return;
  started = true;
  updateSW = registerSW({
    immediate: true,
    onNeedRefresh() { updateListeners.forEach(f => f()); },
    onRegisteredSW(_url, r) { swReg = r; if ('Notification' in window && Notification.permission === 'granted') registerPeriodicSync(); },
  });
  navigator.serviceWorker?.addEventListener('message', e => {
    if (e.data?.navigate) onNavigate(e.data.navigate);
  });
  const tick = async () => { try { await runChecks(pageShow); } catch (e) { console.warn('checks', e); } };
  carryOver().then(tick);
  setInterval(tick, 30_000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  // Sync when connectivity returns, and shortly after local edits.
  addEventListener('online', () => isDirty() && scheduleAutoSync());
  setInterval(() => isDirty() && scheduleAutoSync(), 60_000);
  // Pull other devices' changes regularly and whenever the app comes back to the foreground.
  setInterval(() => scheduleAutoSync(), 3 * 60_000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) scheduleAutoSync(); });
  addEventListener('online', () => scheduleAutoSync());
  scheduleAutoSync();
  getSettings().then(s => applyTheme(s.theme));
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => getSettings().then(s => applyTheme(s.theme)));
}
