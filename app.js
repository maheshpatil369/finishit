const $ = s => document.querySelector(s);
let tasks = [];
let settings = { ...DEFAULT_SETTINGS };
let reg = null;
let installEvt = null;
let editingId = null;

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

  $('#list').replaceChildren(...list.map(itemEl));
  $('#empty').hidden = list.length > 0;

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
  if (t.time) add('⏰ ' + t.time);
  if (t.priority) add(PRI_LABEL[t.priority]);
  body.append(title, meta);
  body.onclick = () => openEdit(t);

  const edit = document.createElement('button');
  edit.className = 'li-btn'; edit.textContent = '✎'; edit.setAttribute('aria-label', 'Edit');
  edit.onclick = () => openEdit(t);
  const del = document.createElement('button');
  del.className = 'li-btn'; del.textContent = '🗑'; del.setAttribute('aria-label', 'Delete');
  del.onclick = () => { if (confirm(`Delete "${t.title}"?`)) mutate(ts => ts.splice(ts.findIndex(y => y.id === t.id), 1)); };

  li.append(cb, body, edit, del);
  return li;
}

/* ---------- add / edit ---------- */
$('#addForm').onsubmit = e => {
  e.preventDefault();
  const title = $('#title').value.trim();
  if (!title) return;
  const t = { id: uid(), title, time: $('#time').value || '', priority: $('#priority').value,
    date: todayStr(), done: false, carried: 0, created: Date.now(), notified: false, snoozeUntil: null };
  $('#addForm').reset();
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
    if (x.time !== $('#eTime').value) { x.notified = false; x.snoozeUntil = null; }
    x.title = title; x.time = $('#eTime').value; x.priority = $('#ePriority').value;
  });
};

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
  settings[k] = el.type === 'checkbox' ? el.checked : k === 'nudgeHours' ? Number(el.value) : el.value;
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
        created: Number(t.created) || Date.now(), notified: !!t.notified, snoozeUntil: null }));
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
