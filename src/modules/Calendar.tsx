import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { db, uid, type CalEvent } from '../lib/db';
import { ymd, today, parseYmd, startOfWeek, addDays, fmtDate } from '../lib/dates';
import { occursOn } from '../lib/calendar';
import { newTask } from './Tasks';
import { Badge, Card, EditModal, PageHeader, Tabs, cx, useToast, type FieldSpec, type Tone } from '../components/ui';

type Item = { id: string; title: string; date: string; time: string; tone: Tone; kind: string; ref?: CalEvent; taskId?: string; done?: boolean };
const KIND_TONE: Record<string, Tone> = { event: 'brand', study: 'violet', exam: 'red', deadline: 'amber', personal: 'blue', reminder: 'slate', task: 'green', goal: 'violet', job: 'blue' };
const FIELDS: FieldSpec[] = [
  { key: 'title', label: 'Title', required: true, span: 2 },
  { key: 'date', label: 'Date', type: 'date', required: true },
  { key: 'kind', label: 'Type', type: 'select', options: ['event', 'study', 'exam', 'deadline', 'personal', 'reminder'] },
  { key: 'time', label: 'Start time', type: 'time' }, { key: 'endTime', label: 'End time', type: 'time' },
  { key: 'repeat', label: 'Repeat', type: 'select', options: [{ value: 'none', label: 'Does not repeat' }, { value: 'daily', label: 'Daily' }, { value: 'weekly', label: 'Weekly' }, { value: 'monthly', label: 'Monthly' }] },
  { key: 'remind', label: 'Reminder', type: 'select', options: [{ value: '-1', label: 'None' }, { value: '0', label: 'At start time' }, { value: '10', label: '10 min before' }, { value: '30', label: '30 min before' }, { value: '60', label: '1 hour before' }, { value: '1440', label: '1 day before' }] },
  { key: 'done', label: 'Done', type: 'checkbox', hint: 'Mark as completed' },
  { key: 'notes', label: 'Notes', type: 'textarea' },
];
export const newEvent = (p: Partial<CalEvent> = {}): CalEvent => ({ id: uid(), title: '', date: today(), time: '', endTime: '', kind: 'event', notes: '', done: false, remind: 10, notified: false, repeat: 'none', ...p });

export default function Calendar() {
  const toast = useToast();
  const [view, setView] = useState<'month' | 'week' | 'day'>(() => (matchMedia('(min-width: 768px)').matches ? 'month' : 'day'));
  const [cursor, setCursor] = useState(today());
  const [edit, setEdit] = useState<CalEvent | null>(null);
  const events = useLiveQuery(() => db.events.toArray(), []) ?? [];
  const tasks = useLiveQuery(() => db.tasks.toArray(), []) ?? [];
  const exams = useLiveQuery(() => db.exams.toArray(), []) ?? [];
  const goals = useLiveQuery(() => db.goals.toArray(), []) ?? [];
  const jobs = useLiveQuery(() => db.jobs.toArray(), []) ?? [];
  const c = parseYmd(cursor);

  const days = useMemo(() => {
    if (view === 'day') return [cursor];
    if (view === 'week') { const s = startOfWeek(c); return Array.from({ length: 7 }, (_, i) => addDays(ymd(s), i)); }
    const s = startOfWeek(new Date(c.getFullYear(), c.getMonth(), 1));
    return Array.from({ length: 42 }, (_, i) => addDays(ymd(s), i));
  }, [view, cursor]); // eslint-disable-line react-hooks/exhaustive-deps

  const itemsFor = (d: string): Item[] => {
    const out: Item[] = [];
    events.filter(e => occursOn(e, d)).forEach(e => out.push({ id: e.id + d, title: e.title, date: d, time: e.time, tone: KIND_TONE[e.kind], kind: e.kind, ref: e, done: e.done }));
    tasks.filter(t => t.date === d).forEach(t => out.push({ id: t.id, title: t.title, date: d, time: t.time, tone: 'green', kind: 'task', taskId: t.id, done: t.done }));
    // Derived dates (exams not yet added to calendar, goals, interviews)
    exams.forEach(e => ([['appStart', 'Opens'], ['lastDate', 'Last date'], ['examDate', 'Exam']] as const).forEach(([k, l]) => {
      if (e[k] === d && !events.some(x => x.id === `exam:${e.id}:${k}`)) out.push({ id: `${e.id}${k}`, title: `${l}: ${e.name}`, date: d, time: '', tone: k === 'examDate' ? 'red' : 'amber', kind: k === 'examDate' ? 'exam' : 'deadline' });
    }));
    goals.filter(g => g.targetDate === d).forEach(g => out.push({ id: g.id, title: `🎯 ${g.title}`, date: d, time: '', tone: 'violet', kind: 'goal' }));
    jobs.filter(j => j.interviewDate === d).forEach(j => out.push({ id: j.id, title: `Interview: ${j.company}`, date: d, time: '', tone: 'blue', kind: 'job' }));
    return out.sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
  };

  const move = (n: number) => {
    if (view === 'month') setCursor(ymd(new Date(c.getFullYear(), c.getMonth() + n, 1)));
    else setCursor(addDays(cursor, view === 'week' ? 7 * n : n));
  };
  const open = (it: Item) => {
    if (it.ref) setEdit({ ...it.ref, remind: String(it.ref.remind) as unknown as number });
    else if (it.taskId) db.tasks.update(it.taskId, { done: !it.done });
  };
  const title = view === 'month' ? c.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
    : view === 'week' ? `${fmtDate(days[0], { day: 'numeric', month: 'short' })} – ${fmtDate(days[6], { day: 'numeric', month: 'short', year: 'numeric' })}`
      : fmtDate(cursor, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const month = c.getMonth();

  return (
    <div>
      <PageHeader title="Calendar" subtitle="Events, study blocks, tasks, exam deadlines, goals and interviews in one place"
        actions={<button className="btn-primary" onClick={() => setEdit({ ...newEvent({ date: cursor }), remind: '10' as unknown as number })}><Plus size={16} />New event</button>} />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <button className="btn-icon" onClick={() => move(-1)} aria-label="Previous"><ChevronLeft size={18} /></button>
          <button className="btn-ghost !py-1.5" onClick={() => setCursor(today())}>Today</button>
          <button className="btn-icon" onClick={() => move(1)} aria-label="Next"><ChevronRight size={18} /></button>
        </div>
        <h2 className="min-w-0 flex-1 truncate text-lg font-semibold">{title}</h2>
        <Tabs value={view} onChange={setView} tabs={[{ value: 'month', label: 'Month' }, { value: 'week', label: 'Week' }, { value: 'day', label: 'Day' }]} />
      </div>

      {view === 'month' && (
        <div className="card overflow-hidden">
          <div className="grid grid-cols-7 border-b border-slate-200 text-center text-xs font-semibold text-slate-500 dark:border-white/10">
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => <div key={d} className="py-2">{d}</div>)}
          </div>
          <div className="grid grid-cols-7">
            {days.map(d => {
              const items = itemsFor(d), inMonth = parseYmd(d).getMonth() === month;
              return (
                <div key={d} onClick={() => { setCursor(d); if (!matchMedia('(min-width: 768px)').matches) setView('day'); }}
                  className={cx('min-h-16 cursor-pointer border-b border-r border-slate-100 p-1 transition hover:bg-slate-50 sm:min-h-28 sm:p-1.5 dark:border-white/5 dark:hover:bg-white/5', !inMonth && 'opacity-40', d === cursor && 'bg-brand-50/60 dark:bg-brand-500/10')}>
                  <div className={cx('mb-1 grid size-6 place-items-center rounded-full text-xs font-semibold', d === today() && 'bg-brand-600 text-white')}>{parseYmd(d).getDate()}</div>
                  <div className="hidden space-y-0.5 sm:block">
                    {items.slice(0, 3).map(it => (
                      <button key={it.id} onClick={e => { e.stopPropagation(); open(it); }} className={cx('chip block w-full truncate text-left', it.done && 'line-through opacity-60',
                        { brand: 'bg-brand-100 text-brand-700 dark:bg-brand-500/20 dark:text-brand-300', violet: 'bg-violet-100 text-violet-700 dark:bg-violet-500/20 dark:text-violet-300', red: 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300', amber: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300', blue: 'bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300', green: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300', slate: 'bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-300' }[it.tone])}>
                        {it.time && <b className="mr-1">{it.time}</b>}{it.title}
                      </button>))}
                    {items.length > 3 && <div className="muted px-1 text-[11px]">+{items.length - 3} more</div>}
                  </div>
                  {items.length > 0 && <div className="flex flex-wrap gap-0.5 sm:hidden">{items.slice(0, 4).map(it => <span key={it.id} className={cx('size-1.5 rounded-full', it.tone === 'red' ? 'bg-red-500' : it.tone === 'amber' ? 'bg-amber-500' : it.tone === 'green' ? 'bg-emerald-500' : 'bg-brand-500')} />)}</div>}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {view !== 'month' && (
        <div className={cx('grid gap-3', view === 'week' && 'sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7')}>
          {days.map(d => {
            const items = itemsFor(d);
            return (
              <Card key={d} title={<span className={cx(d === today() && 'text-brand-600 dark:text-brand-400')}>{fmtDate(d, { weekday: 'short', day: 'numeric', month: 'short' })}</span>}
                action={<button className="btn-icon !size-7" onClick={() => setEdit({ ...newEvent({ date: d }), remind: '10' as unknown as number })} aria-label="Add"><Plus size={14} /></button>}>
                {items.length ? <ul className="space-y-1.5">{items.map(it => (
                  <li key={it.id}><button onClick={() => open(it)} className={cx('flex w-full items-start gap-2 rounded-lg p-2 text-left text-sm transition hover:bg-slate-50 dark:hover:bg-white/5', it.done && 'opacity-50 line-through')}>
                    <span className="muted w-11 shrink-0 text-xs font-semibold">{it.time || 'All day'}</span>
                    <span className="min-w-0 flex-1 break-words">{it.title}</span>
                    <Badge tone={it.tone}>{it.kind}</Badge>
                  </button></li>))}</ul> : <p className="muted py-3 text-center text-sm">Free</p>}
                {view === 'day' && <QuickAdd date={d} />}
              </Card>
            );
          })}
        </div>
      )}

      {edit && <EditModal open title={events.some(e => e.id === edit.id) ? 'Edit event' : 'New event'} fields={FIELDS} initial={edit as unknown as Record<string, unknown>} onClose={() => setEdit(null)}
        onSave={async v => { const e = v as unknown as CalEvent; await db.events.put({ ...e, remind: Number(e.remind), notified: false }); toast('Saved'); }}
        onDelete={events.some(e => e.id === edit.id) ? async () => { const e = events.find(x => x.id === edit.id)!; await db.events.delete(e.id); toast('Deleted', { action: { label: 'Undo', fn: () => db.events.put(e) } }); } : undefined} />}
    </div>
  );
}

function QuickAdd({ date }: { date: string }) {
  const [t, setT] = useState('');
  return (
    <form className="mt-3 flex gap-2" onSubmit={async e => { e.preventDefault(); if (!t.trim()) return; await db.tasks.add(newTask({ title: t.trim(), date })); setT(''); }}>
      <input className="input" value={t} onChange={e => setT(e.target.value)} placeholder="Quick task for this day…" />
      <button className="btn-ghost"><Plus size={16} /></button>
    </form>
  );
}
