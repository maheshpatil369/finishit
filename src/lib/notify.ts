/* Notification engine — runs in the page (every 30 s while open) and in the
   service worker (periodic background sync / push), so it must not touch the DOM. */
import { db, getSettings, getMeta, setMeta, type Task } from './db';
import { occursOn } from './calendar';
import { today, toMin, nowMin, inQuiet, daysLeft, addDays, dayNum } from './dates';

export type Show = (title: string, opts: NotificationOptions & { actions?: { action: string; title: string }[]; renotify?: boolean; vibrate?: number[] }) => Promise<void>;

/* Unfinished tasks from earlier days move to today. Old completed ones are pruned. */
export async function carryOver() {
  const t = today(), t0 = dayNum(t);
  await db.transaction('rw', db.tasks, async () => {
    const old = await db.tasks.where('date').below(t).toArray();
    for (const x of old) {
      if (x.done) { if (t0 - dayNum(x.date) > 30) await db.tasks.delete(x.id); continue; }
      await db.tasks.update(x.id, { carried: (x.carried || 0) + (t0 - dayNum(x.date)), date: t, notified: false, preNotified: false, snoozeUntil: null });
    }
  });
}

const PRI: Record<string, number> = { high: 0, med: 1, low: 2 };
export const rankTasks = (l: Task[]) => [...l].sort((a, b) => (b.carried > 0 ? 1 : 0) - (a.carried > 0 ? 1 : 0) || (PRI[a.priority] ?? 3) - (PRI[b.priority] ?? 3) || (a.time || '99').localeCompare(b.time || '99'));
const bullets = (items: string[]) => items.slice(0, 4).map(t => '• ' + t).join('\n') + (items.length > 4 ? `\n+${items.length - 4} more` : '');

export async function runChecks(show: Show) {
  const s = await getSettings();
  await carryOver();
  if (!s.notifications || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;

  const now = Date.now(), min = nowMin(), t = today();
  const quiet = inQuiet(min, s.quietEnabled, s.quietStart, s.quietEnd);
  const base = { icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', silent: !s.sound, vibrate: s.vibrate ? [200, 100, 200] : [] };
  const taskActions = [{ action: 'done', title: '✓ Done' }, { action: 'snooze', title: 'Snooze 15m' }];
  const sent = await getMeta<Record<string, string>>('sent', {});
  const once = async (key: string, fn: () => Promise<unknown>) => { if (sent[key]) return; sent[key] = t; await fn(); };
  let fired = 0;

  // ---- Tasks: heads-up, due, snoozed ----
  const tasks = (await db.tasks.where('date').equals(t).toArray()).filter(x => !x.done);
  for (const x of tasks) {
    const due = x.snoozeUntil ? now >= x.snoozeUntil : !!x.time && !x.notified && toMin(x.time) <= min;
    if (due) {
      await db.tasks.update(x.id, { notified: true, preNotified: true, snoozeUntil: null });
      await show(`⏰ ${x.title}`, { ...base, body: (x.time ? `Due now (${x.time})` : 'Snoozed reminder') + (x.carried ? ' · carried over' : '') + (x.priority === 'high' ? ' · HIGH' : ''),
        tag: 'task-' + x.id, requireInteraction: true, renotify: true, data: { kind: 'task', id: x.id, url: '#/tasks' }, actions: taskActions });
      fired++;
    } else if (!quiet && s.leadMinutes > 0 && x.time && !x.preNotified && !x.notified && !x.snoozeUntil && min >= toMin(x.time) - s.leadMinutes) {
      await db.tasks.update(x.id, { preNotified: true });
      await show(`⏳ In ${toMin(x.time) - min} min: ${x.title}`, { ...base, silent: true, body: `At ${x.time}`, tag: 'task-' + x.id, data: { kind: 'task', id: x.id, url: '#/tasks' }, actions: taskActions });
      fired++;
    }
  }

  // ---- Calendar events with a reminder ----
  const tomorrow = addDays(t, 1);
  const events = (await db.events.toArray()).flatMap(e => [t, tomorrow].filter(d => occursOn(e, d)).map(d => ({ ...e, date: d })));
  for (const e of events) {
    const key = `ev:${e.id}:${e.date}`;
    if (e.done || sent[key] || e.remind < 0) continue;
    const at = e.date === t ? (e.time ? toMin(e.time) - e.remind : toMin(s.morning)) : e.time ? toMin(e.time) - e.remind + 1440 : Infinity;
    if (min >= at) {
      sent[key] = t;
      await show(`📅 ${e.title}`, { ...base, body: `${e.date === t ? 'Today' : 'Tomorrow'}${e.time ? ' at ' + e.time : ''} · ${e.kind}${e.notes ? '\n' + e.notes.slice(0, 100) : ''}`, tag: 'event-' + e.id, data: { url: '#/calendar' } });
      fired++;
    }
  }

  if (quiet) { await setMeta('sent', sent); return; }

  // ---- Govt exam deadlines: N days before registration opens / closes / exam ----
  if (min >= toMin(s.morning)) {
    const exams = await db.exams.toArray();
    for (const e of exams) {
      for (const [field, label] of [['lastDate', 'Registration closes'], ['appStart', 'Registration opens'], ['examDate', 'Exam']] as const) {
        if (field === 'lastDate' && e.applied) continue;
        const d = daysLeft(e[field]);
        if (d === null || d < 0 || !s.examAlertDays.includes(d)) continue;
        await once(`exam:${e.id}:${field}:${d}`, () => show(`${field === 'lastDate' ? '🚨' : '📝'} ${e.name}: ${label} ${d === 0 ? 'TODAY' : `in ${d} day${d === 1 ? '' : 's'}`}`, {
          ...base, body: `${e.org}${field === 'lastDate' ? ' — don’t miss the form!' : ''}${e.url ? '\n' + e.url : ''}`, tag: `exam-${e.id}-${field}`, requireInteraction: field === 'lastDate' && d <= 3, data: { url: '#/exams' },
        }));
        fired++;
      }
    }
    // Goals with deadlines
    for (const g of await db.goals.toArray()) {
      const d = daysLeft(g.targetDate);
      if (g.progress >= 100 || d === null || ![7, 3, 1, 0].includes(d)) continue;
      await once(`goal:${g.id}:${d}`, () => show(`🎯 ${g.title}`, { ...base, body: `${d === 0 ? 'Due today' : `${d} day${d === 1 ? '' : 's'} left`} · ${g.progress}% done`, tag: 'goal-' + g.id, data: { url: '#/' } }));
    }
    // Job follow-ups / interviews
    for (const j of await db.jobs.toArray()) {
      if (j.interviewDate === t) await once(`job-int:${j.id}:${t}`, () => show(`🎤 Interview today: ${j.company}`, { ...base, body: j.role, tag: 'job-' + j.id, data: { url: '#/career' } }));
      else if (j.followUp === t && /applied/i.test(j.status)) await once(`job-fu:${j.id}:${t}`, () => show(`📨 Follow up with ${j.company}`, { ...base, body: `${j.role} — applied ${j.appliedOn}`, tag: 'job-' + j.id, data: { url: '#/career' } }));
    }
    // DSA revisions due
    const rev = await db.dsa.where('nextRevision').between('0000', t, true, true).toArray();
    if (rev.length) await once(`dsa-rev:${t}`, () => show(`🔁 ${rev.length} DSA problem${rev.length === 1 ? '' : 's'} to revise`, { ...base, body: bullets(rev.map(p => p.name)), tag: 'dsa-rev', data: { url: '#/dsa' } }));
  }

  // ---- 2027 study plan: study-block starts + evening log reminder ----
  const plan = await db.study.get(`study:day:${t}`);
  if (plan) {
    const wd = new Date().getDay();
    const type = /holiday|leave/i.test(plan.dayType || '') ? 'Holiday' : /weekend/i.test(plan.dayType || '') || wd === 0 || wd === 6 ? 'Weekend' : 'Internship';
    const blocks = (await db.study.where('kind').equals('block').toArray()).filter(b => b.dayType === type && b.type === 'Study');
    for (const b of blocks) {
      const start = toMin(b.start!);
      if (min >= start && min < start + 20) {
        const what = /dsa/i.test(b.title) && plan.dsa ? plan.dsa : /aptitude/i.test(b.title) && plan.apt ? plan.apt : plan.college || plan.dsa || plan.apt || '';
        await once(`study:${b.id}:${t}`, () => show(`📚 ${b.title}`, { ...base, body: `${b.start}–${b.end}${what ? '\n' + what : ''}`, tag: 'study-block', data: { url: '#/study' } }));
      }
    }
    const act = (plan.actual?.dsa || 0) + (plan.actual?.apt || 0) + (plan.actual?.college || 0);
    if (min >= toMin('22:15') && act === 0) await once(`study-log:${t}`, () => show('📝 Log today’s study hours', { ...base, body: 'Takes 10 seconds and keeps your streak and weekly score accurate.', tag: 'study-log', data: { url: '#/study' } }));
  }

  // ---- Morning brief ----
  if (min >= toMin(s.morning)) await once(`morning:${t}`, async () => {
    const urgent = (await db.exams.toArray()).filter(e => { const d = daysLeft(e.lastDate); return d !== null && d >= 0 && d <= 7 && !e.applied; });
    const lines = [
      tasks.length ? `${tasks.length} task${tasks.length === 1 ? '' : 's'} today${tasks.some(x => x.carried) ? ` (${tasks.filter(x => x.carried).length} carried over)` : ''}` : 'No tasks yet — plan your day',
      `DSA target: ${s.dsaDailyTarget} problems`,
      ...(plan ? [`📚 ${[plan.dsa, plan.apt, plan.college].filter(Boolean).join(' · ')} (${(plan.plan?.dsa || 0) + (plan.plan?.apt || 0) + (plan.plan?.college || 0)} h)`] : []),
      ...urgent.map(e => `🚨 ${e.name} closes ${e.lastDate}`),
    ];
    await show('☀️ Good morning — today’s plan', { ...base, body: lines.join('\n'), tag: 'morning', data: { url: '#/' } });
  });

  // ---- Evening check: DSA target + unfinished tasks ----
  if (min >= toMin(s.evening)) await once(`evening:${t}`, async () => {
    const solved = await db.dsa.where('date').equals(t).filter(p => p.status === 'solved').count();
    const lines: string[] = [];
    if (solved < s.dsaDailyTarget) lines.push(`DSA: ${solved}/${s.dsaDailyTarget} — ${s.dsaDailyTarget - solved} more to keep your streak`);
    if (tasks.length) lines.push(`${tasks.length} task${tasks.length === 1 ? '' : 's'} pending:\n${bullets(rankTasks(tasks).map(x => x.title))}`);
    if (lines.length) await show('🌙 Evening check-in', { ...base, body: lines.join('\n'), tag: 'evening', data: { url: lines[0].startsWith('DSA') ? '#/dsa' : '#/tasks' }, actions: [{ action: 'open', title: 'Open' }, { action: 'snooze', title: 'Snooze 1h' }] });
    else await show('🎉 Everything done today', { ...base, body: 'Tasks finished and DSA target met. Great work!', tag: 'evening', data: { url: '#/' } });
  });

  // ---- Nudge (skipped if something else just fired) ----
  const nextNudge = await getMeta<number>('nextNudge', 0);
  if (s.nudgeHours > 0) {
    if (!nextNudge) await setMeta('nextNudge', now + s.nudgeHours * 36e5);
    else if (now >= nextNudge) {
      await setMeta('nextNudge', now + s.nudgeHours * 36e5);
      const open = tasks.filter(x => !x.time || x.notified);
      if (open.length && !fired) await show(`👀 ${open.length} task${open.length === 1 ? '' : 's'} still pending`, { ...base, body: bullets(rankTasks(open).map(x => x.title)), tag: 'nudge', data: { url: '#/tasks' }, actions: [{ action: 'open', title: 'Open' }, { action: 'snooze', title: 'Snooze 1h' }] });
    }
  }

  // prune sent keys older than 60 days
  const cutoff = addDays(t, -60);
  for (const k of Object.keys(sent)) if (sent[k] < cutoff) delete sent[k];
  await setMeta('sent', sent);
}

export async function handleAction(action: string, data: { kind?: string; id?: string } | undefined) {
  if (data?.kind === 'task' && data.id) {
    if (action === 'done') await db.tasks.update(data.id, { done: true, doneAt: Date.now() });
    if (action === 'snooze') await db.tasks.update(data.id, { snoozeUntil: Date.now() + 15 * 6e4 });
  } else if (action === 'snooze') await setMeta('nextNudge', Date.now() + 36e5);
}
