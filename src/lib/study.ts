/* 2027 Daily Study & Challenge Planner: importer + analysis helpers. */
import * as XLSX from 'xlsx';
import { db, type StudyItem } from './db';
import { addDays, parseYmd } from './dates';

type Cell = unknown;
const s = (v: Cell) => (v == null ? '' : String(v)).trim();
const n = (v: Cell): number => { const x = typeof v === 'number' ? v : parseFloat(s(v)); return isNaN(x) ? 0 : x; };
const serialYmd = (x: number) => new Date(Math.round((Math.floor(x) - 25569) * 864e5)).toISOString().slice(0, 10);
const dateOf = (v: Cell) => (typeof v === 'number' && v > 30000 && v < 80000 ? serialYmd(v) : /^\d{4}-\d{2}-\d{2}/.test(s(v)) ? s(v).slice(0, 10) : '');
function timeOf(v: Cell): string {
  let mins: number | null = null;
  if (typeof v === 'number') mins = Math.round((v % 1) * 1440);
  else { const m = s(v).match(/^(\d{1,2}):(\d{2})/); if (m) mins = +m[1] * 60 + +m[2]; }
  if (mins == null) return '';
  mins = ((mins % 1440) + 1440) % 1440;
  return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
}
const linkFor = (row: Cell[], i: number) => s(row[18 + i]);

export function isPlanner(wb: XLSX.WorkBook) { return wb.SheetNames.includes('Daily Challenge Tracker'); }

export function parsePlanner(data: ArrayBuffer, fileName: string): StudyItem[] {
  const wb = XLSX.read(data, { type: 'array' });
  if (!isPlanner(wb)) return [];
  const aoa = (name: string) => wb.Sheets[name] ? XLSX.utils.sheet_to_json<Cell[]>(wb.Sheets[name], { header: 1, defval: null, raw: true }) : [];
  const source = `xlsx:${fileName}`;
  const out: StudyItem[] = [];

  // Daily timetable: three schedules stacked in columns B–F
  let type = '', order = 0;
  for (const r of aoa('Daily Timetable')) {
    const b = s(r[1]);
    if (/^INTERNSHIP DAY/i.test(b)) type = 'Internship';
    else if (/^WEEKEND DAY/i.test(b)) type = 'Weekend';
    else if (/^HOLIDAY/i.test(b)) type = 'Holiday';
    else if (type && s(r[3]) && timeOf(r[1]) && timeOf(r[2]) && !/^start$/i.test(b)) {
      out.push({ id: `study:block:${type}:${order}`, kind: 'block', date: '', order: order++, title: s(r[3]), dayType: type,
        start: timeOf(r[1]), end: timeOf(r[2]), type: s(r[5]) || 'Other', source });
    }
  }

  // Daily tracker
  for (const r of aoa('Daily Challenge Tracker')) {
    const d = dateOf(r[0]); if (!d) continue;
    const clean = (v: Cell) => { const t = s(v); return t === '–' || t === '-' ? '' : t; };
    out.push({ id: `study:day:${d}`, kind: 'day', date: d, order: 0, title: clean(r[4]) || clean(r[3]), dayType: s(r[2]), phase: s(r[3]),
      dsa: clean(r[4]), apt: clean(r[5]), college: /add subjects/i.test(s(r[6])) ? '' : clean(r[6]),
      plan: { dsa: n(r[7]), apt: n(r[8]), college: n(r[9]) },
      actual: { dsa: n(r[11]), apt: n(r[12]), college: n(r[13]) },
      focus: n(r[17]) || undefined, slept: /^y/i.test(s(r[18])) || undefined, remarks: s(r[19]), source });
  }

  // DSA 45-day challenge
  for (const r of aoa('DSA 45-Day Challenge')) {
    const day = n(r[0]), d = dateOf(r[1]);
    if (!day || !d || typeof r[0] !== 'number') continue;
    const problems = [4, 5, 6, 7].map((c, i) => ({ name: s(r[c]), url: linkFor(r, i), stretch: c === 7 })).filter(p => p.name);
    out.push({ id: `study:challenge:${day}`, kind: 'challenge', date: d, order: day, title: s(r[2]), learn: s(r[3]), problems,
      target: n(r[8]), hours: n(r[9]), confidence: n(r[14]) || undefined, notes: s(r[16]), done: /done|complete/i.test(s(r[13])), source });
  }

  // Aptitude lessons + weekly mocks
  let inMocks = false;
  for (const r of aoa('Aptitude Planner')) {
    if (/^mock$/i.test(s(r[0]))) { inMocks = true; continue; }
    if (typeof r[0] !== 'number') continue;
    const d = dateOf(r[1]);
    if (!inMocks) out.push({ id: `study:lesson:${r[0]}`, kind: 'lesson', date: d, order: r[0] as number, title: s(r[3]), section: s(r[2]), cover: s(r[4]),
      questions: n(r[5]), hours: n(r[6]), attempted: n(r[7]), correct: n(r[8]), done: /done|complete/i.test(s(r[11])), source });
    else if (d) out.push({ id: `study:mock:${r[0]}`, kind: 'mock', date: d, order: r[0] as number, title: s(r[3]), section: s(r[2]), cover: s(r[4]),
      questions: n(r[5]), minutes: n(r[6]), score: r[7] == null ? undefined : n(r[7]), outOf: n(r[8]) || n(r[5]), done: r[7] != null, source });
  }
  return out;
}

export async function importPlanner(data: ArrayBuffer, fileName: string, overwrite = false) {
  const items = parsePlanner(data, fileName);
  if (!items.length) return 0;
  if (overwrite) await db.study.bulkPut(items);
  else {
    const have = new Set((await db.study.bulkGet(items.map(i => i.id))).filter(Boolean).map(x => x!.id));
    await db.study.bulkPut(items.filter(i => !have.has(i.id)));
  }
  return items.length;
}

/* ---------------- Analysis ---------------- */
export const STREAK_MIN = 0.5, COMPLETE_AT = 0.8;
export const sum = (h?: { dsa: number; apt: number; college: number }) => (h ? h.dsa + h.apt + h.college : 0);

export function dayStatus(d: StudyItem, today: string) {
  const plan = sum(d.plan), act = sum(d.actual);
  if (d.date > today) return 'Upcoming';
  if (act === 0) return d.date === today ? 'Today' : 'Missed';
  if (plan === 0 || act / plan >= COMPLETE_AT) return 'Completed';
  return 'Partial';
}

export function streaks(days: StudyItem[], today: string) {
  const sorted = days.filter(d => d.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  let cur = 0, best = 0;
  for (const d of sorted) {
    const ok = sum(d.actual) >= STREAK_MIN;
    if (ok) { cur++; best = Math.max(best, cur); }
    else if (d.date !== today) cur = 0;
  }
  return { current: cur, best };
}

export interface WeekStat { label: string; from: string; to: string; planned: number; logged: number; dsa: number; apt: number; college: number;
  completed: number; studyDays: number; focus: number | null; slept: number; score: number | null }

/** Weekly score as defined in the workbook: 50% hours, 30% consistency, 20% focus. */
export function weeks(days: StudyItem[], today: string): WeekStat[] {
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
  if (!sorted.length) return [];
  const out: WeekStat[] = [];
  let i = 0, w = 1;
  while (i < sorted.length) {
    const start = sorted[i].date;
    const dow = parseYmd(start).getDay();
    const end = addDays(start, dow === 0 ? 0 : 7 - dow); // weeks end on Sunday
    const chunk: StudyItem[] = [];
    while (i < sorted.length && sorted[i].date <= end) chunk.push(sorted[i++]);
    const past = chunk.filter(d => d.date <= today);
    const planned = chunk.reduce((a, d) => a + sum(d.plan), 0);
    const plannedSoFar = past.reduce((a, d) => a + sum(d.plan), 0);
    const logged = past.reduce((a, d) => a + sum(d.actual), 0);
    const completed = past.filter(d => dayStatus(d, today) === 'Completed').length;
    const foc = past.filter(d => d.focus).map(d => d.focus!);
    const focus = foc.length ? foc.reduce((a, b) => a + b, 0) / foc.length : null;
    let score: number | null = null;
    if (past.length && logged > 0) {
      const hrs = Math.min(1, plannedSoFar ? logged / plannedSoFar : 1), cons = completed / past.length;
      score = focus == null ? (hrs * 0.5 + cons * 0.3) / 0.8 : hrs * 0.5 + cons * 0.3 + (focus / 5) * 0.2;
      score = Math.round(score * 100);
    }
    out.push({ label: `W${w++}`, from: start, to: chunk[chunk.length - 1].date, planned, logged,
      dsa: past.reduce((a, d) => a + (d.actual?.dsa || 0), 0), apt: past.reduce((a, d) => a + (d.actual?.apt || 0), 0),
      college: past.reduce((a, d) => a + (d.actual?.college || 0), 0),
      completed, studyDays: past.filter(d => sum(d.actual) >= STREAK_MIN).length, focus, slept: past.filter(d => d.slept).length, score });
  }
  return out;
}
export const rating = (s: number | null) => s == null ? '–' : s >= 85 ? 'Excellent' : s >= 70 ? 'Good' : s >= 50 ? 'Fair' : 'Needs reset';

/** Timetable type for a date: plan row's day type, else weekday/weekend. */
export function dayTypeFor(date: string, plan?: StudyItem) {
  if (plan?.dayType) return /holiday|leave/i.test(plan.dayType) ? 'Holiday' : /weekend/i.test(plan.dayType) ? 'Weekend' : 'Internship';
  const d = parseYmd(date).getDay();
  return d === 0 || d === 6 ? 'Weekend' : 'Internship';
}
