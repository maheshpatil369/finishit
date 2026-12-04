import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Plus, FlaskConical, Trash2, ArrowLeft, Link2, X, History } from 'lucide-react';
import { db, uid, type Research as R } from '../lib/db';
import { Badge, Empty, PageHeader, Progress, SearchBox, Tabs, cx, linkify, useDebounced, useToast } from '../components/ui';

const STATUSES: R['status'][] = ['Idea', 'Active', 'Paused', 'Done'];
const TONE = { Idea: 'slate', Active: 'brand', Paused: 'amber', Done: 'green' } as const;

export default function Research() {
  const toast = useToast();
  const items = useLiveQuery(() => db.research.toArray(), []) ?? [];
  const [sel, setSel] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [st, setSt] = useState<'all' | R['status']>('all');
  const list = items.filter(r => (st === 'all' || r.status === st) && (!q || (r.topic + r.summary + r.findings + r.tags.join(' ')).toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => b.updated - a.updated);
  const current = items.find(r => r.id === sel);

  const create = async () => {
    const r: R = { id: uid(), topic: 'New research topic', status: 'Idea', summary: '', findings: '', links: [], progress: 0, tags: [], created: Date.now(), updated: Date.now(), history: [{ at: Date.now(), text: 'Created' }] };
    await db.research.add(r); setSel(r.id);
  };

  return (
    <div>
      <PageHeader title="Research Center" subtitle="Topics, findings, resources and a timeline of your progress" actions={<button className="btn-primary" onClick={create}><Plus size={16} />New topic</button>} />
      <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
        <div className={cx('space-y-3', current && 'hidden lg:block')}>
          <SearchBox value={q} onChange={setQ} />
          <Tabs value={st} onChange={setSt} tabs={[{ value: 'all', label: `All (${items.length})` }, ...STATUSES.map(s => ({ value: s, label: `${s} (${items.filter(i => i.status === s).length})` }))]} />
          <ul className="space-y-2">{list.map(r => (
            <li key={r.id}><button onClick={() => setSel(r.id)} className={cx('card w-full p-3 text-left transition hover:shadow-md', sel === r.id && 'ring-2 ring-brand-500')}>
              <div className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate font-semibold">{r.topic}</span><Badge tone={TONE[r.status]}>{r.status}</Badge></div>
              <p className="muted mt-1 line-clamp-2 text-xs">{r.summary || 'No summary yet'}</p>
              <Progress value={r.progress} className="mt-2 !h-1.5" tone={r.progress >= 100 ? 'green' : 'brand'} />
            </button></li>))}
          </ul>
          {!list.length && <Empty icon={<FlaskConical />} title="No research yet">Track what you’re exploring — e.g. “RAG evaluation”, “Postgres indexing”.</Empty>}
        </div>
        <div className={cx(!current && 'hidden lg:block')}>
          {current ? <Detail key={current.id} r={current} onBack={() => setSel(null)} onDelete={async () => { await db.research.delete(current.id); setSel(null); toast('Deleted', { action: { label: 'Undo', fn: () => db.research.put(current) } }); }} />
            : <div className="card grid min-h-80 place-items-center"><Empty icon={<FlaskConical />} title="Pick a topic" /></div>}
        </div>
      </div>
    </div>
  );
}

function Detail({ r, onBack, onDelete }: { r: R; onBack: () => void; onDelete: () => void }) {
  const [v, setV] = useState(r);
  const [link, setLink] = useState('');
  const [log, setLog] = useState('');
  const d = useDebounced(v, 400);
  useEffect(() => { if (d !== r) db.research.put({ ...d, updated: Date.now() }); }, [d]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (p: Partial<R>, hist?: string) => setV(x => ({ ...x, ...p, history: hist ? [{ at: Date.now(), text: hist }, ...x.history] : x.history }));

  return (
    <div className="card animate-in space-y-4 p-4 sm:p-5">
      <div className="flex items-center gap-2">
        <button className="btn-icon lg:hidden" onClick={onBack} aria-label="Back"><ArrowLeft size={18} /></button>
        <input className="min-w-0 flex-1 bg-transparent text-xl font-bold outline-none" value={v.topic} onChange={e => set({ topic: e.target.value })} />
        <button className="btn-icon hover:!text-red-500" onClick={onDelete} aria-label="Delete"><Trash2 size={17} /></button>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div><label className="label">Status</label><select className="input" value={v.status} onChange={e => set({ status: e.target.value as R['status'] }, `Status → ${e.target.value}`)}>{STATUSES.map(s => <option key={s}>{s}</option>)}</select></div>
        <div className="sm:col-span-2"><label className="label">Progress · {v.progress}%</label><input type="range" min={0} max={100} step={5} className="w-full accent-brand-600" value={v.progress}
          onChange={e => set({ progress: +e.target.value })} onMouseUp={() => set({}, `Progress ${v.progress}%`)} onTouchEnd={() => set({}, `Progress ${v.progress}%`)} /></div>
      </div>
      <div><label className="label">Tags</label><input className="input" value={v.tags.join(', ')} onChange={e => set({ tags: e.target.value.split(',').map(s => s.trim()).filter(Boolean) })} placeholder="ai, databases" /></div>
      <div><label className="label">Summary</label><textarea className="input min-h-20" value={v.summary} onChange={e => set({ summary: e.target.value })} placeholder="One-paragraph summary of what you know so far" /></div>
      <div><label className="label">Findings</label><textarea className="input min-h-40 font-mono" value={v.findings} onChange={e => set({ findings: e.target.value })} placeholder="- finding 1&#10;- finding 2" /></div>
      <div>
        <label className="label">Resources & links</label>
        <ul className="mb-2 space-y-1">{v.links.map((l, i) => (
          <li key={i} className="flex items-center gap-2 text-sm"><Link2 size={14} className="shrink-0 text-slate-400" /><span className="min-w-0 flex-1 break-all">{linkify(l)}</span>
            <button className="btn-icon !size-7" onClick={() => set({ links: v.links.filter((_, j) => j !== i) })} aria-label="Remove"><X size={14} /></button></li>))}</ul>
        <form className="flex gap-2" onSubmit={e => { e.preventDefault(); if (link.trim()) { set({ links: [...v.links, link.trim()] }, `Added resource`); setLink(''); } }}>
          <input className="input" value={link} onChange={e => setLink(e.target.value)} placeholder="https://… or book/paper title" /><button className="btn-ghost">Add</button>
        </form>
      </div>
      <div>
        <label className="label flex items-center gap-1"><History size={13} />Research log</label>
        <form className="mb-2 flex gap-2" onSubmit={e => { e.preventDefault(); if (log.trim()) { set({}, log.trim()); setLog(''); } }}>
          <input className="input" value={log} onChange={e => setLog(e.target.value)} placeholder="What did you learn / do today?" /><button className="btn-ghost">Log</button>
        </form>
        <ol className="relative space-y-2 border-l border-slate-200 pl-4 dark:border-white/10">
          {v.history.slice(0, 30).map((h, i) => <li key={i} className="text-sm"><span className="absolute -left-1.5 mt-1.5 size-3 rounded-full bg-brand-500" /><span className="muted mr-2 text-xs">{new Date(h.at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>{h.text}</li>)}
        </ol>
      </div>
    </div>
  );
}
