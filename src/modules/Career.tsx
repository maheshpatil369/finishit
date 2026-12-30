import CareerPlan from './CareerPlan';
import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Plus, ExternalLink, Briefcase, Target, Route, Download } from 'lucide-react';
import { db, uid, type RoadmapItem, type Job, type Goal } from '../lib/db';
import { addDays, daysLeft, fmtDate, relDays, today } from '../lib/dates';
import { exportRowsToFile } from '../lib/importer';
import { Badge, Card, EditModal, Empty, PageHeader, Progress, SearchBox, Tabs, cx, useToast, type FieldSpec } from '../components/ui';

export const TRACKS = ['DSA', 'Development', 'System Design', 'Projects', 'GitHub', 'Resume', 'Interviews', 'Core CS', 'Skills', 'Research', 'Applications', 'Govt Syllabus', 'Roadmap'];
const JOB_STATUSES = ['Not started', 'Applied', 'OA', 'Interview', 'Offer', 'Rejected', 'On hold'];
const JOB_TONE: Record<string, 'slate' | 'blue' | 'violet' | 'amber' | 'green' | 'red'> = { 'Not started': 'slate', Applied: 'blue', OA: 'violet', Interview: 'amber', Offer: 'green', Rejected: 'red', 'On hold': 'slate' };

const RM_FIELDS: FieldSpec[] = [
  { key: 'title', label: 'Item', required: true, span: 2 },
  { key: 'track', label: 'Track', type: 'select', options: TRACKS }, { key: 'month', label: 'Target month / phase', placeholder: 'Jan 2027' },
  { key: 'status', label: 'Status', type: 'select', options: ['Not started', 'In progress', 'Done'] }, { key: 'percent', label: '% complete', type: 'number', min: 0, max: 100 },
  { key: 'proof', label: 'Proof (repo / link)', type: 'url', span: 2 }, { key: 'detail', label: 'Details', type: 'textarea' }, { key: 'notes', label: 'Notes', type: 'textarea' },
];
const JOB_FIELDS: FieldSpec[] = [
  { key: 'company', label: 'Company', required: true }, { key: 'role', label: 'Role' },
  { key: 'link', label: 'Job / careers link', type: 'url', span: 2 },
  { key: 'status', label: 'Status', type: 'select', options: JOB_STATUSES }, { key: 'priority', label: 'Priority', type: 'select', options: ['', 'P1', 'P2', 'P3'] },
  { key: 'appliedOn', label: 'Applied on', type: 'date' }, { key: 'followUp', label: 'Follow-up date', type: 'date', hint: 'Auto: +7 days after applying' },
  { key: 'interviewDate', label: 'Interview / OA date', type: 'date' }, { key: 'location', label: 'Location / mode' },
  { key: 'category', label: 'Category / source' }, { key: 'skills', label: 'Required skills' }, { key: 'notes', label: 'Notes', type: 'textarea' },
];
const GOAL_FIELDS: FieldSpec[] = [
  { key: 'title', label: 'Goal', required: true, span: 2 }, { key: 'category', label: 'Category', type: 'select', options: ['Career', 'DSA', 'Govt exam', 'Projects', 'Health', 'Personal', 'Finance'] },
  { key: 'targetDate', label: 'Target date', type: 'date' }, { key: 'progress', label: 'Progress %', type: 'number', min: 0, max: 100 },
  { key: 'important', label: 'Important', type: 'checkbox', hint: 'Show countdown on dashboard' }, { key: 'notes', label: 'Notes', type: 'textarea' },
];

export default function Career() {
  const toast = useToast();
  const roadmap = useLiveQuery(() => db.roadmap.toArray(), []) ?? [];
  const jobs = useLiveQuery(() => db.jobs.toArray(), []) ?? [];
  const goals = useLiveQuery(() => db.goals.toArray(), []) ?? [];
  const [tab, setTab] = useState<'plan' | 'roadmap' | 'jobs' | 'goals'>('plan');
  const [track, setTrack] = useState('');
  const [q, setQ] = useState('');
  const [jobStatus, setJobStatus] = useState('');
  const [rm, setRm] = useState<RoadmapItem | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [goal, setGoal] = useState<Goal | null>(null);

  const tracks = useMemo(() => {
    const m = new Map<string, RoadmapItem[]>();
    roadmap.forEach(r => m.set(r.track, [...(m.get(r.track) || []), r]));
    return [...m.entries()].sort((a, b) => TRACKS.indexOf(a[0]) - TRACKS.indexOf(b[0]));
  }, [roadmap]);
  const pct = (items: RoadmapItem[]) => items.length ? Math.round(items.reduce((s, r) => s + (r.status === 'Done' ? 100 : r.percent || (r.status === 'In progress' ? 25 : 0)), 0) / items.length) : 0;
  const overall = pct(roadmap);
  const rmList = roadmap.filter(r => (!track || r.track === track) && (!q || (r.title + r.detail + r.notes).toLowerCase().includes(q.toLowerCase()))).sort((a, b) => a.order - b.order);
  const jobList = jobs.filter(j => (!jobStatus || j.status === jobStatus) && (!q || (j.company + j.role + j.notes + j.skills).toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => JOB_STATUSES.indexOf(a.status) - JOB_STATUSES.indexOf(b.status) || (a.priority || 'P9').localeCompare(b.priority || 'P9'));

  const saveJob = async (j: Job) => {
    if (j.status === 'Applied' && !j.appliedOn) j.appliedOn = today();
    if (j.appliedOn && !j.followUp) j.followUp = addDays(j.appliedOn, 7);
    await db.jobs.put(j); toast('Saved');
  };

  return (
    <div>
      <PageHeader title="Developer Career" subtitle="Roadmap → skills → projects → applications → offer"
        actions={<>
          <button className="btn-ghost" onClick={() => exportRowsToFile(`career-${today()}.xlsx`, [{ name: 'Roadmap', rows: roadmap as never }, { name: 'Jobs', rows: jobs as never }, { name: 'Goals', rows: goals as never }])}><Download size={16} />Export</button>
          <button className="btn-primary" onClick={() => tab === 'roadmap' || tab === 'plan' ? setRm({ id: uid(), track: track || 'Skills', title: '', detail: '', month: '', status: 'Not started', percent: 0, proof: '', notes: '', order: roadmap.length })
            : tab === 'jobs' ? setJob({ id: uid(), company: '', role: '', link: '', location: '', category: '', priority: '', status: 'Not started', appliedOn: '', followUp: '', interviewDate: '', notes: '', skills: '' })
              : setGoal({ id: uid(), title: '', category: 'Career', targetDate: '', progress: 0, notes: '', important: true, created: Date.now() })}><Plus size={16} />Add</button>
        </>} />

      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
        <Tabs value={tab} onChange={v => { setTab(v); setQ(''); }} tabs={[{ value: 'plan', label: 'My plan' }, { value: 'roadmap', label: `Skills · ${overall}%` }, { value: 'jobs', label: `Jobs (${jobs.length})` }, { value: 'goals', label: `Goals (${goals.length})` }]} />
        {(tab === 'roadmap' || tab === 'jobs') && <SearchBox value={q} onChange={setQ} />}
      </div>

      {tab === 'plan' && <CareerPlan />}
      {tab === 'roadmap' && (<>
        <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
          {tracks.map(([t, items]) => (
            <button key={t} onClick={() => setTrack(track === t ? '' : t)} className={cx('card p-3 text-left transition hover:shadow-md', track === t && 'ring-2 ring-brand-500')}>
              <div className="flex items-center justify-between text-sm font-semibold"><span className="truncate">{t}</span><span className="muted text-xs">{items.filter(i => i.status === 'Done').length}/{items.length}</span></div>
              <Progress value={pct(items)} className="mt-2 !h-1.5" tone={pct(items) >= 100 ? 'green' : 'brand'} />
            </button>))}
        </div>
        {rmList.length ? <div className="grid gap-2 lg:grid-cols-2">{rmList.map(r => (
          <div key={r.id} className="card animate-in flex flex-col gap-2 p-3">
            <div className="flex items-start gap-2">
              <input type="checkbox" className="mt-1 size-4 accent-emerald-500" checked={r.status === 'Done'} onChange={e => db.roadmap.update(r.id, { status: e.target.checked ? 'Done' : 'In progress', percent: e.target.checked ? 100 : Math.min(r.percent, 90) })} aria-label="Done" />
              <button className="min-w-0 flex-1 text-left" onClick={() => setRm(r)}>
                <div className={cx('font-medium', r.status === 'Done' && 'line-through opacity-60')}>{r.title}</div>
                {r.detail && <p className="muted line-clamp-2 whitespace-pre-line text-xs">{r.detail}</p>}
              </button>
              <Badge tone={r.status === 'Done' ? 'green' : r.status === 'In progress' ? 'brand' : 'slate'}>{r.status}</Badge>
            </div>
            <div className="flex items-center gap-2 pl-6">
              <input type="range" min={0} max={100} step={10} value={r.status === 'Done' ? 100 : r.percent} aria-label="Progress" className="flex-1 accent-brand-600"
                onChange={e => { const p = +e.target.value; db.roadmap.update(r.id, { percent: p, status: p >= 100 ? 'Done' : p > 0 ? 'In progress' : 'Not started' }); }} />
              <span className="muted w-9 text-right text-xs">{r.status === 'Done' ? 100 : r.percent}%</span>
              <Badge>{r.track}</Badge>{r.month && <Badge tone="violet">{r.month.slice(0, 18)}</Badge>}
            </div>
          </div>))}</div> : <Card><Empty icon={<Route />} title="No roadmap items">Add skills, projects and milestones, or import your roadmap workbook.</Empty></Card>}
      </>)}

      {tab === 'jobs' && (<>
        <div className="mb-3 flex flex-wrap gap-1.5">
          {['', ...JOB_STATUSES].map(s => <button key={s} onClick={() => setJobStatus(s)} className={cx('chip !px-3 !py-1', jobStatus === s ? 'bg-brand-600 text-white' : 'bg-slate-100 dark:bg-white/10')}>{s || 'All'} <span className="opacity-60">{s ? jobs.filter(j => j.status === s).length : jobs.length}</span></button>)}
        </div>
        {jobList.length ? <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{jobList.map(j => (
          <div key={j.id} className="card animate-in flex flex-col gap-2 p-4">
            <div className="flex items-start gap-2">
              <button className="min-w-0 flex-1 text-left" onClick={() => setJob(j)}><div className="font-semibold">{j.company}</div><div className="muted text-xs">{j.role}</div></button>
              {j.priority && <Badge tone="brand">{j.priority}</Badge>}
            </div>
            <div className="flex flex-wrap gap-1">{j.location && <Badge>{j.location.slice(0, 30)}</Badge>}{j.category && <Badge tone="violet">{j.category.slice(0, 24)}</Badge>}</div>
            {j.skills && <p className="muted text-xs">{j.skills}</p>}
            {(j.followUp || j.interviewDate) && <p className="text-xs">{j.interviewDate && <>🎤 {fmtDate(j.interviewDate)} ({relDays(daysLeft(j.interviewDate))}) </>}{j.followUp && j.status === 'Applied' && <>📨 follow up {relDays(daysLeft(j.followUp))}</>}</p>}
            <div className="mt-auto flex items-center gap-2 pt-1">
              <select className="input !w-auto !py-1 text-xs" value={j.status} onChange={e => saveJob({ ...j, status: e.target.value })}>{JOB_STATUSES.map(s => <option key={s}>{s}</option>)}</select>
              <Badge tone={JOB_TONE[j.status] || 'slate'}>{j.status}</Badge>
              {j.link && <a href={j.link} target="_blank" rel="noopener noreferrer" className="btn-icon ml-auto" aria-label="Open link"><ExternalLink size={16} /></a>}
            </div>
          </div>))}</div> : <Card><Empty icon={<Briefcase />} title="No jobs here">Track target companies and every application with follow-ups.</Empty></Card>}
      </>)}

      {tab === 'goals' && (goals.length ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{[...goals].sort((a, b) => (a.targetDate || '9').localeCompare(b.targetDate || '9')).map(g => {
          const d = daysLeft(g.targetDate);
          return (
            <button key={g.id} onClick={() => setGoal(g)} className="card animate-in flex flex-col gap-2 p-4 text-left transition hover:shadow-md">
              <div className="flex items-start justify-between gap-2"><span className="font-semibold">{g.title}</span><Badge tone="violet">{g.category}</Badge></div>
              {d !== null && <div className={cx('text-2xl font-bold', d < 0 ? 'text-slate-400' : d <= 7 ? 'text-red-500' : '')}>{d < 0 ? 'Past due' : d === 0 ? 'Today' : `${d} days`}<span className="muted ml-1 text-xs font-normal">{d >= 0 && `left · ${fmtDate(g.targetDate)}`}</span></div>}
              <Progress value={g.progress} tone={g.progress >= 100 ? 'green' : 'brand'} /><span className="muted text-xs">{g.progress}% complete</span>
            </button>);
        })}</div>) : <Card><Empty icon={<Target />} title="No goals yet">Set goals with target dates to get countdowns and reminders at 7/3/1 days.</Empty></Card>)}

      {rm && <EditModal open title="Roadmap item" fields={RM_FIELDS} initial={rm as unknown as Record<string, unknown>} onClose={() => setRm(null)}
        onSave={async v => { const r = v as unknown as RoadmapItem; await db.roadmap.put({ ...r, percent: r.status === 'Done' ? 100 : Number(r.percent) || 0 }); toast('Saved'); }}
        onDelete={roadmap.some(x => x.id === rm.id) ? async () => { const x = rm; await db.roadmap.delete(x.id); toast('Deleted', { action: { label: 'Undo', fn: () => db.roadmap.put(x) } }); } : undefined} />}
      {job && <EditModal open title="Job" fields={JOB_FIELDS} initial={job as unknown as Record<string, unknown>} onClose={() => setJob(null)} onSave={v => saveJob(v as unknown as Job)}
        onDelete={jobs.some(x => x.id === job.id) ? async () => { const x = job; await db.jobs.delete(x.id); toast('Deleted', { action: { label: 'Undo', fn: () => db.jobs.put(x) } }); } : undefined} />}
      {goal && <EditModal open title="Goal" fields={GOAL_FIELDS} initial={goal as unknown as Record<string, unknown>} onClose={() => setGoal(null)}
        onSave={async v => { await db.goals.put({ ...(v as unknown as Goal), progress: Math.min(100, Number(v.progress) || 0) }); toast('Saved'); }}
        onDelete={goals.some(x => x.id === goal.id) ? async () => { const x = goal; await db.goals.delete(x.id); toast('Deleted', { action: { label: 'Undo', fn: () => db.goals.put(x) } }); } : undefined} />}
    </div>
  );
}
