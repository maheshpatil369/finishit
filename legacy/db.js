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
  leadMinutes: 10,        // heads-up before a task's time (0 = off)
  overdueFollowup: true,  // re-alert once if a timed task is still open 1 h later
  celebrate: true,        // notify when every task of the day is done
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
      x.preNotified = false;
      x.overdueNotified = false;
      x.snoozeUntil = null;
    }
  }
  return tasks;
}

/* ---------- notification engine ---------- */
const PRI_RANK = { high: 0, med: 1, low: 2 };
/* Most important first: carried-over, then priority, then earliest time. */
function rankTasks(list) {
  return [...list].sort((a, b) =>
    (b.carried > 0) - (a.carried > 0) ||
    (PRI_RANK[a.priority] ?? 3) - (PRI_RANK[b.priority] ?? 3) ||
    (a.time || '99').localeCompare(b.time || '99'));
}
const bullets = list => rankTasks(list).slice(0, 3).map(t => '• ' + t.title + (t.priority === 'high' ? ' ‼' : '')).join('\n')
  + (list.length > 3 ? `\n+${list.length - 3} more` : '');

async function markTasks(ids, patch) {
  await kvUpdate('tasks', [], ts => { ts.forEach(t => { if (ids.has(t.id)) Object.assign(t, patch); }); return ts; });
}

async function runChecks(show) {
  const s = { ...DEFAULT_SETTINGS, ...(await kvGet('settings', {})) };
  const tasks = await kvUpdate('tasks', [], carryOver);
  if (!s.notifications || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;

  const now = new Date(), nowMs = now.getTime();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const today = todayStr(now);
  const quiet = inQuiet(nowMin, s);
  const todays = tasks.filter(t => t.date === today);
  const pending = todays.filter(t => !t.done);
  const base = {
    icon: 'icons/icon-192.png',
    badge: 'icons/icon-192.png',
    silent: !s.sound,
    vibrate: s.vibrate ? [200, 100, 200] : [],
  };
  const taskActions = [{ action: 'done', title: '✓ Mark done' }, { action: 'snooze', title: 'Snooze 15m' }];
  let fired = 0;

  // 1) Heads-up N minutes before a timed task (skipped in quiet hours).
  if (s.leadMinutes > 0 && !quiet) {
    const soon = pending.filter(t => t.time && !t.preNotified && !t.notified && !t.snoozeUntil &&
      nowMin >= toMin(t.time) - s.leadMinutes && nowMin < toMin(t.time));
    if (soon.length) {
      await markTasks(new Set(soon.map(t => t.id)), { preNotified: true });
      for (const t of soon) {
        const left = toMin(t.time) - nowMin;
        await show(`⏳ In ${left} min: ${t.title}`, {
          ...base, silent: true, body: `Starts at ${t.time}. Get ready.`, tag: 'task-' + t.id, data: { id: t.id }, actions: taskActions,
        });
        fired++;
      }
    }
  }

  // 2) Due reminders (fire even in quiet hours — you set the time explicitly).
  const due = pending.filter(t =>
    t.snoozeUntil ? nowMs >= t.snoozeUntil : (t.time && !t.notified && toMin(t.time) <= nowMin));
  if (due.length) {
    await markTasks(new Set(due.map(t => t.id)), { notified: true, preNotified: true, snoozeUntil: null, notifiedAt: nowMs });
    for (const t of due) {
      await show(`⏰ ${t.title}`, {
        ...base,
        body: (t.time ? `Due now (${t.time})` : 'Snoozed reminder') + (t.carried ? ' · pending from yesterday' : '')
          + (t.priority === 'high' ? ' · HIGH priority' : ''),
        tag: 'task-' + t.id, requireInteraction: true, renotify: true, data: { id: t.id }, actions: taskActions,
      });
      fired++;
    }
  }

  if (quiet) return;

  // 3) One follow-up if a timed task is still open an hour after it was due.
  if (s.overdueFollowup) {
    const late = pending.filter(t => t.time && t.notified && !t.overdueNotified && !t.snoozeUntil &&
      nowMin >= toMin(t.time) + 60);
    if (late.length) {
      await markTasks(new Set(late.map(t => t.id)), { overdueNotified: true });
      await show(late.length === 1 ? `⚠ Still open: ${late[0].title}` : `⚠ ${late.length} tasks are overdue`, {
        ...base, body: late.length === 1 ? `Was due at ${late[0].time}. Finish it or snooze it.` : bullets(late),
        tag: late.length === 1 ? 'task-' + late[0].id : 'overdue', data: late.length === 1 ? { id: late[0].id } : {},
        actions: late.length === 1 ? taskActions : [{ action: 'open', title: 'Open' }],
      });
      fired++;
    }
  }

  const meta = await kvGet('meta', {});
  const summaryActions = [{ action: 'open', title: 'Open' }, { action: 'snooze', title: 'Snooze 1h' }];
  const n = pending.length, plural = n === 1 ? '' : 's';
  const high = pending.filter(t => t.priority === 'high').length;

  // 4) Celebrate when everything is done (once per day).
  if (s.celebrate && todays.length && !n && meta.allDoneSent !== today) {
    meta.allDoneSent = today;
    await show('🎉 All done for today!', { ...base, body: `You finished all ${todays.length} task${todays.length === 1 ? '' : 's'}. Nice work.`, tag: 'done', data: {} });
    fired++;
  }
  if (n) meta.allDoneSent = meta.allDoneSent === today ? null : meta.allDoneSent; // new task re-arms celebration

  // 5) Morning alert: leftovers + plan for the day.
  if (nowMin >= toMin(s.morning) && meta.morningSent !== today) {
    meta.morningSent = today;
    const carried = pending.filter(t => t.carried > 0);
    if (n) {
      await show(carried.length ? `☀️ ${carried.length} task${carried.length === 1 ? '' : 's'} pending from yesterday`
        : `☀️ ${n} task${plural} planned today`, { ...base, body: bullets(carried.length ? carried : pending), tag: 'morning', actions: summaryActions, data: {} });
      fired++;
    }
  }

  // 6) Evening alert.
  if (nowMin >= toMin(s.evening) && meta.eveningSent !== today) {
    meta.eveningSent = today;
    if (n) {
      await show(`🌙 ${n} task${plural} still pending today`, {
        ...base, body: (high ? `${high} high priority. ` : '') + 'Finish them before the day ends — or they carry over.\n' + bullets(pending),
        tag: 'evening', actions: summaryActions, data: {},
      });
      fired++;
    }
  }

  // 7) Recurring nudge — skipped if something else just notified, and only when there's
  //    untimed work (timed tasks already get their own reminders).
  if (s.nudgeHours > 0) {
    if (!meta.nextNudge) meta.nextNudge = nowMs + s.nudgeHours * 36e5;
    else if (nowMs >= meta.nextNudge) {
      meta.nextNudge = nowMs + s.nudgeHours * 36e5;
      const open = pending.filter(t => !t.time || t.notified);
      if (open.length && !fired) await show(`👀 ${open.length} task${open.length === 1 ? '' : 's'} still pending`, {
        ...base, body: (high ? `${high} high priority first:\n` : '') + bullets(open), tag: 'nudge', actions: summaryActions, data: {},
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
    if (id) await kvUpdate('tasks', [], ts => { const t = ts.find(x => x.id === id); if (t) { t.snoozeUntil = Date.now() + 15 * 6e4; t.overdueNotified = false; } return ts; });
    else await kvUpdate('meta', {}, m => ({ ...m, nextNudge: Date.now() + 36e5 }));
  }
}
