import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CheckCircle2, Circle, ChevronDown, BookOpen, CalendarRange, Flag } from 'lucide-react';
import { db, type RoadmapItem } from '../lib/db';
import { today, ymd, daysLeft, fmtDate, addDays } from '../lib/dates';
import { Badge, Card, Empty, Modal, Progress, Ring, cx, linkify } from '../components/ui';

/* Parse a monthly roadmap item ("Dec 2026 — Foundation…") whose detail holds
   "Weekly milestones: W1: …\nW2: …\nTechnical subjects: …" lines. */
export function parseMonth(r: RoadmapItem) {
  const label = r.month || r.title.split(' — ')[0];
  const d = new Date(label + ' 1');
  const start = isNaN(+d) ? '' : ymd(new Date(d.getFullYear(), d.getMonth(), 1));
  const end = isNaN(+d) ? '' : ymd(new Date(d.getFullYear(), d.getMonth() + 1, 0));
  const weeks: { key: string; text: string; start: string; end: string }[] = [];
  const fields: { k: string; v: string }[] = [];
  for (const line of r.detail.split('\n').map(l => l.trim()).filter(Boolean)) {
    const body = line.replace(/^Weekly milestones:\s*/i, '');
    const w = body.match(/^W(\d+)\s*:\s*(.*)$/i);
    if (w) {
      const n = +w[1], ws = start ? addDays(start, (n - 1) * 7) : '';
      weeks.push({ key: 'W' + n, text: w[2], start: ws, end: ws ? (n >= 4 ? end : addDays(ws, 6)) : '' });
    } else {
      const kv = line.match(/^([^:]{3,40}):\s*(.*)$/);
      if (kv && !/^status$/i.test(kv[1])) fields.push({ k: kv[1], v: kv[2] });
    }
  }
  return { label, start, end, weeks, fields, objective: r.title.split(' — ')[1] || r.title };
}

export function currentWeekFocus(items: RoadmapItem[]) {
  const t = today();
  for (const r of items.filter(i => i.track === 'Roadmap')) {
    const p = parseMonth(r);
    if (p.start && p.start <= t && t <= p.end) return { item: r, month: p, week: p.weeks.find(w => w.start <= t && t <= w.end) || p.weeks[p.weeks.length - 1] };
  }
  return null;
}
const checks = (r: RoadmapItem) => ((r as RoadmapItem & { checks?: string[] }).checks || []);

export default function CareerPlan() {
  const roadmap = useLiveQuery(() => db.roadmap.toArray(), []) ?? [];
  const datasets = useLiveQuery(() => db.datasets.toArray(), []) ?? [];
  const [open, setOpen] = useState<string | null>(null);
  const [sheet, setSheet] = useState<{ file: string; name: string } | null>(null);
  const months = useMemo(() => roadmap.filter(r => r.track === 'Roadmap').map(r => ({ r, p: parseMonth(r) })).filter(x => x.p.start).sort((a, b) => a.p.start.localeCompare(b.p.start)), [roadmap]);
  const t = today();
  const planEnd = months.length ? months[months.length - 1].p.end : '';
  const planStart = months.length ? months[0].p.start : '';
  const totalWeeks = months.reduce((a, m) => a + m.p.weeks.length, 0);
  const doneWeeks = months.reduce((a, m) => a + checks(m.r).length, 0);
  const elapsed = planStart && planEnd ? Math.min(100, Math.max(0, (1 - (daysLeft(planEnd)! / Math.max(1, daysLeft(planEnd)! - daysLeft(planStart)!))) * 100)) : 0;
  const curKey = months.find(m => m.p.start <= t && t <= m.p.end)?.r.id;
  const openId = open ?? curKey ?? months[0]?.r.id;

  const toggleWeek = (r: RoadmapItem, key: string) => {
    const c = checks(r), next = c.includes(key) ? c.filter(x => x !== key) : [...c, key];
    const total = parseMonth(r).weeks.length || 1;
    const pct = Math.round(next.length / total * 100);
    db.roadmap.update(r.id, { checks: next, percent: pct, status: pct >= 100 ? 'Done' : pct ? 'In progress' : 'Not started' } as Partial<RoadmapItem>);
  };

  const sheets = datasets.flatMap(ds => ds.sheets.filter(s => s.rows.length).map(s => ({ file: ds.id, fileName: ds.name, name: s.name, rows: s.rows.length })));
  const viewing = sheet && datasets.find(d => d.id === sheet.file)?.sheets.find(s => s.name === sheet.name);

  if (!months.length) return <Card><Empty icon={<CalendarRange />} title="No month-by-month plan yet">Import your roadmap workbook (Excel Analyzer) — a sheet with “Month” and “Main objective” columns becomes this timeline.</Empty></Card>;

  return (
    <div className="space-y-4">
      <div className="card animate-in flex flex-wrap items-center gap-4 p-4">
        <Ring value={totalWeeks ? doneWeeks / totalWeeks * 100 : 0} size={84} sub="weeks done" />
        <div className="min-w-0 flex-1">
          <div className="text-lg font-bold">{fmtDate(planStart, { month: 'short', year: 'numeric' })} → {fmtDate(planEnd, { month: 'short', year: 'numeric' })}</div>
          <p className="muted text-sm">{doneWeeks}/{totalWeeks} weekly milestones · {daysLeft(planEnd)! >= 0 ? <b className="text-slate-900 dark:text-white">{daysLeft(planEnd)} days left</b> : 'plan finished'}</p>
          <div className="mt-2"><div className="muted mb-1 flex justify-between text-[11px]"><span>Time elapsed</span><span>{Math.round(elapsed)}%</span></div><Progress value={elapsed} tone="amber" className="!h-1.5" /></div>
        </div>
      </div>

      {/* Month timeline */}
      <ol className="relative space-y-3 border-l-2 border-brand-200 pl-4 sm:pl-6 dark:border-brand-500/30">
        {months.map(({ r, p }) => {
          const isOpen = openId === r.id, isNow = r.id === curKey, past = p.end < t;
          const c = checks(r);
          return (
            <li key={r.id} className="relative">
              <span className={cx('absolute -left-[25px] top-4 grid size-4 place-items-center rounded-full ring-4 ring-slate-50 sm:-left-[33px] dark:ring-[#0b1020]', isNow ? 'bg-brand-600' : past ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-white/20')} />
              <div className={cx('card animate-in overflow-hidden', isNow && 'ring-2 ring-brand-500')}>
                <button className="flex w-full items-center gap-3 p-4 text-left" onClick={() => setOpen(isOpen ? '' : r.id)} aria-expanded={isOpen}>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2"><span className="font-bold">{p.label}</span>{isNow && <Badge tone="brand">This month</Badge>}{r.status === 'Done' && <Badge tone="green">Done</Badge>}</div>
                    <div className="muted truncate text-sm">{p.objective}</div>
                    <Progress value={p.weeks.length ? c.length / p.weeks.length * 100 : r.percent} className="mt-2 !h-1.5" tone={c.length === p.weeks.length && p.weeks.length ? 'green' : 'brand'} />
                  </div>
                  <span className="muted text-xs">{c.length}/{p.weeks.length}</span>
                  <ChevronDown size={18} className={cx('shrink-0 transition', isOpen && 'rotate-180')} />
                </button>
                {isOpen && (
                  <div className="space-y-4 border-t border-slate-100 p-4 dark:border-white/5">
                    <ul className="space-y-2">
                      {p.weeks.map(w => {
                        const done = c.includes(w.key), nowW = w.start <= t && t <= w.end;
                        return (
                          <li key={w.key}><button onClick={() => toggleWeek(r, w.key)} className={cx('flex w-full items-start gap-3 rounded-xl p-3 text-left transition', nowW ? 'bg-brand-50 dark:bg-brand-500/10' : 'bg-slate-50 dark:bg-white/5')}>
                            {done ? <CheckCircle2 className="mt-0.5 shrink-0 text-emerald-500" size={22} /> : <Circle className="mt-0.5 shrink-0 text-slate-300" size={22} />}
                            <span className="min-w-0 flex-1">
                              <span className="flex flex-wrap items-center gap-2 text-xs font-semibold"><span>{w.key}</span><span className="muted font-normal">{fmtDate(w.start, { day: 'numeric', month: 'short' })} – {fmtDate(w.end, { day: 'numeric', month: 'short' })}</span>{nowW && <Badge tone="brand">This week</Badge>}</span>
                              <span className={cx('block text-sm', done && 'line-through opacity-60')}>{w.text}</span>
                            </span>
                          </button></li>);
                      })}
                    </ul>
                    <dl className="grid gap-2 sm:grid-cols-2">
                      {p.fields.map(f => <div key={f.k} className="rounded-xl border border-slate-100 p-3 dark:border-white/5"><dt className="label !mb-0.5">{f.k}</dt><dd className="text-sm">{f.v}</dd></div>)}
                    </dl>
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      {/* Everything else from the workbook, readable on a phone */}
      <Card title={<span className="flex items-center gap-1.5"><BookOpen size={16} />Plan library — every sheet of your roadmap</span>}>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {sheets.map(s => (
            <button key={s.file + s.name} onClick={() => setSheet({ file: s.file, name: s.name })} className="flex items-center gap-3 rounded-xl bg-slate-50 p-3 text-left transition hover:bg-slate-100 dark:bg-white/5 dark:hover:bg-white/10">
              <Flag size={16} className="shrink-0 text-brand-500" />
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{s.name.replace(/^\d+_/, '').replace(/_/g, ' ')}</span><span className="muted text-xs">{s.rows} rows · {s.fileName}</span></span>
            </button>))}
        </div>
      </Card>

      {viewing && sheet && (
        <Modal open title={sheet.name.replace(/^\d+_/, '').replace(/_/g, ' ')} onClose={() => setSheet(null)} wide>
          <div className="space-y-2">
            {viewing.rows.map((row, i) => {
              const entries = viewing.columns.map(c => [c, row[c]] as const).filter(([, v]) => v !== null && v !== '' && v !== undefined);
              if (!entries.length) return null;
              const [first, ...rest] = entries;
              return (
                <div key={i} className="rounded-xl border border-slate-100 p-3 dark:border-white/10">
                  <div className="font-semibold">{linkify(String(first[1]))}</div>
                  {rest.length > 0 && <dl className="mt-1 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">{rest.map(([k, v]) => <div key={k} className="min-w-0"><dt className="muted text-[11px] uppercase tracking-wide">{/^Column \d+$/.test(k) ? '' : k}</dt><dd className="whitespace-pre-wrap break-words">{linkify(String(v))}</dd></div>)}</dl>}
                </div>);
            })}
          </div>
        </Modal>
      )}
    </div>
  );
}
