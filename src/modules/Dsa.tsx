import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Plus, Flame, Target, Trophy, RotateCcw, ExternalLink, Code2, Download } from 'lucide-react';
import { db, uid, type DsaProblem, type DsaTopic } from '../lib/db';
import { today, addDays, fmtDate, daysLeft, parseYmd } from '../lib/dates';
import { solvedByDay, streak, bestStreak, lastNDays } from '../lib/stats';
import { exportRowsToFile } from '../lib/importer';
import { useSettings } from '../lib/hooks';
import { Badge, Card, EditModal, Empty, PageHeader, Progress, Ring, SearchBox, Stat, Tabs, cx, useToast, type FieldSpec } from '../components/ui';

const REV = [3, 7, 21]; // spaced repetition intervals
const DIFF_TONE = { Easy: 'green', Medium: 'amber', Hard: 'red' } as const;

export const newProblem = (p: Partial<DsaProblem> = {}): DsaProblem => ({
  id: uid(), date: today(), name: '', link: '', topic: '', difficulty: 'Medium', pattern: '', status: 'solved', solvedAlone: true, timeTaken: 30,
  confidence: 3, solution: '', notes: '', nextRevision: '', revisionStage: 0, created: Date.now(), ...p,
});

export default function Dsa() {
  const [settings] = useSettings();
  const toast = useToast();
  const target = settings.dsaDailyTarget || 2;
  const problems = useLiveQuery(() => db.dsa.toArray(), []) ?? [];
  const topics = useLiveQuery(() => db.dsaTopics.orderBy('order').toArray(), []) ?? [];
  const [tab, setTab] = useState<'problems' | 'revise' | 'roadmap'>('problems');
  const [edit, setEdit] = useState<DsaProblem | null>(null);
  const [q, setQ] = useState('');
  const [fStatus, setFStatus] = useState('');
  const [fDiff, setFDiff] = useState('');
  const [fTopic, setFTopic] = useState('');
  const t = today();

  const byDay = useMemo(() => solvedByDay(problems), [problems]);
  const solvedToday = byDay.get(t) || 0;
  const cur = streak(byDay, target), best = bestStreak(byDay, target);
  const solved = problems.filter(p => p.status === 'solved');
  const goal = topics.reduce((s, x) => s + (x.target || 0), 0) || 170;
  const due = problems.filter(p => p.nextRevision && p.nextRevision <= t).sort((a, b) => a.nextRevision.localeCompare(b.nextRevision));
  const topicNames = [...new Set([...topics.map(x => x.topic), ...problems.map(p => p.topic)].filter(Boolean))];

  const fields: FieldSpec[] = [
    { key: 'name', label: 'Problem', required: true, span: 2, placeholder: 'Two Sum' },
    { key: 'link', label: 'Link', type: 'url', span: 2, placeholder: 'https://leetcode.com/problems/…' },
    { key: 'topic', label: 'Topic', type: 'select', options: ['', ...topicNames] },
    { key: 'difficulty', label: 'Difficulty', type: 'select', options: ['Easy', 'Medium', 'Hard'] },
    { key: 'status', label: 'Status', type: 'select', options: [{ value: 'solved', label: 'Solved' }, { value: 'unsolved', label: 'Unsolved / attempted' }, { value: 'revise', label: 'Needs revision' }] },
    { key: 'pattern', label: 'Pattern', placeholder: 'Sliding window, two pointers…' },
    { key: 'date', label: 'Date', type: 'date' },
    { key: 'timeTaken', label: 'Time taken (min)', type: 'number', min: 0 },
    { key: 'confidence', label: 'Confidence (1–5)', type: 'number', min: 1, max: 5 },
    { key: 'solvedAlone', label: 'Solved without help', type: 'checkbox', hint: 'Solved without hints / editorial' },
    { key: 'solution', label: 'Solution (code)', type: 'textarea', placeholder: '// your C++ solution' },
    { key: 'notes', label: 'Notes / key insight', type: 'textarea' },
  ];

  const save = async (v: DsaProblem) => {
    const prev = problems.find(p => p.id === v.id);
    // New solved problem (or confidence ≤ 3 / needed help) → schedule spaced revision.
    if (v.status === 'solved' && (!prev || prev.status !== 'solved') && !v.nextRevision) { v.nextRevision = addDays(v.date, REV[0]); v.revisionStage = 0; }
    if (v.status === 'revise' && !v.nextRevision) v.nextRevision = t;
    await db.dsa.put(v);
    if (!prev && v.status === 'solved') {
      const n = (byDay.get(v.date) || 0) + (v.date === t ? 1 : 0);
      toast(v.date === t && n === target ? `🔥 Daily target hit! ${cur + 1}-day streak` : `Saved “${v.name}”${v.date === t ? ` · ${n}/${target} today` : ''}`);
    }
  };
  const revised = async (p: DsaProblem, ok: boolean) => {
    const stage = ok ? p.revisionStage + 1 : 0;
    await db.dsa.update(p.id, { revisionStage: stage, nextRevision: stage >= REV.length ? '' : addDays(t, REV[stage]), confidence: Math.max(1, Math.min(5, p.confidence + (ok ? 1 : -1))) });
    toast(ok ? (stage >= REV.length ? 'Mastered — revision cycle complete ✅' : `Next revision in ${REV[stage]} days`) : 'Reset — revise again in 3 days');
  };

  const list = problems.filter(p => (!fStatus || p.status === fStatus) && (!fDiff || p.difficulty === fDiff) && (!fTopic || p.topic === fTopic) &&
    (!q || (p.name + p.pattern + p.notes + p.topic).toLowerCase().includes(q.toLowerCase()))).sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created);

  return (
    <div>
      <PageHeader title="DSA Coach" subtitle={`Exactly ${target} problems a day · spaced revision at +3, +7, +21 days`}
        actions={<>
          <button className="btn-ghost" onClick={() => exportRowsToFile(`dsa-${t}.xlsx`, [{ name: 'Problems', rows: problems as never }, { name: 'Topics', rows: topics as never }])}><Download size={16} />Export</button>
          <button className="btn-primary" onClick={() => setEdit(newProblem({ topic: fTopic }))}><Plus size={16} />Log problem</button>
        </>} />

      <div className="mb-5 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <div className="card animate-in col-span-2 flex items-center gap-4 p-4 xl:col-span-1">
          <Ring value={Math.min(100, solvedToday / target * 100)} label={`${solvedToday}/${target}`} sub="today" />
          <div>
            <div className="font-semibold">{solvedToday >= target ? 'Target done 🎉' : `${target - solvedToday} to go`}</div>
            <p className="muted text-xs">{solvedToday >= target ? 'Extra problems still count toward your total.' : 'Log each problem as you solve it.'}</p>
          </div>
        </div>
        <Stat icon={<Flame size={20} />} tone="amber" label="Current streak" value={`${cur} day${cur === 1 ? '' : 's'}`} hint={`Best: ${best}`} />
        <Stat icon={<Trophy size={20} />} tone="green" label="Total solved" value={`${solved.length} / ${goal}`} hint={`${Math.round(solved.length / goal * 100)}% of roadmap goal`} />
        <Stat icon={<RotateCcw size={20} />} tone={due.length ? 'red' : 'blue'} label="Revisions due" value={due.length} hint={due.length ? 'Revise before new problems' : 'All caught up'} />
      </div>

      <Card title="Last 16 weeks" className="mb-5"><Heatmap byDay={byDay} target={target} /></Card>

      <div className="mb-4"><Tabs value={tab} onChange={setTab} tabs={[{ value: 'problems', label: `Problems (${problems.length})` }, { value: 'revise', label: `Revise (${due.length})` }, { value: 'roadmap', label: `Topic roadmap (${topics.length})` }]} /></div>

      {tab === 'problems' && (<>
        <div className="mb-3 flex flex-wrap gap-2">
          <SearchBox value={q} onChange={setQ} placeholder="Search problems, patterns, notes…" />
          <select className="input w-auto" value={fStatus} onChange={e => setFStatus(e.target.value)}><option value="">All status</option><option value="solved">Solved</option><option value="unsolved">Unsolved</option><option value="revise">Revise</option></select>
          <select className="input w-auto" value={fDiff} onChange={e => setFDiff(e.target.value)}><option value="">All difficulty</option><option>Easy</option><option>Medium</option><option>Hard</option></select>
          <select className="input w-auto max-w-48" value={fTopic} onChange={e => setFTopic(e.target.value)}><option value="">All topics</option>{topicNames.map(x => <option key={x}>{x}</option>)}</select>
        </div>
        {list.length ? <div className="grid gap-2">{list.map(p => <ProblemRow key={p.id} p={p} onClick={() => setEdit(p)} />)}</div>
          : <Card><Empty icon={<Code2 />} title="No problems logged yet">Log today’s {target} problems. Each solved problem is scheduled for revision automatically.</Empty></Card>}
      </>)}

      {tab === 'revise' && (due.length ? (
        <div className="grid gap-2">{due.map(p => (
          <div key={p.id} className="card flex flex-wrap items-center gap-3 p-3">
            <div className="min-w-0 flex-1"><ProblemTitle p={p} /><div className="muted text-xs">Due {fmtDate(p.nextRevision)} · stage {p.revisionStage + 1}/{REV.length}</div></div>
            <button className="btn-ghost" onClick={() => revised(p, false)}>Struggled</button>
            <button className="btn-primary" onClick={() => revised(p, true)}>Revised ✓</button>
          </div>))}
        </div>) : <Card><Empty icon={<RotateCcw />} title="No revisions due">Solved problems come back after 3, 7 and 21 days.</Empty></Card>)}

      {tab === 'roadmap' && (topics.length ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{topics.map(tp => <TopicCard key={tp.id} tp={tp} solved={solved.filter(p => p.topic === tp.topic).length} onAdd={() => { setEdit(newProblem({ topic: tp.topic })); }} />)}</div>
      ) : <Card><Empty icon={<Target />} title="No topic roadmap">Import your roadmap workbook (Excel Analyzer or Settings → Data) to load DSA topics.</Empty></Card>)}

      {edit && <EditModal open title={problems.some(p => p.id === edit.id) ? 'Edit problem' : 'Log problem'} fields={fields} initial={edit as unknown as Record<string, unknown>}
        onClose={() => setEdit(null)} onSave={v => save(v as unknown as DsaProblem)}
        onDelete={problems.some(p => p.id === edit.id) ? async () => { const p = edit; await db.dsa.delete(p.id); toast('Deleted', { action: { label: 'Undo', fn: () => db.dsa.put(p) } }); } : undefined} />}
    </div>
  );
}

function ProblemTitle({ p }: { p: DsaProblem }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <span className="truncate font-medium">{p.name}</span>
      {p.link && <a href={p.link} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} className="text-brand-500" aria-label="Open problem"><ExternalLink size={14} /></a>}
    </div>
  );
}
function ProblemRow({ p, onClick }: { p: DsaProblem; onClick: () => void }) {
  return (
    <button onClick={onClick} className="card flex w-full flex-wrap items-center gap-x-3 gap-y-1 p-3 text-left transition hover:shadow-md">
      <span className={cx('size-2.5 shrink-0 rounded-full', p.status === 'solved' ? 'bg-emerald-500' : p.status === 'revise' ? 'bg-amber-500' : 'bg-slate-400')} />
      <div className="min-w-0 flex-1"><ProblemTitle p={p} />
        <div className="muted text-xs">{fmtDate(p.date, { day: 'numeric', month: 'short' })}{p.topic && ` · ${p.topic}`}{p.pattern && ` · ${p.pattern}`}{p.timeTaken ? ` · ${p.timeTaken} min` : ''}</div></div>
      <div className="flex flex-wrap gap-1">
        <Badge tone={DIFF_TONE[p.difficulty]}>{p.difficulty}</Badge>
        {!p.solvedAlone && p.status === 'solved' && <Badge tone="violet">With help</Badge>}
        {p.nextRevision && <Badge tone={daysLeft(p.nextRevision)! <= 0 ? 'red' : 'slate'}>↻ {fmtDate(p.nextRevision, { day: 'numeric', month: 'short' })}</Badge>}
        <Badge>{'★'.repeat(p.confidence)}{'☆'.repeat(5 - p.confidence)}</Badge>
      </div>
    </button>
  );
}
function TopicCard({ tp, solved, onAdd }: { tp: DsaTopic; solved: number; onAdd: () => void }) {
  const pct = tp.target ? Math.min(100, solved / tp.target * 100) : solved ? 100 : 0;
  return (
    <div className="card animate-in flex flex-col gap-2 p-4">
      <div className="flex items-start justify-between gap-2">
        <div><div className="muted text-xs">#{tp.order} · {tp.level} · {tp.scheduled}</div><div className="font-semibold">{tp.topic}</div></div>
        <Badge tone={pct >= 100 ? 'green' : pct ? 'brand' : 'slate'}>{solved}/{tp.target || '—'}</Badge>
      </div>
      <Progress value={pct} tone={pct >= 100 ? 'green' : 'brand'} />
      {tp.patterns && <p className="muted text-xs"><b>Patterns:</b> {tp.patterns}</p>}
      {tp.concepts && <p className="muted line-clamp-2 text-xs">{tp.concepts}</p>}
      <div className="mt-auto flex items-center justify-between pt-1">
        {tp.link ? <a href={tp.link} target="_blank" rel="noopener noreferrer" className="text-xs font-medium text-brand-600 dark:text-brand-400">Starter problem ↗</a> : <span />}
        <button className="btn-ghost !px-2.5 !py-1 text-xs" onClick={onAdd}><Plus size={14} />Log</button>
      </div>
    </div>
  );
}
export function Heatmap({ byDay, target }: { byDay: Map<string, number>; target: number }) {
  const days = lastNDays(16 * 7);
  // Align columns to weeks starting Monday
  const first = parseYmd(days[0]); const pad = (first.getDay() + 6) % 7;
  const cells: (string | null)[] = [...Array(pad).fill(null), ...days];
  const level = (n: number) => (n === 0 ? 'bg-slate-200 dark:bg-white/5' : n < target ? 'bg-emerald-300 dark:bg-emerald-800' : n === target ? 'bg-emerald-500' : 'bg-emerald-700 dark:bg-emerald-400');
  return (
    <div className="scroll-thin overflow-x-auto">
      <div className="grid w-max grid-flow-col grid-rows-7 gap-1">
        {cells.map((d, i) => d ? <div key={d} title={`${d}: ${byDay.get(d) || 0} solved`} className={cx('size-3 rounded-[3px] sm:size-3.5', level(byDay.get(d) || 0), d === today() && 'ring-2 ring-brand-500')} /> : <div key={'p' + i} />)}
      </div>
      <div className="muted mt-2 flex items-center gap-1.5 text-xs">Less <span className="size-3 rounded-[3px] bg-slate-200 dark:bg-white/5" /><span className="size-3 rounded-[3px] bg-emerald-300 dark:bg-emerald-800" /><span className="size-3 rounded-[3px] bg-emerald-500" /><span className="size-3 rounded-[3px] bg-emerald-700 dark:bg-emerald-400" /> More · target {target}/day</div>
    </div>
  );
}
