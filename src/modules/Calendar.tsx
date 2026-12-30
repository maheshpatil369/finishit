import { useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Plus, Sunrise, Sunset, CalendarPlus, ListPlus } from 'lucide-react';
import { db, uid, type CalEvent } from '../lib/db';
import { ymd, today, parseYmd, fmtDate } from '../lib/dates';
import { occursOn } from '../lib/calendar';
import { panchang, festivalsForYear, MONTHS_MR, MONTHS_EN, devNum, type Festival } from '../lib/panchang';
import { newTask } from './Tasks';
import { Badge, Card, EditModal, cx, useToast, type FieldSpec, type Tone } from '../components/ui';

type Lang = 'mr' | 'en';
type Item = { id: string; title: string; time: string; tone: Tone; kind: string; ref?: CalEvent; taskId?: string; done?: boolean };
const KIND_TONE: Record<string, Tone> = { event: 'brand', study: 'violet', exam: 'red', deadline: 'amber', personal: 'blue', reminder: 'slate', holiday: 'red', task: 'green', goal: 'violet', job: 'blue' };
const WEEK = { mr: ['रवि', 'सोम', 'मंगळ', 'बुध', 'गुरु', 'शुक्र', 'शनि'], en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] };
const GMONTH_MR = ['जानेवारी', 'फेब्रुवारी', 'मार्च', 'एप्रिल', 'मे', 'जून', 'जुलै', 'ऑगस्ट', 'सप्टेंबर', 'ऑक्टोबर', 'नोव्हेंबर', 'डिसेंबर'];
const FIELDS: FieldSpec[] = [
  { key: 'title', label: 'Title', required: true, span: 2 },
  { key: 'date', label: 'Date', type: 'date', required: true },
  { key: 'kind', label: 'Type', type: 'select', options: [{ value: 'event', label: 'Event' }, { value: 'study', label: 'Study' }, { value: 'exam', label: 'Exam' }, { value: 'deadline', label: 'Deadline' }, { value: 'personal', label: 'Personal' }, { value: 'reminder', label: 'Reminder' }, { value: 'holiday', label: 'Holiday (shows red)' }] },
  { key: 'time', label: 'Start time', type: 'time' }, { key: 'endTime', label: 'End time', type: 'time' },
  { key: 'repeat', label: 'Repeat', type: 'select', options: [{ value: 'none', label: 'Does not repeat' }, { value: 'daily', label: 'Daily' }, { value: 'weekly', label: 'Weekly' }, { value: 'monthly', label: 'Monthly' }] },
  { key: 'remind', label: 'Reminder', type: 'select', options: [{ value: '-1', label: 'None' }, { value: '0', label: 'At start time' }, { value: '10', label: '10 min before' }, { value: '30', label: '30 min before' }, { value: '60', label: '1 hour before' }, { value: '1440', label: '1 day before' }] },
  { key: 'done', label: 'Done', type: 'checkbox', hint: 'Mark as completed' },
  { key: 'notes', label: 'Notes', type: 'textarea' },
];
export const newEvent = (p: Partial<CalEvent> = {}): CalEvent => ({ id: uid(), title: '', date: today(), time: '', endTime: '', kind: 'event', notes: '', done: false, remind: 10, notified: false, repeat: 'none', ...p });

export default function Calendar() {
  const toast = useToast();
  const [lang, setLangState] = useState<Lang>(() => (localStorage.getItem('calLang') as Lang) || 'mr');
  const setLang = (l: Lang) => { setLangState(l); localStorage.setItem('calLang', l); };
  const [month, setMonth] = useState(() => today().slice(0, 7) + '-01');
  const [sel, setSel] = useState(today());
  const [edit, setEdit] = useState<CalEvent | null>(null);
  const [quick, setQuick] = useState('');
  const events = useLiveQuery(() => db.events.toArray(), []) ?? [];
  const tasks = useLiveQuery(() => db.tasks.toArray(), []) ?? [];
  const exams = useLiveQuery(() => db.exams.toArray(), []) ?? [];
  const goals = useLiveQuery(() => db.goals.toArray(), []) ?? [];
  const jobs = useLiveQuery(() => db.jobs.toArray(), []) ?? [];
  const studySel = useLiveQuery(() => db.study.where('date').equals(sel).toArray(), [sel]) ?? [];
  const m = parseYmd(month), y = m.getFullYear(), mi = m.getMonth();

  // Sunday-first grid like a wall calendar; only as many weeks as needed.
  const cells = useMemo(() => {
    const first = new Date(y, mi, 1), days = new Date(y, mi + 1, 0).getDate();
    const lead = first.getDay();
    const n = Math.ceil((lead + days) / 7) * 7;
    return Array.from({ length: n }, (_, i) => ymd(new Date(y, mi, 1 - lead + i)));
  }, [y, mi]);
  const fest = useMemo(() => {
    const map = new Map<string, Festival[]>();
    [...festivalsForYear(y - 1), ...festivalsForYear(y), ...festivalsForYear(y + 1)].forEach(f => map.set(f.date, [...(map.get(f.date) || []), f]));
    return map;
  }, [y]);
  const userHolidays = useMemo(() => new Map(events.filter(e => e.kind === 'holiday').map(e => [e.date, e.title])), [events]);

  const itemsFor = (d: string): Item[] => {
    const out: Item[] = [];
    events.filter(e => occursOn(e, d) && e.kind !== 'holiday').forEach(e => out.push({ id: e.id + d, title: e.title, time: e.time, tone: KIND_TONE[e.kind], kind: e.kind, ref: e, done: e.done }));
    events.filter(e => e.kind === 'holiday' && e.date === d).forEach(e => out.push({ id: e.id, title: e.title, time: '', tone: 'red', kind: 'holiday', ref: e }));
    tasks.filter(t => t.date === d).forEach(t => out.push({ id: t.id, title: t.title, time: t.time, tone: 'green', kind: 'task', taskId: t.id, done: t.done }));
    exams.forEach(e => ([['appStart', 'Form opens'], ['lastDate', 'Last date'], ['examDate', 'Exam']] as const).forEach(([k, l]) => {
      if (e[k] === d && !events.some(x => x.id === `exam:${e.id}:${k}`)) out.push({ id: `${e.id}${k}`, title: `${l}: ${e.name}`, time: '', tone: k === 'examDate' ? 'red' : 'amber', kind: k === 'examDate' ? 'exam' : 'deadline' });
    }));
    goals.filter(g => g.targetDate === d).forEach(g => out.push({ id: g.id, title: `🎯 ${g.title}`, time: '', tone: 'violet', kind: 'goal' }));
    jobs.filter(j => j.interviewDate === d).forEach(j => out.push({ id: j.id, title: `Interview: ${j.company}`, time: '', tone: 'blue', kind: 'job' }));
    return out.sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
  };

  const go = (n: number) => { const d = ymd(new Date(y, mi + n, 1)); setMonth(d); setSel(d.slice(0, 7) === today().slice(0, 7) ? today() : d); };
  const pickToday = () => { setMonth(today().slice(0, 7) + '-01'); setSel(today()); };
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const L = (mr: string, en: string) => (lang === 'mr' ? mr : en);
  const num = (n: number) => (lang === 'mr' ? devNum(n) : String(n));

  // Lunar months & Shaka year spanning this Gregorian month (header like Kalnirnay)
  const lunar = useMemo(() => {
    const names: string[] = [];
    const inMonth = cells.filter(d => parseYmd(d).getMonth() === mi);
    for (const d of inMonth) { const p = panchang(d); const nm = `${p.adhik ? L('अधिक ', 'Adhik ') : ''}${lang === 'mr' ? MONTHS_MR[p.month] : MONTHS_EN[p.month]}`; if (!names.includes(nm)) names.push(nm); }
    return { names, shaka: panchang(inMonth[Math.floor(inMonth.length / 2)]).shaka };
  }, [cells, mi, lang]); // eslint-disable-line react-hooks/exhaustive-deps

  const monthFest = cells.filter(d => parseYmd(d).getMonth() === mi).flatMap(d => [...(fest.get(d) || []).filter(f => f.kind !== 'vrat'), ...(userHolidays.has(d) ? [{ date: d, mr: userHolidays.get(d)!, en: userHolidays.get(d)!, holiday: true, kind: 'state' as const }] : [])]);
  const sp = panchang(sel), sFest = fest.get(sel) || [], sItems = itemsFor(sel);
  const selIsHoliday = parseYmd(sel).getDay() === 0 || sFest.some(f => f.holiday) || userHolidays.has(sel);

  const openItem = (it: Item) => {
    if (it.ref) setEdit({ ...it.ref, remind: String(it.ref.remind) as unknown as number });
    else if (it.taskId) db.tasks.update(it.taskId, { done: !it.done, doneAt: it.done ? null : Date.now() });
  };
  const newEv = (p: Partial<CalEvent> = {}) => setEdit({ ...newEvent({ date: sel, ...p }), remind: String(p.remind ?? 10) as unknown as number });

  return (
    <div className="-mx-2 sm:mx-0">
      {/* Header */}
      <div className="mb-3 flex items-center gap-2 px-2 sm:px-0">
        <button className="btn-icon !size-11" onClick={() => go(-1)} aria-label="Previous month"><ChevronLeft size={22} /></button>
        <button className="min-w-0 flex-1 text-center" onClick={pickToday} title="Go to today">
          <div className="truncate text-2xl font-black tracking-tight text-red-600 sm:text-3xl dark:text-red-400">{L(GMONTH_MR[mi], m.toLocaleDateString('en', { month: 'long' }))} {num(y)}</div>
          <div className="muted truncate text-xs sm:text-sm">{lunar.names.join(' – ')} · {L('शके', 'Shaka')} {num(lunar.shaka)}</div>
        </button>
        <button className="btn-icon !size-11" onClick={() => go(1)} aria-label="Next month"><ChevronRight size={22} /></button>
      </div>
      <div className="mb-3 flex items-center justify-between gap-2 px-2 sm:px-0">
        <button className="btn-ghost !py-1.5" onClick={pickToday}>{L('आज', 'Today')}</button>
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 text-sm dark:border-white/10 dark:bg-white/5">
          {(['mr', 'en'] as const).map(l => <button key={l} onClick={() => setLang(l)} className={cx('rounded-lg px-3 py-1 font-semibold', lang === l ? 'bg-red-600 text-white' : 'muted')}>{l === 'mr' ? 'मराठी' : 'English'}</button>)}
        </div>
        <button className="btn-primary !py-1.5" onClick={() => newEv()}><Plus size={16} />{L('नोंद', 'Event')}</button>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        {/* Month grid */}
        <div className="overflow-hidden rounded-2xl border-2 border-red-600/80 bg-white shadow-sm dark:border-red-500/50 dark:bg-white/[0.03]"
          onTouchStart={e => (swipe.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
          onTouchEnd={e => { const s = swipe.current; if (!s) return; const dx = e.changedTouches[0].clientX - s.x, dy = e.changedTouches[0].clientY - s.y; if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1); swipe.current = null; }}>
          <div className="grid grid-cols-7 bg-red-600 text-center text-xs font-bold text-white sm:text-sm dark:bg-red-700">
            {WEEK[lang].map((w, i) => <div key={w} className={cx('py-2', i === 0 && 'bg-red-800/40')}>{w}</div>)}
          </div>
          <div className="grid grid-cols-7">
            {cells.map(d => {
              const dt = parseYmd(d), inMonth = dt.getMonth() === mi, p = panchang(d);
              const f = (fest.get(d) || []);
              const uh = userHolidays.get(d);
              const holiday = dt.getDay() === 0 || f.some(x => x.holiday) || !!uh;
              const main = uh ? { mr: uh, en: uh, holiday: true } : f.find(x => x.holiday) || f.find(x => x.kind === 'festival') || f.find(x => x.kind === 'vrat');
              const items = itemsFor(d);
              return (
                <button key={d} onClick={() => { setSel(d); if (!inMonth) setMonth(d.slice(0, 7) + '-01'); }}
                  className={cx('relative flex min-h-[74px] flex-col items-stretch border-b border-r border-slate-200 p-1 text-left transition sm:min-h-[104px] sm:p-1.5 dark:border-white/10',
                    !inMonth && 'opacity-35', holiday && inMonth && 'bg-red-50/70 dark:bg-red-500/[0.07]', d === sel && 'ring-2 ring-inset ring-brand-500 !bg-brand-50 dark:!bg-brand-500/15')}>
                  <div className="flex items-start justify-between">
                    <span className={cx('text-xl font-black leading-none sm:text-3xl', holiday ? 'text-red-600 dark:text-red-400' : 'text-slate-800 dark:text-slate-100',
                      d === today() && 'grid size-8 place-items-center rounded-full bg-red-600 !text-white sm:size-10')}>{num(dt.getDate())}</span>
                    {p.moon && <span className="text-xs sm:text-base" title={p.moon === 'full' ? 'Purnima' : 'Amavasya'}>{p.moon === 'full' ? '🌕' : '🌑'}</span>}
                  </div>
                  <span className="mt-0.5 truncate text-[9px] leading-tight text-slate-500 sm:text-[11px] dark:text-slate-400">{p.short[lang]}</span>
                  {main && <span className={cx('mt-0.5 line-clamp-2 text-[9px] font-semibold leading-tight sm:text-[11px]', main.holiday ? 'text-red-600 dark:text-red-400' : (main as Festival).kind === 'vrat' ? 'text-slate-500' : 'text-orange-600 dark:text-orange-400')}>{lang === 'mr' ? main.mr : main.en}</span>}
                  {items.length > 0 && <span className="mt-auto flex flex-wrap gap-0.5 pt-0.5">{items.slice(0, 4).map(it => <span key={it.id} className={cx('size-1.5 rounded-full sm:size-2', { red: 'bg-red-500', amber: 'bg-amber-500', green: 'bg-emerald-500', violet: 'bg-violet-500', blue: 'bg-sky-500', brand: 'bg-brand-500', slate: 'bg-slate-400' }[it.tone])} />)}</span>}
                </button>
              );
            })}
          </div>
          <div className="muted flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-[11px]">
            <span><b className="text-red-600">●</b> {L('सुट्टी / रविवार', 'Holiday / Sunday')}</span><span><b className="text-orange-500">●</b> {L('सण', 'Festival')}</span>
            <span>🌕 {L('पौर्णिमा', 'Purnima')}</span><span>🌑 {L('अमावास्या', 'Amavasya')}</span><span className="hidden sm:inline">{L('डावीकडे/उजवीकडे सरकवा', 'Swipe to change month')}</span>
          </div>
        </div>

        {/* Selected day + month list */}
        <div className="space-y-4 px-2 sm:px-0">
          <Card>
            <div className="flex items-start gap-3">
              <div className={cx('grid w-16 shrink-0 place-items-center rounded-2xl py-2 text-white', selIsHoliday ? 'bg-red-600' : 'bg-brand-600')}>
                <div className="text-[11px] font-semibold uppercase">{WEEK[lang][parseYmd(sel).getDay()]}</div>
                <div className="text-3xl font-black leading-none">{num(parseYmd(sel).getDate())}</div>
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-bold">{lang === 'mr' ? `${GMONTH_MR[parseYmd(sel).getMonth()]} ${devNum(parseYmd(sel).getDate())}, ${devNum(parseYmd(sel).getFullYear())}` : fmtDate(sel, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div>
                <div className="text-sm text-orange-700 dark:text-orange-300">{sp.label[lang]}</div>
                <div className="muted mt-1 flex gap-3 text-xs"><span className="flex items-center gap-1"><Sunrise size={13} />{sp.sunrise}</span><span className="flex items-center gap-1"><Sunset size={13} />{sp.sunset}</span><span>{L('शके', 'Shaka')} {num(sp.shaka)}</span></div>
              </div>
            </div>
            {(sFest.length > 0 || userHolidays.has(sel)) && (
              <ul className="mt-3 space-y-1">
                {userHolidays.has(sel) && <li className="font-semibold text-red-600">🔴 {userHolidays.get(sel)}</li>}
                {sFest.map((f, i) => <li key={i} className={cx('text-sm font-semibold', f.holiday ? 'text-red-600 dark:text-red-400' : f.kind === 'vrat' ? 'muted' : 'text-orange-600 dark:text-orange-400')}>
                  {f.holiday ? '🔴 ' : '🪔 '}{lang === 'mr' ? f.mr : f.en}{f.holiday && <span className="muted ml-1 text-xs font-normal">· {L('सुट्टी', 'holiday')}</span>}{f.approx && <span className="muted ml-1 text-[10px] font-normal">({L('अंदाजे', 'approx.')})</span>}</li>)}
              </ul>
            )}
            {studySel.length > 0 && (
              <Link to="/study" className="mt-3 block rounded-xl border border-brand-200 bg-brand-50 p-2.5 text-sm dark:border-brand-500/30 dark:bg-brand-500/10">
                <div className="text-xs font-semibold uppercase tracking-wide text-brand-700 dark:text-brand-400">📚 {L('अभ्यास', 'Study plan')}</div>
                {studySel.map(x => x.kind === 'day'
                  ? <div key={x.id}>{[x.dsa, x.apt, x.college].filter(Boolean).join(' · ') || x.phase} <span className="muted text-xs">({(x.plan?.dsa || 0) + (x.plan?.apt || 0) + (x.plan?.college || 0)} h)</span></div>
                  : x.kind === 'mock' ? <div key={x.id}>⏱ Mock {x.order}: {x.title}</div> : null)}
              </Link>
            )}
            <div className="mt-3 space-y-1.5">
              {sItems.filter(i => i.kind !== 'holiday').map(it => (
                <button key={it.id} onClick={() => openItem(it)} className={cx('flex w-full items-center gap-2 rounded-xl bg-slate-50 p-2.5 text-left text-sm transition hover:bg-slate-100 dark:bg-white/5 dark:hover:bg-white/10', it.done && 'line-through opacity-50')}>
                  <span className="muted w-12 shrink-0 text-xs font-semibold">{it.time || L('दिवसभर', 'All day')}</span>
                  <span className="min-w-0 flex-1 break-words">{it.title}</span><Badge tone={it.tone}>{it.kind}</Badge>
                </button>))}
              {!sItems.some(i => i.kind !== 'holiday') && <p className="muted py-1 text-sm">{L('या दिवशी काही नोंद नाही.', 'Nothing planned.')}</p>}
            </div>
            <form className="mt-3 flex gap-2" onSubmit={async e => { e.preventDefault(); if (!quick.trim()) return; await db.tasks.add(newTask({ title: quick.trim(), date: sel })); setQuick(''); toast('Task added'); }}>
              <input className="input" value={quick} onChange={e => setQuick(e.target.value)} placeholder={L('या दिवसासाठी काम लिहा…', 'Add a task for this day…')} />
              <button className="btn-ghost" aria-label="Add task"><ListPlus size={16} /></button>
            </form>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button className="btn-ghost" onClick={() => newEv()}><CalendarPlus size={16} />{L('कार्यक्रम', 'Event')}</button>
              <button className="btn-ghost text-red-600" onClick={() => newEv({ kind: 'holiday', remind: -1 })}>🔴 {L('सुट्टी जोडा', 'Add holiday')}</button>
            </div>
          </Card>

          <Card title={L('या महिन्यातील सण व सुट्ट्या', 'Festivals & holidays this month')}>
            {monthFest.length ? <ul className="space-y-1.5">{monthFest.map((f, i) => (
              <li key={i}><button onClick={() => setSel(f.date)} className="flex w-full items-center gap-3 text-left text-sm">
                <span className={cx('w-9 shrink-0 text-center text-lg font-black', f.holiday || parseYmd(f.date).getDay() === 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-700 dark:text-slate-200')}>{num(parseYmd(f.date).getDate())}</span>
                <span className="muted w-10 shrink-0 text-xs">{WEEK[lang][parseYmd(f.date).getDay()]}</span>
                <span className={cx('min-w-0 flex-1', f.holiday ? 'font-semibold text-red-600 dark:text-red-400' : 'text-orange-700 dark:text-orange-300')}>{lang === 'mr' ? f.mr : f.en}</span>
              </button></li>))}</ul> : <p className="muted text-sm">—</p>}
            <p className="muted mt-3 text-[11px]">{L('तिथी व सणांच्या तारखा गणितावर आधारित आहेत (मुंबई). काही वेळा पंचांगापेक्षा एक दिवसाचा फरक असू शकतो; ईद/मोहरम चंद्रदर्शनावर अवलंबून.', 'Tithis and festival dates are computed (Mumbai). They can differ by a day from printed almanacs; Eid/Muharram depend on moon sighting.')}</p>
          </Card>
        </div>
      </div>

      {edit && <EditModal open title={events.some(e => e.id === edit.id) ? 'Edit' : edit.kind === 'holiday' ? 'Add holiday' : 'New event'} fields={FIELDS} initial={edit as unknown as Record<string, unknown>} onClose={() => setEdit(null)}
        onSave={async v => { const e = v as unknown as CalEvent; await db.events.put({ ...e, remind: Number(e.remind), notified: false }); toast('Saved'); }}
        onDelete={events.some(e => e.id === edit.id) ? async () => { const e = events.find(x => x.id === edit.id)!; await db.events.delete(e.id); toast('Deleted', { action: { label: 'Undo', fn: () => db.events.put(e) } }); } : undefined} />}
    </div>
  );
}
