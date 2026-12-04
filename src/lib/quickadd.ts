import { pad, today, addDays, ymd } from './dates';
import type { Priority } from './db';

/* "Call mom tomorrow at 5pm !high #personal" → { title, date, time, priority, category } */
export function parseQuick(raw: string, ref = new Date()) {
  let s = ` ${raw} `, time = '', priority: Priority = '', date = today(), category = '';
  const pm = s.match(/\s(?:!(high|med|medium|low)|(!{1,3}))(?=\s)/i);
  if (pm) { priority = (pm[1] ? (pm[1].toLowerCase().startsWith('med') ? 'med' : pm[1].toLowerCase()) : (['low', 'med', 'high'] as const)[pm[2].length - 1]) as Priority; s = s.replace(pm[0], ' '); }
  const cat = s.match(/\s#([\w-]+)(?=\s)/);
  if (cat) { category = cat[1].toLowerCase(); s = s.replace(cat[0], ' '); }
  const dm = s.match(/\s(today|tomorrow|tmrw|day after tomorrow|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)(?=\s)/i);
  if (dm) {
    const w = dm[1].toLowerCase();
    if (w.startsWith('tom') || w === 'tmrw') date = addDays(today(), 1);
    else if (w.startsWith('day after')) date = addDays(today(), 2);
    else if (w !== 'today') { const idx = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(w.slice(0, 3)); let d = (idx - ref.getDay() + 7) % 7; if (d === 0) d = 7; date = addDays(today(), d); }
    s = s.replace(dm[0], ' ');
  }
  const rel = s.match(/\sin\s+(\d{1,3})\s*(m|mins?|minutes?|h|hrs?|hours?)(?=\s)/i);
  if (rel) {
    const d = new Date(ref.getTime() + (/^h/i.test(rel[2]) ? +rel[1] * 60 : +rel[1]) * 6e4);
    time = pad(d.getHours()) + ':' + pad(d.getMinutes()); date = ymd(d);
    s = s.replace(rel[0], ' ');
  } else {
    const pats = [/\s(?:at\s+|@\s*)(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?(?=\s)/i, /\s(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)(?=\s)/i, /\s(\d{1,2}):(\d{2})()(?=\s)/];
    for (const re of pats) {
      const m = s.match(re); if (!m) continue;
      let h = +m[1]; const mi = +(m[2] || 0); const ap = (m[3] || '').toLowerCase();
      if (ap === 'pm' && h < 12) h += 12;
      if (ap === 'am' && h === 12) h = 0;
      if (!ap && h >= 1 && h < 12 && !/:/.test(m[0]) && date === today()) { const now = ref.getHours() * 60 + ref.getMinutes(); if (h * 60 + mi <= now && (h + 12) * 60 + mi > now) h += 12; }
      if (h < 24 && mi < 60) { time = pad(h) + ':' + pad(mi); s = s.replace(m[0], ' '); }
      break;
    }
    if (!time) {
      const w = s.match(/\s(?:at\s+|this\s+)?(noon|midday|tonight|evening|morning)(?=\s)/i);
      if (w) { time = ({ noon: '12:00', midday: '12:00', tonight: '20:00', evening: '18:00', morning: '09:00' } as Record<string, string>)[w[1].toLowerCase()]; s = s.replace(w[0], ' '); }
    }
  }
  const title = s.replace(/\s+/g, ' ').trim() || raw.trim();
  return { title, time, priority, date, category };
}
