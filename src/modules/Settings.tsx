import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { User, Bell, Palette, Database, Cloud, GitBranch, Keyboard, Download, Upload, RefreshCw, Trash2, ShieldCheck, ExternalLink, Send, HardDrive, Target, FileSpreadsheet, Server, LogOut } from 'lucide-react';
import { db, TABLES, DEFAULT_SETTINGS, type Settings as S, type TableName } from '../lib/db';
import { useSettings, useOnline } from '../lib/hooks';
import { downloadBackup, validateBackup, restoreBackup, pushToGist, pullFromGist, makeBackup } from '../lib/backup';
import { importSourceFiles, sourceFiles, exportRowsToFile } from '../lib/importer';
import { askNotificationPermission, registerPeriodicSync, requestPersistence, pageShow, updateSW, swReg } from '../lib/runtime';
import { runChecks } from '../lib/notify';
import { serverLogin, serverLogout, syncNow, serverHealth, serverStats, resetSyncState } from '../lib/serverSync';
import { setMeta } from '../lib/db';
import { today } from '../lib/dates';
import { Badge, PageHeader, cx, useToast } from '../components/ui';

const SECTIONS = [
  { id: 'profile', label: 'Profile & eligibility', icon: User }, { id: 'targets', label: 'Daily targets', icon: Target },
  { id: 'notifications', label: 'Notifications', icon: Bell }, { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'data', label: 'Data & backup', icon: Database }, { id: 'server', label: 'Server sync', icon: Server }, { id: 'sync', label: 'Gist backup', icon: Cloud },
  { id: 'about', label: 'Version & commits', icon: GitBranch }, { id: 'shortcuts', label: 'Shortcuts', icon: Keyboard },
];
const TABLE_LABEL: Record<TableName, string> = { tasks: 'Tasks', dsa: 'DSA problems', dsaTopics: 'DSA topics', roadmap: 'Roadmap items', jobs: 'Jobs', exams: 'Govt exams', events: 'Calendar events', notes: 'Notes', research: 'Research', goals: 'Goals', habits: 'Habit logs', study: '2027 study plan', datasets: 'Excel datasets' };

function Section({ id, title, icon, children, desc }: { id: string; title: string; icon: ReactNode; children: ReactNode; desc?: string }) {
  return (
    <section id={id} className="card animate-in scroll-mt-20 p-4 sm:p-6">
      <h2 className="mb-1 flex items-center gap-2 text-lg font-bold">{icon}{title}</h2>
      {desc && <p className="muted mb-4 text-sm">{desc}</p>}
      <div className={cx(!desc && 'mt-4')}>{children}</div>
    </section>
  );
}
const Row = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <div className="flex flex-col gap-2 border-b border-slate-100 py-3 last:border-0 sm:flex-row sm:items-center sm:justify-between dark:border-white/5">
    <div className="min-w-0"><div className="text-sm font-medium">{label}</div>{hint && <div className="muted text-xs">{hint}</div>}</div>
    <div className="flex shrink-0 flex-wrap items-center gap-2">{children}</div>
  </div>
);
const Toggle = ({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) => (
  <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}
    className={cx('relative h-6 w-11 rounded-full transition', on ? 'bg-brand-600' : 'bg-slate-300 dark:bg-white/15')}>
    <span className={cx('absolute top-0.5 size-5 rounded-full bg-white shadow transition', on ? 'left-[22px]' : 'left-0.5')} />
  </button>
);

export default function Settings() {
  const [s, save] = useSettings();
  const toast = useToast();
  const online = useOnline();
  const fileRef = useRef<HTMLInputElement>(null);
  const [perm, setPerm] = useState(typeof Notification !== 'undefined' ? Notification.permission : 'unsupported');
  const [storage, setStorage] = useState<{ usage?: number; quota?: number; persisted?: boolean }>({});
  const [ghCommits, setGhCommits] = useState<{ sha: string; message: string; author: string; date: string; url: string }[] | null>(null);
  const [ghErr, setGhErr] = useState('');
  const counts = useLiveQuery(async () => Object.fromEntries(await Promise.all(TABLES.map(async t => [t, await db.table(t).count()] as const))), []) ?? {};
  const set = (p: Partial<S>) => save(p);
  const b = __BUILD_INFO__;
  const repo = s.githubRepo || (b.remote.match(/github\.com[:/](.+?)(\.git)?$/)?.[1] ?? '');

  const refreshStorage = async () => setStorage({ ...(await navigator.storage?.estimate?.()), persisted: await navigator.storage?.persisted?.() });
  useEffect(() => { refreshStorage(); }, []);
  const fetchCommits = async () => {
    if (!repo) return;
    setGhErr('');
    try {
      const r = await fetch(`https://api.github.com/repos/${repo}/commits?per_page=30`, { headers: { Accept: 'application/vnd.github+json', ...(s.gistToken ? { Authorization: `Bearer ${s.gistToken}` } : {}) } });
      if (!r.ok) throw new Error(`GitHub returned ${r.status}${r.status === 404 ? ' (private repo or wrong name)' : ''}`);
      const j = await r.json();
      setGhCommits(j.map((c: { sha: string; html_url: string; commit: { message: string; author: { name: string; date: string } } }) => ({ sha: c.sha, url: c.html_url, message: c.commit.message, author: c.commit.author.name, date: c.commit.author.date })));
    } catch (e) { setGhErr((e as Error).message); }
  };
  useEffect(() => { if (repo && online) fetchCommits(); }, [repo]); // eslint-disable-line react-hooks/exhaustive-deps

  const restore = async (f: File) => {
    try {
      const d = JSON.parse(await f.text());
      if (!validateBackup(d)) throw new Error('Not a Life OS backup file');
      const n = Object.values(d.tables).reduce((a, r) => a + (Array.isArray(r) ? r.length : 0), 0);
      const replace = confirm(`Backup from ${new Date(d.exported).toLocaleString()} with ${n} records.\n\nOK = REPLACE all current data\nCancel = MERGE into current data`);
      await restoreBackup(d, replace ? 'replace' : 'merge');
      toast(`Restored ${n} records (${replace ? 'replaced' : 'merged'})`);
    } catch (e) { toast('Restore failed: ' + (e as Error).message, { tone: 'err' }); }
  };
  const fmtBytes = (n?: number) => (n == null ? '—' : n > 1e9 ? (n / 1e9).toFixed(2) + ' GB' : n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : (n / 1e3).toFixed(0) + ' KB');

  return (
    <div>
      <PageHeader title="Settings" subtitle="Everything that controls Life OS — profile, reminders, data, sync and versions" />
      <div className="grid gap-5 lg:grid-cols-[220px_1fr]">
        <nav className="scroll-thin -mx-1 flex gap-1 overflow-x-auto px-1 pb-1 lg:sticky lg:top-20 lg:mx-0 lg:block lg:h-fit lg:space-y-0.5 lg:px-0">
          {SECTIONS.map(x => <a key={x.id} href={`#/settings`} onClick={e => { e.preventDefault(); document.getElementById(x.id)?.scrollIntoView({ behavior: 'smooth' }); }}
            className="flex shrink-0 items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/5"><x.icon size={16} />{x.label}</a>)}
        </nav>

        <div className="min-w-0 space-y-5">
          <Section id="profile" title="Profile & eligibility" icon={<User size={20} />} desc="Used to calculate Eligible / Not Eligible / Needs Verification for every government exam. Stored only on this device.">
            <div className="grid gap-3 sm:grid-cols-2">
              <label><span className="label">Name</span><input className="input" value={s.name} onChange={e => set({ name: e.target.value })} /></label>
              <label><span className="label">Date of birth</span><input type="date" className="input" value={s.dob} max={today()} onChange={e => set({ dob: e.target.value })} /></label>
              <label><span className="label">Category</span><select className="input" value={s.category} onChange={e => set({ category: e.target.value as S['category'] })}>
                <option value="GEN">General / UR</option><option value="EWS">EWS</option><option value="OBC">OBC (NCL)</option><option value="SC">SC</option><option value="ST">ST</option></select></label>
              <label><span className="label">Highest education</span><input className="input" value={s.education} onChange={e => set({ education: e.target.value })} placeholder="B.E./B.Tech (CSE)" /></label>
              <label><span className="label">Graduation year</span><input type="number" className="input" value={s.gradYear} onChange={e => set({ gradYear: +e.target.value })} /></label>
              <label><span className="label">Aggregate % / CGPA×9.5</span><input type="number" className="input" value={s.percentage} onChange={e => set({ percentage: +e.target.value })} /></label>
            </div>
            <Row label="Currently in final year" hint="Many posts require the degree by the closing date"><Toggle label="Final year" on={s.finalYear} onChange={v => set({ finalYear: v })} /></Row>
            <Row label="Person with Benchmark Disability (PwBD)" hint="Adds PwBD age relaxation"><Toggle label="PwBD" on={s.pwbd} onChange={v => set({ pwbd: v })} /></Row>
          </Section>

          <Section id="targets" title="Daily targets" icon={<Target size={20} />}>
            <Row label="DSA problems per day" hint="Streaks count days that meet this target">
              <div className="flex items-center gap-2"><button className="btn-ghost !px-3" onClick={() => set({ dsaDailyTarget: Math.max(1, s.dsaDailyTarget - 1) })}>−</button><span className="w-6 text-center text-lg font-bold">{s.dsaDailyTarget}</span><button className="btn-ghost !px-3" onClick={() => set({ dsaDailyTarget: Math.min(20, s.dsaDailyTarget + 1) })}>+</button></div>
            </Row>
          </Section>

          <Section id="notifications" title="Notifications & reminders" icon={<Bell size={20} />} desc="Checks run every 30 s while the app is open (even in a background tab). When installed, Chrome’s Periodic Background Sync also runs them while closed — frequency is decided by the browser.">
            <Row label="Notifications" hint={perm === 'granted' ? 'Permission granted' : perm === 'denied' ? 'Blocked — allow in site settings (lock icon)' : perm === 'unsupported' ? 'Not supported by this browser' : 'Permission not granted yet'}>
              {perm !== 'granted' && perm !== 'unsupported' && <button className="btn-primary" onClick={async () => { await askNotificationPermission(); setPerm(Notification.permission); }}>Allow</button>}
              <Toggle label="Notifications" on={s.notifications} onChange={async v => { await set({ notifications: v }); if (v) { await askNotificationPermission(); setPerm(Notification.permission); } }} />
            </Row>
            <Row label="Morning brief" hint="Today’s plan, DSA target, exam deadlines"><input type="time" className="input w-32" value={s.morning} onChange={e => set({ morning: e.target.value })} /></Row>
            <Row label="Evening check-in" hint="DSA target + unfinished tasks"><input type="time" className="input w-32" value={s.evening} onChange={e => set({ evening: e.target.value })} /></Row>
            <Row label="Heads-up before timed tasks"><select className="input w-36" value={s.leadMinutes} onChange={e => set({ leadMinutes: +e.target.value })}>{[0, 5, 10, 15, 30].map(n => <option key={n} value={n}>{n ? `${n} min` : 'Off'}</option>)}</select></Row>
            <Row label="Pending-task nudge"><select className="input w-36" value={s.nudgeHours} onChange={e => { set({ nudgeHours: +e.target.value }); setMeta('nextNudge', 0); }}>{[0, 1, 2, 3, 4, 6].map(n => <option key={n} value={n}>{n ? `Every ${n} h` : 'Off'}</option>)}</select></Row>
            <Row label="Exam deadline alerts" hint="Days before registration opens/closes and exam day">
              <div className="flex flex-wrap gap-1">{[30, 14, 7, 3, 1, 0].map(d => <button key={d} onClick={() => set({ examAlertDays: s.examAlertDays.includes(d) ? s.examAlertDays.filter(x => x !== d) : [...s.examAlertDays, d] })}
                className={cx('chip !px-2.5 !py-1', s.examAlertDays.includes(d) ? 'bg-brand-600 text-white' : 'bg-slate-100 dark:bg-white/10')}>{d === 0 ? 'Same day' : `${d}d`}</button>)}</div>
            </Row>
            <Row label="Quiet hours" hint="Mutes nudges and summaries; timed reminders still fire">
              <input type="time" className="input w-28" value={s.quietStart} onChange={e => set({ quietStart: e.target.value })} />–<input type="time" className="input w-28" value={s.quietEnd} onChange={e => set({ quietEnd: e.target.value })} />
              <Toggle label="Quiet hours" on={s.quietEnabled} onChange={v => set({ quietEnabled: v })} />
            </Row>
            <Row label="Sound"><Toggle label="Sound" on={s.sound} onChange={v => set({ sound: v })} /></Row>
            <Row label="Vibration"><Toggle label="Vibration" on={s.vibrate} onChange={v => set({ vibrate: v })} /></Row>
            <div className="mt-3 flex flex-wrap gap-2">
              <button className="btn-ghost" onClick={async () => { if (!(await askNotificationPermission())) return toast('Permission not granted', { tone: 'err' }); setPerm('granted'); await pageShow('Life OS notifications work ✓', { body: 'You’ll get reminders for tasks, DSA, exams and goals.', icon: 'icons/icon-192.png', tag: 'test' }); }}><Send size={16} />Send test</button>
              <button className="btn-ghost" onClick={async () => { await runChecks(pageShow); toast('Checks ran'); }}><RefreshCw size={16} />Run checks now</button>
              <button className="btn-ghost" onClick={async () => toast((await registerPeriodicSync()) ? 'Background sync registered' : 'Background sync unavailable (install the app in Chrome first)')}><ShieldCheck size={16} />Enable background checks</button>
            </div>
          </Section>

          <Section id="appearance" title="Appearance" icon={<Palette size={20} />}>
            <Row label="Theme"><div className="flex gap-1">{(['system', 'light', 'dark'] as const).map(t => <button key={t} onClick={() => set({ theme: t })} className={cx('btn capitalize', s.theme === t ? 'bg-brand-600 text-white' : 'btn-ghost')}>{t}</button>)}</div></Row>
          </Section>

          <Section id="data" title="Data & backup" icon={<Database size={20} />} desc="All data lives in IndexedDB on this device and survives refreshes, restarts and offline use. Keep regular backups.">
            <Row label="Backup" hint={s.lastBackup ? `Last backup ${new Date(s.lastBackup).toLocaleString()}` : 'No backup yet'}>
              <button className="btn-primary" onClick={downloadBackup}><Download size={16} />Download backup</button>
              <button className="btn-ghost" onClick={() => fileRef.current?.click()}><Upload size={16} />Restore</button>
              <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={e => { const f = e.target.files?.[0]; if (f) restore(f); e.target.value = ''; }} />
            </Row>
            <Row label="Export everything to Excel" hint="One sheet per module">
              <button className="btn-ghost" onClick={async () => { const bk = await makeBackup(); exportRowsToFile(`life-os-${today()}.xlsx`, TABLES.filter(t => t !== 'datasets').map(t => ({ name: TABLE_LABEL[t], rows: bk.tables[t] as never }))); }}><FileSpreadsheet size={16} />Export .xlsx</button>
            </Row>
            <Row label="Source files" hint={sourceFiles().map(f => f.name).join(', ') || 'No files in source/'}>
              <button className="btn-ghost" onClick={async () => { const r = await importSourceFiles(false); toast(`Re-imported ${r.length} file(s); your edits were kept`); }}>Re-import (keep edits)</button>
              <button className="btn-danger !mt-0" onClick={async () => { if (confirm('Overwrite imported records with the original source data? Your manual changes to those records will be lost.')) { const r = await importSourceFiles(true); toast(`Reset ${r.length} file(s) from source`); } }}>Reset from source</button>
            </Row>
            <Row label="Storage" hint={`${fmtBytes(storage.usage)} used of ${fmtBytes(storage.quota)} · ${storage.persisted ? 'Persistent (browser won’t evict)' : 'Best-effort (may be cleared under pressure)'}`}>
              {!storage.persisted && <button className="btn-ghost" onClick={async () => { const ok = await requestPersistence(); await refreshStorage(); toast(ok ? 'Storage is now persistent' : 'Browser declined — install the app or bookmark it, then retry'); }}><HardDrive size={16} />Make persistent</button>}
            </Row>
            <div className="mt-3">
              <div className="label">Records by module</div>
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {TABLES.map(t => (
                  <div key={t} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-sm dark:bg-white/5">
                    <span>{TABLE_LABEL[t]} <b className="ml-1">{(counts as Record<string, number>)[t] ?? 0}</b></span>
                    <button className="btn-icon !size-7 hover:!text-red-500" title={`Clear ${TABLE_LABEL[t]}`} onClick={async () => {
                      if (!confirm(`Delete all ${TABLE_LABEL[t]}? Download a backup first if unsure.`)) return;
                      const rows = await db.table(t).toArray(); await db.table(t).clear();
                      toast(`Cleared ${TABLE_LABEL[t]}`, { action: { label: 'Undo', fn: () => db.table(t).bulkPut(rows) } });
                    }}><Trash2 size={14} /></button>
                  </div>))}
              </div>
            </div>
            <button className="btn-danger mt-4 w-full" onClick={async () => {
              if (!confirm('Factory reset: delete ALL data and settings on this device? This cannot be undone.') || prompt('Type RESET to confirm') !== 'RESET') return;
              await db.transaction('rw', [...TABLES.map(t => db.table(t)), db.kv], async () => { for (const t of TABLES) await db.table(t).clear(); await db.kv.clear(); });
              await save(DEFAULT_SETTINGS); toast('All data deleted');
            }}><Trash2 size={16} />Factory reset</button>
          </Section>

          <ServerSync s={s} set={set} online={online} />

          <Section id="sync" title="Gist backup (optional)" icon={<Cloud size={20} />} desc="Backs up to a private GitHub Gist and pushes automatically when you’re back online after offline edits. The token is stored only on this device and is never included in backups.">
            <div className="grid gap-3 sm:grid-cols-2">
              <label><span className="label">GitHub token (gist scope)</span><input type="password" autoComplete="off" className="input" value={s.gistToken} onChange={e => set({ gistToken: e.target.value.trim() })} placeholder="github_pat_…" /></label>
              <label><span className="label">Gist ID</span><input className="input" value={s.gistId} onChange={e => set({ gistId: e.target.value.trim() })} placeholder="Created on first push" /></label>
            </div>
            <Row label="Auto-sync" hint={s.lastSync ? `Last synced ${new Date(s.lastSync).toLocaleString()}` : 'Never synced'}><Toggle label="Auto-sync" on={s.autoSync} onChange={v => set({ autoSync: v })} /></Row>
            <div className="flex flex-wrap gap-2">
              <button className="btn-primary" disabled={!s.gistToken || !online} onClick={async () => { try { await pushToGist(); toast('Pushed to Gist'); } catch (e) { toast((e as Error).message, { tone: 'err' }); } }}><Upload size={16} />Push now</button>
              <button className="btn-ghost" disabled={!s.gistToken || !s.gistId || !online} onClick={async () => { if (!confirm('Replace local data with the Gist backup? (Cancel to abort)')) return; try { await pullFromGist('replace'); toast('Restored from Gist'); } catch (e) { toast((e as Error).message, { tone: 'err' }); } }}><Download size={16} />Pull & replace</button>
              <a className="btn-ghost" href="https://github.com/settings/tokens?type=beta" target="_blank" rel="noopener noreferrer"><ExternalLink size={16} />Create token</a>
            </div>
          </Section>

          <Section id="about" title="Version & commits" icon={<GitBranch size={20} />}>
            <div className="grid gap-3 sm:grid-cols-4">
              {[['Version', `v${b.version}`], ['Commit', `${b.commit || '—'}${b.dirty ? ' (modified)' : ''}`], ['Branch', b.branch || '—'], ['Built', new Date(b.builtAt).toLocaleString()]].map(([k, v]) => (
                <div key={k} className="rounded-xl bg-slate-50 p-3 dark:bg-white/5"><div className="muted text-xs">{k}</div><div className="truncate font-semibold">{v}</div></div>))}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button className="btn-ghost" onClick={async () => { await swReg?.update(); toast('Checked for updates'); }}><RefreshCw size={16} />Check for update</button>
              <button className="btn-ghost" onClick={() => updateSW?.(true)}>Reload latest</button>
            </div>
            <Row label="GitHub repository" hint="owner/repo — shows the live commit list (public repos, or private with your token)">
              <input className="input w-56" value={s.githubRepo} placeholder={repo || 'owner/repo'} onChange={e => set({ githubRepo: e.target.value.trim() })} />
              <button className="btn-ghost" disabled={!repo || !online} onClick={fetchCommits}><RefreshCw size={16} /></button>
            </Row>
            {ghErr && <p className="text-sm text-red-500">{ghErr}</p>}
            <div className="label mt-4">{ghCommits ? `Latest on GitHub · ${repo}` : 'Commits in this build'}</div>
            <ol className="scroll-thin relative max-h-96 space-y-3 overflow-y-auto border-l border-slate-200 pl-4 dark:border-white/10">
              {(ghCommits ?? b.commits.map(c => ({ sha: c.hash, message: c.subject, author: c.author, date: c.date, url: repo ? `https://github.com/${repo}/commit/${c.hash}` : '' }))).map((c, i) => (
                <li key={c.sha} className="text-sm">
                  <span className={cx('absolute -left-1.5 mt-1.5 size-3 rounded-full', i === 0 ? 'bg-brand-500' : 'bg-slate-300 dark:bg-white/20')} />
                  <div className="font-medium">{c.message.split('\n')[0]}</div>
                  <div className="muted flex flex-wrap items-center gap-2 text-xs">
                    {c.url ? <a href={c.url} target="_blank" rel="noopener noreferrer" className="font-mono text-brand-600 dark:text-brand-400">{c.sha.slice(0, 7)}</a> : <span className="font-mono">{c.sha.slice(0, 7)}</span>}
                    <span>{c.author}</span><span>{new Date(c.date).toLocaleString()}</span>{c.sha.startsWith(b.commit) && b.commit && <Badge tone="green">this build</Badge>}
                  </div>
                </li>))}
              {!b.commits.length && !ghCommits && <li className="muted text-sm">No git history available in this build.</li>}
            </ol>
          </Section>

          <Section id="shortcuts" title="Keyboard shortcuts" icon={<Keyboard size={20} />}>
            <div className="grid gap-2 text-sm sm:grid-cols-2">
              {[['g d', 'Dashboard'], ['g t', 'Tasks'], ['g s', 'DSA Coach'], ['g k', 'Career'], ['g e', 'Govt exams'], ['g c', 'Calendar'], ['g n', 'Notepad'], ['g r', 'Research'], ['g x', 'Excel'], ['g a', 'Analytics'], ['g ,', 'Settings'], ['n or /', 'New task (on Tasks)'], ['Esc', 'Close dialog']].map(([k, v]) => (
                <div key={k} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 dark:bg-white/5"><span>{v}</span><kbd className="rounded bg-white px-1.5 py-0.5 font-mono text-xs shadow-sm dark:bg-white/10">{k}</kbd></div>))}
            </div>
          </Section>
        </div>
      </div>
    </div>
  );
}

function ServerSync({ s, set, online }: { s: S; set: (p: Partial<S>) => Promise<S>; online: boolean }) {
  const toast = useToast();
  const [url, setUrl] = useState(s.serverUrl);
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [health, setHealth] = useState('');
  const [stats, setStats] = useState<{ tables: { tbl: string; n: number }[]; size: string } | null>(null);
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); try { await fn(); } catch (e) { toast((e as Error).message, { tone: 'err' }); } setBusy(false); };
  const signedIn = !!s.serverToken;
  return (
    <Section id="server" title="Server sync (PostgreSQL)" icon={<Server size={20} />} desc="Keeps phone and laptop in sync through your Railway server. Works offline: changes are saved on the device and sync when the internet returns.">
      <div className="grid gap-3 sm:grid-cols-2">
        <label><span className="label">Server URL</span><input className="input" value={url} onChange={e => setUrl(e.target.value)} onBlur={() => set({ serverUrl: url.trim() })} placeholder="Leave empty when the app is opened from your Railway URL" /></label>
        {!signedIn && <label><span className="label">App password</span><input type="password" className="input" value={pw} onChange={e => setPw(e.target.value)} placeholder="APP_PASSWORD from Railway" autoComplete="current-password" /></label>}
      </div>
      <Row label="Status" hint={signedIn ? (s.lastServerSync ? `Signed in · last sync ${new Date(s.lastServerSync).toLocaleString()}` : 'Signed in · not synced yet') : 'Not signed in'}>
        <button className="btn-ghost" disabled={!online || busy} onClick={() => run(async () => { const h = await serverHealth(url.trim()); setHealth(h.ok ? 'Server and database are up ✓' : 'Database down'); })}>Test connection</button>
        {!signedIn
          ? <button className="btn-primary" disabled={!pw || !online || busy} onClick={() => run(async () => { await serverLogin(url, pw); setPw(''); const r = await syncNow(); toast(`Signed in · pulled ${r.pulled}, pushed ${r.pushed}`); })}>Sign in & sync</button>
          : <>
              <button className="btn-primary" disabled={!online || busy} onClick={() => run(async () => { const r = await syncNow(); toast(`Synced · pulled ${r.pulled}, pushed ${r.pushed}${r.conflictsKeptLocal ? `, kept ${r.conflictsKeptLocal} local edits` : ''}`); })}><RefreshCw size={16} className={busy ? 'animate-spin' : ''} />Sync now</button>
              <button className="btn-ghost" onClick={() => run(async () => { await serverLogout(); toast('Signed out on this device'); })}><LogOut size={16} />Sign out</button>
            </>}
      </Row>
      {health && <p className="text-sm text-emerald-600">{health}</p>}
      {signedIn && <>
        <Row label="Auto-sync" hint="Every few minutes, when the app opens, and when you come back online"><Toggle label="Auto-sync" on={s.serverAutoSync} onChange={v => set({ serverAutoSync: v })} /></Row>
        <Row label="Server data" hint={stats ? `${stats.tables.reduce((a, t) => a + t.n, 0)} records · ${stats.size}` : 'What is stored in PostgreSQL'}>
          <button className="btn-ghost" disabled={!online || busy} onClick={() => run(async () => setStats(await serverStats()))}>Show</button>
          <button className="btn-ghost" onClick={() => run(async () => { await resetSyncState(); const r = await syncNow(); toast(`Full re-sync · pulled ${r.pulled}, pushed ${r.pushed}`); })}>Full re-sync</button>
        </Row>
        {stats && <div className="flex flex-wrap gap-1">{stats.tables.map(t => <Badge key={t.tbl}>{t.tbl}: {t.n}</Badge>)}</div>}
      </>}
    </Section>
  );
}
