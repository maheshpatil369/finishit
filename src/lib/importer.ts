import * as XLSX from 'xlsx';
import { db, uid, type Exam, type DsaTopic, type DsaProblem, type RoadmapItem, type Job, type HabitLog, type Note, type Goal, type Difficulty, type TableName } from './db';
import { toYmd, ymd } from './dates';
import { parseAgeRule, inferFinalYear } from './eligibility';

type Row = Record<string, unknown>;
export interface ParsedSheet { name: string; title: string; columns: string[]; rows: Row[]; preamble: string[] }

const str = (v: unknown) => (v == null ? '' : v instanceof Date ? ymd(v) : String(v)).trim();
const yes = (v: unknown) => /^(y|yes|true|1|done|✓)$/i.test(str(v));
const num = (v: unknown) => { const n = parseFloat(str(v)); return isNaN(n) ? 0 : n; };
const clean = (s: string) => (/^(—|-|–|not announced|varies|n\/a)$/i.test(s) ? '' : s);

/* ---------- Workbook → sheets with auto-detected header row ---------- */
export function readWorkbook(data: ArrayBuffer): ParsedSheet[] {
  const wb = XLSX.read(data, { type: 'array', cellDates: true });
  return wb.SheetNames.map(name => {
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, defval: null, blankrows: false, raw: true });
    // Header = first row with ≥3 text cells (or the first row for small sheets).
    let h = aoa.findIndex(r => r.filter(c => typeof c === 'string' && c.trim()).length >= 3);
    if (h < 0) h = 0;
    const preamble = aoa.slice(0, h).map(r => r.filter(c => c != null).map(str).join(' ')).filter(Boolean);
    const raw = (aoa[h] || []).map((c, i) => str(c) || `Column ${i + 1}`);
    const columns: string[] = [];
    raw.forEach(c => { let k = c, n = 2; while (columns.includes(k)) k = `${c} (${n++})`; columns.push(k); });
    const rows: Row[] = [];
    for (const r of aoa.slice(h + 1)) {
      const o: Row = {};
      let any = false;
      columns.forEach((c, i) => { let v = r[i] ?? null; if (v instanceof Date) v = ymd(v); o[c] = v; if (v !== null && v !== '') any = true; });
      if (any) rows.push(o);
    }
    // Trim trailing empty columns
    const used = columns.filter(c => rows.some(r => r[c] !== null && r[c] !== '') || !/^Column \d+$/.test(c));
    return { name, title: preamble[0] || name, columns: used, rows: rows.map(r => Object.fromEntries(used.map(c => [c, r[c]]))), preamble };
  });
}

/* ---------- Header helpers ---------- */
const findCol = (cols: string[], ...pats: RegExp[]) => { for (const p of pats) { const c = cols.find(x => p.test(x)); if (c) return c; } return ''; };
const has = (cols: string[], ...pats: RegExp[]) => pats.every(p => cols.some(c => p.test(c)));
function getter(s: ParsedSheet) {
  return (row: Row, ...pats: RegExp[]) => { const c = findCol(s.columns, ...pats); return c ? row[c] : null; };
}
const STOP = new Set(['the', 'of', 'and', 'for', 'in', 'via', 'next', 'course', 'exam', 'recruitment', 'cycle', 'posts', 'indian', 'it', '2027', '2028', 'men', 'women']);
const tokens = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(t => t.length > 1 && !STOP.has(t)));
function similarity(a: string, b: string) {
  const A = tokens(a), B = tokens(b);
  if (!A.size || !B.size) return 0;
  let i = 0; A.forEach(t => B.has(t) && i++);
  return i / Math.min(A.size, B.size);
}

/* ---------- Domain mappers ---------- */
export interface ImportResult { counts: Partial<Record<TableName, number>>; sheetsMapped: Record<string, string> }

export async function importWorkbook(fileName: string, data: ArrayBuffer, opts: { overwrite?: boolean; asDataset?: boolean } = {}): Promise<ImportResult> {
  const sheets = readWorkbook(data);
  if (sheets.some(s => s.name === 'Daily Challenge Tracker')) {
    const { importPlanner } = await import('./study');
    const nStudy = await importPlanner(data, fileName, opts.overwrite);
    if (opts.asDataset !== false) {
      const now = Date.now(), id = 'file:' + fileName, prev = await db.datasets.get(id);
      await db.datasets.put({ id, name: fileName.replace(/\.[^.]+$/, ''), fileName, created: prev?.created ?? now, updated: now,
        sheets: sheets.map(s => ({ name: s.name, columns: s.columns, rows: s.rows })) });
    }
    return { counts: { study: nStudy, datasets: 1 }, sheetsMapped: Object.fromEntries(sheets.map(s => [s.name, 'study plan'])) };
  }
  const src = (s: ParsedSheet) => `xlsx:${fileName}:${s.name}`;
  const rid = (s: ParsedSheet, i: number | string) => `${fileName}:${s.name}:${i}`.replace(/\s+/g, '_');
  const out = { exams: [] as Exam[], examTracker: [] as { row: Row; s: ParsedSheet; i: number }[], eligibility: [] as { target: string; text: string }[],
    dsaTopics: [] as DsaTopic[], dsa: [] as DsaProblem[], roadmap: [] as RoadmapItem[], jobs: [] as Job[], habits: [] as HabitLog[], notes: [] as Note[], goals: [] as Goal[] };
  const mapped: Record<string, string> = {};
  const now = Date.now();

  for (const s of sheets) {
    const c = s.columns, g = getter(s);
    // Govt exam detail tables (age limits, branches, final-year rules)
    if (has(c, /age limit/i) && has(c, /official/i)) {
      mapped[s.name] = 'Govt exams (details)';
      s.rows.forEach((r, i) => {
        const name = str(g(r, /^exam|^opportunity|recruitment/i)); if (!name) return;
        const ageText = str(g(r, /age limit/i)), finalText = str(g(r, /final.?year/i));
        const age = parseAgeRule(ageText);
        out.exams.push(blankExam({
          id: rid(s, i), source: src(s), name, org: str(g(r, /organi[sz]ation/i)), role: str(g(r, /role type|^category/i)),
          url: str(g(r, /official/i)), education: str(g(r, /degree|branch|accepted/i)), ...age,
          finalYearAllowed: inferFinalYear(finalText), eligibilityText: [str(g(r, /min marks/i)) && `Marks: ${str(g(r, /min marks/i))}`, `Age: ${ageText}`, `Final year: ${finalText}`, str(g(r, /gate needed/i)) && `GATE: ${str(g(r, /gate needed/i))}`].filter(Boolean).join(' · '),
          selection: str(g(r, /selection/i)), syllabus: str(g(r, /syllabus|structure/i)), difficulty: str(g(r, /difficulty/i)),
          priority: str(g(r, /priority/i)), notes: [str(g(r, /typical cycle/i)), str(g(r, /pay/i)) && `Pay: ${str(g(r, /pay/i))}`, str(g(r, /growth|progression/i))].filter(Boolean).join('\n'),
        }));
      });
    } else if (has(c, /^exam$/i, /last date/i)) {
      mapped[s.name] = 'Govt exams (tracker)';
      s.rows.forEach((row, i) => str(row[c[0]]) && out.examTracker.push({ row, s, i }));
    } else if (has(c, /^target$/i, /status/i)) {
      mapped[s.name] = 'Govt exams (eligibility notes)';
      s.rows.forEach(r => { const t = str(r[c[0]]); if (t) out.eligibility.push({ target: t, text: c.slice(1).map(k => `${k}: ${str(r[k])}`).filter(x => !x.endsWith(': ')).join(' · ') }); });
    } else if (has(c, /^topic$/i, /pattern/i, /problems/i)) {
      mapped[s.name] = 'DSA roadmap';
      s.rows.forEach((r, i) => { const topic = str(g(r, /^topic$/i)); if (!topic) return;
        out.dsaTopics.push({ id: rid(s, i), source: src(s), order: num(g(r, /^#$/)) || i + 1, topic, level: str(g(r, /level/i)), concepts: str(g(r, /concepts/i)),
          patterns: str(g(r, /pattern/i)), target: num(g(r, /problems/i)), scheduled: str(g(r, /scheduled/i)), link: str(g(r, /link/i)),
          relevance: str(g(r, /relevance/i)), revisionNote: str(g(r, /revision/i)) }); });
    } else if (has(c, /problem/i, /difficulty/i)) {
      mapped[s.name] = 'DSA problems';
      s.rows.forEach((r, i) => { const name = str(g(r, /problem/i)); if (!name) return;
        const d = str(g(r, /difficulty/i)).toLowerCase();
        out.dsa.push({ id: rid(s, i), source: src(s), name, date: toYmd(g(r, /^date/i)) || ymd(), link: str(g(r, /link/i)), topic: str(g(r, /topic/i)),
          difficulty: (d.startsWith('h') ? 'Hard' : d.startsWith('m') ? 'Medium' : 'Easy') as Difficulty, pattern: str(g(r, /pattern/i)),
          status: 'solved', solvedAlone: yes(g(r, /without help|alone/i)), timeTaken: num(g(r, /time/i)), confidence: num(g(r, /confidence/i)) || 3,
          solution: '', notes: str(g(r, /notes/i)), nextRevision: toYmd(g(r, /\+3d|revis/i)), revisionStage: 0, created: now }); });
    } else if (/^skill/i.test(c[0]) && has(c, /% complete|status/i) && !has(c, /score/i)) {
      mapped[s.name] = 'Roadmap: skills';
      s.rows.forEach((r, i) => { const t = str(r[c[0]]); if (!t) return;
        out.roadmap.push(roadmapItem(rid(s, i), src(s), trackFor(str(g(r, /category/i)), 'Skills'), t, str(g(r, /notes/i)), str(g(r, /target month/i)), str(g(r, /^status/i)), num(g(r, /%/)), str(g(r, /proof/i)), i)); });
    } else if (/^skill/i.test(c[0]) && has(c, /score|decision/i)) {
      mapped[s.name] = 'Roadmap: skill upgrades';
      s.rows.forEach((r, i) => { const t = str(r[c[0]]); if (!t) return;
        out.roadmap.push(roadmapItem(rid(s, i), src(s), 'Skills', t, `Decision: ${str(g(r, /decision/i))}`, '', '', 0, '', 100 + i)); });
    } else if (has(c, /must-know|topics/i, /done\?|status/i) && has(c, /area|subject/i)) {
      const govt = has(c, /layer/i);
      mapped[s.name] = govt ? 'Roadmap: govt syllabus' : 'Roadmap: interview prep';
      s.rows.forEach((r, i) => { const t = str(g(r, /^subject$|^area$/i)); if (!t) return;
        out.roadmap.push(roadmapItem(rid(s, i), src(s), govt ? 'Govt Syllabus' : 'Interviews', t,
          [str(g(r, /topics/i)), str(g(r, /typical questions/i)) && `Q: ${str(g(r, /typical questions/i))}`, str(g(r, /resource/i)) && `Resource: ${str(g(r, /resource/i))}`].filter(Boolean).join('\n'),
          str(g(r, /month|layer/i)), str(g(r, /done\?|status/i)), 0, '', i)); });
    } else if (has(c, /^month$/i, /objective/i)) {
      mapped[s.name] = 'Roadmap: monthly plan + goals';
      s.rows.forEach((r, i) => { const m = str(r[c[0]]); if (!m) return;
        const d = new Date(m + ' 1'); const end = isNaN(+d) ? '' : ymd(new Date(d.getFullYear(), d.getMonth() + 1, 0));
        const detail = c.slice(1).map(k => `${k}: ${str(r[k])}`).filter(x => !x.endsWith(': ')).join('\n');
        out.roadmap.push(roadmapItem(rid(s, i), src(s), 'Roadmap', `${m} — ${str(g(r, /objective/i))}`, detail, m, str(g(r, /status/i)), 0, '', i));
        out.goals.push({ id: rid(s, 'g' + i), source: src(s), title: `${m}: ${str(g(r, /measurable|objective/i))}`, category: 'Career', targetDate: end, progress: 0, notes: detail, important: true, created: now });
      });
    } else if (has(c, /company/i, /careers|job link/i)) {
      const tracker = has(c, /date applied/i);
      mapped[s.name] = tracker ? 'Jobs (applications)' : 'Jobs (target companies)';
      s.rows.forEach((r, i) => { const company = str(g(r, /company/i)); if (!company) return;
        out.jobs.push({ id: rid(s, i), source: src(s), company, role: str(g(r, /role/i)), link: str(g(r, /careers|job link/i)), location: str(g(r, /location/i)),
          category: str(g(r, /category|source/i)), priority: str(g(r, /priority/i)), status: str(g(r, /^status/i)) || (tracker ? 'Applied' : 'Not started'),
          appliedOn: toYmd(g(r, /date applied/i)), followUp: toYmd(g(r, /follow/i)), interviewDate: toYmd(g(r, /interview date/i)),
          skills: str(g(r, /skills/i)), notes: [str(g(r, /fresher/i)) && `Freshers: ${str(g(r, /fresher/i))}`, str(g(r, /prep level/i)) && `Prep: ${str(g(r, /prep level/i))}`, str(g(r, /contact/i))].filter(Boolean).join(' · ') }); });
    } else if (has(c, /study minutes/i)) {
      mapped[s.name] = 'Daily habits';
      s.rows.forEach(r => { const date = toYmd(r[c[0]]); if (!date) return;
        out.habits.push({ date, source: src(s), studyMinutes: num(g(r, /study minutes/i)), dsaSolved: num(g(r, /dsa/i)), csTopic: yes(g(r, /cs topic/i)), govt: yes(g(r, /govt/i)),
          applications: num(g(r, /applications/i)), project: yes(g(r, /project/i)), slept7: yes(g(r, /slept/i)), notes: str(g(r, /notes/i)) }); });
    } else if (has(c, /resource/i, /link/i)) {
      mapped[s.name] = 'Notes (resources)';
      s.rows.forEach((r, i) => { const t = str(g(r, /resource/i)); if (!t) return;
        out.notes.push({ id: rid(s, i), source: src(s), title: t, body: `${str(g(r, /link/i))}\n\n${str(g(r, /use for/i))}`, category: 'Links', tags: ['resource', str(g(r, /area/i)).toLowerCase()].filter(Boolean), pinned: false, created: now, updated: now }); });
    } else if (s.preamble.length && s.rows.length && s.rows.length <= 60) {
      // Free-form plan/strategy sheets → readable note
      mapped[s.name] = 'Notes (plan)';
      const body = [...s.preamble.slice(1), '', s.columns.filter(x => !/^Column \d+$/.test(x)).join(' | '),
        ...s.rows.map(r => s.columns.map(k => str(r[k])).filter(Boolean).join(' | '))].join('\n').trim();
      out.notes.push({ id: rid(s, 'note'), source: src(s), title: s.title.replace(/^\d+\.\s*/, ''), body, category: 'Career plan', tags: ['plan'], pinned: /readme|final strategy/i.test(s.name), created: now, updated: now });
    }
  }

  // Merge the exam tracker (dates/status) into detail rows by fuzzy name.
  for (const { row, s, i } of out.examTracker) {
    const g = getter(s);
    const name = str(row[s.columns[0]]);
    const best = out.exams.map(e => ({ e, sc: similarity(name, e.name) })).sort((a, b) => b.sc - a.sc)[0];
    const target = best && best.sc >= 0.5 ? best.e : (out.exams.push(blankExam({ id: rid(s, i), source: src(s), name })), out.exams[out.exams.length - 1]);
    Object.assign(target, {
      name, org: str(g(row, /organi[sz]ation/i)) || target.org, role: str(g(row, /job role/i)) || target.role, url: str(g(row, /url/i)) || target.url,
      notificationStatus: str(g(row, /notification status/i)), appStart: toYmd(g(row, /application start/i)), lastDate: toYmd(g(row, /last date/i)), examDate: toYmd(g(row, /exam date/i)),
      priority: str(g(row, /priority/i)) || target.priority, difficulty: str(g(row, /difficulty/i)) || target.difficulty, documents: str(g(row, /documents/i)),
      applied: yes(g(row, /applied/i)), dateVerified: toYmd(g(row, /verified/i)),
      notes: [target.notes, ['Application start', 'Last date', 'Exam date'].map(k => { const v = str(g(row, new RegExp(k, 'i'))); return v && !toYmd(v) && clean(v) ? `${k}: ${v}` : ''; }).filter(Boolean).join(' · '),
        str(g(row, /next action/i)) && `Next action: ${str(g(row, /next action/i))}`].filter(Boolean).join('\n'),
      eligibilityText: [target.eligibilityText, `Tracker: ${str(g(row, /my eligibility/i))}`, str(g(row, /graduation cutoff/i)) && `Cutoff rule: ${str(g(row, /graduation cutoff/i))}`].filter(Boolean).join(' · '),
    });
    if (target.finalYearAllowed === 'unknown') target.finalYearAllowed = inferFinalYear(str(g(row, /graduation cutoff/i)));
    if (!target.syllabus) target.syllabus = str(g(row, /syllabus/i));
  }
  for (const el of out.eligibility) {
    const best = out.exams.map(e => ({ e, sc: similarity(el.target, e.name) })).sort((a, b) => b.sc - a.sc)[0];
    if (best && best.sc >= 0.5) best.e.eligibilityText += ` · Assessment: ${el.text}`;
  }

  // Write: keep user edits unless overwrite=true.
  const counts: ImportResult['counts'] = {};
  const put = async <T,>(name: TableName, rows: T[]) => {
    if (!rows.length) return;
    const table = db.table(name);
    if (opts.overwrite) await table.bulkPut(rows);
    else {
      const keys = rows.map(r => (r as { id?: string; date?: string }).id ?? (r as { date: string }).date);
      const existing = new Set((await table.bulkGet(keys)).map((x, i) => (x ? keys[i] : null)).filter(Boolean));
      await table.bulkPut(rows.filter((_, i) => !existing.has(keys[i])));
    }
    counts[name] = rows.length;
  };
  await db.transaction('rw', [db.exams, db.dsaTopics, db.dsa, db.roadmap, db.jobs, db.habits, db.notes, db.goals, db.datasets], async () => {
    await put('exams', out.exams); await put('dsaTopics', out.dsaTopics); await put('dsa', out.dsa); await put('roadmap', out.roadmap);
    await put('jobs', out.jobs); await put('habits', out.habits); await put('notes', out.notes); await put('goals', out.goals);
    if (opts.asDataset !== false) {
      const id = 'file:' + fileName;
      const prev = await db.datasets.get(id);
      await db.datasets.put({ id, name: fileName.replace(/\.[^.]+$/, ''), fileName, created: prev?.created ?? now, updated: now,
        sheets: sheets.map(s => ({ name: s.name, columns: s.columns, rows: s.rows })) });
      counts.datasets = 1;
    }
  });
  return { counts, sheetsMapped: mapped };
}

function blankExam(p: Partial<Exam> & { id: string; name: string }): Exam {
  return { org: '', role: '', url: '', notificationStatus: '', appStart: '', lastDate: '', examDate: '', fee: '', minAge: null, maxAge: null,
    ageCutoffDate: '', relaxation: {}, education: '', finalYearAllowed: 'unknown', eligibilityText: '', selection: '', syllabus: '',
    priority: '', difficulty: '', documents: '', notes: '', applied: false, dateVerified: '', ...p };
}
function trackFor(cat: string, def: string) {
  if (/dsa/i.test(cat)) return 'DSA';
  if (/core cs/i.test(cat)) return 'Core CS';
  if (/web|backend/i.test(cat)) return 'Development';
  if (/system design|upgrade #1/i.test(cat)) return 'System Design';
  if (/ai/i.test(cat)) return 'Research';
  return def;
}
function roadmapItem(id: string, source: string, track: string, title: string, detail: string, month: string, status: string, percent: number, proof: string, order: number): RoadmapItem {
  const st = /done|yes|complete/i.test(status) ? 'Done' : /progress|started/i.test(status) && !/not/i.test(status) ? 'In progress' : 'Not started';
  return { id, source, track, title, detail, month, status: st, percent: st === 'Done' ? 100 : percent > 1 ? percent : percent * 100, proof, notes: '', order };
}

/* ---------- Bundled /source files (seeded on first run) ---------- */
const SOURCE_FILES = import.meta.glob('/source/*.{xlsx,xls,csv}', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
export const sourceFiles = () => Object.entries(SOURCE_FILES).map(([path, url]) => ({ name: path.split('/').pop()!, url }));

export async function importSourceFiles(overwrite = false) {
  const results: { file: string; result: ImportResult }[] = [];
  for (const f of sourceFiles()) {
    const buf = await (await fetch(f.url)).arrayBuffer();
    results.push({ file: f.name, result: await importWorkbook(f.name, buf, { overwrite }) });
  }
  return results;
}

/* ---------- Export helpers ---------- */
export function exportRowsToFile(fileName: string, sheets: { name: string; rows: Row[] }[], type: 'xlsx' | 'csv' = 'xlsx') {
  const wb = XLSX.utils.book_new();
  for (const s of sheets) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(s.rows.map(flatten)), s.name.slice(0, 31) || 'Sheet');
  XLSX.writeFile(wb, fileName, { bookType: type });
}
function flatten(r: Row): Row {
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Array.isArray(v) ? v.map(x => (typeof x === 'object' ? JSON.stringify(x) : x)).join(', ') : v && typeof v === 'object' ? JSON.stringify(v) : v]));
}
export const newId = uid;

/* Rebuild a workbook from a stored (possibly edited) dataset so smart-import can re-run. */
export function datasetToBuffer(ds: { sheets: { name: string; columns: string[]; rows: Row[] }[] }): ArrayBuffer {
  const wb = XLSX.utils.book_new();
  ds.sheets.forEach(s => XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(s.rows, { header: s.columns }), s.name.slice(0, 31)));
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
}
