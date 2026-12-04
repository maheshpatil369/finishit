import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useSearchParams } from 'react-router-dom';
import { Plus, Trash2, Pencil, ListChecks, BellRing, Sparkles } from 'lucide-react';
import { db, uid, type Task, type Priority } from '../lib/db';
import { today, toMin, nowMin, fmtDate, addDays } from '../lib/dates';
import { parseQuick } from '../lib/quickadd';
import { rankTasks } from '../lib/notify';
import { askNotificationPermission } from '../lib/runtime';
import { useSettings, useTick } from '../lib/hooks';
import { Badge, Card, EditModal, Empty, PageHeader, Progress, Tabs, cx, useToast, type FieldSpec } from '../components/ui';

const PRI_TONE = { high: 'red', med: 'amber', low: 'blue', '': 'slate' } as const;
const PRI_LABEL: Record<string, string> = { high: 'High', med: 'Medium', low: 'Low' };
const FIELDS: FieldSpec[] = [
  { key: 'title', label: 'Title', required: true, span: 2 },
  { key: 'date', label: 'Date', type: 'date' },
  { key: 'time', label: 'Time', type: 'time' },
  { key: 'priority', label: 'Priority', type: 'select', options: [{ value: '', label: 'None' }, { value: 'high', label: 'High' }, { value: 'med', label: 'Medium' }, { value: 'low', label: 'Low' }] },
  { key: 'category', label: 'Category', placeholder: 'study, personal, job…' },
];

export function newTask(p: Partial<Task>): Task {
  return { id: uid(), title: '', date: today(), time: '', priority: '', category: '', done: false, doneAt: null, carried: 0, created: Date.now(), notified: false, preNotified: false, snoozeUntil: null, ...p };
}

export default function Tasks() {
  useTick();
  const [settings] = useSettings();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [filter, setFilter] = useState<'today' | 'upcoming' | 'done' | 'all'>('today');
  const [edit, setEdit] = useState<Task | null>(null);
  const t = today();
  const all = useLiveQuery(() => db.tasks.toArray(), []) ?? [];

  useEffect(() => { if (params.get('add')) { input.current?.focus(); setParams({}, { replace: true }); } }, [params, setParams]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.key === 'n' || e.key === '/') && !(e.target as HTMLElement).closest('input,textarea,select')) { e.preventDefault(); input.current?.focus(); } };
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  }, []);

  const todays = all.filter(x => x.date === t);
  const pending = todays.filter(x => !x.done);
  const list = useMemo(() => {
    if (filter === 'today') return [...rankTasks(todays.filter(x => !x.done)), ...todays.filter(x => x.done)];
    if (filter === 'upcoming') return all.filter(x => x.date > t && !x.done).sort((a, b) => a.date.localeCompare(b.date) || (a.time || '99').localeCompare(b.time || '99'));
    if (filter === 'done') return all.filter(x => x.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
    return [...all].sort((a, b) => a.date.localeCompare(b.date));
  }, [all, filter, t]); // eslint-disable-line react-hooks/exhaustive-deps

  const parsed = text.trim() ? parseQuick(text) : null;
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!parsed) return;
    if (all.some(x => !x.done && x.date === parsed.date && x.title.toLowerCase() === parsed.title.toLowerCase()) && !confirm(`“${parsed.title}” is already on that day. Add again?`)) return;
    await db.tasks.add(newTask(parsed));
    setText('');
    if (parsed.time && settings.notifications && 'Notification' in window && Notification.permission === 'default') askNotificationPermission();
    toast(`Added “${parsed.title}”${parsed.date !== t ? ` for ${fmtDate(parsed.date, { weekday: 'short', day: 'numeric', month: 'short' })}` : ''}`);
  };
  const toggle = (x: Task) => {
    db.tasks.update(x.id, { done: !x.done, doneAt: x.done ? null : Date.now() });
    if (!x.done && settings.vibrate) navigator.vibrate?.(25);
    if (!x.done && pending.length === 1 && x.date === t) toast('🎉 All tasks done for today!');
  };
  const remove = async (x: Task) => { await db.tasks.delete(x.id); toast(`Deleted “${x.title}”`, { action: { label: 'Undo', fn: () => db.tasks.put(x) } }); };
  const clearDone = async () => {
    const done = all.filter(x => x.done);
    await db.tasks.bulkDelete(done.map(x => x.id));
    toast(`Cleared ${done.length} completed`, { action: { label: 'Undo', fn: () => db.tasks.bulkPut(done) } });
  };
  const pct = todays.length ? (todays.length - pending.length) / todays.length * 100 : 0;

  return (
    <div>
      <PageHeader title="Tasks" subtitle={`${fmtDate(t, { weekday: 'long', day: 'numeric', month: 'long' })} · unfinished tasks carry over automatically`}
        actions={all.some(x => x.done) && <button className="btn-ghost" onClick={clearDone}>Clear completed</button>} />

      <div className="grid gap-5 lg:grid-cols-[1fr_300px]">
        <div className="space-y-4">
          <form onSubmit={add} className="card p-3 sm:p-4">
            <div className="flex gap-2">
              <input ref={input} className="input flex-1" value={text} onChange={e => setText(e.target.value)} maxLength={200} enterKeyHint="done"
                placeholder="e.g. Submit AFCAT form tomorrow at 10am !high #exam" aria-label="New task" />
              <button className="btn-primary" disabled={!parsed}><Plus size={16} /><span className="hidden sm:inline">Add</span></button>
            </div>
            <p className="muted mt-2 flex flex-wrap items-center gap-1.5 text-xs">
              {parsed && (parsed.time || parsed.priority || parsed.date !== t || parsed.category) ? (<>
                <Sparkles size={12} className="text-brand-500" /> “{parsed.title}”
                {parsed.date !== t && <Badge tone="violet">{fmtDate(parsed.date, { weekday: 'short', day: 'numeric', month: 'short' })}</Badge>}
                {parsed.time && <Badge tone="blue">⏰ {parsed.time}</Badge>}
                {parsed.priority && <Badge tone={PRI_TONE[parsed.priority]}>{PRI_LABEL[parsed.priority]}</Badge>}
                {parsed.category && <Badge>#{parsed.category}</Badge>}
              </>) : <>Smart add: “tomorrow”, “fri”, “at 5pm”, “in 30m”, “!high” / “!!”, “#category”. Press <kbd className="rounded bg-slate-200 px-1 dark:bg-white/10">N</kbd> to focus.</>}
            </p>
          </form>

          <Tabs value={filter} onChange={setFilter} tabs={[
            { value: 'today', label: `Today (${pending.length})` },
            { value: 'upcoming', label: `Upcoming (${all.filter(x => x.date > t && !x.done).length})` },
            { value: 'done', label: 'Done' }, { value: 'all', label: 'All' }]} />

          <ul className="space-y-2">
            {list.map(x => <TaskRow key={x.id} t={x} showDate={filter !== 'today'} onToggle={() => toggle(x)} onEdit={() => setEdit(x)} onDelete={() => remove(x)} />)}
          </ul>
          {!list.length && <Card><Empty icon={<ListChecks />} title={filter === 'today' ? 'Nothing planned for today' : 'Nothing here'}>Add what you’ll finish today. Unfinished tasks move to tomorrow with a “carried over” badge.</Empty></Card>}
        </div>

        <div className="space-y-4">
          <Card title="Today’s progress">
            <div className="mb-2 flex items-baseline justify-between"><span className="text-3xl font-bold">{Math.round(pct)}%</span><span className="muted text-sm">{todays.length - pending.length}/{todays.length} done</span></div>
            <Progress value={pct} tone="green" />
            {pending.some(x => x.carried) && <p className="mt-3 text-sm font-medium text-amber-600 dark:text-amber-400">⚠ {pending.filter(x => x.carried).length} carried over — finish these first.</p>}
          </Card>
          <Card title="Reminders">
            <p className="muted text-sm">Tasks with a time notify you{settings.leadMinutes ? ` ${settings.leadMinutes} min before and` : ''} when due. Notifications have <b>Done</b> and <b>Snooze</b> buttons.</p>
            {'Notification' in window && Notification.permission !== 'granted' && (
              <button className="btn-primary mt-3 w-full" onClick={async () => toast((await askNotificationPermission()) ? 'Notifications enabled' : 'Permission blocked — allow it in site settings', { tone: Notification.permission === 'granted' ? 'ok' : 'err' })}><BellRing size={16} />Enable notifications</button>
            )}
          </Card>
        </div>
      </div>

      {edit && <EditModal open title="Edit task" fields={FIELDS} initial={edit as unknown as Record<string, unknown>} onClose={() => setEdit(null)} onDelete={() => remove(edit)}
        onSave={v => { const changed = v.time !== edit.time || v.date !== edit.date; return void db.tasks.update(edit.id, { ...(v as unknown as Task), ...(changed ? { notified: false, preNotified: false, snoozeUntil: null } : {}) }); }} />}
    </div>
  );
}

export function TaskRow({ t, onToggle, onEdit, onDelete, showDate }: { t: Task; onToggle: () => void; onEdit?: () => void; onDelete?: () => void; showDate?: boolean }) {
  const diff = t.time && t.date === today() ? toMin(t.time) - nowMin() : null;
  return (
    <li className={cx('card group flex items-center gap-3 border-l-4 p-3 transition hover:shadow-md', t.done && 'opacity-60',
      { high: 'border-l-red-500', med: 'border-l-amber-500', low: 'border-l-sky-500', '': 'border-l-transparent' }[t.priority as Priority])}>
      <input type="checkbox" checked={t.done} onChange={onToggle} aria-label="Mark done" className="size-5 shrink-0 cursor-pointer accent-emerald-500" />
      <button className="min-w-0 flex-1 text-left" onClick={onEdit}>
        <div className={cx('break-words font-medium', t.done && 'line-through')}>{t.title}</div>
        <div className="mt-1 flex flex-wrap gap-1.5 text-xs">
          {t.carried > 0 && !t.done && <Badge tone="red">Carried ×{t.carried}</Badge>}
          {showDate && <Badge tone="violet">{t.date === today() ? 'Today' : t.date === addDays(today(), 1) ? 'Tomorrow' : fmtDate(t.date, { weekday: 'short', day: 'numeric', month: 'short' })}</Badge>}
          {t.time && <Badge tone="blue">⏰ {t.time}</Badge>}
          {diff !== null && !t.done && (diff < 0 ? <Badge tone="red">Late</Badge> : diff <= 60 ? <Badge tone="amber">in {diff} min</Badge> : null)}
          {t.priority && <Badge tone={PRI_TONE[t.priority]}>{PRI_LABEL[t.priority]}</Badge>}
          {t.category && <Badge>#{t.category}</Badge>}
          {t.snoozeUntil && !t.done && <Badge>💤 {new Date(t.snoozeUntil).toTimeString().slice(0, 5)}</Badge>}
        </div>
      </button>
      {onEdit && <button className="btn-icon opacity-100 lg:opacity-0 lg:group-hover:opacity-100" onClick={onEdit} aria-label="Edit"><Pencil size={16} /></button>}
      {onDelete && <button className="btn-icon opacity-100 hover:!text-red-500 lg:opacity-0 lg:group-hover:opacity-100" onClick={onDelete} aria-label="Delete"><Trash2 size={16} /></button>}
    </li>
  );
}
