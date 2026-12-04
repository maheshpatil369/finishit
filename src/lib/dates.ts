export const pad = (n: number) => String(n).padStart(2, '0');
export function ymd(d = new Date()) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
export const today = () => ymd();
export function parseYmd(s: string) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
export function isYmd(s: unknown): s is string { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s); }
export function dayNum(s: string) { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; }
export function daysBetween(a: string, b: string) { return dayNum(b) - dayNum(a); }
export function daysLeft(s: string) { return isYmd(s) ? daysBetween(today(), s) : null; }
export function addDays(s: string, n: number) { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); }
export const toMin = (hhmm: string) => { const [h, m] = (hhmm || '0:0').split(':').map(Number); return h * 60 + (m || 0); };
export const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
export function inQuiet(min: number, on: boolean, a: string, b: string) {
  if (!on) return false;
  const s = toMin(a), e = toMin(b);
  if (s === e) return false;
  return s < e ? min >= s && min < e : min >= s || min < e;
}
export function fmtDate(s: string, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }) {
  return isYmd(s) ? parseYmd(s).toLocaleDateString(undefined, opts) : s || '—';
}
export function relDays(n: number | null) {
  if (n === null) return '';
  if (n === 0) return 'today';
  if (n === 1) return 'tomorrow';
  if (n === -1) return 'yesterday';
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
}
/* Accepts Excel serials, Date objects, "12 Jan 2027", "2027-01-12", "12/01/2027" (D/M/Y). Returns '' if unknown. */
export function toYmd(v: unknown): string {
  if (v == null || v === '') return '';
  if (v instanceof Date && !isNaN(+v)) return ymd(v);
  if (typeof v === 'number' && v > 20000 && v < 80000) return ymd(new Date(Math.round((v - 25569) * 864e5) + new Date().getTimezoneOffset() * 6e4));
  const s = String(v).trim();
  if (isYmd(s.slice(0, 10))) return s.slice(0, 10);
  const dmy = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (dmy) return `${dmy[3]}-${pad(+dmy[2])}-${pad(+dmy[1])}`;
  if (/\d{4}/.test(s) && /[a-z]{3}/i.test(s)) { const d = new Date(s); if (!isNaN(+d)) return ymd(d); }
  return '';
}
/* Age in completed years on a given date. */
export function ageOn(dob: string, on: string) {
  const b = parseYmd(dob), d = parseYmd(on);
  let a = d.getFullYear() - b.getFullYear();
  if (d.getMonth() < b.getMonth() || (d.getMonth() === b.getMonth() && d.getDate() < b.getDate())) a--;
  return a;
}
export function startOfWeek(d: Date) { const x = new Date(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); x.setHours(0, 0, 0, 0); return x; }
