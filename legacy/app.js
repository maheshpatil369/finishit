const $ = s => document.querySelector(s);
let tasks = [];
let settings = { ...DEFAULT_SETTINGS };
let reg = null;
let installEvt = null;
let editingId = null;
let filter = 'all';

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const PRI = { high: 0, med: 1, low: 2, '': 3 };
const PRI_LABEL = { high: 'High', med: 'Medium', low: 'Low' };

/* ---------- data ---------- */
async function reload() {
  tasks = await kvUpdate('tasks', [], carryOver);
  render();
}
async function mutate(fn) {
  tasks = await kvUpdate('tasks', [], ts => { fn(ts); return ts; });
  render();
}

/* ---------- render ---------- */
function render() {
  const today = todayStr();
  const list = tasks.filter(t => t.date === today).sort((a, b) =>
    a.done - b.done ||
    (b.carried > 0) - (a.carried > 0) ||
    PRI[a.priority || ''] - PRI[b.priority || ''] ||
    (a.time || '99').localeCompare(b.time || '99') ||
    a.created - b.created);
  const pending = list.filter(t => !t.done);
  const doneN = list.length - pending.length;

  $('#date').textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
  $('#progress').textContent = list.length ? `${doneN}/${list.length} done · ${pending.length} left` : 'No tasks yet';
  $('#bar').style.width = list.length ? (doneN / list.length * 100) + '%' : '0';

  const od = pending.filter(t => t.carried > 0).length;
  const banner = $('#banner');
  banner.hidden = !od;
  banner.textContent = `⚠ ${od} task${od === 1 ? '' : 's'} pending from yesterday — finish these first.`;

  const shown = list.filter(t => filter === 'all' || (filter === 'done') === !!t.done);
  $('#list').replaceChildren(...shown.map(itemEl));
  $('#empty').hidden = shown.length > 0;
  $('#empty').textContent = !list.length ? "Nothing yet. Add what you'll finish today."
    : filter === 'done' ? 'Nothing finished yet.' : '🎉 All done for today!';
  $('#clearDone').hidden = !doneN;
  document.title = pending.length ? `(${pending.length}) Finish It` : 'Finish It';

  if ('setAppBadge' in navigator) {
    (pending.length ? navigator.setAppBadge(pending.length) : navigator.clearAppBadge()).catch(() => {});
  }
}

function itemEl(t) {
  const li = document.createElement('li');
  li.className = (t.done ? 'done ' : '') + (t.priority ? 'p-' + t.priority : '');

  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.checked = t.done;
  cb.setAttribute('aria-label', 'Mark done');
  cb.onchange = () => mutate(ts => {
    const x = ts.find(y => y.id === t.id);
    x.done = cb.checked; x.doneAt = cb.checked ? Date.now() : null;
    if (cb.checked && navigator.vibrate && settings.vibrate) navigator.vibrate(30);
  });

  const body = document.createElement('div');
  body.className = 'body';
  const title = document.createElement('span');
  title.className = 'title';
  title.textContent = t.title;
  const meta = document.createElement('div');
  meta.className = 'meta';
  const add = (txt, cls) => { const s = document.createElement('span'); s.textContent = txt; if (cls) s.className = cls; meta.append(s); };
  if (t.carried > 0) {
    add('Pending from yesterday', 'badge overdue');
    add(`Carried over ×${t.carried}`, 'badge count');
  }
  if (t.time) {
    const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
    const diff = toMin(t.time) - nowMin;
    add('⏰ ' + t.time);
    if (!t.done && diff < 0) add('Late', 'badge late');
    else if (!t.done && diff <= 60) add(diff ? `in ${diff} min` : 'now', 'badge soon');
  }
  if (t.snoozeUntil && !t.done) add('💤 ' + new Date(t.snoozeUntil).toTimeString().slice(0, 5));
  if (t.priority) add(PRI_LABEL[t.priority]);
  body.append(title, meta);
  body.onclick = () => openEdit(t);

  const edit = document.createElement('button');
  edit.className = 'li-btn'; edit.textContent = '✎'; edit.setAttribute('aria-label', 'Edit');
  edit.onclick = () => openEdit(t);
  const del = document.createElement('button');
  del.className = 'li-btn'; del.textContent = '🗑'; del.setAttribute('aria-label', 'Delete');
  del.onclick = () => {
    mutate(ts => { const i = ts.findIndex(y => y.id === t.id); if (i >= 0) ts.splice(i, 1); });
    toast(`Deleted “${t.title}”`, 'Undo', () => mutate(ts => { if (!ts.some(y => y.id === t.id)) ts.push(t); }));
  };

  li.append(cb, body, edit, del);
  return li;
}

/* ---------- toast ---------- */
let toastTimer;
function toast(msg, btn, fn) {
  const el = $('#toast');
  $('#toastMsg').textContent = msg;
  $('#toastBtn').hidden = !btn;
  $('#toastBtn').textContent = btn || '';
  $('#toastBtn').onclick = () => { el.hidden = true; fn && fn(); };
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 5000);
}

/* ---------- smart quick-add ----------
   "Call mom at 5pm !high" → title "Call mom", time 17:00, priority high.
   Understands: at 5, at 5:30pm, 5pm, 17:45, @9, in 30m / in 2h, noon, tonight,
   !high !med !low, #high, ! / !! / !!! (low/med/high). */
function parseQuick(raw) {
  let s = ` ${raw} `, time = '', priority = '';
  const pm = s.match(/\s(?:[!#](high|med|medium|low)|(!{1,3}))(?=\s)/i);
  if (pm) {
    priority = pm[1] ? (pm[1].toLowerCase().startsWith('med') ? 'med' : pm[1].toLowerCase()) : ['low', 'med', 'high'][pm[2].length - 1];
    s = s.replace(pm[0], ' ');
  }
  const rel = s.match(/\sin\s+(\d{1,3})\s*(m|mins?|minutes?|h|hrs?|hours?)(?=\s)/i);
  if (rel) {
    const d = new Date(Date.now() + (/^h/i.test(rel[2]) ? rel[1] * 60 : +rel[1]) * 6e4);
    if (todayStr(d) === todayStr()) time = pad(d.getHours()) + ':' + pad(d.getMinutes());
    s = s.replace(rel[0], ' ');
  } else {
    const words = { noon: '12:00', midday: '12:00', tonight: '20:00', evening: '18:00', morning: '09:00' };
    const w = s.match(/\s(?:at\s+|this\s+)?(noon|midday|tonight|evening|morning)(?=\s)/i);
    const pats = [/\s(?:at\s+|@\s*)(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?(?=\s)/i,
                  /\s(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)(?=\s)/i,
                  /\s(\d{1,2}):(\d{2})()(?=\s)/];
    for (const re of pats) {
      const m = s.match(re);
      if (!m) continue;
      let h = +m[1]; const mi = +(m[2] || 0); const ap = (m[3] || '').toLowerCase();
      if (ap === 'pm' && h < 12) h += 12;
      if (ap === 'am' && h === 12) h = 0;
      // "at 3" with no am/pm: pick the next upcoming occurrence today.
      if (!ap && h >= 1 && h < 12 && !m[0].includes(':')) {
        const now = new Date().getHours() * 60 + new Date().getMinutes();
        if (h * 60 + mi <= now && (h + 12) * 60 + mi > now) h += 12;
      }
      if (h < 24 && mi < 60) { time = pad(h) + ':' + pad(mi); s = s.replace(m[0], ' '); }
      break;
    }
    if (!time && w) { time = words[w[1].toLowerCase()]; s = s.replace(w[0], ' '); }
  }
  const title = s.replace(/\s+/g, ' ').trim();
  return { title: title || raw.trim(), time, priority };
}

$('#title').addEventListener('input', () => {
  const v = $('#title').value.trim();
  const p = parseQuick(v);
  const bits = [p.time && '⏰ ' + p.time, p.priority && PRI_LABEL[p.priority]].filter(Boolean);
  $('#hint').textContent = v && bits.length ? `→ “${p.title}” · ${bits.join(' · ')}`
    : 'Tip: type “at 5pm”, “in 30m”, “!high” / “!!” — press N to add from anywhere.';
});

/* ---------- add / edit ---------- */
$('#addForm').onsubmit = async e => {
  e.preventDefault();
  const raw = $('#title').value.trim();
  if (!raw) return;
  const p = parseQuick(raw);
  const title = p.title;
  if (tasks.some(x => x.date === todayStr() && !x.done && x.title.toLowerCase() === title.toLowerCase())
      && !confirm(`“${title}” is already on today's list. Add it again?`)) return;
  if (settings.notifications && 'Notification' in window && Notification.permission === 'default' && ($('#time').value || p.time)) askPermission();
  const t = { id: uid(), title, time: $('#time').value || p.time, priority: $('#priority').value || p.priority,
    date: todayStr(), done: false, carried: 0, created: Date.now(), notified: false, preNotified: false, overdueNotified: false, snoozeUntil: null };
  $('#addForm').reset();
  $('#title').dispatchEvent(new Event('input'));
  $('#title').focus();
  mutate(ts => ts.push(t));
};

function openEdit(t) {
  editingId = t.id;
  $('#eTitle').value = t.title;
  $('#eTime').value = t.time || '';
  $('#ePriority').value = t.priority || '';
  $('#editDlg').showModal();
}
$('#editDlg').onclose = () => {
  if ($('#editDlg').returnValue !== 'save' || !editingId) return;
  const id = editingId; editingId = null;
  const title = $('#eTitle').value.trim();
  if (!title) return;
  mutate(ts => {
    const x = ts.find(y => y.id === id);
    if (!x) return;
    if (x.time !== $('#eTime').value) { x.notified = x.preNotified = x.overdueNotified = false; x.snoozeUntil = null; }
    x.title = title; x.time = $('#eTime').value; x.priority = $('#ePriority').value;
  });
};

/* ---------- filters / bulk ---------- */
document.querySelectorAll('[data-filter]').forEach(b => b.onclick = () => {
  filter = b.dataset.filter;
  document.querySelectorAll('[data-filter]').forEach(x => x.classList.toggle('on', x === b));
  render();
});
$('#clearDone').onclick = () => {
  const today = todayStr();
  const removed = tasks.filter(t => t.date === today && t.done);
  mutate(ts => { for (let i = ts.length - 1; i >= 0; i--) if (ts[i].date === today && ts[i].done) ts.splice(i, 1); });
  toast(`Cleared ${removed.length} done`, 'Undo', () => mutate(ts => { ts.push(...removed.filter(r => !ts.some(y => y.id === r.id))); }));
};

/* ---------- keyboard ---------- */
addEventListener('keydown', e => {
  if (e.target.closest('input, select, textarea, dialog') || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'n' || e.key === '/') { e.preventDefault(); location.hash = '#today'; $('#title').focus(); }
  if (e.key === ',') location.hash = '#settings';
});

/* ---------- routing ---------- */
function route() {
  const isSettings = location.hash === '#settings';
  $('#today').hidden = isSettings;
  $('#settings').hidden = !isSettings;
  if (location.hash === '#add') { $('#title').focus(); history.replaceState(null, '', '#today'); }
  if (isSettings) fillSettings();
}
addEventListener('hashchange', route);

/* ---------- settings ---------- */
function applyTheme() {
  const dark = settings.theme === 'dark' || (settings.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]').content = dark ? '#0f172a' : '#4f46e5';
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

function permText() {
  if (!('Notification' in window)) return 'Notifications are not supported in this browser.';
  const p = Notification.permission;
  return p === 'granted' ? 'Permission granted.' : p === 'denied'
    ? 'Blocked — allow notifications in site settings (lock icon in the address bar).'
    : 'Permission not yet granted.';
}

function fillSettings() {
  document.querySelectorAll('[data-key]').forEach(el => {
    const v = settings[el.dataset.key];
    if (el.type === 'checkbox') el.checked = !!v; else el.value = String(v);
  });
  $('#permStatus').textContent = permText();
}

document.querySelectorAll('[data-key]').forEach(el => el.addEventListener('change', async () => {
  const k = el.dataset.key;
  settings[k] = el.type === 'checkbox' ? el.checked : (k === 'nudgeHours' || k === 'leadMinutes') ? Number(el.value) : el.value;
  await kvSet('settings', settings);
  if (k === 'theme') applyTheme();
  if (k === 'nudgeHours') await kvUpdate('meta', {}, m => ({ ...m, nextNudge: null }));
  if (k === 'notifications' && settings.notifications) await askPermission();
  $('#permStatus').textContent = permText();
}));

async function askPermission() {
  if (!('Notification' in window)) return false;
  if (Notification.permission === 'default') await Notification.requestPermission();
  if (Notification.permission === 'granted') await registerPeriodicSync();
  return Notification.permission === 'granted';
}

$('#testNotif').onclick = async () => {
  if (!(await askPermission()) || !reg) return alert(permText());
  reg.showNotification('Finish It works ✓', {
    body: 'Notifications are on.', icon: 'icons/icon-192.png', silent: !settings.sound,
    vibrate: settings.vibrate ? [200, 100, 200] : [], tag: 'test',
  });
  $('#permStatus').textContent = permText();
};

$('#exportBtn').onclick = async () => {
  const data = { app: 'finishit', version: 1, exported: new Date().toISOString(),
    tasks: await kvGet('tasks', []), settings: await kvGet('settings', {}) };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  a.download = `finishit-backup-${todayStr()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

$('#importBtn').onclick = () => $('#importFile').click();
$('#importFile').onchange = async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (!Array.isArray(d.tasks)) throw new Error('missing tasks');
    const clean = d.tasks.filter(t => t && typeof t.title === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.date))
      .map(t => ({ id: String(t.id || uid()), title: t.title.slice(0, 200), time: t.time || '', priority: PRI_LABEL[t.priority] ? t.priority : '',
        date: t.date, done: !!t.done, doneAt: t.doneAt || null, carried: Number(t.carried) || 0,
        created: Number(t.created) || Date.now(), notified: !!t.notified, preNotified: !!t.notified, overdueNotified: false, snoozeUntil: null }));
    if (!confirm(`Replace current data with ${clean.length} tasks from backup?`)) return;
    await kvSet('tasks', clean);
    settings = { ...DEFAULT_SETTINGS, ...(d.settings || {}) };
    await kvSet('settings', settings);
    applyTheme(); fillSettings(); await reload();
    alert('Backup imported.');
  } catch (err) {
    alert('Invalid backup file: ' + err.message);
  }
};

$('#clearBtn').onclick = async () => {
  if (!confirm('Delete ALL tasks and reset settings? This cannot be undone.')) return;
  await kvSet('tasks', []); await kvSet('meta', {});
  settings = { ...DEFAULT_SETTINGS };
  await kvSet('settings', settings);
  applyTheme(); fillSettings(); await reload();
};

/* ---------- install prompt ---------- */
addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  installEvt = e;
  $('#installBtn').hidden = false;
});
$('#installBtn').onclick = async () => {
  if (!installEvt) return;
  installEvt.prompt();
  await installEvt.userChoice;
  installEvt = null;
  $('#installBtn').hidden = true;
};
addEventListener('appinstalled', () => { $('#installBtn').hidden = true; });

/* ---------- service worker + scheduling ---------- */
async function registerPeriodicSync() {
  try {
    if (!reg || !('periodicSync' in reg)) return;
    const st = await navigator.permissions.query({ name: 'periodic-background-sync' });
    if (st.state === 'granted') await reg.periodicSync.register('finishit-checks', { minInterval: 15 * 60 * 1000 });
  } catch { /* unsupported */ }
}

async function tick() {
  try {
    if (reg) await runChecks((title, opts) => reg.showNotification(title, opts));
  } catch (e) { console.warn(e); }
  await reload();
}

function scheduleMidnight() {
  const n = new Date();
  const next = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1, 0, 0, 5);
  setTimeout(() => { tick(); scheduleMidnight(); }, next - n);
}

(async function init() {
  settings = { ...DEFAULT_SETTINGS, ...(await kvGet('settings', {})) };
  applyTheme();
  route();
  await reload();

  if ('serviceWorker' in navigator) {
    try {
      reg = await navigator.serviceWorker.register('sw.js');
      await navigator.serviceWorker.ready;
      reg = await navigator.serviceWorker.getRegistration();
      navigator.serviceWorker.addEventListener('message', e => { if (e.data === 'refresh') reload(); });
      if ('Notification' in window && Notification.permission === 'granted') registerPeriodicSync();
    } catch (e) { console.warn('SW registration failed', e); }
  }

  tick();
  setInterval(tick, 30 * 1000);
  scheduleMidnight();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
})();
