import { useState } from 'react';
import { Plus, ListChecks, CalendarDays, NotebookPen, Code2 } from 'lucide-react';
import { db, uid } from '../lib/db';
import { today, fmtDate } from '../lib/dates';
import { parseQuick } from '../lib/quickadd';
import { newTask } from '../modules/Tasks';
import { newEvent } from '../modules/Calendar';
import { newProblem } from '../modules/Dsa';
import { Modal, cx, useToast } from './ui';

type Kind = 'task' | 'event' | 'note' | 'dsa';
const KINDS: { k: Kind; label: string; icon: typeof Plus }[] = [
  { k: 'task', label: 'Task', icon: ListChecks }, { k: 'event', label: 'Event', icon: CalendarDays },
  { k: 'dsa', label: 'DSA', icon: Code2 }, { k: 'note', label: 'Note', icon: NotebookPen },
];

/* One big button on mobile → one simple sheet to capture anything. */
export default function QuickAdd() {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>('task');
  const [text, setText] = useState('');
  const [date, setDate] = useState(today());
  const [time, setTime] = useState('');
  const [diff, setDiff] = useState<'Easy' | 'Medium' | 'Hard'>('Medium');
  const p = kind === 'task' && text.trim() ? parseQuick(text) : null;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    if (kind === 'task') await db.tasks.add(newTask(p!));
    if (kind === 'event') await db.events.add(newEvent({ title: t, date, time, remind: time ? 10 : 0 }));
    if (kind === 'dsa') await db.dsa.add(newProblem({ name: t, difficulty: diff, nextRevision: '' }));
    if (kind === 'note') await db.notes.add({ id: uid(), title: t.split('\n')[0].slice(0, 80), body: t, category: 'Thoughts', tags: [], pinned: false, created: Date.now(), updated: Date.now() });
    toast(`${KINDS.find(x => x.k === kind)!.label} saved`);
    setText(''); setTime(''); setOpen(false);
  };

  return (
    <>
      <button onClick={() => setOpen(true)} aria-label="Quick add"
        className="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] right-4 z-30 grid size-14 place-items-center rounded-full bg-brand-600 text-white shadow-xl shadow-brand-600/40 transition active:scale-90 lg:bottom-6 lg:right-6">
        <Plus size={28} />
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Add">
        <div className="mb-4 grid grid-cols-4 gap-2">
          {KINDS.map(({ k, label, icon: I }) => (
            <button key={k} type="button" onClick={() => setKind(k)} className={cx('flex flex-col items-center gap-1 rounded-2xl py-3 text-xs font-semibold transition', kind === k ? 'bg-brand-600 text-white' : 'bg-slate-100 dark:bg-white/5')}>
              <I size={22} />{label}
            </button>))}
        </div>
        <form onSubmit={save} className="space-y-3">
          {kind === 'note'
            ? <textarea autoFocus className="input min-h-36 text-base" value={text} onChange={e => setText(e.target.value)} placeholder="Write your thought, idea or link…" />
            : <input autoFocus className="input !py-3 text-base" value={text} onChange={e => setText(e.target.value)}
                placeholder={kind === 'task' ? 'e.g. Apply to Zoho tomorrow 6pm !high' : kind === 'event' ? 'Event name' : 'Problem name (e.g. Two Sum)'} />}
          {kind === 'task' && <p className="muted text-xs">{p && (p.time || p.date !== today() || p.priority) ? `→ ${p.title} · ${fmtDate(p.date, { weekday: 'short', day: 'numeric', month: 'short' })}${p.time ? ' · ' + p.time : ''}${p.priority ? ' · ' + p.priority : ''}` : 'Write naturally: “tomorrow”, “at 5pm”, “!high”.'}</p>}
          {kind === 'event' && <div className="grid grid-cols-2 gap-2"><input type="date" className="input !py-3" value={date} onChange={e => setDate(e.target.value)} /><input type="time" className="input !py-3" value={time} onChange={e => setTime(e.target.value)} /></div>}
          {kind === 'dsa' && <div className="grid grid-cols-3 gap-2">{(['Easy', 'Medium', 'Hard'] as const).map(d => <button type="button" key={d} onClick={() => setDiff(d)} className={cx('btn', diff === d ? (d === 'Easy' ? 'bg-emerald-600 text-white' : d === 'Medium' ? 'bg-amber-500 text-white' : 'bg-red-600 text-white') : 'btn-ghost')}>{d}</button>)}</div>}
          <button className="btn-primary w-full !py-3 text-base" disabled={!text.trim()}>Save</button>
        </form>
      </Modal>
    </>
  );
}
