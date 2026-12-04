import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { db, DEFAULT_SETTINGS, saveSettings, type Settings } from './db';

export function useSettings(): [Settings, (p: Partial<Settings>) => Promise<Settings>] {
  const row = useLiveQuery(() => db.kv.get('settings'), []);
  return [{ ...DEFAULT_SETTINGS, ...((row?.value as Partial<Settings>) || {}) }, saveSettings];
}
export function useOnline() {
  const [on, set] = useState(navigator.onLine);
  useEffect(() => {
    const a = () => set(true), b = () => set(false);
    addEventListener('online', a); addEventListener('offline', b);
    return () => { removeEventListener('online', a); removeEventListener('offline', b); };
  }, []);
  return on;
}
/* Re-render every minute so "in 5 min" / day rollovers stay fresh. */
export function useTick(ms = 60_000) {
  const [, set] = useState(0);
  useEffect(() => { const i = setInterval(() => set(x => x + 1), ms); return () => clearInterval(i); }, [ms]);
}
export function useMedia(q: string) {
  const [m, set] = useState(() => matchMedia(q).matches);
  useEffect(() => { const mq = matchMedia(q); const f = () => set(mq.matches); mq.addEventListener('change', f); return () => mq.removeEventListener('change', f); }, [q]);
  return m;
}
