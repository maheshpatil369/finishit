import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { LayoutDashboard, ListChecks, Code2, Briefcase, Landmark, CalendarDays, NotebookPen, FlaskConical, Sheet, BarChart3, Settings as Cog, GraduationCap, Menu, X, Sun, Moon, WifiOff, Download, RefreshCw } from 'lucide-react';
import { useSettings, useOnline } from './lib/hooks';
import { applyTheme, seedIfNeeded, startRuntime, updateListeners, updateSW, requestPersistence } from './lib/runtime';
import { cx, useToast } from './components/ui';
import QuickAdd from './components/QuickAdd';

const Dashboard = lazy(() => import('./modules/Dashboard'));
const Study = lazy(() => import('./modules/Study'));
const Tasks = lazy(() => import('./modules/Tasks'));
const Dsa = lazy(() => import('./modules/Dsa'));
const Career = lazy(() => import('./modules/Career'));
const Exams = lazy(() => import('./modules/Exams'));
const Calendar = lazy(() => import('./modules/Calendar'));
const Notes = lazy(() => import('./modules/Notes'));
const Research = lazy(() => import('./modules/Research'));
const Excel = lazy(() => import('./modules/Excel'));
const Analytics = lazy(() => import('./modules/Analytics'));
const Settings = lazy(() => import('./modules/Settings'));

export const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, el: <Dashboard /> },
  { to: '/study', label: 'Study Plan', icon: GraduationCap, el: <Study /> },
  { to: '/tasks', label: 'Tasks', icon: ListChecks, el: <Tasks /> },
  { to: '/dsa', label: 'DSA Coach', icon: Code2, el: <Dsa /> },
  { to: '/career', label: 'Career', icon: Briefcase, el: <Career /> },
  { to: '/exams', label: 'Govt Exams', icon: Landmark, el: <Exams /> },
  { to: '/calendar', label: 'Calendar', icon: CalendarDays, el: <Calendar /> },
  { to: '/notes', label: 'Notepad', icon: NotebookPen, el: <Notes /> },
  { to: '/research', label: 'Research', icon: FlaskConical, el: <Research /> },
  { to: '/excel', label: 'Excel Analyzer', icon: Sheet, el: <Excel /> },
  { to: '/analytics', label: 'Analytics', icon: BarChart3, el: <Analytics /> },
  { to: '/settings', label: 'Settings', icon: Cog, el: <Settings /> },
];
const MOBILE = ['/', '/study', '/calendar', '/career'];

type BIP = Event & { prompt: () => Promise<void>; userChoice: Promise<unknown> };

export default function App() {
  const [settings, save] = useSettings();
  const online = useOnline();
  const nav = useNavigate();
  const loc = useLocation();
  const toast = useToast();
  const [drawer, setDrawer] = useState(false);
  const [needUpdate, setNeedUpdate] = useState(false);
  const [install, setInstall] = useState<BIP | null>(null);

  useEffect(() => { applyTheme(settings.theme); }, [settings.theme]);
  useEffect(() => {
    startRuntime(url => nav(url.replace(/^#/, '')));
    const f = () => setNeedUpdate(true);
    updateListeners.add(f);
    seedIfNeeded().then(r => {
      if (r?.length) { toast(`Imported ${r.length} source file${r.length > 1 ? 's' : ''} into your workspace`); requestPersistence(); }
    }).catch(e => toast('Source import failed: ' + e.message, { tone: 'err' }));
    const bip = (e: Event) => { e.preventDefault(); setInstall(e as BIP); };
    addEventListener('beforeinstallprompt', bip);
    // Keyboard: g+key navigation
    let g = false;
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,textarea,select,[contenteditable]') || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'g') { g = true; setTimeout(() => (g = false), 800); return; }
      if (g) { const m: Record<string, string> = { d: '/', t: '/tasks', s: '/dsa', c: '/calendar', e: '/exams', n: '/notes', r: '/research', x: '/excel', a: '/analytics', k: '/career', ',': '/settings' }; if (m[e.key]) nav(m[e.key]); g = false; }
    };
    addEventListener('keydown', key);
    return () => { updateListeners.delete(f); removeEventListener('beforeinstallprompt', bip); removeEventListener('keydown', key); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setDrawer(false); window.scrollTo(0, 0); }, [loc.pathname]);

  const isDark = document.documentElement.classList.contains('dark');
  const current = NAV.find(n => n.to === loc.pathname) ?? NAV[0];

  return (
    <div className="min-h-dvh lg:pl-64">
      {/* Sidebar (desktop) / drawer (mobile) */}
      <div className={cx('fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-sm transition lg:hidden', drawer ? 'opacity-100' : 'pointer-events-none opacity-0')} onClick={() => setDrawer(false)} />
      <aside className={cx('fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-slate-200 bg-white/95 backdrop-blur transition-transform duration-300 dark:border-white/10 dark:bg-[#0d1328]/95 lg:translate-x-0',
        drawer ? 'translate-x-0' : '-translate-x-full')}>
        <div className="flex items-center gap-3 px-5 pb-4 pt-[max(1.25rem,env(safe-area-inset-top))]">
          <div className="grid size-9 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-violet-600 font-black text-white shadow-lg shadow-brand-500/30">L</div>
          <div className="min-w-0"><div className="font-bold leading-tight">Life OS</div><div className="muted truncate text-xs">{settings.name ? `Hi, ${settings.name}` : 'Personal operating system'}</div></div>
          <button className="btn-icon ml-auto lg:hidden" onClick={() => setDrawer(false)} aria-label="Close menu"><X size={18} /></button>
        </div>
        <nav className="scroll-thin flex-1 space-y-0.5 overflow-y-auto px-3 pb-4">
          {NAV.map(n => (
            <NavLink key={n.to} to={n.to} end className={({ isActive }) => cx('flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition',
              isActive ? 'bg-brand-600 text-white shadow-md shadow-brand-600/25' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/5')}>
              <n.icon size={18} />{n.label}
            </NavLink>
          ))}
        </nav>
        <div className="space-y-2 border-t border-slate-200 p-3 text-xs dark:border-white/10">
          {install && <button className="btn-primary w-full" onClick={async () => { await install.prompt(); await install.userChoice; setInstall(null); }}><Download size={16} />Install app</button>}
          <div className="muted flex items-center justify-between px-1"><span>v{__BUILD_INFO__.version} · {__BUILD_INFO__.commit || 'dev'}</span><span className={online ? 'text-emerald-500' : 'text-amber-500'}>● {online ? 'Online' : 'Offline'}</span></div>
        </div>
      </aside>

      {/* Top bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200/70 bg-slate-50/80 pt-[env(safe-area-inset-top)] backdrop-blur-xl dark:border-white/5 dark:bg-[#0b1020]/80">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-2 px-4 sm:px-6">
          <button className="btn-icon lg:hidden" onClick={() => setDrawer(true)} aria-label="Open menu"><Menu size={20} /></button>
          <span className="font-semibold lg:hidden">{current.label}</span>
          <div className="ml-auto flex items-center gap-1">
            {!online && <span className="chip bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-400"><WifiOff size={12} />Offline — saved locally</span>}
            {needUpdate && <button className="btn-primary !py-1.5" onClick={() => updateSW?.(true)}><RefreshCw size={14} />Update</button>}
            <button className="btn-icon" aria-label="Toggle theme" onClick={() => save({ theme: isDark ? 'light' : 'dark' })}>{isDark ? <Sun size={18} /> : <Moon size={18} />}</button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 pb-28 pt-5 sm:px-6 lg:pb-12">
        <Suspense fallback={<div className="grid h-60 place-items-center"><div className="size-8 animate-spin rounded-full border-4 border-brand-500 border-t-transparent" /></div>}>
          <Routes>
            {NAV.map(n => <Route key={n.to} path={n.to} element={n.el} />)}
            <Route path="*" element={<Dashboard />} />
          </Routes>
        </Suspense>
      </main>

      <QuickAdd />

      {/* Bottom nav (mobile/tablet) */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl dark:border-white/10 dark:bg-[#0d1328]/90 lg:hidden">
        <div className="mx-auto grid max-w-lg grid-cols-5">
          {NAV.filter(n => MOBILE.includes(n.to)).map(n => <BottomLink key={n.to} to={n.to} label={n.to === '/' ? 'Home' : n.label.split(' ')[0]} icon={<n.icon size={20} />} />)}
          <button onClick={() => setDrawer(true)} className="flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium text-slate-500"><Menu size={22} />More</button>
        </div>
      </nav>
    </div>
  );
}

function BottomLink({ to, label, icon }: { to: string; label: string; icon: ReactNode }) {
  return (
    <NavLink to={to} end className={({ isActive }) => cx('flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium transition', isActive ? 'text-brand-600 dark:text-brand-400' : 'text-slate-500')}>
      {icon}{label}
    </NavLink>
  );
}
