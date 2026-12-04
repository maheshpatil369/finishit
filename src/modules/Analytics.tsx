import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, LineChart, Line, ReferenceLine } from 'recharts';
import { Flame, Trophy, CheckCircle2, Clock, Target, Table2, BarChart3 } from 'lucide-react';
import { db, type HabitLog } from '../lib/db';
import { today, fmtDate, addDays, startOfWeek, ymd, parseYmd } from '../lib/dates';
import { solvedByDay, streak, bestStreak, lastNDays, taskDoneByDay, habitScore } from '../lib/stats';
import { useSettings } from '../lib/hooks';
import { Card, PageHeader, Progress, Stat, Tabs, cx } from '../components/ui';

const BRAND = '#6366f1';
const blankHabit = (date: string): HabitLog => ({ date, studyMinutes: 0, dsaSolved: 0, csTopic: false, govt: false, applications: 0, project: false, slept7: false, notes: '' });

function ChartTip({ active, payload, label, unit }: { active?: boolean; payload?: { value: number }[]; label?: string; unit: string }) {
  if (!active || !payload?.length) return null;
  return <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-white/10 dark:bg-[#121831]"><div className="font-semibold">{label}</div><div>{payload[0].value} {unit}</div></div>;
}

/* Single-series bar chart with a table toggle (accessible alternative). */
function BarCard({ title, data, unit, target, color = BRAND }: { title: string; data: { label: string; value: number }[]; unit: string; target?: number; color?: string }) {
  const [table, setTable] = useState(false);
  return (
    <Card title={title} action={<button className="btn-icon !size-8" onClick={() => setTable(!table)} title={table ? 'Show chart' : 'Show table'}>{table ? <BarChart3 size={15} /> : <Table2 size={15} />}</button>}>
      {table ? (
        <div className="table-wrap scroll-thin max-h-64"><table className="tbl"><thead><tr><th>Period</th><th className="text-right">{unit}</th></tr></thead>
          <tbody>{data.map(d => <tr key={d.label}><td>{d.label}</td><td className="text-right tabular-nums">{d.value}</td></tr>)}</tbody></table></div>
      ) : (
        <div className="h-56 text-slate-500 [&_.recharts-cartesian-grid_line]:stroke-slate-200 dark:[&_.recharts-cartesian-grid_line]:stroke-white/10">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 4, left: -20, bottom: 0 }} barCategoryGap={2}>
              <CartesianGrid vertical={false} strokeDasharray="0" />
              <XAxis dataKey="label" tick={{ fontSize: 10, fill: 'currentColor' }} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={12} />
              <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: 'currentColor' }} tickLine={false} axisLine={false} />
              <Tooltip cursor={{ fill: 'rgb(148 163 184 / .12)' }} content={<ChartTip unit={unit} />} />
              {target ? <ReferenceLine y={target} stroke="#94a3b8" strokeDasharray="4 4" label={{ value: `target ${target}`, fontSize: 10, fill: '#94a3b8', position: 'insideTopRight' }} /> : null}
              <Bar dataKey="value" fill={color} radius={[4, 4, 0, 0]} maxBarSize={28} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}

export default function Analytics() {
  const [s] = useSettings();
  const dsa = useLiveQuery(() => db.dsa.toArray(), []) ?? [];
  const tasks = useLiveQuery(() => db.tasks.toArray(), []) ?? [];
  const habits = useLiveQuery(() => db.habits.toArray(), []) ?? [];
  const roadmap = useLiveQuery(() => db.roadmap.toArray(), []) ?? [];
  const goals = useLiveQuery(() => db.goals.toArray(), []) ?? [];
  const jobs = useLiveQuery(() => db.jobs.toArray(), []) ?? [];
  const [range, setRange] = useState<'week' | 'month'>('week');
  const target = s.dsaDailyTarget || 2;

  const byDay = useMemo(() => solvedByDay(dsa), [dsa]);
  const doneByDay = useMemo(() => taskDoneByDay(tasks), [tasks]);
  const habitMap = useMemo(() => new Map(habits.map(h => [h.date, h])), [habits]);
  const days = lastNDays(range === 'week' ? 7 : 30);
  const short = (d: string) => fmtDate(d, range === 'week' ? { weekday: 'short' } : { day: 'numeric', month: 'short' });

  const dsaSeries = days.map(d => ({ label: short(d), value: byDay.get(d) || 0 }));
  const taskSeries = days.map(d => ({ label: short(d), value: doneByDay.get(d) || 0 }));
  const studySeries = days.map(d => ({ label: short(d), value: habitMap.get(d)?.studyMinutes || 0 }));
  const scoreSeries = days.map(d => ({ label: short(d), value: habitScore(habitMap.get(d)) }));
  const daysMet = days.filter(d => (byDay.get(d) || 0) >= target).length;
  const solvedInRange = dsaSeries.reduce((a, b) => a + b.value, 0);
  const studyHrs = Math.round(studySeries.reduce((a, b) => a + b.value, 0) / 6) / 10;

  // Weekly report (last 8 weeks)
  const weeks = Array.from({ length: 8 }, (_, i) => {
    const start = ymd(startOfWeek(parseYmd(addDays(today(), -7 * (7 - i)))));
    const ds = Array.from({ length: 7 }, (_, j) => addDays(start, j));
    const solved = ds.reduce((a, d) => a + (byDay.get(d) || 0), 0);
    return { label: fmtDate(start, { day: 'numeric', month: 'short' }), solved, met: ds.filter(d => (byDay.get(d) || 0) >= target).length, tasks: ds.reduce((a, d) => a + (doneByDay.get(d) || 0), 0),
      study: Math.round(ds.reduce((a, d) => a + (habitMap.get(d)?.studyMinutes || 0), 0) / 60 * 10) / 10, apps: ds.reduce((a, d) => a + (habitMap.get(d)?.applications || 0), 0) };
  });

  const diff = (['Easy', 'Medium', 'Hard'] as const).map(k => ({ label: k, value: dsa.filter(p => p.status === 'solved' && p.difficulty === k).length }));
  const topicCounts = Object.entries(dsa.filter(p => p.status === 'solved' && p.topic).reduce<Record<string, number>>((m, p) => ({ ...m, [p.topic]: (m[p.topic] || 0) + 1 }), {}))
    .sort((a, b) => b[1] - a[1]).slice(0, 8).map(([label, value]) => ({ label: label.length > 14 ? label.slice(0, 13) + '…' : label, value }));
  const trackPct = Object.entries(roadmap.reduce<Record<string, number[]>>((m, r) => ({ ...m, [r.track]: [...(m[r.track] || []), r.status === 'Done' ? 100 : r.percent] }), {}))
    .map(([k, v]) => ({ k, pct: Math.round(v.reduce((a, b) => a + b, 0) / v.length), n: v.length })).sort((a, b) => b.pct - a.pct);
  const goalPct = goals.length ? Math.round(goals.reduce((a, g) => a + Math.min(100, g.progress), 0) / goals.length) : 0;

  return (
    <div>
      <PageHeader title="Motivation & Analytics" subtitle="Streaks, reports and progress toward your goals" actions={<Tabs value={range} onChange={setRange} tabs={[{ value: 'week', label: '7 days' }, { value: 'month', label: '30 days' }]} />} />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat icon={<Flame size={20} />} tone="amber" label="DSA streak" value={`${streak(byDay, target)} days`} hint={`Best ${bestStreak(byDay, target)} days`} />
        <Stat icon={<Trophy size={20} />} tone="green" label={`DSA solved (${range})`} value={solvedInRange} hint={`Target met ${daysMet}/${days.length} days`} />
        <Stat icon={<CheckCircle2 size={20} />} label={`Tasks done (${range})`} value={taskSeries.reduce((a, b) => a + b.value, 0)} />
        <Stat icon={<Clock size={20} />} tone="violet" label={`Study hours (${range})`} value={studyHrs} hint="from habit log" />
      </div>

      <div className="mb-5"><HabitToday existing={habitMap.get(today())} dsaToday={byDay.get(today()) || 0} /></div>

      <div className="grid gap-5 lg:grid-cols-2">
        <BarCard title="DSA problems solved per day" data={dsaSeries} unit="problems" target={target} />
        <BarCard title="Tasks completed per day" data={taskSeries} unit="tasks" color="#0ea5e9" />
        <BarCard title="Study minutes per day" data={studySeries} unit="min" color="#8b5cf6" />
        <Card title="Daily habit score">
          <div className="h-56 text-slate-500 [&_.recharts-cartesian-grid_line]:stroke-slate-200 dark:[&_.recharts-cartesian-grid_line]:stroke-white/10">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={scoreSeries} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: 'currentColor' }} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={12} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: 'currentColor' }} tickLine={false} axisLine={false} />
                <Tooltip content={<ChartTip unit="%" />} />
                <Line type="monotone" dataKey="value" stroke="#10b981" strokeWidth={2} dot={{ r: 4, strokeWidth: 2, fill: '#fff' }} activeDot={{ r: 5 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <BarCard title="Solved by difficulty (all time)" data={diff} unit="problems" />
        <BarCard title="Top DSA topics (all time)" data={topicCounts.length ? topicCounts : [{ label: 'No topics yet', value: 0 }]} unit="problems" />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card title="Weekly report" className="lg:col-span-2">
          <div className="table-wrap scroll-thin"><table className="tbl">
            <thead><tr><th>Week of</th><th className="text-right">DSA</th><th className="text-right">Days ≥{target}</th><th className="text-right">Tasks</th><th className="text-right">Study h</th><th className="text-right">Apps</th></tr></thead>
            <tbody>{weeks.map(w => <tr key={w.label}><td>{w.label}</td><td className="text-right tabular-nums">{w.solved}</td><td className={cx('text-right tabular-nums', w.met >= 5 && 'font-semibold text-emerald-600')}>{w.met}/7</td><td className="text-right tabular-nums">{w.tasks}</td><td className="text-right tabular-nums">{w.study}</td><td className="text-right tabular-nums">{w.apps}</td></tr>)}</tbody>
          </table></div>
        </Card>
        <Card title={<span className="flex items-center gap-1.5"><Target size={16} />Progress toward your dreams</span>}>
          <div className="space-y-3 text-sm">
            <div><div className="flex justify-between"><span>Goals completion</span><b>{goalPct}%</b></div><Progress value={goalPct} className="mt-1" /></div>
            <div><div className="flex justify-between"><span>DSA (of {Math.max(170, dsa.length)})</span><b>{dsa.filter(p => p.status === 'solved').length}</b></div><Progress value={dsa.filter(p => p.status === 'solved').length / 170 * 100} className="mt-1" tone="green" /></div>
            <div><div className="flex justify-between"><span>Applications sent</span><b>{jobs.filter(j => j.status !== 'Not started').length}</b></div><Progress value={jobs.filter(j => j.status !== 'Not started').length / 120 * 100} className="mt-1" tone="amber" /></div>
            {trackPct.map(t => <div key={t.k}><div className="flex justify-between"><span>{t.k} <span className="muted text-xs">({t.n})</span></span><b>{t.pct}%</b></div><Progress value={t.pct} className="mt-1 !h-1.5" /></div>)}
          </div>
        </Card>
      </div>
    </div>
  );
}

function HabitToday({ existing, dsaToday }: { existing?: HabitLog; dsaToday: number }) {
  const t = today();
  const [h, setH] = useState<HabitLog>(existing ?? blankHabit(t));
  useEffect(() => { if (existing) setH(existing); }, [existing?.date]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = (p: Partial<HabitLog>) => { const n = { ...h, ...p, dsaSolved: Math.max(dsaToday, p.dsaSolved ?? h.dsaSolved) }; setH(n); db.habits.put(n); };
  const toggles: [keyof HabitLog, string][] = [['csTopic', 'CS topic'], ['govt', 'Govt / aptitude'], ['project', 'Project work'], ['slept7', 'Slept 7h']];
  return (
    <Card title={`Today’s habit log · ${habitScore({ ...h, dsaSolved: Math.max(h.dsaSolved, dsaToday) })}%`}>
      <div className="flex flex-wrap items-end gap-3">
        <label className="w-32"><span className="label">Study minutes</span><input type="number" min={0} className="input" value={h.studyMinutes || ''} onChange={e => save({ studyMinutes: +e.target.value })} /></label>
        <label className="w-32"><span className="label">Applications</span><input type="number" min={0} className="input" value={h.applications || ''} onChange={e => save({ applications: +e.target.value })} /></label>
        <div className="w-32"><span className="label">DSA (auto)</span><div className="input bg-slate-50 dark:bg-white/5">{Math.max(dsaToday, h.dsaSolved)}</div></div>
        {toggles.map(([k, l]) => (
          <button key={k} type="button" onClick={() => save({ [k]: !h[k] } as Partial<HabitLog>)} className={cx('btn', h[k] ? 'bg-emerald-600 text-white' : 'btn-ghost')}>{h[k] ? '✓ ' : ''}{l}</button>))}
      </div>
    </Card>
  );
}
