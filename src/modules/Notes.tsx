import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Plus, Pin, PinOff, Trash2, ArrowLeft, Eye, Pencil, NotebookPen, Copy } from 'lucide-react';
import { db, uid, type Note } from '../lib/db';
import { Badge, Empty, PageHeader, SearchBox, cx, linkify, useDebounced, useToast } from '../components/ui';

export const NOTE_CATS = ['Thoughts', 'Ideas', 'Coding', 'Snippets', 'Research', 'Links', 'Plans', 'Personal', 'Career plan'];

/* Lightweight renderer: ``` fenced code ```, # headings, - bullets, links. */
export function RichText({ text }: { text: string }) {
  const parts = text.split(/```(\w*)\n?([\s\S]*?)```/g);
  const out: React.ReactNode[] = [];
  for (let i = 0; i < parts.length; i += 3) {
    out.push(...parts[i].split('\n').map((line, j) => {
      const k = `${i}-${j}`;
      if (/^#{1,3}\s/.test(line)) return <h4 key={k} className="mt-3 font-bold">{line.replace(/^#+\s/, '')}</h4>;
      if (/^\s*[-•*]\s/.test(line)) return <li key={k} className="ml-5 list-disc">{linkify(line.replace(/^\s*[-•*]\s/, ''))}</li>;
      return line.trim() ? <p key={k} className="break-words">{linkify(line)}</p> : <div key={k} className="h-2" />;
    }));
    if (parts[i + 2] !== undefined) out.push(
      <pre key={'c' + i} className="scroll-thin my-2 overflow-x-auto rounded-xl bg-slate-900 p-3 text-xs text-slate-100"><code>{parts[i + 2]}</code></pre>);
  }
  return <div className="space-y-1 text-sm leading-relaxed">{out}</div>;
}

export default function Notes() {
  const toast = useToast();
  const notes = useLiveQuery(() => db.notes.toArray(), []) ?? [];
  const [sel, setSel] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [tag, setTag] = useState('');
  const dq = useDebounced(q);

  const allTags = useMemo(() => [...new Set(notes.flatMap(n => n.tags))].filter(Boolean).sort(), [notes]);
  const cats = [...new Set([...NOTE_CATS, ...notes.map(n => n.category)])].filter(Boolean);
  const list = notes.filter(n => (!cat || n.category === cat) && (!tag || n.tags.includes(tag)) &&
    (!dq || (n.title + ' ' + n.body + ' ' + n.tags.join(' ')).toLowerCase().includes(dq.toLowerCase())))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated - a.updated);
  const current = notes.find(n => n.id === sel) || null;

  const create = async () => {
    const n: Note = { id: uid(), title: '', body: '', category: cat || 'Thoughts', tags: tag ? [tag] : [], pinned: false, created: Date.now(), updated: Date.now() };
    await db.notes.add(n); setSel(n.id);
  };
  const remove = async (n: Note) => { await db.notes.delete(n.id); setSel(null); toast('Note deleted', { action: { label: 'Undo', fn: () => db.notes.put(n) } }); };

  return (
    <div>
      <PageHeader title="Smart Notepad" subtitle={`${notes.length} notes · thoughts, ideas, code snippets, links, plans`} actions={<button className="btn-primary" onClick={create}><Plus size={16} />New note</button>} />
      <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
        <div className={cx('space-y-3', current && 'hidden lg:block')}>
          <SearchBox value={q} onChange={setQ} placeholder="Search everything…" />
          <div className="scroll-thin flex gap-1.5 overflow-x-auto pb-1">
            <button onClick={() => setCat('')} className={cx('chip shrink-0 !px-3 !py-1', !cat ? 'bg-brand-600 text-white' : 'bg-slate-100 dark:bg-white/10')}>All</button>
            {cats.map(c => <button key={c} onClick={() => setCat(cat === c ? '' : c)} className={cx('chip shrink-0 !px-3 !py-1', cat === c ? 'bg-brand-600 text-white' : 'bg-slate-100 dark:bg-white/10')}>{c} <span className="opacity-60">{notes.filter(n => n.category === c).length}</span></button>)}
          </div>
          {allTags.length > 0 && <div className="flex flex-wrap gap-1">{allTags.slice(0, 20).map(t => <button key={t} onClick={() => setTag(tag === t ? '' : t)} className={cx('chip', tag === t ? 'bg-violet-600 text-white' : 'bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300')}>#{t}</button>)}</div>}
          <ul className="scroll-thin space-y-2 lg:max-h-[calc(100dvh-300px)] lg:overflow-y-auto lg:pr-1">
            {list.map(n => (
              <li key={n.id}><button onClick={() => setSel(n.id)} className={cx('card w-full p-3 text-left transition hover:shadow-md', sel === n.id && 'ring-2 ring-brand-500')}>
                <div className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate font-semibold">{n.title || 'Untitled'}</span>{n.pinned && <Pin size={14} className="shrink-0 text-brand-500" />}</div>
                <p className="muted mt-0.5 line-clamp-2 text-xs">{n.body.slice(0, 160) || 'Empty note'}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-1"><Badge tone="brand">{n.category}</Badge>{n.tags.slice(0, 3).map(t => <Badge key={t}>#{t}</Badge>)}<span className="muted ml-auto text-[11px]">{new Date(n.updated).toLocaleDateString()}</span></div>
              </button></li>))}
          </ul>
          {!list.length && <Empty icon={<NotebookPen />} title={notes.length ? 'No matches' : 'No notes yet'}>Capture an idea, a snippet or a link.</Empty>}
        </div>
        <div className={cx(!current && 'hidden lg:block')}>
          {current ? <Editor key={current.id} note={current} cats={cats} onBack={() => setSel(null)} onDelete={() => remove(current)} />
            : <div className="card grid h-full min-h-80 place-items-center"><Empty icon={<NotebookPen />} title="Select or create a note">Supports <code>```code```</code>, # headings, - bullets and clickable links.</Empty></div>}
        </div>
      </div>
    </div>
  );
}

function Editor({ note, cats, onBack, onDelete }: { note: Note; cats: string[]; onBack: () => void; onDelete: () => void }) {
  const toast = useToast();
  const [n, setN] = useState(note);
  const [preview, setPreview] = useState(!!note.body && note.body.length > 400);
  const d = useDebounced(n, 400);
  useEffect(() => { if (d !== note) db.notes.update(d.id, { ...d, updated: Date.now() }); }, [d]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (p: Partial<Note>) => setN(x => ({ ...x, ...p }));
  return (
    <div className="card animate-in flex min-h-[70dvh] flex-col p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center gap-1">
        <button className="btn-icon lg:hidden" onClick={onBack} aria-label="Back"><ArrowLeft size={18} /></button>
        <select className="input w-auto !py-1.5" value={n.category} onChange={e => set({ category: e.target.value })}>{cats.map(c => <option key={c}>{c}</option>)}</select>
        <div className="ml-auto flex gap-1">
          <button className="btn-icon" onClick={() => setPreview(!preview)} title={preview ? 'Edit' : 'Preview'}>{preview ? <Pencil size={17} /> : <Eye size={17} />}</button>
          <button className="btn-icon" onClick={() => { navigator.clipboard?.writeText(n.body); toast('Copied'); }} title="Copy"><Copy size={17} /></button>
          <button className="btn-icon" onClick={() => set({ pinned: !n.pinned })} title={n.pinned ? 'Unpin' : 'Pin'}>{n.pinned ? <PinOff size={17} /> : <Pin size={17} />}</button>
          <button className="btn-icon hover:!text-red-500" onClick={onDelete} title="Delete"><Trash2 size={17} /></button>
        </div>
      </div>
      <input className="mb-2 w-full bg-transparent text-xl font-bold outline-none" placeholder="Title" value={n.title} onChange={e => set({ title: e.target.value })} autoFocus={!n.title} />
      <input className="input mb-3 !py-1.5" placeholder="tags, comma, separated" value={n.tags.join(', ')} onChange={e => set({ tags: e.target.value.split(',').map(s => s.trim().toLowerCase()).filter(Boolean) })} />
      {preview ? <div className="flex-1 overflow-y-auto"><RichText text={n.body} /></div>
        : <textarea className="min-h-80 w-full flex-1 resize-none bg-transparent font-mono text-sm leading-relaxed outline-none" placeholder="Write anything… ```code``` blocks, # headings, - bullets, links" value={n.body} onChange={e => set({ body: e.target.value })} />}
      <p className="muted mt-2 text-right text-[11px]">Autosaved · {n.body.split(/\s+/).filter(Boolean).length} words</p>
    </div>
  );
}
