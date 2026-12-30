import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { ListChecks, Code2, Flame, Landmark, Route, CalendarClock, Quote, Plus, ArrowRight, Target } from 'lucide-react';
import { db } from '../lib/db';
import { today, daysLeft, fmtDate, relDays, addDays } from '../lib/dates';
import { solvedByDay, streak } from '../lib/stats';
import { rankTasks } from '../lib/notify';
import { occursOn } from '../lib/calendar';
import { checkEligibility } from '../lib/eligibility';
import { quoteOfDay, greeting, smartMessage } from '../lib/motivation';
import { parseQuick } from '../lib/quickadd';
import { useSettings, useTick } from '../lib/hooks';
import { newTask, TaskRow } from './Tasks';
import { currentWeekFocus } from './CareerPlan';
import { panchang, festivalsOn } from '../lib/panchang';
import { Badge, Card, Empty, Progress, Ring, Stat, useToast, type Tone } from '../components/ui';

export default function Dashboard() {
  useTick();
  const [s] = useSettings();
  const toast = useToast();
  const t = today();
  const tasks = useLiveQuery(() => db.tasks.toArray(), []) ?? [];
  const dsa = useLiveQuery(() => db.dsa.toArray(), []) ?? [];
  const studyDay = useLiveQuery(async () => (await db.study.get(`study:day:${today()}`)) ?? (await db.study.where('kind').equals('day').first()) ?? null, []);
  const exams = useLiveQuery(() => db.exams.toArray(), []) ?? [];
  const goals = useLiveQuery(() => db.goals.toArray(), []) ?? [];
  const roadmap = useLiveQuery(() => db.roadmap.toArray(), []) ?? [];
  const events = useLiveQuery(() => db.events.toArray(), []) ?? [];
  const jobs = useLiveQuery(() => db.jobs.toArray(), []) ?? [];
  const [quick, setQuick] = useState('');

  const todays = tasks.filter(x => x.date === t);
  const pending = rankTasks(todays.filter(x => !x.done));
  const byDay = useMemo(() => solvedByDay(dsa), [dsa]);
  const dsaToday = byDay.get(t) || 0, target = s.dsaDailyTarget || 2;
  const cur = streak(byDay, target);
  const urgent = exams.filter(e => { const d = daysLeft(e.lastDate); return !e.applied && d !== null && d >= 0 && d <= 7; });
  const eligible = exams.filter(e => checkEligibility(e, s).verdict === 'Eligible').length;
  const rmPct = roadmap.length ? Math.round(roadmap.reduce((a, r) => a + (r.status === 'Done' ? 100 : r.percent), 0) / roadmap.length) : 0;
  const dayPct = Math.round(((todays.length ? (todays.length - pending.length) / todays.length : 0) * 0.6 + Math.min(1, dsaToday / target) * 0.4) * 100);
  const q = quoteOfDay();
  const pch = panchang(t), todayFest = festivalsOn(t).filter(f => f.kind !== 'vrat');
  const focus = currentWeekFocus(roadmap);

  // Upcoming deadlines across modules (next 30 days)
  const deadlines = useMemo(() => {
    const out: { title: string; date: string; tone: Tone; kind: string; to: string }[] = [];
    exams.forEach(e => {
      if (e.lastDate && !e.applied) out.push({ title: e.name, date: e.lastDate, tone: 'red', kind: 'Last date', to: '/exams' });
      if (e.appStart) out.push({ title: e.name, date: e.appStart, tone: 'blue', kind: 'Opens', to: '/exams' });
      if (e.examDate) out.push({ title: e.name, date: e.examDate, tone: 'violet', kind: 'Exam', to: '/exams' });
    });
    goals.forEach(g => g.targetDate && g.progress < 100 && out.push({ title: g.title, date: g.targetDate, tone: 'amber', kind: 'Goal', to: '/career' }));
    jobs.forEach(j => j.interviewDate && out.push({ title: `${j.company} interview`, date: j.interviewDate, tone: 'green', kind: 'Interview', to: '/career' }));
    events.filter(e => (e.kind === 'deadline' || e.kind === 'exam') && !e.done && e.repeat === 'none').forEach(e => out.push({ title: e.title, date: e.date, tone: 'amber', kind: e.kind, to: '/calendar' }));
    return out.filter(x => { const d = daysLeft(x.date); return d !== null && d >= 0 && d <= 30; }).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 8);
  }, [exams, goals, jobs, events]);
  const schedule = events.filter(e => occursOn(e, t)).sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
  const countdowns = goals.filter(g => g.important && g.targetDate && (daysLeft(g.targetDate) ?? -1) >= 0 && g.progress < 100).sort((a, b) => a.targetDate.localeCompare(b.targetDate)).slice(0, 4);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quick.trim()) return;
    const p = parseQuick(quick);
    await db.tasks.add(newTask(p)); setQuick('');
    toast(`Added “${p.title}”${p.date !== t ? ` for ${fmtDate(p.date, { weekday: 'short', day: 'numeric', month: 'short' })}` : ''}`);
  };

  return (
    <div className="space-y-5">
      {/* Hero */}
      <section className="animate-in relative overflow-hidden rounded-3xl bg-gradient-to-br from-brand-600 via-indigo-600 to-violet-700 p-5 text-white shadow-xl shadow-brand-600/20 sm:p-7">
        <div className="pointer-events-none absolute -right-16 -top-16 size-64 rounded-full bg-white/10 blur-2xl" />
        <div className="relative flex flex-wrap items-center gap-5">
          <div className="min-w-0 flex-1">
            <p className="text-sm text-white/70">{fmtDate(t, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · {pch.label.mr}</p>
            {todayFest.length > 0 && <p className="mt-1 inline-block rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-semibold">🪔 {todayFest.map(f => f.mr).join(' · ')}</p>}
            <h1 className="mt-1 text-2xl font-bold sm:text-3xl">{greeting(s.name)} 👋 <span className="ml-1 rounded-full bg-white/15 px-2 py-0.5 align-middle text-xs font-semibold sm:hidden">{dayPct}% day score</span></h1>
            <p className="mt-2 max-w-2xl text-sm text-white/90 sm:text-base">{smartMessage({ dsaToday, dsaTarget: target, streak: cur, pending: pending.length, done: todays.length - pending.length, urgentExams: urgent.length })}</p>
            <form onSubmit={add} className="mt-4 flex max-w-xl gap-2">
              <input value={quick} onChange={e => setQuick(e.target.value)} placeholder="Quick add: Revise DBMS at 7pm !high" aria-label="Quick add task"
                className="min-w-0 flex-1 rounded-xl border border-white/20 bg-white/15 px-3 py-2 text-sm text-white placeholder:text-white/60 outline-none backdrop-blur focus:bg-white/25" />
              <button className="btn bg-white text-brand-700 hover:bg-white/90"><Plus size={16} /></button>
            </form>
          </div>
          <div className="hidden rounded-2xl bg-white/10 p-3 backdrop-blur sm:block [&_circle:first-child]:!stroke-white/20 [&_circle:last-child]:!stroke-white [&_.muted]:!text-white/70">
            <Ring value={dayPct} size={104} sub="day score" />
          </div>
        </div>
      </section>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Link to="/tasks"><Stat icon={<ListChecks size={20} />} label="Today’s tasks" value={`${todays.length - pending.length}/${todays.length}`} hint={pending.length ? `${pending.length} left` : todays.length ? 'All done 🎉' : 'Plan your day'} /></Link>
        <Link to="/dsa"><Stat icon={dsaToday >= target ? <Flame size={20} /> : <Code2 size={20} />} tone={dsaToday >= target ? 'amber' : 'violet'} label="DSA today" value={`${dsaToday}/${target}`} hint={`${cur}-day streak`} /></Link>
        <Link to="/exams"><Stat icon={<Landmark size={20} />} tone={urgent.length ? 'red' : 'green'} label="Govt exams" value={urgent.length ? `${urgent.length} closing` : `${eligible} eligible`} hint={`${exams.length} tracked`} /></Link>
        <Link to="/career"><Stat icon={<Route size={20} />} tone="blue" label="Career roadmap" value={`${rmPct}%`} hint={`${roadmap.filter(r => r.status === 'Done').length}/${roadmap.length} items`} /></Link>
      </div>

      {studyDay && (
        <Link to="/study" className="card mb-4 block p-4 transition hover:ring-1 hover:ring-brand-400">
          <div className="muted text-xs font-semibold uppercase tracking-wide">{studyDay.date === today() ? 'Today’s study plan' : `Study plan starts ${fmtDate(studyDay.date)}`} · {studyDay.dayType} · {studyDay.phase}</div>
          <div className="mt-1 flex flex-wrap gap-2 text-sm">
            {studyDay.dsa && <span className="chip">DSA · {studyDay.dsa}</span>}
            {studyDay.apt && <span className="chip">Aptitude · {studyDay.apt}</span>}
            {!!studyDay.plan?.college && <span className="chip">College {studyDay.plan.college} h</span>}
          </div>
          <div className="muted mt-1 text-xs">{(studyDay.actual?.dsa || 0) + (studyDay.actual?.apt || 0) + (studyDay.actual?.college || 0)} / {(studyDay.plan?.dsa || 0) + (studyDay.plan?.apt || 0) + (studyDay.plan?.college || 0)} h logged · tap to log</div>
        </Link>
      )}
      {focus?.week && (
        <Link to="/career" className="card animate-in flex items-start gap-3 border-l-4 border-l-brand-500 p-4">
          <Route size={22} className="mt-0.5 shrink-0 text-brand-500" />
          <div className="min-w-0 flex-1">
            <div className="muted text-xs font-semibold uppercase tracking-wide">This week’s focus · {focus.month.label} {focus.week.key}</div>
            <div className="mt-0.5 font-semibold">{focus.week.text}</div>
            <div className="muted mt-1 text-xs">Month goal: {focus.month.objective}</div>
          </div>
          <ArrowRight size={18} className="mt-1 shrink-0" />
        </Link>
      )}

      <div className="grid gap-5 lg:grid-cols-3">
        <Card title="Today’s priorities" className="lg:col-span-2" action={<Link to="/tasks" className="text-xs font-semibold text-brand-600 dark:text-brand-400">All tasks <ArrowRight size={12} className="inline" /></Link>}>
          {pending.length ? <ul className="space-y-2">{pending.slice(0, 6).map(x => <TaskRow key={x.id} t={x} onToggle={() => db.tasks.update(x.id, { done: true, doneAt: Date.now() })} />)}</ul>
            : <Empty icon={<ListChecks />} title={todays.length ? 'Everything done for today 🎉' : 'No tasks yet'}>{todays.length ? 'Take a break or get ahead on tomorrow.' : 'Use quick add above — e.g. “Apply to Razorpay at 6pm !high”.'}</Empty>}
          {dsaToday < target && (
            <Link to="/dsa" className="mt-3 flex items-center gap-3 rounded-xl border border-dashed border-violet-300 p-3 text-sm dark:border-violet-500/30">
              <Code2 size={18} className="text-violet-500" /><span className="flex-1">Solve <b>{target - dsaToday}</b> more DSA problem{target - dsaToday > 1 ? 's' : ''} today</span><ArrowRight size={16} />
            </Link>)}
        </Card>

        <Card title={<span className="flex items-center gap-1.5"><CalendarClock size={16} />Upcoming deadlines</span>}>
          {deadlines.length ? <ul className="space-y-2.5">{deadlines.map((d, i) => (
            <li key={i}><Link to={d.to} className="flex items-start gap-2 text-sm">
              <div className="w-12 shrink-0 rounded-lg bg-slate-100 py-1 text-center dark:bg-white/5"><div className="text-[10px] uppercase text-slate-500">{fmtDate(d.date, { month: 'short' })}</div><div className="font-bold leading-none">{fmtDate(d.date, { day: 'numeric' })}</div></div>
              <div className="min-w-0 flex-1"><div className="truncate font-medium">{d.title}</div><div className="flex gap-1"><Badge tone={d.tone}>{d.kind}</Badge><span className="muted text-xs">{relDays(daysLeft(d.date))}</span></div></div>
            </Link></li>))}</ul> : <p className="muted text-sm">Nothing due in the next 30 days. Add exam dates as soon as notifications are out.</p>}
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Card title={<span className="flex items-center gap-1.5"><Target size={16} />Countdown to goals</span>}>
          {countdowns.length ? <div className="space-y-3">{countdowns.map(g => { const d = daysLeft(g.targetDate)!; return (
            <div key={g.id}><div className="flex items-baseline justify-between gap-2 text-sm"><span className="truncate font-medium">{g.title}</span><span className="shrink-0 font-bold">{d}<span className="muted text-xs font-normal"> days</span></span></div>
              <Progress value={g.progress} className="mt-1 !h-1.5" tone={d <= 7 ? 'red' : 'brand'} /></div>); })}</div>
            : <p className="muted text-sm">Mark goals as important in Career → Goals to see countdowns here.</p>}
        </Card>
        <Card title="Today’s schedule" action={<Link to="/calendar" className="text-xs font-semibold text-brand-600 dark:text-brand-400">Calendar</Link>}>
          {schedule.length ? <ul className="space-y-2">{schedule.map(e => <li key={e.id} className="flex gap-3 text-sm"><span className="muted w-12 shrink-0 font-semibold">{e.time || 'All day'}</span><span className="min-w-0 flex-1 break-words">{e.title}</span><Badge>{e.kind}</Badge></li>)}</ul>
            : <p className="muted text-sm">No events today. Tomorrow: {events.filter(e => occursOn(e, addDays(t, 1))).length} event(s).</p>}
        </Card>
        <Card title={<span className="flex items-center gap-1.5"><Quote size={16} />Thought for today</span>}>
          <blockquote className="text-base font-medium leading-relaxed">“{q.text}”</blockquote>
          <p className="muted mt-2 text-sm">— {q.author}</p>
        </Card>
      </div>
    </div>
  );
}
