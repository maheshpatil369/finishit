import type { DsaProblem, Task, HabitLog } from './db';
import { today, addDays } from './dates';

export function solvedByDay(dsa: DsaProblem[]) {
  const m = new Map<string, number>();
  for (const p of dsa) if (p.status === 'solved') m.set(p.date, (m.get(p.date) || 0) + 1);
  return m;
}
/* Consecutive days meeting the target, counting today only if met (otherwise from yesterday). */
export function streak(byDay: Map<string, number>, target: number) {
  let d = today(), n = 0;
  if ((byDay.get(d) || 0) < target) d = addDays(d, -1);
  while ((byDay.get(d) || 0) >= target) { n++; d = addDays(d, -1); }
  return n;
}
export function bestStreak(byDay: Map<string, number>, target: number) {
  const days = [...byDay.entries()].filter(([, v]) => v >= target).map(([k]) => k).sort();
  let best = 0, cur = 0, prev = '';
  for (const d of days) { cur = prev && addDays(prev, 1) === d ? cur + 1 : 1; best = Math.max(best, cur); prev = d; }
  return best;
}
export function lastNDays(n: number) { const t = today(); return Array.from({ length: n }, (_, i) => addDays(t, i - n + 1)); }

export function taskDoneByDay(tasks: Task[]) {
  const m = new Map<string, number>();
  for (const t of tasks) if (t.done && t.doneAt) { const d = new Date(t.doneAt); const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; m.set(k, (m.get(k) || 0) + 1); }
  return m;
}
export function habitScore(h?: HabitLog) {
  if (!h) return 0;
  const parts = [h.studyMinutes >= 60, h.dsaSolved >= 1, h.csTopic, h.govt, h.applications > 0, h.project, h.slept7];
  return Math.round((parts.filter(Boolean).length / parts.length) * 100);
}
