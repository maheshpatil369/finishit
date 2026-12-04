import { useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Upload, Sheet, Trash2, Download, Plus, ArrowUpDown, CalendarClock, Hash, Type, CalendarDays, FileSpreadsheet, Wand2 } from 'lucide-react';
import { db } from '../lib/db';
import { importWorkbook, exportRowsToFile, readWorkbook, datasetToBuffer } from '../lib/importer';
import { toYmd, daysLeft, fmtDate, relDays } from '../lib/dates';
import { Badge, Card, Empty, PageHeader, SearchBox, Stat, cx, useToast } from '../components/ui';

type Row = Record<string, unknown>;
type ColInfo = { name: string; kind: 'number' | 'date' | 'text' | 'empty'; filled: number; unique: number; min?: number; max?: number; avg?: number; sum?: number; top: [string, number][] };

function analyze(columns: string[], rows: Row[]): ColInfo[] {
  return columns.map(name => {
    const vals = rows.map(r => r[name]).filter(v => v !== null && v !== undefined && v !== '');
    const nums = vals.map(v => (typeof v === 'number' ? v : typeof v === 'string' && /^-?[\d,]+(\.\d+)?$/.test(v.trim()) ? +v.replace(/,/g, '') : NaN)).filter(n => !isNaN(n));
    const dates = vals.map(v => toYmd(v)).filter(Boolean);
    const counts = new Map<string, number>();
    vals.forEach(v => counts.set(String(v), (counts.get(String(v)) || 0) + 1));
    const kind: ColInfo['kind'] = !vals.length ? 'empty' : dates.length >= vals.length * 0.7 && !/^#|count|minutes|score|%/i.test(name) ? 'date' : nums.length >= vals.length * 0.8 ? 'number' : 'text';
    const info: ColInfo = { name, kind, filled: vals.length, unique: counts.size, top: [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5) };
    if (kind === 'number' && nums.length) { info.min = Math.min(...nums); info.max = Math.max(...nums); info.sum = nums.reduce((a, b) => a + b, 0); info.avg = info.sum / nums.length; }
    return info;
  });
}

export default function Excel() {
  const toast = useToast();
  const sets = useLiveQuery(() => db.datasets.orderBy('updated').reverse().toArray(), []) ?? [];
  const [selId, setSelId] = useState<string | null>(null);
  const [sheetIdx, setSheetIdx] = useState(0);
  const [mapModules, setMapModules] = useState(true);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const ds = sets.find(s => s.id === selId) ?? sets[0];
  const sheet = ds?.sheets[Math.min(sheetIdx, (ds?.sheets.length || 1) - 1)];

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    for (const f of Array.from(files)) {
      try {
        if (f.size > 25 * 1024 * 1024) { toast(`${f.name} is larger than 25 MB`, { tone: 'err' }); continue; }
        const buf = await f.arrayBuffer();
        const id = 'file:' + f.name;
        if (mapModules) {
          const res = await importWorkbook(f.name, buf, { overwrite: false, asDataset: true });
          const mapped = Object.entries(res.counts).filter(([k]) => k !== 'datasets').map(([k, v]) => `${v} ${k}`).join(', ');
          toast(`Imported ${f.name}${mapped ? ` → ${mapped}` : ''}`);
        } else {
          const sheets = readWorkbook(buf);
          await db.datasets.put({ id, name: f.name.replace(/\.[^.]+$/, ''), fileName: f.name, created: Date.now(), updated: Date.now(), sheets: sheets.map(s => ({ name: s.name, columns: s.columns, rows: s.rows })) });
          toast(`Imported ${f.name}`);
        }
        setSelId(id); setSheetIdx(0);
      } catch (e) { toast(`Could not read ${f.name}: ${(e as Error).message}`, { tone: 'err' }); }
    }
    setBusy(false);
  };

  const updateSheet = async (rows: Row[], columns = sheet!.columns) => {
    const sheets = ds!.sheets.map(s => (s === sheet ? { ...s, rows, columns } : s));
    await db.datasets.update(ds!.id, { sheets, updated: Date.now() });
  };

  return (
    <div>
      <PageHeader title="Excel Analyzer" subtitle="Upload .xlsx / .xls / .csv → automatic stats, deadlines and insights · edit and export"
        actions={<>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-brand-600" checked={mapModules} onChange={e => setMapModules(e.target.checked)} />Smart-fill modules</label>
          <button className="btn-primary" disabled={busy} onClick={() => fileRef.current?.click()}><Upload size={16} />{busy ? 'Reading…' : 'Upload'}</button>
          <input ref={fileRef} type="file" hidden multiple accept=".xlsx,.xls,.csv,.ods" onChange={e => { upload(e.target.files); e.target.value = ''; }} />
        </>} />

      <div onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={e => { e.preventDefault(); setDrag(false); upload(e.dataTransfer.files); }}
        className={cx('mb-5 rounded-2xl border-2 border-dashed p-5 text-center text-sm transition', drag ? 'border-brand-500 bg-brand-50 dark:bg-brand-500/10' : 'border-slate-300 dark:border-white/10')}>
        <FileSpreadsheet className="mx-auto mb-1 text-slate-400" /> Drop Excel/CSV files here. <span className="muted">With “Smart-fill” on, recognised sheets (exams, DSA, jobs, skills, habits, resources…) are also added to the matching modules.</span>
      </div>

      {sets.length > 0 && (
        <div className="scroll-thin mb-4 flex gap-2 overflow-x-auto pb-1">
          {sets.map(s => (
            <div key={s.id} className={cx('card flex shrink-0 items-center gap-2 p-2 pl-3', ds?.id === s.id && 'ring-2 ring-brand-500')}>
              <button className="text-left" onClick={() => { setSelId(s.id); setSheetIdx(0); }}><div className="max-w-52 truncate text-sm font-semibold">{s.name}</div><div className="muted text-xs">{s.sheets.length} sheets · {s.sheets.reduce((a, x) => a + x.rows.length, 0)} rows</div></button>
              <button className="btn-icon !size-8" title="Re-run smart import" onClick={async () => { const wb = datasetToBuffer(s); const r = await importWorkbook(s.fileName, wb, { asDataset: false }); toast(`Smart-filled: ${Object.entries(r.counts).map(([k, v]) => `${v} ${k}`).join(', ') || 'nothing recognised'}`); }}><Wand2 size={15} /></button>
              <button className="btn-icon !size-8 hover:!text-red-500" title="Delete dataset" onClick={async () => { await db.datasets.delete(s.id); toast('Dataset deleted', { action: { label: 'Undo', fn: () => db.datasets.put(s) } }); }}><Trash2 size={15} /></button>
            </div>))}
        </div>
      )}

      {ds && sheet ? (<>
        <div className="scroll-thin mb-4 flex gap-1 overflow-x-auto pb-1">
          {ds.sheets.map((s, i) => <button key={s.name} onClick={() => setSheetIdx(i)} className={cx('chip shrink-0 !px-3 !py-1.5', i === sheetIdx ? 'bg-brand-600 text-white' : 'bg-slate-100 dark:bg-white/10')}>{s.name} <span className="opacity-60">{s.rows.length}</span></button>)}
        </div>
        <SheetView key={ds.id + sheetIdx} name={`${ds.name} — ${sheet.name}`} columns={sheet.columns} rows={sheet.rows} onChange={updateSheet}
          onExport={type => exportRowsToFile(`${ds.name}-${sheet.name}.${type}`, [{ name: sheet.name, rows: sheet.rows }], type)}
          onExportAll={() => exportRowsToFile(`${ds.name}.xlsx`, ds.sheets.map(s => ({ name: s.name, rows: s.rows })))} />
      </>) : <Card><Empty icon={<Sheet />} title="No datasets yet">Upload a spreadsheet to analyse it. Files in the project’s <code>source/</code> folder are imported automatically on first launch.</Empty></Card>}
    </div>
  );
}

function SheetView({ name, columns, rows, onChange, onExport, onExportAll }: { name: string; columns: string[]; rows: Row[]; onChange: (rows: Row[], cols?: string[]) => void; onExport: (t: 'csv' | 'xlsx') => void; onExportAll: () => void }) {
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<{ col: string; dir: 1 | -1 } | null>(null);
  const [page, setPage] = useState(0);
  const PER = 50;
  const info = useMemo(() => analyze(columns, rows), [columns, rows]);
  const dateCols = info.filter(c => c.kind === 'date');
  const numCols = info.filter(c => c.kind === 'number');
  const deadlines = useMemo(() => {
    const out: { label: string; col: string; date: string; d: number }[] = [];
    const labelCol = columns.find(c => info.find(i => i.name === c)?.kind === 'text') || columns[0];
    rows.forEach(r => dateCols.forEach(c => { const d = toYmd(r[c.name]); const n = daysLeft(d); if (d && n !== null && n >= 0 && n <= 90) out.push({ label: String(r[labelCol] ?? ''), col: c.name, date: d, d: n }); }));
    return out.sort((a, b) => a.d - b.d).slice(0, 12);
  }, [rows, dateCols, columns, info]);

  const filtered = useMemo(() => {
    let r = rows.map((row, i) => ({ row, i }));
    if (q) r = r.filter(({ row }) => Object.values(row).some(v => String(v ?? '').toLowerCase().includes(q.toLowerCase())));
    if (sort) r.sort((a, b) => { const x = a.row[sort.col], y = b.row[sort.col]; return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x ?? '').localeCompare(String(y ?? ''), undefined, { numeric: true })) * sort.dir; });
    return r;
  }, [rows, q, sort]);
  const pages = Math.max(1, Math.ceil(filtered.length / PER));
  const view = filtered.slice(page * PER, page * PER + PER);
  const setCell = (i: number, col: string, v: string) => { const next = rows.slice(); const num = v.trim() !== '' && !isNaN(+v) ? +v : v; next[i] = { ...next[i], [col]: num }; onChange(next); };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat icon={<Sheet size={20} />} label="Rows" value={rows.length} hint={name} />
        <Stat icon={<Type size={20} />} tone="violet" label="Columns" value={columns.length} hint={`${info.filter(i => i.kind === 'text').length} text`} />
        <Stat icon={<Hash size={20} />} tone="green" label="Numeric columns" value={numCols.length} />
        <Stat icon={<CalendarDays size={20} />} tone="amber" label="Date columns" value={dateCols.length} hint={deadlines.length ? `${deadlines.length} upcoming dates` : undefined} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Column insights" className="lg:col-span-2">
          <div className="scroll-thin grid max-h-80 gap-2 overflow-y-auto sm:grid-cols-2">
            {info.filter(c => c.kind !== 'empty').map(c => (
              <div key={c.name} className="rounded-xl bg-slate-50 p-3 text-xs dark:bg-white/5">
                <div className="mb-1 flex items-center gap-2"><span className="min-w-0 flex-1 truncate font-semibold">{c.name}</span><Badge tone={c.kind === 'number' ? 'green' : c.kind === 'date' ? 'amber' : 'slate'}>{c.kind}</Badge></div>
                <div className="muted">{c.filled}/{rows.length} filled · {c.unique} unique</div>
                {c.kind === 'number' && <div>min {fmtN(c.min)} · max {fmtN(c.max)} · avg {fmtN(c.avg)} · sum {fmtN(c.sum)}</div>}
                {c.kind === 'text' && c.unique <= rows.length * 0.6 && <div className="mt-1 flex flex-wrap gap-1">{c.top.slice(0, 4).map(([v, n]) => <Badge key={v}>{v.slice(0, 22)} ×{n}</Badge>)}</div>}
              </div>))}
          </div>
        </Card>
        <Card title={<span className="flex items-center gap-1.5"><CalendarClock size={16} />Upcoming dates (90 days)</span>}>
          {deadlines.length ? <ul className="space-y-2 text-sm">{deadlines.map((d, i) => (
            <li key={i} className="flex items-start gap-2"><Badge tone={d.d <= 7 ? 'red' : d.d <= 30 ? 'amber' : 'slate'}>{relDays(d.d)}</Badge><span className="min-w-0 flex-1"><span className="font-medium">{d.label || '—'}</span><span className="muted block text-xs">{d.col}: {fmtDate(d.date)}</span></span></li>))}</ul>
            : <p className="muted text-sm">No dates in the next 90 days.</p>}
        </Card>
      </div>

      <Card pad={false}>
        <div className="flex flex-wrap items-center gap-2 p-3">
          <SearchBox value={q} onChange={v => { setQ(v); setPage(0); }} placeholder="Filter rows…" />
          <button className="btn-ghost" onClick={() => onChange([...rows, Object.fromEntries(columns.map(c => [c, '']))])}><Plus size={16} />Row</button>
          <button className="btn-ghost" onClick={() => { const n = prompt('New column name'); if (n && !columns.includes(n)) onChange(rows.map(r => ({ ...r, [n]: '' })), [...columns, n]); }}><Plus size={16} />Column</button>
          <button className="btn-ghost" onClick={() => onExport('csv')}><Download size={16} />CSV</button>
          <button className="btn-ghost" onClick={() => onExport('xlsx')}><Download size={16} />Sheet</button>
          <button className="btn-ghost" onClick={onExportAll}><Download size={16} />Workbook</button>
        </div>
        <div className="table-wrap scroll-thin mx-3 mb-3 max-h-[60dvh]">
          <table className="tbl">
            <thead><tr><th className="w-10">#</th>{columns.map(c => <th key={c}><button className="flex items-center gap-1" onClick={() => setSort(s => s?.col === c ? (s.dir === 1 ? { col: c, dir: -1 } : null) : { col: c, dir: 1 })}>{c}<ArrowUpDown size={12} className={cx(sort?.col === c ? 'text-brand-500' : 'opacity-30')} /></button></th>)}<th /></tr></thead>
            <tbody>{view.map(({ row, i }) => (
              <tr key={i} className="hover:bg-slate-50 dark:hover:bg-white/5">
                <td className="muted text-xs">{i + 1}</td>
                {columns.map(c => <td key={c} className="min-w-28 max-w-80 !p-0"><div contentEditable suppressContentEditableWarning className="whitespace-pre-wrap break-words px-3 py-2 outline-none focus:bg-brand-50 dark:focus:bg-brand-500/10"
                  onBlur={e => { const v = e.currentTarget.innerText; if (v !== String(row[c] ?? '')) setCell(i, c, v); }}>{row[c] == null ? '' : String(row[c])}</div></td>)}
                <td><button className="btn-icon !size-7 hover:!text-red-500" aria-label="Delete row" onClick={() => onChange(rows.filter((_, j) => j !== i))}><Trash2 size={14} /></button></td>
              </tr>))}</tbody>
          </table>
        </div>
        <div className="muted flex items-center justify-between px-3 pb-3 text-xs">
          <span>{filtered.length} rows{q && ` (filtered from ${rows.length})`} · click a cell to edit</span>
          {pages > 1 && <div className="flex items-center gap-2"><button className="btn-ghost !py-1" disabled={!page} onClick={() => setPage(page - 1)}>Prev</button>{page + 1}/{pages}<button className="btn-ghost !py-1" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>Next</button></div>}
        </div>
      </Card>
    </div>
  );
}
const fmtN = (n?: number) => (n === undefined ? '—' : Math.abs(n) >= 1000 ? n.toLocaleString(undefined, { maximumFractionDigits: 0 }) : +n.toFixed(2));
