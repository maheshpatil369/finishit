import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router-dom';
import { Plus, ExternalLink, CalendarPlus, CheckCircle2, XCircle, HelpCircle, Landmark, AlertTriangle, Download } from 'lucide-react';
import { db, uid, type Exam, type Category } from '../lib/db';
import { checkEligibility, parseAgeRule, type Verdict } from '../lib/eligibility';
import { daysLeft, fmtDate, relDays, today } from '../lib/dates';
import { exportRowsToFile } from '../lib/importer';
import { useSettings } from '../lib/hooks';
import { Badge, Card, EditModal, Empty, Modal, PageHeader, SearchBox, Stat, Tabs, cx, linkify, useToast, type FieldSpec } from '../components/ui';

const V_TONE = { Eligible: 'green', 'Not Eligible': 'red', 'Needs Verification': 'amber' } as const;
const V_ICON = { Eligible: CheckCircle2, 'Not Eligible': XCircle, 'Needs Verification': HelpCircle };

export const newExam = (): Exam => ({ id: uid(), name: '', org: '', role: '', url: '', notificationStatus: 'Not announced', appStart: '', lastDate: '', examDate: '', fee: '',
  minAge: null, maxAge: null, ageCutoffDate: '', relaxation: {}, education: '', finalYearAllowed: 'unknown', eligibilityText: '', selection: '', syllabus: '',
  priority: 'P2', difficulty: '', documents: '', notes: '', applied: false, dateVerified: '' });

const FIELDS: FieldSpec[] = [
  { key: 'name', label: 'Exam / post', required: true, span: 2 },
  { key: 'org', label: 'Organisation' }, { key: 'role', label: 'Role' },
  { key: 'url', label: 'Official URL', type: 'url', span: 2 },
  { key: 'notificationStatus', label: 'Notification status', span: 2 },
  { key: 'appStart', label: 'Registration opens', type: 'date' }, { key: 'lastDate', label: 'Last date to apply', type: 'date' },
  { key: 'examDate', label: 'Exam date', type: 'date' }, { key: 'fee', label: 'Application fee', placeholder: '₹850 (GEN) / ₹175 (SC/ST)' },
  { key: 'minAge', label: 'Min age', type: 'number', min: 0 }, { key: 'maxAge', label: 'Max age (General)', type: 'number', min: 0 },
  { key: 'ageCutoffDate', label: 'Age calculated as on', type: 'date', hint: 'From the notification; defaults to last date' },
  { key: 'relaxText', label: 'Category relaxation', placeholder: 'OBC +3, SC/ST +5, PwBD +10', hint: 'Leave blank for standard central-govt rules' },
  { key: 'education', label: 'Education / branch required', type: 'textarea' },
  { key: 'finalYearAllowed', label: 'Final-year students', type: 'select', options: [{ value: 'unknown', label: 'Unknown' }, { value: 'yes', label: 'Allowed' }, { value: 'no', label: 'Not allowed' }] },
  { key: 'priority', label: 'Priority', type: 'select', options: ['P1', 'P2', 'P3', 'SKIP', 'CONDITIONAL', ''] },
  { key: 'applied', label: 'Applied', type: 'checkbox', hint: 'I have submitted the form' },
  { key: 'dateVerified', label: 'Dates verified on', type: 'date' },
  { key: 'selection', label: 'Selection process', type: 'textarea' }, { key: 'syllabus', label: 'Syllabus', type: 'textarea' },
  { key: 'documents', label: 'Required documents', type: 'textarea' }, { key: 'notes', label: 'Notes', type: 'textarea' },
];
const relaxToText = (r: Exam['relaxation']) => Object.entries(r || {}).map(([k, v]) => `${k} +${v}`).join(', ');

type Win = 'all' | 'open' | 'upcoming' | 'closing' | 'tba' | 'applied';
export function examWindow(e: Exam): { label: string; tone: 'green' | 'amber' | 'red' | 'slate' | 'blue' } {
  const s = daysLeft(e.appStart), l = daysLeft(e.lastDate);
  if (e.applied) return { label: 'Applied', tone: 'green' };
  if (l !== null && l < 0) return { label: 'Closed', tone: 'slate' };
  if (l !== null && l <= 7 && (s === null || s <= 0)) return { label: l === 0 ? 'Closes TODAY' : `Closes in ${l}d`, tone: 'red' };
  if (s !== null && s > 0) return { label: `Opens ${relDays(s)}`, tone: 'blue' };
  if (l !== null) return { label: `Open · ${l}d left`, tone: 'amber' };
  return { label: 'Not announced', tone: 'slate' };
}

export default function Exams() {
  const [settings] = useSettings();
  const toast = useToast();
  const exams = useLiveQuery(() => db.exams.toArray(), []) ?? [];
  const [edit, setEdit] = useState<(Exam & { relaxText?: string }) | null>(null);
  const [view, setView] = useState<Exam | null>(null);
  const [verdict, setVerdict] = useState<'' | Verdict>('');
  const [win, setWin] = useState<Win>('all');
  const [q, setQ] = useState('');

  const rows = useMemo(() => exams.map(e => ({ e, el: checkEligibility(e, settings), w: examWindow(e) })), [exams, settings]);
  const counts = { Eligible: 0, 'Not Eligible': 0, 'Needs Verification': 0 } as Record<Verdict, number>;
  rows.forEach(r => counts[r.el.verdict]++);
  const closing = rows.filter(r => { const l = daysLeft(r.e.lastDate); return l !== null && l >= 0 && l <= 14 && !r.e.applied; });

  const filtered = rows.filter(({ e, el }) => {
    if (verdict && el.verdict !== verdict) return false;
    if (q && !(e.name + e.org + e.role + e.notes).toLowerCase().includes(q.toLowerCase())) return false;
    const s = daysLeft(e.appStart), l = daysLeft(e.lastDate);
    switch (win) {
      case 'open': return !e.applied && l !== null && l >= 0 && (s === null || s <= 0);
      case 'upcoming': return s !== null && s > 0;
      case 'closing': return !e.applied && l !== null && l >= 0 && l <= 14;
      case 'tba': return !e.lastDate && !e.appStart;
      case 'applied': return e.applied;
      default: return true;
    }
  }).sort((a, b) => {
    const da = daysLeft(a.e.lastDate) ?? 9999, dbb = daysLeft(b.e.lastDate) ?? 9999;
    const pa = da < 0 ? 10000 : da, pb = dbb < 0 ? 10000 : dbb;
    return pa - pb || (a.e.priority || 'P9').localeCompare(b.e.priority || 'P9');
  });

  const save = async (v: Exam & { relaxText?: string }) => {
    const { relaxText, ...rest } = v;
    const relaxation = relaxText?.trim() ? parseAgeRule(relaxText).relaxation : {};
    await db.exams.put({ ...rest, relaxation });
    toast('Saved');
  };
  const addToCalendar = async (e: Exam) => {
    const evs = ([['appStart', 'Registration opens', 'deadline'], ['lastDate', 'LAST DATE', 'deadline'], ['examDate', 'Exam', 'exam']] as const)
      .filter(([k]) => e[k]).map(([k, label, kind]) => ({ id: `exam:${e.id}:${k}`, source: 'exam', title: `${label}: ${e.name}`, date: e[k], time: '', endTime: '', kind, notes: e.url, done: false, remind: 0, notified: false, repeat: 'none' as const }));
    if (!evs.length) return toast('No dates recorded yet', { tone: 'err' });
    await db.events.bulkPut(evs);
    toast(`Added ${evs.length} date${evs.length > 1 ? 's' : ''} to calendar`);
  };

  return (
    <div>
      <PageHeader title="Government Exams" subtitle="Eligibility from your profile (DOB, category, education) · deadline alerts at 30/7/3/1/0 days"
        actions={<>
          <button className="btn-ghost" onClick={() => exportRowsToFile(`govt-exams-${today()}.xlsx`, [{ name: 'Exams', rows: rows.map(r => ({ ...r.e, verdict: r.el.verdict, reasons: r.el.reasons.join(' | ') })) as never }])}><Download size={16} />Export</button>
          <button className="btn-primary" onClick={() => setEdit({ ...newExam(), relaxText: '' })}><Plus size={16} />Add exam</button>
        </>} />

      {!settings.dob && (
        <div className="card mb-4 flex flex-wrap items-center gap-3 border-amber-300 bg-amber-50 p-4 dark:border-amber-500/30 dark:bg-amber-500/10">
          <AlertTriangle className="text-amber-600" size={20} />
          <p className="flex-1 text-sm">Add your <b>date of birth</b> and <b>category</b> to calculate age eligibility with relaxation.</p>
          <Link to="/settings" className="btn-primary">Open profile</Link>
        </div>
      )}

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {(['Eligible', 'Needs Verification', 'Not Eligible'] as Verdict[]).map(v => {
          const I = V_ICON[v];
          return <button key={v} onClick={() => setVerdict(verdict === v ? '' : v)} className={cx('text-left transition', verdict === v && 'ring-2 ring-brand-500 rounded-2xl')}>
            <Stat icon={<I size={20} />} tone={V_TONE[v]} label={v} value={counts[v]} /></button>;
        })}
        <Stat icon={<AlertTriangle size={20} />} tone={closing.length ? 'red' : 'slate'} label="Closing in 14 days" value={closing.length} hint={closing[0] ? closing[0].e.name : 'Nothing urgent'} />
      </div>

      <div className="mb-3 flex flex-col gap-2 sm:flex-row">
        <SearchBox value={q} onChange={setQ} placeholder="Search exams, organisations…" />
        <Tabs value={win} onChange={setWin} tabs={[{ value: 'all', label: 'All' }, { value: 'open', label: 'Open now' }, { value: 'closing', label: 'Closing soon' }, { value: 'upcoming', label: 'Upcoming' }, { value: 'tba', label: 'Not announced' }, { value: 'applied', label: 'Applied' }]} />
      </div>

      {filtered.length ? (
        <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {filtered.map(({ e, el, w }) => {
            const I = V_ICON[el.verdict];
            return (
              <article key={e.id} className="card animate-in flex flex-col gap-3 p-4 transition hover:shadow-md">
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <button className="text-left font-semibold hover:text-brand-600" onClick={() => setView(e)}>{e.name}</button>
                    <div className="muted text-xs">{[e.org, e.role].filter(Boolean).join(' · ')}</div>
                  </div>
                  {e.priority && <Badge tone={e.priority === 'P1' ? 'brand' : e.priority === 'SKIP' ? 'slate' : 'violet'}>{e.priority}</Badge>}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Badge tone={V_TONE[el.verdict]}><I size={12} />{el.verdict}</Badge>
                  <Badge tone={w.tone}>{w.label}</Badge>
                  {el.age !== undefined && <Badge>Age {el.age}{el.maxAllowed ? ` / max ${el.maxAllowed}` : ''}</Badge>}
                </div>
                <dl className="grid grid-cols-3 gap-2 text-xs">
                  {([['Opens', e.appStart], ['Last date', e.lastDate], ['Exam', e.examDate]] as const).map(([k, v]) => (
                    <div key={k} className="rounded-lg bg-slate-50 p-2 dark:bg-white/5"><dt className="muted">{k}</dt><dd className="font-semibold">{v ? fmtDate(v, { day: 'numeric', month: 'short' }) : '—'}</dd>{v && <dd className="muted">{relDays(daysLeft(v))}</dd>}</div>
                  ))}
                </dl>
                <p className="muted line-clamp-2 text-xs">{(el.verdict === 'Not Eligible' && el.reasons.find(r => /not allowed|exceeds|below|Source note/i.test(r))) || el.reasons[0]}</p>
                <div className="mt-auto flex flex-wrap gap-2">
                  <button className="btn-ghost !px-2.5 !py-1.5 text-xs" onClick={() => setView(e)}>Details</button>
                  <button className="btn-ghost !px-2.5 !py-1.5 text-xs" onClick={() => setEdit({ ...e, relaxText: relaxToText(e.relaxation) })}>Edit</button>
                  <button className="btn-ghost !px-2.5 !py-1.5 text-xs" onClick={() => addToCalendar(e)} title="Add dates to calendar"><CalendarPlus size={14} /></button>
                  {e.url && <a className="btn-ghost !px-2.5 !py-1.5 text-xs" href={e.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} />Site</a>}
                  <label className="ml-auto flex items-center gap-1.5 text-xs font-medium"><input type="checkbox" className="accent-emerald-500" checked={e.applied} onChange={ev => db.exams.update(e.id, { applied: ev.target.checked })} />Applied</label>
                </div>
              </article>
            );
          })}
        </div>
      ) : <Card><Empty icon={<Landmark />} title="No exams match">Change the filters, or add an exam with its dates to get deadline reminders.</Empty></Card>}

      {view && (() => { const el = checkEligibility(view, settings); const I = V_ICON[el.verdict]; return (
        <Modal open title={view.name} onClose={() => setView(null)} wide>
          <div className="space-y-4 text-sm">
            <div className={cx('rounded-xl p-3', { Eligible: 'bg-emerald-50 dark:bg-emerald-500/10', 'Not Eligible': 'bg-red-50 dark:bg-red-500/10', 'Needs Verification': 'bg-amber-50 dark:bg-amber-500/10' }[el.verdict])}>
              <div className="mb-1 flex items-center gap-2 font-semibold"><I size={18} />{el.verdict}</div>
              <ul className="list-disc space-y-0.5 pl-5">{el.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
              <p className="muted mt-2 text-xs">Profile: {settings.category}{settings.pwbd ? ' + PwBD' : ''} · {settings.education} · {settings.finalYear ? `final year (${settings.gradYear})` : 'graduated'}. Always confirm with the official notification.</p>
            </div>
            {([['Notification', view.notificationStatus], ['Fee', view.fee], ['Age rule', view.minAge != null || view.maxAge != null ? `${view.minAge ?? '—'}–${view.maxAge ?? '—'} ${relaxToText(view.relaxation) ? `(${relaxToText(view.relaxation)})` : ''}` : ''],
              ['Education', view.education], ['Eligibility notes', view.eligibilityText], ['Selection', view.selection], ['Syllabus', view.syllabus], ['Documents', view.documents], ['Notes', view.notes],
              ['Dates verified', view.dateVerified]] as const).filter(([, v]) => v).map(([k, v]) => (
              <div key={k}><div className="label">{k}</div><p className="whitespace-pre-wrap break-words">{linkify(String(v))}</p></div>))}
            <div className="flex flex-wrap gap-2">
              {view.url && <a className="btn-primary" href={view.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={16} />Official site</a>}
              <button className="btn-ghost" onClick={() => addToCalendar(view)}><CalendarPlus size={16} />Add dates to calendar</button>
              <button className="btn-ghost" onClick={() => { setEdit({ ...view, relaxText: relaxToText(view.relaxation) }); setView(null); }}>Edit</button>
            </div>
          </div>
        </Modal>); })()}

      {edit && <EditModal open title={exams.some(x => x.id === edit.id) ? 'Edit exam' : 'Add exam'} fields={FIELDS} initial={edit as unknown as Record<string, unknown>}
        onClose={() => setEdit(null)} onSave={v => save(v as unknown as Exam & { relaxText?: string })}
        onDelete={exams.some(x => x.id === edit.id) ? async () => { const e = exams.find(x => x.id === edit.id)!; await db.exams.delete(e.id); toast('Deleted', { action: { label: 'Undo', fn: () => db.exams.put(e) } }); } : undefined} />}
    </div>
  );
}
export type { Category };
