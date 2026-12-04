import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { X, Search } from 'lucide-react';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function Card({ title, action, children, className, pad = true }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={cx('card animate-in', className)}>
      {(title || action) && (
        <header className="flex items-center justify-between gap-2 px-4 pt-4 sm:px-5">
          <h3 className="text-sm font-semibold">{title}</h3>
          {action}
        </header>
      )}
      <div className={cx(pad && 'p-4 sm:p-5', !!title && pad && 'pt-3 sm:pt-3')}>{children}</div>
    </section>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
        {subtitle && <p className="muted mt-1 text-sm">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

const TONES = {
  slate: 'bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-300',
  brand: 'bg-brand-100 text-brand-700 dark:bg-brand-500/20 dark:text-brand-400',
  green: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400',
  amber: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-400',
  red: 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-400',
  blue: 'bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-400',
  violet: 'bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-400',
};
export type Tone = keyof typeof TONES;
export const Badge = ({ tone = 'slate', children, className }: { tone?: Tone; children: ReactNode; className?: string }) =>
  <span className={cx('chip', TONES[tone], className)}>{children}</span>;

export function Progress({ value, tone = 'brand', className }: { value: number; tone?: 'brand' | 'green' | 'amber' | 'red'; className?: string }) {
  const c = { brand: 'bg-brand-500', green: 'bg-emerald-500', amber: 'bg-amber-500', red: 'bg-red-500' }[tone];
  return (
    <div className={cx('h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-white/10', className)}>
      <div className={cx('h-full rounded-full transition-[width] duration-700', c)} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

export function Ring({ value, size = 88, stroke = 9, label, sub }: { value: number; size?: number; stroke?: number; label?: ReactNode; sub?: ReactNode }) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, v = Math.max(0, Math.min(100, value));
  return (
    <div className="relative inline-grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} className="fill-none stroke-slate-200 dark:stroke-white/10" />
        <circle cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} strokeLinecap="round" className="fill-none stroke-brand-500 transition-[stroke-dashoffset] duration-700"
          strokeDasharray={c} strokeDashoffset={c * (1 - v / 100)} />
      </svg>
      <div className="absolute text-center leading-tight"><div className="text-lg font-bold">{label ?? `${Math.round(v)}%`}</div>{sub && <div className="muted text-[10px]">{sub}</div>}</div>
    </div>
  );
}

export function Stat({ icon, label, value, hint, tone = 'brand' }: { icon: ReactNode; label: string; value: ReactNode; hint?: ReactNode; tone?: Tone }) {
  return (
    <div className="card animate-in flex items-center gap-3 p-4">
      <div className={cx('grid size-11 shrink-0 place-items-center rounded-xl', TONES[tone])}>{icon}</div>
      <div className="min-w-0">
        <div className="muted truncate text-xs font-medium">{label}</div>
        <div className="truncate text-xl font-bold">{value}</div>
        {hint && <div className="muted truncate text-xs">{hint}</div>}
      </div>
    </div>
  );
}

export function Empty({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
      {icon && <div className="grid size-12 place-items-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-white/5">{icon}</div>}
      <p className="font-semibold">{title}</p>
      {children && <div className="muted max-w-sm text-sm">{children}</div>}
    </div>
  );
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const f = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', f);
    document.body.style.overflow = 'hidden';
    return () => { removeEventListener('keydown', f); document.body.style.overflow = ''; };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 backdrop-blur-sm sm:items-center sm:p-4" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal aria-label={title}
        className={cx('animate-in max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl dark:bg-[#121831] scroll-thin', wide ? 'sm:max-w-3xl' : 'sm:max-w-lg')}>
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold">{title}</h2>
          <button className="btn-icon" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

/* ---------- Spec-driven form (keeps every module's add/edit consistent) ---------- */
export type FieldSpec = {
  key: string; label: string; type?: 'text' | 'textarea' | 'date' | 'time' | 'number' | 'select' | 'checkbox' | 'tags' | 'url';
  options?: (string | { value: string; label: string })[]; placeholder?: string; required?: boolean; span?: 2; min?: number; max?: number; hint?: string;
};
export function FormFields<T extends Record<string, unknown>>({ fields, value, onChange }: { fields: FieldSpec[]; value: T; onChange: (v: T) => void }) {
  const set = (k: string, v: unknown) => onChange({ ...value, [k]: v });
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {fields.map(f => {
        const v = value[f.key];
        const id = 'f-' + f.key;
        let input: ReactNode;
        if (f.type === 'textarea') input = <textarea id={id} className="input min-h-28" value={String(v ?? '')} placeholder={f.placeholder} onChange={e => set(f.key, e.target.value)} />;
        else if (f.type === 'select') input = (
          <select id={id} className="input" value={String(v ?? '')} onChange={e => set(f.key, e.target.value)}>
            {f.options!.map(o => typeof o === 'string' ? <option key={o} value={o}>{o || '—'}</option> : <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>);
        else if (f.type === 'checkbox') input = (
          <label className="flex items-center gap-2 py-2 text-sm"><input id={id} type="checkbox" className="size-4 accent-brand-600" checked={!!v} onChange={e => set(f.key, e.target.checked)} />{f.hint || f.label}</label>);
        else if (f.type === 'tags') input = <input id={id} className="input" value={Array.isArray(v) ? v.join(', ') : ''} placeholder={f.placeholder || 'comma, separated'} onChange={e => set(f.key, e.target.value.split(',').map(s => s.trim()).filter(Boolean))} />;
        else if (f.type === 'number') input = <input id={id} type="number" className="input" value={v == null ? '' : String(v)} min={f.min} max={f.max} onChange={e => set(f.key, e.target.value === '' ? null : Number(e.target.value))} />;
        else input = <input id={id} type={f.type || 'text'} className="input" required={f.required} value={String(v ?? '')} placeholder={f.placeholder} onChange={e => set(f.key, e.target.value)} />;
        return (
          <div key={f.key} className={cx(f.span === 2 || f.type === 'textarea' ? 'sm:col-span-2' : '')}>
            {f.type !== 'checkbox' && <label htmlFor={id} className="label">{f.label}{f.required && ' *'}</label>}
            {input}
            {f.hint && f.type !== 'checkbox' && <p className="muted mt-1 text-xs">{f.hint}</p>}
          </div>
        );
      })}
    </div>
  );
}

export function EditModal<T extends Record<string, unknown>>({ open, title, fields, initial, onSave, onClose, onDelete, extra }: {
  open: boolean; title: string; fields: FieldSpec[]; initial: T; onSave: (v: T) => void | Promise<void>; onClose: () => void; onDelete?: () => void; extra?: ReactNode;
}) {
  const [v, setV] = useState(initial);
  useEffect(() => { if (open) setV(initial); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Modal open={open} onClose={onClose} title={title} wide={fields.length > 8}>
      <form onSubmit={async e => { e.preventDefault(); await onSave(v); onClose(); }}>
        <FormFields fields={fields} value={v} onChange={setV} />
        {extra}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
          {onDelete ? <button type="button" className="btn-danger" onClick={() => { onDelete(); onClose(); }}>Delete</button> : <span />}
          <div className="flex gap-2"><button type="button" className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary">Save</button></div>
        </div>
      </form>
    </Modal>
  );
}

export function SearchBox({ value, onChange, placeholder = 'Search…' }: { value: string; onChange: (s: string) => void; placeholder?: string }) {
  return (
    <div className="relative min-w-0 flex-1">
      <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
      <input className="input pl-9" value={value} placeholder={placeholder} onChange={e => onChange(e.target.value)} type="search" />
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { value: T; label: ReactNode }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="scroll-thin -mx-1 flex max-w-full gap-1 overflow-x-auto px-1 pb-1">
      <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 dark:border-white/10 dark:bg-white/5">
        {tabs.map(t => (
          <button key={t.value} onClick={() => onChange(t.value)}
            className={cx('whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition', value === t.value ? 'bg-brand-600 text-white shadow' : 'muted hover:text-slate-900 dark:hover:text-white')}>
            {t.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/* ---------- Toasts with optional undo ---------- */
type ToastT = { id: number; text: string; action?: { label: string; fn: () => void }; tone?: 'ok' | 'err' };
const ToastCtx = createContext<(text: string, opts?: { action?: ToastT['action']; tone?: ToastT['tone'] }) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<ToastT[]>([]);
  const n = useRef(0);
  const push = useCallback((text: string, opts: { action?: ToastT['action']; tone?: ToastT['tone'] } = {}) => {
    const id = ++n.current;
    setList(l => [...l.slice(-2), { id, text, ...opts }]);
    setTimeout(() => setList(l => l.filter(t => t.id !== id)), opts.action ? 6000 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-20 z-[60] flex flex-col items-center gap-2 px-4 lg:bottom-6">
        {list.map(t => (
          <div key={t.id} role="status" className={cx('animate-in pointer-events-auto flex max-w-md items-center gap-3 rounded-xl px-4 py-3 text-sm shadow-xl',
            t.tone === 'err' ? 'bg-red-600 text-white' : 'bg-slate-900 text-white dark:bg-white dark:text-slate-900')}>
            <span className="min-w-0 flex-1">{t.text}</span>
            {t.action && <button className="font-bold text-brand-400 dark:text-brand-600" onClick={() => { t.action!.fn(); setList(l => l.filter(x => x.id !== t.id)); }}>{t.action.label}</button>}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function useDebounced<T>(v: T, ms = 200) {
  const [d, set] = useState(v);
  useEffect(() => { const t = setTimeout(() => set(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return d;
}

export const linkify = (s: string) => s.split(/(https?:\/\/[^\s)]+)/g).map((p, i) =>
  /^https?:\/\//.test(p) ? <a key={i} href={p} target="_blank" rel="noopener noreferrer" className="break-all text-brand-600 underline decoration-brand-300 underline-offset-2 dark:text-brand-400">{p}</a> : p);
