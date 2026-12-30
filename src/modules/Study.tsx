import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Line, ComposedChart, CartesianGrid, Legend } from 'recharts';
import { ChevronLeft, ChevronRight, CheckCircle2, Circle, Clock, ExternalLink, Flame, Target, Timer, Trophy, Moon, Brain, BookOpen } from 'lucide-react';
import { db, type StudyItem } from '../lib/db';
import { today, addDays, fmtDate, nowMin, toMin, daysLeft } from '../lib/dates';
import { useTick } from '../lib/hooks';
import { sum, dayStatus, streaks, weeks, rating, dayTypeFor } from '../lib/study';
import { newProblem } from './Dsa';
import { Badge, Card, Empty, PageHeader, Progress, Ring, Stat, Tabs, cx, useToast } from '../components/ui';

type Tab = 'today' | 'timetable' | 'dsa' | 'aptitude' | 'analysis';
const STATUS_TONE: Record<string, 'green' | 'amber' | 'red' | 'slate' | 'brand'> = { Completed: 'green', Partial: 'amber', Missed: 'red', Upcoming: 'slate', Today: 'brand' };

export default function Study() {
  const items = useLiveQuery(() => db.study.toArray(), []);
  const [tab, setTab] = useState<Tab>(() => (localStorage.getItem('studyTab') as Tab) || 'today');
  const pick = (t: Tab) => { setTab(t); localStorage.setItem('studyTab', t); };
  const by = useMemo(() => {
    const g = { day: [] as StudyItem[], challenge: [] as StudyItem[], lesson: [] as StudyItem[], mock: [] as StudyItem[], block: [] as StudyItem[] };
    (items || []).forEach(i => g[i.kind]?.push(i));
    Object.values(g).forEach(a => a.sort((x, y) => (x.date || '').localeCompare(y.date || '') || x.order - y.order));
    return g;
  }, [items]);

  if (!items) return null;
  if (!items.length) return (<><PageHeader title="2027 Study Plan" />
    <Empty icon={<BookOpen />} title="No study planner imported">Go to Settings → Data and re-import the files from source/, or upload 2027_Daily_Study_and_Challenge_Planner.xlsx in Excel Analyzer.</Empty></>);

  const first = by.day[0]?.date, last = by.day[by.day.length - 1]?.date;
  const t = today();
  return (
    <>
      <PageHeader title="2027 Study Plan" subtitle={first && (t < first ? `Starts ${fmtDate(first)} · ${daysLeft(first) ?? 0} days to go` : `${fmtDate(first)} → ${fmtDate(last)} · ${Math.max(0, daysLeft(last) ?? 0)} days left`)} />
      <div className="mb-4 -mx-1 overflow-x-auto px-1">
        <Tabs value={tab} onChange={pick} tabs={[{ value: 'today', label: 'Today' }, { value: 'timetable', label: 'Timetable' }, { value: 'dsa', label: 'DSA 45' }, { value: 'aptitude', label: 'Aptitude' }, { value: 'analysis', label: 'Analysis' }]} />
      </div>
      {tab === 'today' && <TodayView days={by.day} challenge={by.challenge} lessons={by.lesson} mocks={by.mock} blocks={by.block} />}
      {tab === 'timetable' && <Timetable blocks={by.block} days={by.day} />}
      {tab === 'dsa' && <Challenge days={by.challenge} />}
      {tab === 'aptitude' && <Aptitude lessons={by.lesson} mocks={by.mock} />}
      {tab === 'analysis' && <Analysis by={by} />}
    </>
  );
}

/* ---------------- Today / daily log ---------------- */
function TodayView({ days, challenge, lessons, mocks, blocks }: { days: StudyItem[]; challenge: StudyItem[]; lessons: StudyItem[]; mocks: StudyItem[]; blocks: StudyItem[] }) {
  const t = today();
  const first = days[0]?.date || t, last = days[days.length - 1]?.date || t;
  const [date, setDate] = useState(() => (t < first ? first : t > last ? last : t));
  const day = days.find(d => d.date === date);
  const ch = challenge.find(c => c.date === date);
  const lesson = lessons.find(l => l.date === date), mock = mocks.find(m => m.date === date);
  const st = streaks(days, t);
  const save = (p: Partial<StudyItem>) => day && db.study.update(day.id, p);
  const setHrs = (k: 'dsa' | 'apt' | 'college', v: number) => day && save({ actual: { ...(day.actual || { dsa: 0, apt: 0, college: 0 }), [k]: Math.max(0, v) } });
  const plan = sum(day?.plan), act = sum(day?.actual);

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        <Card>
          <div className="flex items-center justify-between gap-2">
            <button className="btn-icon" aria-label="Previous day" disabled={date <= first} onClick={() => setDate(addDays(date, -1))}><ChevronLeft size={18} /></button>
            <div className="text-center">
              <div className="font-semibold">{fmtDate(date)}{date === t && <Badge tone="brand" className="ml-2">Today</Badge>}</div>
              {day && <div className="muted text-xs">{day.dayType} · {day.phase}</div>}
            </div>
            <button className="btn-icon" aria-label="Next day" disabled={date >= last} onClick={() => setDate(addDays(date, 1))}><ChevronRight size={18} /></button>
          </div>
          {date !== t && t >= first && t <= last && <div className="mt-2 text-center"><button className="btn-ghost text-xs" onClick={() => setDate(t)}>Jump to today</button></div>}
        </Card>

        {!day ? <Empty title="No plan for this date" /> : (
          <Card title="Plan & log" action={<Badge tone={STATUS_TONE[dayStatus(day, t)]}>{dayStatus(day, t)}</Badge>}>
            <div className="space-y-3">
              {([['dsa', 'DSA', day.dsa], ['apt', 'Aptitude', day.apt], ['college', 'College', day.college || (day.plan?.college ? 'Your college subject' : '')]] as const).map(([k, label, what]) => (
                <div key={k} className="flex items-center gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label} · plan {day.plan?.[k] || 0} h</div>
                    <div className="truncate text-sm">{what || '—'}</div>
                  </div>
                  <HourStepper value={day.actual?.[k] || 0} onChange={v => setHrs(k, v)} />
                </div>
              ))}
              <Progress value={plan ? (act / plan) * 100 : 0} tone={act / (plan || 1) >= 0.8 ? 'green' : 'amber'} />
              <div className="muted text-xs">{act} of {plan} h logged · a day counts as Completed at 80%, and ≥0.5 h keeps the streak.</div>
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-sm">Focus</span>
                {[1, 2, 3, 4, 5].map(f => (
                  <button key={f} onClick={() => save({ focus: day.focus === f ? undefined : f })}
                    className={cx('h-9 w-9 rounded-full border text-sm', day.focus === f ? 'border-brand-500 bg-brand-500 text-white' : 'border-slate-300 dark:border-slate-600')}>{f}</button>
                ))}
                <button onClick={() => save({ slept: !day.slept })} className={cx('chip', day.slept && 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300')}><Moon size={14} /> Slept 7h+</button>
              </div>
              <textarea className="input min-h-16" placeholder="Remarks: what went well, what to redo…" defaultValue={day.remarks} key={day.id} onBlur={e => e.target.value !== day.remarks && save({ remarks: e.target.value })} />
            </div>
          </Card>
        )}
        {ch && <ChallengeCard c={ch} open />}
        {(lesson || mock) && <Card title="Aptitude today">{lesson && <LessonRow l={lesson} />}{mock && <MockRow m={mock} />}</Card>}
      </div>
      <div className="space-y-4">
        <Card><div className="grid grid-cols-2 gap-3">
          <Stat icon={<Flame size={18} />} label="Streak" value={`${st.current} d`} hint={`Best ${st.best}`} tone="amber" />
          <Stat icon={<Trophy size={18} />} label="DSA days" value={`${challenge.filter(c => c.done).length}/45`} tone="green" />
        </div></Card>
        <NowNext blocks={blocks} type={dayTypeFor(date, day)} />
      </div>
    </div>
  );
}

function HourStepper({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div className="flex items-center gap-1">
      <button className="btn-icon h-9 w-9" aria-label="Less" onClick={() => onChange(+(value - 0.5).toFixed(2))}>−</button>
      <input type="number" step="0.25" min="0" inputMode="decimal" className="input w-16 text-center" value={value || ''} placeholder="0"
        onChange={e => onChange(parseFloat(e.target.value) || 0)} />
      <button className="btn-icon h-9 w-9" aria-label="More" onClick={() => onChange(+(value + 0.5).toFixed(2))}>+</button>
    </div>
  );
}

/* ---------------- Timetable ---------------- */
const TYPE_COLOR: Record<string, string> = { Study: 'bg-brand-500', Internship: 'bg-sky-500', Travel: 'bg-slate-400', Meal: 'bg-amber-400', Sleep: 'bg-indigo-400', Exercise: 'bg-emerald-500', Rest: 'bg-teal-400', Routine: 'bg-pink-400', Personal: 'bg-violet-400' };
function inBlock(b: StudyItem, m: number) { const s = toMin(b.start!), e = toMin(b.end!); return s <= e ? m >= s && m < e : m >= s || m < e; }

function NowNext({ blocks, type }: { blocks: StudyItem[]; type: string }) {
  useTick(30_000);
  const list = blocks.filter(b => b.dayType === type);
  if (!list.length) return null;
  const m = nowMin();
  const i = list.findIndex(b => inBlock(b, m));
  const now = list[i], next = list[(i + 1) % list.length] ?? list.find(b => toMin(b.start!) > m);
  return (
    <Card title={<span className="flex items-center gap-2"><Clock size={16} /> Right now · {type} day</span>}>
      {now && <div className="rounded-xl bg-brand-50 p-3 dark:bg-brand-500/10"><div className="text-xs muted">{now.start}–{now.end}</div><div className="font-semibold">{now.title}</div></div>}
      {next && <div className="mt-2 p-3"><div className="text-xs muted">Next · {next.start}</div><div>{next.title}</div></div>}
    </Card>
  );
}

function Timetable({ blocks, days }: { blocks: StudyItem[]; days: StudyItem[] }) {
  const t = today();
  const [type, setType] = useState(() => dayTypeFor(t, days.find(d => d.date === t)));
  useTick(30_000);
  const m = nowMin();
  const list = blocks.filter(b => b.dayType === type);
  const study = list.filter(b => b.type === 'Study').reduce((a, b) => a + ((toMin(b.end!) - toMin(b.start!) + 1440) % 1440), 0) / 60;
  const todayType = dayTypeFor(t, days.find(d => d.date === t));
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-2" title="Daily timetable" action={<span className="muted text-xs">{study} h study</span>}>
        <div className="mb-3 flex flex-wrap gap-2">
          {['Internship', 'Weekend', 'Holiday'].map(x => <button key={x} onClick={() => setType(x)} className={cx('chip', type === x && 'bg-brand-500 text-white')}>{x}{x === todayType && ' · today'}</button>)}
        </div>
        <ol className="space-y-1">
          {list.map(b => {
            const live = type === todayType && inBlock(b, m);
            return (
              <li key={b.id} className={cx('flex items-center gap-3 rounded-xl p-2', live && 'bg-brand-50 ring-1 ring-brand-400 dark:bg-brand-500/10')}>
                <span className={cx('h-8 w-1.5 shrink-0 rounded-full', TYPE_COLOR[b.type!] || 'bg-slate-300')} />
                <span className="w-24 shrink-0 font-mono text-xs tabular-nums">{b.start}–{b.end}</span>
                <span className={cx('flex-1 text-sm', b.type === 'Study' && 'font-semibold')}>{b.title}</span>
                {live && <Badge tone="brand">Now</Badge>}
              </li>
            );
          })}
        </ol>
      </Card>
      <Card title="Study hours available">
        <ul className="space-y-2 text-sm">
          <li className="flex justify-between"><span>Internship day (Mon–Fri)</span><b>2 h</b></li>
          <li className="flex justify-between"><span>Weekend day</span><b>5 h</b></li>
          <li className="flex justify-between"><span>Holiday / leave</span><b>6 h</b></li>
          <li className="flex justify-between border-t pt-2 dark:border-slate-700"><span>Normal week</span><b>20 h</b></li>
        </ul>
        <p className="muted mt-3 text-xs">Study reminders fire at the start of each Study block when notifications are on. Days 1–45 put DSA first; college takes over 45 days before an exam and fully in the final 14 days.</p>
      </Card>
    </div>
  );
}

/* ---------------- DSA 45-day challenge ---------------- */
function Challenge({ days }: { days: StudyItem[] }) {
  const solved = days.reduce((a, d) => a + (d.problems || []).filter(p => p.done).length, 0);
  const total = days.reduce((a, d) => a + (d.problems || []).filter(p => !p.stretch).length, 0);
  const t = today();
  return (
    <div className="space-y-4">
      <Card><div className="flex flex-wrap items-center gap-6">
        <Ring value={(days.filter(d => d.done).length / 45) * 100} label={`${days.filter(d => d.done).length}/45`} sub="days" />
        <div className="space-y-1 text-sm">
          <div><b>{solved}</b> problems solved (target {total}, + stretch)</div>
          <div className="muted">Tick a problem to also log it in DSA Coach, which schedules its revisions.</div>
        </div>
      </div></Card>
      {days.map(d => <ChallengeCard key={d.id} c={d} open={d.date === t} />)}
    </div>
  );
}

function ChallengeCard({ c, open: initial }: { c: StudyItem; open?: boolean }) {
  const [open, setOpen] = useState(!!initial);
  const toast = useToast();
  const toggle = async (i: number) => {
    const problems = (c.problems || []).map((p, j) => (j === i ? { ...p, done: !p.done } : p));
    const core = problems.filter(p => !p.stretch);
    await db.study.update(c.id, { problems, done: core.length > 0 && core.every(p => p.done) });
    const p = problems[i];
    const pid = `study:${c.id}:${i}`;
    if (p.done) {
      const dm = p.name.match(/\(([EMH])\)/);
      await db.dsa.put(newProblem({ id: pid, name: p.name.replace(/\s*\([EMH]\)\s*\+?$/, ''), link: p.url, topic: c.title, difficulty: dm ? ({ E: 'Easy', M: 'Medium', H: 'Hard' } as const)[dm[1] as 'E'] : 'Medium', status: 'solved', source: 'study' }));
      toast('Logged in DSA Coach');
    } else await db.dsa.delete(pid);
  };
  return (
    <Card pad={false}>
      <button className="flex w-full items-center gap-3 p-4 text-left" onClick={() => setOpen(!open)}>
        {c.done ? <CheckCircle2 className="shrink-0 text-emerald-500" /> : <Circle className="shrink-0 text-slate-400" />}
        <div className="min-w-0 flex-1"><div className="font-semibold">Day {c.order} · {c.title}</div><div className="muted text-xs">{fmtDate(c.date)} · {c.target} problems · ~{c.hours} h</div></div>
        <Badge>{(c.problems || []).filter(p => p.done).length}/{(c.problems || []).length}</Badge>
      </button>
      {open && (
        <div className="space-y-2 border-t border-slate-200 p-4 dark:border-slate-700">
          {c.learn && <p className="text-sm"><b>Learn first:</b> {c.learn}</p>}
          {(c.problems || []).map((p, i) => (
            <div key={i} className="flex items-center gap-3">
              <button onClick={() => toggle(i)} aria-label="Toggle solved">{p.done ? <CheckCircle2 className="text-emerald-500" size={20} /> : <Circle className="text-slate-400" size={20} />}</button>
              <span className={cx('flex-1 text-sm', p.done && 'line-through opacity-60')}>{p.name}{p.stretch && <Badge className="ml-2">stretch</Badge>}</span>
              {p.url && <a href={p.url} target="_blank" rel="noreferrer" className="btn-icon" aria-label="Open problem"><ExternalLink size={16} /></a>}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

/* ---------------- Aptitude ---------------- */
function Aptitude({ lessons, mocks }: { lessons: StudyItem[]; mocks: StudyItem[] }) {
  const att = lessons.reduce((a, l) => a + (l.attempted || 0), 0), cor = lessons.reduce((a, l) => a + (l.correct || 0), 0);
  const sections = ['Quant', 'Reasoning', 'Verbal'].map(s => ({ s, done: lessons.filter(l => l.section === s && l.done).length, all: lessons.filter(l => l.section === s).length }));
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        <Card title={`Topics (${lessons.filter(l => l.done).length}/${lessons.length})`}>{lessons.map(l => <LessonRow key={l.id} l={l} />)}</Card>
      </div>
      <div className="space-y-4">
        <Card title="Accuracy"><div className="flex items-center gap-4"><Ring value={att ? (cor / att) * 100 : 0} label={att ? `${Math.round((cor / att) * 100)}%` : '–'} />
          <div className="space-y-2 text-sm flex-1">{sections.map(x => <div key={x.s}><div className="flex justify-between"><span>{x.s}</span><span>{x.done}/{x.all}</span></div><Progress value={(x.done / (x.all || 1)) * 100} /></div>)}</div></div></Card>
        <Card title={`Weekly mocks (${mocks.filter(m => m.done).length}/${mocks.length})`}>{mocks.map(m => <MockRow key={m.id} m={m} />)}</Card>
      </div>
    </div>
  );
}
function LessonRow({ l }: { l: StudyItem }) {
  const up = (p: Partial<StudyItem>) => db.study.update(l.id, p);
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 py-2 last:border-0 dark:border-slate-800">
      <button onClick={() => up({ done: !l.done })} aria-label="Toggle done">{l.done ? <CheckCircle2 className="text-emerald-500" size={20} /> : <Circle className="text-slate-400" size={20} />}</button>
      <div className="min-w-0 flex-1"><div className="text-sm font-medium">L{l.order} · {l.title} <Badge>{l.section}</Badge></div><div className="muted text-xs">{l.date && fmtDate(l.date)} · {l.cover}</div></div>
      <label className="text-xs muted">Done <input type="number" min="0" className="input ml-1 w-14 py-1" value={l.attempted || ''} placeholder={String(l.questions)} onChange={e => up({ attempted: +e.target.value || 0 })} /></label>
      <label className="text-xs muted">Right <input type="number" min="0" className="input ml-1 w-14 py-1" value={l.correct || ''} onChange={e => up({ correct: +e.target.value || 0 })} /></label>
    </div>
  );
}
function MockRow({ m }: { m: StudyItem }) {
  return (
    <div className="flex items-center gap-2 border-b border-slate-100 py-2 last:border-0 dark:border-slate-800">
      <Timer size={16} className="shrink-0 text-slate-400" />
      <div className="min-w-0 flex-1"><div className="text-sm font-medium">Mock {m.order} · {m.title}</div><div className="muted text-xs">{fmtDate(m.date)} · {m.questions} Q · {m.minutes} min</div></div>
      <input type="number" min="0" className="input w-16 py-1" placeholder="score" value={m.score ?? ''} aria-label="Score"
        onChange={e => db.study.update(m.id, { score: e.target.value === '' ? undefined : +e.target.value, done: e.target.value !== '' })} />
      <span className="muted text-xs">/{m.outOf}</span>
    </div>
  );
}

/* ---------------- Analysis ---------------- */
function Analysis({ by }: { by: Record<'day' | 'challenge' | 'lesson' | 'mock' | 'block', StudyItem[]> }) {
  const t = today();
  const ws = weeks(by.day, t);
  const st = streaks(by.day, t);
  const past = by.day.filter(d => d.date <= t);
  const plannedSoFar = past.reduce((a, d) => a + sum(d.plan), 0), logged = past.reduce((a, d) => a + sum(d.actual), 0);
  const total = by.day.reduce((a, d) => a + sum(d.plan), 0);
  const stream = (['dsa', 'apt', 'college'] as const).map(k => ({ name: { dsa: 'DSA', apt: 'Aptitude', college: 'College' }[k], plan: by.day.reduce((a, d) => a + (d.plan?.[k] || 0), 0), logged: past.reduce((a, d) => a + (d.actual?.[k] || 0), 0) }));
  const thisWeek = ws.find(w => w.from <= t && t <= w.to);
  const mockScores = by.mock.filter(m => m.score != null).map(m => ({ name: `M${m.order}`, pct: Math.round(((m.score || 0) / (m.outOf || 1)) * 100) }));
  const insights: string[] = [];
  if (!past.length) insights.push(`The plan starts on ${fmtDate(by.day[0]?.date)}. Log your hours each evening on the Today tab; this page then explains your numbers.`);
  else {
    const missed = past.filter(d => dayStatus(d, t) === 'Missed').length;
    if (missed) insights.push(`${missed} planned day${missed > 1 ? 's' : ''} had no study logged. Even 30 minutes keeps the streak alive.`);
    const weakest = stream.filter(s => s.plan).map(s => ({ ...s, r: s.logged / Math.max(1, past.reduce((a, d) => a + (d.plan?.[s.name === 'DSA' ? 'dsa' : s.name === 'Aptitude' ? 'apt' : 'college'] || 0), 0)) })).sort((a, b) => a.r - b.r)[0];
    if (weakest) insights.push(`${weakest.name} is furthest behind plan (${Math.round(weakest.r * 100)}% of its planned hours so far).`);
    const behind = by.challenge.filter(c => c.date < t && !c.done).length;
    if (behind) insights.push(`${behind} DSA challenge day${behind > 1 ? 's are' : ' is'} behind. Solve problem 1 of each to catch up.`);
    if (thisWeek?.score != null) insights.push(`This week scores ${thisWeek.score} (${rating(thisWeek.score)}).`);
  }
  insights.push(`Whole plan: ${total} h over ${by.day.length} days (DSA ${stream[0].plan} h, aptitude ${stream[1].plan} h, college ${stream[2].plan} h). No college exam dates are set yet, so college keeps its normal share.`);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat icon={<Target size={18} />} label="Plan achieved" value={plannedSoFar ? `${Math.round((logged / plannedSoFar) * 100)}%` : '–'} hint={`${logged} / ${plannedSoFar} h so far`} />
        <Stat icon={<Flame size={18} />} label="Streak" value={`${st.current} d`} hint={`Longest ${st.best}`} tone="amber" />
        <Stat icon={<Brain size={18} />} label="DSA problems" value={by.challenge.reduce((a, c) => a + (c.problems || []).filter(p => p.done).length, 0)} hint="of 100 target" tone="green" />
        <Stat icon={<Trophy size={18} />} label="Week score" value={thisWeek?.score ?? '–'} hint={rating(thisWeek?.score ?? null)} tone="violet" />
      </div>
      <Card title="Insights"><ul className="list-disc space-y-1 pl-5 text-sm">{insights.map((x, i) => <li key={i}>{x}</li>)}</ul></Card>
      <Card title="Week by week: planned vs logged hours, and score">
        <div className="h-64"><ResponsiveContainer><ComposedChart data={ws}>
          <CartesianGrid strokeDasharray="3 3" opacity={0.2} /><XAxis dataKey="label" fontSize={11} /><YAxis yAxisId="h" fontSize={11} /><YAxis yAxisId="s" orientation="right" domain={[0, 100]} fontSize={11} />
          <Tooltip /><Legend />
          <Bar yAxisId="h" dataKey="planned" name="Planned h" fill="#94a3b8" radius={[4, 4, 0, 0]} />
          <Bar yAxisId="h" dataKey="logged" name="Logged h" fill="#6366f1" radius={[4, 4, 0, 0]} />
          <Line yAxisId="s" dataKey="score" name="Score" stroke="#f59e0b" strokeWidth={2} connectNulls />
        </ComposedChart></ResponsiveContainer></div>
      </Card>
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Hours by stream">
          <div className="h-56"><ResponsiveContainer><BarChart data={stream} layout="vertical"><XAxis type="number" fontSize={11} /><YAxis type="category" dataKey="name" width={70} fontSize={11} /><Tooltip /><Legend />
            <Bar dataKey="plan" name="Whole plan" fill="#cbd5e1" /><Bar dataKey="logged" name="Logged" fill="#10b981" /></BarChart></ResponsiveContainer></div>
        </Card>
        <Card title="Mock test scores">
          {mockScores.length ? <div className="h-56"><ResponsiveContainer><BarChart data={mockScores}><XAxis dataKey="name" fontSize={11} /><YAxis domain={[0, 100]} fontSize={11} /><Tooltip /><Bar dataKey="pct" name="Score %" fill="#8b5cf6" /></BarChart></ResponsiveContainer></div>
            : <p className="muted text-sm">Enter mock scores in the Aptitude tab to see your trend.</p>}
        </Card>
      </div>
      <Card title="Weekly table" pad={false}>
        <div className="table-wrap"><table className="tbl"><thead><tr><th>Week</th><th>Dates</th><th>Planned</th><th>Logged</th><th>Days ✓</th><th>Focus</th><th>Sleep 7h+</th><th>Score</th></tr></thead>
          <tbody>{ws.map(w => <tr key={w.label} className={cx(w.from <= t && t <= w.to && 'bg-brand-50 dark:bg-brand-500/10')}><td>{w.label}</td><td className="whitespace-nowrap">{fmtDate(w.from)} – {fmtDate(w.to)}</td><td>{w.planned}</td><td>{w.logged}</td><td>{w.completed}</td><td>{w.focus?.toFixed(1) ?? '–'}</td><td>{w.slept}</td><td>{w.score ?? '–'} <span className="muted text-xs">{w.score != null && rating(w.score)}</span></td></tr>)}</tbody></table></div>
      </Card>
    </div>
  );
}
