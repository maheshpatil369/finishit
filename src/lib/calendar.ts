import type { CalEvent } from './db';
import { parseYmd } from './dates';

export function occursOn(e: CalEvent, d: string) {
  if (e.date === d) return true;
  if (e.repeat === 'none' || d < e.date) return false;
  const a = parseYmd(e.date), b = parseYmd(d);
  if (e.repeat === 'daily') return true;
  if (e.repeat === 'weekly') return a.getDay() === b.getDay();
  if (e.repeat === 'monthly') return a.getDate() === b.getDate();
  return false;
}
