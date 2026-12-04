import { db, TABLES, getSettings, saveSettings, DEFAULT_SETTINGS, type Settings } from './db';
import { today } from './dates';

export interface Backup { app: 'life-os'; version: number; exported: string; settings: Partial<Settings>; tables: Record<string, unknown[]> }

/* Secrets (GitHub token) are never written into backups. */
export async function makeBackup(): Promise<Backup> {
  const tables: Record<string, unknown[]> = {};
  for (const t of TABLES) tables[t] = await db.table(t).toArray();
  const { gistToken: _g, serverToken: _s, ...settings } = await getSettings();
  void _g; void _s;
  return { app: 'life-os', version: 1, exported: new Date().toISOString(), settings, tables };
}

export function download(name: string, text: string, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export async function downloadBackup() {
  download(`life-os-backup-${today()}.json`, JSON.stringify(await makeBackup()));
  await saveSettings({ lastBackup: Date.now() });
}

export function validateBackup(d: unknown): d is Backup {
  return !!d && typeof d === 'object' && (d as Backup).app === 'life-os' && typeof (d as Backup).tables === 'object';
}

/* mode 'replace' wipes tables first; 'merge' upserts by primary key. */
export async function restoreBackup(b: Backup, mode: 'replace' | 'merge' = 'replace') {
  const keep = await getSettings();
  await db.transaction('rw', TABLES.map(t => db.table(t)), async () => {
    for (const t of TABLES) {
      const rows = b.tables[t];
      if (!Array.isArray(rows)) continue;
      if (mode === 'replace') await db.table(t).clear();
      await db.table(t).bulkPut(rows);
    }
  });
  await saveSettings({ ...DEFAULT_SETTINGS, ...b.settings, gistToken: keep.gistToken, gistId: keep.gistId || b.settings.gistId || '', serverToken: keep.serverToken, serverUrl: keep.serverUrl });
}

/* ---------- Optional cloud sync via a private GitHub Gist ---------- */
const GIST_FILE = 'life-os-backup.json';
async function gh(path: string, token: string, init: RequestInit = {}) {
  const r = await fetch('https://api.github.com' + path, { ...init, headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers || {}) } });
  if (!r.ok) throw new Error(`GitHub ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json();
}
export async function pushToGist() {
  const s = await getSettings();
  if (!s.gistToken) throw new Error('Add a GitHub token (gist scope) first.');
  const body = { description: 'Life OS backup (private)', public: false, files: { [GIST_FILE]: { content: JSON.stringify(await makeBackup()) } } };
  const res = s.gistId ? await gh(`/gists/${s.gistId}`, s.gistToken, { method: 'PATCH', body: JSON.stringify(body) })
    : await gh('/gists', s.gistToken, { method: 'POST', body: JSON.stringify(body) });
  await saveSettings({ gistId: res.id, lastSync: Date.now() });
  markClean();
  return res.id as string;
}
export async function pullFromGist(mode: 'replace' | 'merge') {
  const s = await getSettings();
  if (!s.gistToken || !s.gistId) throw new Error('Token and Gist ID are required.');
  const g = await gh(`/gists/${s.gistId}`, s.gistToken);
  const f = g.files?.[GIST_FILE];
  const text = f?.truncated ? await (await fetch(f.raw_url)).text() : f?.content;
  const d = JSON.parse(text || 'null');
  if (!validateBackup(d)) throw new Error('Gist does not contain a Life OS backup.');
  await restoreBackup(d, mode);
  await saveSettings({ lastSync: Date.now() });
}

/* Dirty tracking: any local change marks data unsynced; we push when back online. */
const ls = () => (typeof localStorage !== 'undefined' ? localStorage : null);
export const markDirty = () => ls()?.setItem('dirtyAt', String(Date.now()));
export const markClean = () => ls()?.removeItem('dirtyAt');
export const isDirty = () => !!ls()?.getItem('dirtyAt');
for (const t of TABLES) {
  const tb = db.table(t);
  tb.hook('creating', markDirty); tb.hook('updating', markDirty); tb.hook('deleting', markDirty);
}

let timer: ReturnType<typeof setTimeout> | undefined;
export function scheduleAutoSync() {
  clearTimeout(timer);
  timer = setTimeout(async () => {
    const s = await getSettings();
    if (!navigator.onLine) return;
    if (s.serverAutoSync && s.serverToken) {
      try { const { syncNow } = await import('./serverSync'); await syncNow(); markClean(); } catch (e) { console.warn('server sync failed', e); }
    }
    if (s.autoSync && s.gistToken && isDirty()) { try { await pushToGist(); } catch (e) { console.warn('gist sync failed', e); } }
  }, 5000);
}
