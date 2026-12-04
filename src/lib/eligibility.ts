import type { Exam, Settings, Category } from './db';
import { ageOn, isYmd, today } from './dates';

export type Verdict = 'Eligible' | 'Not Eligible' | 'Needs Verification';
export interface EligibilityResult { verdict: Verdict; reasons: string[]; age?: number; maxAllowed?: number }

/* Parse free-text age rules like "20–30 yrs (SC/ST +5, OBC-NCL +3, PwBD +10)" or "≤28 (Gen), OBC +3". */
export function parseAgeRule(text: string): { minAge: number | null; maxAge: number | null; relaxation: Exam['relaxation'] } {
  const t = (text || '').replace(/[–—]/g, '-');
  let minAge: number | null = null, maxAge: number | null = null;
  if (/no age limit/i.test(t)) return { minAge: 0, maxAge: 99, relaxation: {} };
  const range = t.match(/(\d{2})\s*-\s*(\d{2})/);
  if (range) { minAge = +range[1]; maxAge = +range[2]; }
  else {
    const le = t.match(/(?:≤|<=|upto|up to|max(?:imum)?|below)\s*(\d{2})/i);
    if (le) maxAge = +le[1];
    const ge = t.match(/(?:≥|>=|min(?:imum)?|at least)\s*(\d{2})/i);
    if (ge) minAge = +ge[1];
  }
  const relaxation: Exam['relaxation'] = {};
  const re = /(SC\/ST|SC|ST|OBC(?:-NCL)?|EWS|PwBD|PWD)\s*\+\s*(\d{1,2})/gi;
  for (const m of t.matchAll(re)) {
    const k = m[1].toUpperCase(), v = +m[2];
    if (k === 'SC/ST') { relaxation.SC = v; relaxation.ST = v; }
    else if (k.startsWith('OBC')) relaxation.OBC = v;
    else if (k === 'PWBD' || k === 'PWD') relaxation.PwBD = v;
    else relaxation[k as Category] = v;
  }
  return { minAge, maxAge, relaxation };
}

const EDU_RANK: [RegExp, number][] = [
  [/ph\.?d/i, 5], [/m\.?tech|m\.?e\b|mca|m\.?sc|post.?grad|\bpg\b|master/i, 4],
  [/b\.?e\b|b\.?tech|bca|b\.?sc|graduat|degree|bachelor/i, 3], [/diploma/i, 2], [/12th|hsc|intermediate/i, 1], [/10th|ssc|matric/i, 0],
];
/* Requirement → lowest level it accepts ("B.Tech OR PG" = B.Tech). Your profile → highest level. */
const eduRanks = (s: string) => EDU_RANK.filter(([r]) => r.test(s)).map(([, n]) => n);
const needRank = (s: string) => { const r = eduRanks(s); return r.length ? Math.min(...r) : -1; };
const haveRank = (s: string) => { const r = eduRanks(s); return r.length ? Math.max(...r) : -1; };

/* Category relaxation: exam-specific first, else standard central-govt defaults. */
const DEFAULT_RELAX: Record<Category | 'PwBD', number> = { GEN: 0, EWS: 0, OBC: 3, SC: 5, ST: 5, PwBD: 10 };

export function checkEligibility(e: Exam, s: Settings): EligibilityResult {
  const reasons: string[] = [];
  let unknown = false, fail = false;

  // ---- Age ----
  const on = isYmd(e.ageCutoffDate) ? e.ageCutoffDate : isYmd(e.lastDate) ? e.lastDate : '';
  let age: number | undefined, maxAllowed: number | undefined;
  if (!s.dob) { unknown = true; reasons.push('Add your date of birth in Settings → Profile.'); }
  else if (e.minAge == null && e.maxAge == null) { unknown = true; reasons.push('Age limit not recorded for this exam.'); }
  else if ((e.maxAge ?? 0) >= 99 && !e.minAge) reasons.push('No age limit.');
  else {
    const refDate = on || today();
    age = ageOn(s.dob, refDate);
    const hasCustom = Object.keys(e.relaxation || {}).length > 0;
    // Commissioned officer entries (Army/Navy/IAF) have no category age relaxation.
    const uniformed = /army|navy|air force|afcat|\btgc\b|ssc ?\(?tech|\bnda\b|\bcds\b/i.test(e.name + ' ' + e.org) && !/civilian/i.test(e.name + ' ' + e.role);
    let relax = uniformed ? 0 : hasCustom ? (e.relaxation[s.category] ?? 0) : DEFAULT_RELAX[s.category];
    if (s.pwbd && !uniformed) relax += hasCustom ? (e.relaxation.PwBD ?? 0) : DEFAULT_RELAX.PwBD;
    if (e.maxAge != null) maxAllowed = e.maxAge + relax;
    if (e.minAge != null && age < e.minAge) { fail = true; reasons.push(`Age ${age} is below minimum ${e.minAge}.`); }
    else if (maxAllowed != null && age > maxAllowed) { fail = true; reasons.push(`Age ${age} exceeds max ${maxAllowed}${relax ? ` (incl. +${relax} ${s.category}${s.pwbd ? '+PwBD' : ''} relaxation)` : ''}.`); }
    else reasons.push(`Age ${age} on ${refDate}${on ? '' : ' (today — cutoff date unknown)'} is within ${e.minAge ?? '—'}–${maxAllowed ?? '—'}${relax ? ` (+${relax} relaxation)` : ''}.`);
    if (!on) unknown = true;
  }

  // ---- Education ----
  const need = needRank(e.education), have = haveRank(s.education);
  if (!e.education) { unknown = true; reasons.push('Education requirement not recorded.'); }
  else if (need < 0 || have < 0) { unknown = true; reasons.push(`Check degree/branch: “${e.education.slice(0, 120)}”.`); }
  else if (have < need) { fail = true; reasons.push('Your qualification is below the requirement.'); }
  else {
    reasons.push('Qualification level matches.');
    if (/verify|likely|check|may/i.test(e.education + e.eligibilityText)) { unknown = true; reasons.push('Branch acceptance needs confirming in the official notification.'); }
  }

  // ---- Final year ----
  if (s.finalYear) {
    if (e.finalYearAllowed === 'no') { fail = true; reasons.push(`Final-year students not allowed — degree needed by the closing date (you graduate ${s.gradYear}).`); }
    else if (e.finalYearAllowed === 'unknown') { unknown = true; reasons.push('Unclear whether final-year students may apply.'); }
    else reasons.push('Final-year students may apply.');
  }

  // ---- Explicit status from source (e.g. "NOT ELIGIBLE (yet)") ----
  if (/not eligible/i.test(e.eligibilityText)) { fail = true; reasons.push(`Source note: ${e.eligibilityText}`); }

  return { verdict: fail ? 'Not Eligible' : unknown ? 'Needs Verification' : 'Eligible', reasons, age, maxAllowed };
}

export function inferFinalYear(text: string): Exam['finalYearAllowed'] {
  if (/final[- ]year[^.]*\b(not|cannot)\b|graduates only|must hold degree|not eligible unless|(needed|required) by (the )?closing|^graduates\b|^no\b|experience (typically )?required/i.test(text)) return 'no';
  if (/final[- ]year (allowed|students may|can apply)|yes\s*[–-]\s*final|^yes/i.test(text)) return 'yes';
  return 'unknown';
}
