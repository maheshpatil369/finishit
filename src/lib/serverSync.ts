/* Two-way sync with the Life OS server (PostgreSQL).
   IndexedDB stays the source of truth for the UI (offline-first). On each sync:
   1. PULL records changed on the server since our cursor; apply them unless the
      same record was also edited locally since the last sync (local wins → pushed next).
   2. PUSH local records whose content hash changed since the last sync, plus deletions.
   Change detection uses content hashes, so edits made by the service worker
   (e.g. "Done" from a notification) are picked up too. */
import { db, TABLES, getSettings, saveSettings, getMeta, setMeta, uid, type Settings } from './db';

const SECRET_KEYS: (keyof Settings)[] = ['gistToken', 'serverToken', 'serverUrl', 'lastSync', 'lastBackup', 'lastServerSync'];
type Change = { tbl: string; id: string; data?: unknown; deleted?: boolean };

function stable(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  return '{' + Object.keys(v as object).sort().map(k => JSON.stringify(k) + ':' + stable((v as Record<string, unknown>)[k])).join(',') + '}';
}
function hash(v: unknown) { // FNV-1a 32-bit over a stable serialisation
  const s = stable(v);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36) + ':' + s.length;
}
const keyPath = (t: string) => db.table(t).schema.primKey.keyPath as string;
const publicSettings = (s: Settings) => Object.fromEntries(Object.entries(s).filter(([k]) => !SECRET_KEYS.includes(k as keyof Settings)));

export const apiBase = (s: Settings) => (s.serverUrl || '').replace(/\/+$/, '');
async function api<T>(s: Settings, path: string, init: RequestInit = {}): Promise<T> {
  const r = await fetch(apiBase(s) + path, { ...init, headers: { 'Content-Type': 'application/json', ...(s.serverToken ? { Authorization: `Bearer ${s.serverToken}` } : {}), ...(init.headers || {}) } });
  const body = await r.json().catch(() => ({}));
  if (r.status === 401 && s.serverToken) { await saveSettings({ serverToken: '' }); throw new Error('Session expired — sign in again'); }
  if (!r.ok) throw new Error(body.error || `Server error ${r.status}`);
  return body as T;
}

export async function serverLogin(url: string, password: string) {
  await saveSettings({ serverUrl: url.trim() });
  const s = await getSettings();
  const { token } = await api<{ token: string }>({ ...s, serverToken: '' }, '/api/auth/login', { method: 'POST', body: JSON.stringify({ password }) });
  await saveSettings({ serverToken: token, serverAutoSync: true });
  return token;
}
export async function serverLogout() { await saveSettings({ serverToken: '', serverAutoSync: false }); }
export async function serverHealth(url?: string) {
  const s = await getSettings();
  return api<{ ok: boolean; db: string }>({ ...s, serverUrl: url ?? s.serverUrl }, '/api/health');
}
export async function serverStats() { return api<{ tables: { tbl: string; n: number; last: string }[]; size: string }>(await getSettings(), '/api/stats'); }

async function deviceId() {
  let id = await getMeta<string>('deviceId', '');
  if (!id) { id = uid(); await setMeta('deviceId', id); }
  return id;
}

let running: Promise<SyncResult> | null = null;
let queued: Promise<SyncResult> | null = null;
export interface SyncResult { pulled: number; pushed: number; conflictsKeptLocal: number }
/* If a sync is already in flight, queue exactly one more run after it so the
   caller always gets a sync that started after their request. */
export function syncNow(): Promise<SyncResult> {
  if (!running) { running = doSync().finally(() => { running = null; }); return running; }
  if (!queued) queued = running.catch(() => undefined).then(() => { queued = null; return syncNow(); });
  return queued;
}

async function doSync(): Promise<SyncResult> {
  const s = await getSettings();
  if (!s.serverToken) throw new Error('Not signed in to the server');
  if (!navigator.onLine) throw new Error('Offline — will sync when the connection returns');
  const hashes = await getMeta<Record<string, string>>('srvHashes', {});
  let cursor = await getMeta<number>('srvCursor', 0);
  const res: SyncResult = { pulled: 0, pushed: 0, conflictsKeptLocal: 0 };

  // ---- 1. Pull ----
  for (;;) {
    const page = await api<{ changes: (Change & { rev: number })[]; cursor: number; more: boolean }>(s, `/api/sync/pull?since=${cursor}`);
    for (const c of page.changes) {
      const k = `${c.tbl}|${c.id}`;
      if (c.tbl === 'settings') {
        const local = publicSettings(await getSettings());
        if (hashes[k] && hash(local) !== hashes[k]) { res.conflictsKeptLocal++; continue; }
        if (!c.deleted && c.data) { await saveSettings(c.data as Partial<Settings>); hashes[k] = hash(publicSettings(await getSettings())); res.pulled++; }
        continue;
      }
      if (!(TABLES as readonly string[]).includes(c.tbl)) continue;
      const table = db.table(c.tbl);
      if (!c.deleted && hashes[k] && hash(c.data) === hashes[k]) continue; // our own push echoed back
      const local = await table.get(c.id);
      if (local && hashes[k] && hash(local) !== hashes[k]) { res.conflictsKeptLocal++; continue; } // edited locally too
      if (c.deleted) { if (local) await table.delete(c.id); delete hashes[k]; }
      else { await table.put(c.data); hashes[k] = hash(c.data); }
      res.pulled++;
    }
    cursor = page.cursor;
    if (!page.more) break;
  }

  // ---- 2. Push ----
  const changes: Change[] = [];
  const seen = new Set<string>();
  for (const t of TABLES) {
    const kp = keyPath(t);
    for (const row of await db.table(t).toArray()) {
      const id = String((row as Record<string, unknown>)[kp]);
      const k = `${t}|${id}`, h = hash(row);
      seen.add(k);
      if (hashes[k] !== h) changes.push({ tbl: t, id, data: row });
    }
  }
  const ps = publicSettings(await getSettings());
  seen.add('settings|settings');
  if (hashes['settings|settings'] !== hash(ps)) changes.push({ tbl: 'settings', id: 'settings', data: ps });
  for (const k of Object.keys(hashes)) if (!seen.has(k)) { const [tbl, ...rest] = k.split('|'); changes.push({ tbl, id: rest.join('|'), deleted: true }); }

  const device = await deviceId();
  let batch: Change[] = [], size = 0;
  const flush = async () => {
    if (!batch.length) return;
    await api(s, '/api/sync/push', { method: 'POST', body: JSON.stringify({ device, changes: batch }) });
    for (const c of batch) { const k = `${c.tbl}|${c.id}`; if (c.deleted) delete hashes[k]; else hashes[k] = hash(c.data); }
    res.pushed += batch.length; batch = []; size = 0;
  };
  for (const c of changes) {
    const n = JSON.stringify(c).length;
    if (batch.length >= 500 || size + n > 8_000_000) await flush();
    batch.push(c); size += n;
  }
  await flush();

  // Our own pushes advanced the server revision; skip past them next pull is harmless (hash match).
  await setMeta('srvHashes', hashes);
  await setMeta('srvCursor', cursor);
  await saveSettings({ lastServerSync: Date.now() });
  return res;
}

/* Forget sync state (e.g. after switching servers) so the next sync is a full merge. */
export async function resetSyncState() { await setMeta('srvHashes', {}); await setMeta('srvCursor', 0); }
