/* Shared by the page (app.js) and the service worker (sw.js via importScripts).
   Storage: IndexedDB, single key/value store. Keys: 'tasks', 'settings', 'meta'. */

const DB_NAME = 'finishit';
const STORE = 'kv';
const DEFAULT_SETTINGS = {
  notifications: true,
  nudgeHours: 2,          // 0 = off
  morning: '08:00',
  evening: '20:00',
  quietEnabled: true,
  quietStart: '22:00',
  quietEnd: '07:00',
  sound: true,
  vibrate: true,
  theme: 'system',        // system | light | dark
};

let _db;
function idb() {
  if (_db) return Promise.resolve(_db);
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => { _db = r.result; res(_db); };
    r.onerror = () => rej(r.error);
  });
}

async function kvGet(key, def) {
  const db = await idb();
  return new Promise((res, rej) => {
    const q = db.transaction(STORE).objectStore(STORE).get(key);
    q.onsuccess = () => res(q.result === undefined ? def : q.result);
    q.onerror = () => rej(q.error);
  });
}

async function kvSet(key, val) {
  const db = await idb();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(val, key);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}

/* Atomic read-modify-write (fn must be synchronous and return the new value). */
async function kvUpdate(key, def, fn) {
  const db = await idb();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, 'readwrite');
    const st = tx.objectStore(STORE);
    let out;
    const q = st.get(key);
    q.onsuccess = () => {
      out = fn(q.result === undefined ? def : q.result);
      st.put(out, key);
    };
    tx.oncomplete = () => res(out);
    tx.onerror = () => rej(tx.error);
  });
}

/* ---------- date helpers (local time) ---------- */
const pad = n => String(n).padStart(2, '0');
function todayStr(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function dayNum(s) { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; }
function toMin(hhmm) { const [h, m] = (hhmm || '0:0').split(':').map(Number); return h * 60 + m; }
function inQuiet(nowMin, s) {
  if (!s.quietEnabled) return false;
  const a = toMin(s.quietStart), b = toMin(s.quietEnd);
  if (a === b) return false;
  return a < b ? nowMin >= a && nowMin < b : nowMin >= a || nowMin < b;
}

/* ---------- carry-over ---------- */
function carryOver(tasks) {
  const today = todayStr();
  const t0 = dayNum(today);
  // Drop completed tasks older than 7 days to keep storage small.
  tasks = tasks.filter(x => !(x.done && t0 - dayNum(x.date) > 7));
  for (const x of tasks) {
    if (!x.done && x.date < today) {
      x.carried = (x.carried || 0) + (t0 - dayNum(x.date));
      x.date = today;
      x.notified = false;
      x.snoozeUntil = null;
    }
  }
  return tasks;
}

/* ---------- notification engine ---------- */
async function runChecks(show) {
  const s = { ...DEFAULT_SETTINGS, ...(await kvGet('settings', {})) };
  const tasks = await kvUpdate('tasks', [], carryOver);
  if (!s.notifications || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;

  const now = new Date(), nowMs = now.getTime();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const today = todayStr(now);
  const quiet = inQuiet(nowMin, s);
  const pending = tasks.filter(t => !t.done && t.date === today);
  const base = {
    icon: 'icons/icon-192.png',
    badge: 'icons/icon-192.png',
    silent: !s.sound,
    vibrate: s.vibrate ? [200, 100, 200] : [],
  };

  // 1) Per-task reminders (fire even in quiet hours — you set the time explicitly).
  const due = pending.filter(t =>
    t.snoozeUntil ? nowMs >= t.snoozeUntil : (t.time && !t.notified && toMin(t.time) <= nowMin));
  if (due.length) {
    const ids = new Set(due.map(t => t.id));
    await kvUpdate('tasks', [], ts => {
      ts.forEach(t => { if (ids.has(t.id)) { t.notified = true; t.snoozeUntil = null; } });
      return ts;
    });
    for (const t of due) {
      await show(`⏰ ${t.title}`, {
        ...base,
        body: (t.time ? `Due ${t.time}` : 'Snoozed reminder') + (t.carried ? ' · pending from yesterday' : ''),
        tag: 'task-' + t.id,
        requireInteraction: true,
        data: { id: t.id },
        actions: [{ action: 'done', title: '✓ Mark done' }, { action: 'snooze', title: 'Snooze 15m' }],
      });
    }
  }

  if (quiet) return;
  const meta = await kvGet('meta', {});
  const summaryActions = [{ action: 'open', title: 'Open' }, { action: 'snooze', title: 'Snooze 1h' }];
  const n = pending.length, plural = n === 1 ? '' : 's';

  // 2) Morning alert: yesterday's leftovers.
  const carried = pending.filter(t => t.carried > 0);
  if (nowMin >= toMin(s.morning) && meta.morningSent !== today) {
    meta.morningSent = today;
    if (carried.length) await show(`☀️ ${carried.length} task${carried.length === 1 ? '' : 's'} pending from yesterday`, {
      ...base, body: carried.slice(0, 3).map(t => '• ' + t.title).join('\n'), tag: 'morning', actions: summaryActions, data: {},
    });
  }

  // 3) Evening alert.
  if (nowMin >= toMin(s.evening) && meta.eveningSent !== today) {
    meta.eveningSent = today;
    if (n) await show(`🌙 ${n} task${plural} still pending today`, {
      ...base, body: 'Finish them before the day ends — or they carry over.', tag: 'evening', actions: summaryActions, data: {},
    });
  }

  // 4) Recurring nudge.
  if (s.nudgeHours > 0) {
    if (!meta.nextNudge) meta.nextNudge = nowMs + s.nudgeHours * 36e5;
    else if (nowMs >= meta.nextNudge) {
      meta.nextNudge = nowMs + s.nudgeHours * 36e5;
      if (n) await show(`👀 ${n} task${plural} still pending`, {
        ...base, body: pending.slice(0, 3).map(t => '• ' + t.title).join('\n'), tag: 'nudge', actions: summaryActions, data: {},
      });
    }
  }
  await kvUpdate('meta', {}, m => ({ ...m, ...meta }));
}

/* Notification button handlers (used by the SW). */
async function handleAction(action, data) {
  const id = data && data.id;
  if (action === 'done' && id) {
    await kvUpdate('tasks', [], ts => { const t = ts.find(x => x.id === id); if (t) { t.done = true; t.doneAt = Date.now(); } return ts; });
  } else if (action === 'snooze') {
    if (id) await kvUpdate('tasks', [], ts => { const t = ts.find(x => x.id === id); if (t) t.snoozeUntil = Date.now() + 15 * 6e4; return ts; });
    else await kvUpdate('meta', {}, m => ({ ...m, nextNudge: Date.now() + 36e5 }));
  }
}
