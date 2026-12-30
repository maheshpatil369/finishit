/* Panchang for a Kalnirnay-style calendar, computed on-device (works offline, any year).
   - Sun: Meeus low-precision (≈0.01°). Moon: main ELP terms (≈0.02°) → tithi boundaries within ~15 min.
   - Amanta lunar months (Maharashtra), named by the sidereal sign of the sun at new moon (Lahiri ayanamsa); adhik months detected.
   - Festival dates follow tithi rules and can differ by a day from printed almanacs at tithi edges;
     Islamic dates use the tabular Hijri calendar (actual date depends on moon sighting). Both are marked "approx". */
import { ymd, parseYmd, addDays } from './dates';

const R = Math.PI / 180;
const norm = (x: number) => ((x % 360) + 360) % 360;
const sin = (d: number) => Math.sin(d * R), cos = (d: number) => Math.cos(d * R);
const jdOf = (ms: number) => ms / 864e5 + 2440587.5;
const msOf = (jd: number) => (jd - 2440587.5) * 864e5;

export const LOCATION = { lat: 19.076, lon: 72.8777, tz: 5.5 }; // Mumbai, IST

function sunLon(jd: number) {
  const T = (jd - 2451545) / 36525;
  const L0 = 280.46646 + 36000.76983 * T + 0.0003032 * T * T;
  const M = 357.52911 + 35999.05029 * T - 0.0001537 * T * T;
  const C = (1.914602 - 0.004817 * T - 0.000014 * T * T) * sin(M) + (0.019993 - 0.000101 * T) * sin(2 * M) + 0.000289 * sin(3 * M);
  return norm(L0 + C - 0.00569 - 0.00478 * sin(125.04 - 1934.136 * T));
}
const MOON: [number, number, number, number, number][] = [ // D, M, Mp, F, coeff(1e-6°)
  [0, 0, 1, 0, 6288774], [2, 0, -1, 0, 1274027], [2, 0, 0, 0, 658314], [0, 0, 2, 0, 213618], [0, 1, 0, 0, -185116], [0, 0, 0, 2, -114332],
  [2, 0, -2, 0, 58793], [2, -1, -1, 0, 57066], [2, 0, 1, 0, 53322], [2, -1, 0, 0, 45758], [0, 1, -1, 0, -40923], [1, 0, 0, 0, -34720],
  [0, 1, 1, 0, -30383], [2, 0, 0, -2, 15327], [0, 0, 1, 2, -12528], [0, 0, 1, -2, 10980], [4, 0, -1, 0, 10675], [0, 0, 3, 0, 10034],
  [4, 0, -2, 0, 8548], [2, 1, -1, 0, -7888], [2, 1, 0, 0, -6766], [1, 0, -1, 0, -5163], [1, 1, 0, 0, 4987], [2, -1, 1, 0, 4036],
  [2, 0, 2, 0, 3994], [4, 0, 0, 0, 3861], [2, 0, -3, 0, 3665], [0, 1, -2, 0, -2689], [2, 0, -1, 2, -2602], [2, -1, -2, 0, 2390],
  [1, 0, 1, 0, -2348], [2, -2, 0, 0, 2236], [0, 1, 2, 0, -2120], [0, 2, 0, 0, -2069], [2, -2, -1, 0, 2048], [2, 0, 1, -2, -1773],
  [2, 0, 0, 2, -1595], [4, -1, -1, 0, 1215], [0, 0, 2, 2, -1110], [3, 0, -1, 0, -892], [2, 1, 1, 0, -810], [4, -1, -2, 0, 759],
  [0, 2, -1, 0, -713], [2, 2, -1, 0, -700], [2, 1, -2, 0, 691], [2, -1, 0, -2, 596], [4, 0, 1, 0, 549], [0, 0, 4, 0, 537],
];
function moonLon(jd: number) {
  const T = (jd - 2451545) / 36525;
  const Lp = 218.3164477 + 481267.88123421 * T - 0.0015786 * T * T;
  const D = 297.8501921 + 445267.1114034 * T - 0.0018819 * T * T;
  const M = 357.5291092 + 35999.0502909 * T - 0.0001536 * T * T;
  const Mp = 134.9633964 + 477198.8675055 * T + 0.0087414 * T * T;
  const F = 93.272095 + 483202.0175233 * T - 0.0036539 * T * T;
  const E = 1 - 0.002516 * T - 0.0000074 * T * T;
  let s = 0;
  for (const [d, m, mp, f, c] of MOON) s += c * (Math.abs(m) === 1 ? E : m ? E * E : 1) * sin(d * D + m * M + mp * Mp + f * F);
  const A1 = 119.75 + 131.849 * T, A2 = 53.09 + 479264.29 * T;
  s += 3958 * sin(A1) + 1962 * sin(Lp - F) + 318 * sin(A2);
  return norm(Lp + s / 1e6);
}
const ayanamsa = (jd: number) => 23.853 + ((jd - 2451545) / 365.25) * 0.013969; // Lahiri
const elong = (jd: number) => norm(moonLon(jd) - sunLon(jd));
const sidSun = (jd: number) => norm(sunLon(jd) - ayanamsa(jd));

/* Sunrise / sunset (NOAA-style), returns JD in UT. */
function sunEvent(date: string, rise: boolean) {
  const d = parseYmd(date);
  let jd = jdOf(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), 12)) - LOCATION.lon / 360;
  for (let i = 0; i < 3; i++) {
    const T = (jd - 2451545) / 36525;
    const lam = sunLon(jd), eps = 23.439 - 0.013 * T;
    const dec = Math.asin(sin(eps) * sin(lam)) / R;
    const M = 357.52911 + 35999.05029 * T;
    const L0 = norm(280.46646 + 36000.76983 * T);
    const ra = norm(Math.atan2(cos(eps) * sin(lam), cos(lam)) / R);
    let eqt = L0 - 0.0057183 - ra; if (eqt > 180) eqt -= 360; if (eqt < -180) eqt += 360;
    void M;
    const cosH = (sin(-0.833) - sin(LOCATION.lat) * sin(dec)) / (cos(LOCATION.lat) * cos(dec));
    const H = Math.acos(Math.max(-1, Math.min(1, cosH))) / R;
    const noonUT = 12 - LOCATION.lon / 15 - eqt / 15; // hours UT
    const t = noonUT + (rise ? -H : H) / 15;
    jd = jdOf(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())) + t / 24;
  }
  return jd;
}
export function sunTimes(date: string) {
  const f = (jd: number) => { const dt = new Date(msOf(jd) + LOCATION.tz * 36e5); return `${String(dt.getUTCHours()).padStart(2, '0')}:${String(dt.getUTCMinutes()).padStart(2, '0')}`; };
  return { rise: f(sunEvent(date, true)), set: f(sunEvent(date, false)) };
}

/* Nearest new moon at/before jd (Newton iteration on elongation). */
function newMoonBefore(jd: number): number {
  let t = jd - elong(jd) / 12.19;
  for (let i = 0; i < 6; i++) { let e = elong(t); if (e > 180) e -= 360; t -= e / 12.19; }
  return t > jd ? newMoonBefore(jd - 25) : t;
}

export const MONTHS_MR = ['चैत्र', 'वैशाख', 'ज्येष्ठ', 'आषाढ', 'श्रावण', 'भाद्रपद', 'आश्विन', 'कार्तिक', 'मार्गशीर्ष', 'पौष', 'माघ', 'फाल्गुन'];
export const MONTHS_EN = ['Chaitra', 'Vaishakh', 'Jyeshtha', 'Ashadh', 'Shravan', 'Bhadrapad', 'Ashwin', 'Kartik', 'Margashirsha', 'Paush', 'Magh', 'Phalgun'];
const TITHI_MR = ['प्रतिपदा', 'द्वितीया', 'तृतीया', 'चतुर्थी', 'पंचमी', 'षष्ठी', 'सप्तमी', 'अष्टमी', 'नवमी', 'दशमी', 'एकादशी', 'द्वादशी', 'त्रयोदशी', 'चतुर्दशी'];
const TITHI_EN = ['Pratipada', 'Dwitiya', 'Tritiya', 'Chaturthi', 'Panchami', 'Shashthi', 'Saptami', 'Ashtami', 'Navami', 'Dashami', 'Ekadashi', 'Dwadashi', 'Trayodashi', 'Chaturdashi'];
const DEV = '०१२३४५६७८९';
export const devNum = (n: number | string) => String(n).replace(/\d/g, d => DEV[+d]);

export interface DayPanchang {
  date: string; tithi: number; // 1–30 at sunrise (15 = Purnima, 30 = Amavasya)
  month: number; adhik: boolean; shaka: number;
  label: { mr: string; en: string }; short: { mr: string; en: string };
  moon: 'full' | 'new' | null; sunrise: string; sunset: string;
  kshaya: number | null; // tithi that starts and ends before the next sunrise
}

const monthCache = new Map<number, { month: number; adhik: boolean }>();
function lunarMonth(nm: number) {
  const key = Math.round(nm * 4);
  const hit = monthCache.get(key); if (hit) return hit;
  const r0 = Math.floor(sidSun(nm) / 30);
  const next = newMoonBefore(nm + 31);
  const r1 = Math.floor(sidSun(next) / 30);
  const v = { month: (r0 + 1) % 12, adhik: r0 === r1 };
  monthCache.set(key, v);
  return v;
}
const tithiAt = (jd: number) => Math.floor(elong(jd) / 12) + 1;

const dayCache = new Map<string, DayPanchang>();
export function panchang(date: string): DayPanchang {
  const hit = dayCache.get(date); if (hit) return hit;
  const sr = sunEvent(date, true);
  const tithi = tithiAt(sr);
  const nextT = tithiAt(sunEvent(addDays(date, 1), true));
  const kshaya = (nextT - tithi + 30) % 30 === 2 ? (tithi % 30) + 1 : null;
  const nm = newMoonBefore(sr);
  const { month, adhik } = lunarMonth(nm);
  const d = parseYmd(date);
  const shaka = d.getFullYear() - 78 - (month >= 9 && d.getMonth() <= 3 ? 1 : 0);
  const shukla = tithi <= 15, n = shukla ? tithi : tithi - 15;
  const nameMr = tithi === 15 ? 'पौर्णिमा' : tithi === 30 ? 'अमावास्या' : TITHI_MR[n - 1];
  const nameEn = tithi === 15 ? 'Purnima' : tithi === 30 ? 'Amavasya' : TITHI_EN[n - 1];
  const p: DayPanchang = {
    date, tithi, month, adhik, shaka,
    label: { mr: `${adhik ? 'अधिक ' : ''}${MONTHS_MR[month]} ${shukla ? 'शुद्ध' : 'वद्य'} ${nameMr}`, en: `${adhik ? 'Adhik ' : ''}${MONTHS_EN[month]} ${shukla ? 'Shukla' : 'Krishna'} ${nameEn}` },
    short: kshaya === 15 ? { mr: `शु. ${devNum(n)} / पौर्णिमा`, en: `S${n} / Purnima` } : kshaya === 30 ? { mr: `व. ${devNum(n)} / अमावास्या`, en: `K${n} / Amavasya` }
      : { mr: tithi === 15 ? 'पौर्णिमा' : tithi === 30 ? 'अमावास्या' : `${shukla ? 'शु.' : 'व.'} ${devNum(n)}`, en: tithi === 15 ? 'Purnima' : tithi === 30 ? 'Amavasya' : `${shukla ? 'S' : 'K'}${n}` },
    moon: tithi === 15 || kshaya === 15 ? 'full' : tithi === 30 || kshaya === 30 ? 'new' : null, kshaya,
    ...(() => { const t = sunTimes(date); return { sunrise: t.rise, sunset: t.set }; })(),
  };
  dayCache.set(date, p);
  return p;
}

/* ---------------- Festivals & holidays ---------------- */
export interface Festival { date: string; mr: string; en: string; holiday: boolean; approx?: boolean; kind: 'national' | 'state' | 'festival' | 'vrat' }
type Rule = { m: number; t: number; at?: 'sunrise' | 'midday' | 'sunset' | 'midnight'; mr: string; en: string; holiday?: boolean; next?: { mr: string; en: string; holiday?: boolean } };
const RULES: Rule[] = [
  { m: 0, t: 1, mr: 'गुढीपाडवा', en: 'Gudi Padwa', holiday: true }, { m: 0, t: 9, mr: 'श्रीराम नवमी', en: 'Ram Navami', holiday: true },
  { m: 0, t: 13, mr: 'महावीर जयंती', en: 'Mahavir Jayanti', holiday: true }, { m: 0, t: 15, mr: 'हनुमान जयंती', en: 'Hanuman Jayanti' },
  { m: 1, t: 3, mr: 'अक्षय्य तृतीया', en: 'Akshaya Tritiya' }, { m: 1, t: 15, mr: 'बुद्ध पौर्णिमा', en: 'Buddha Purnima', holiday: true },
  { m: 2, t: 15, mr: 'वटपौर्णिमा', en: 'Vat Purnima' },
  { m: 3, t: 11, mr: 'आषाढी एकादशी', en: 'Ashadhi Ekadashi' }, { m: 3, t: 15, mr: 'गुरुपौर्णिमा', en: 'Guru Purnima' },
  { m: 4, t: 5, mr: 'नागपंचमी', en: 'Nag Panchami' }, { m: 4, t: 15, mr: 'रक्षाबंधन / नारळी पौर्णिमा', en: 'Raksha Bandhan / Narali Purnima' },
  { m: 4, t: 23, mr: 'गोकुळाष्टमी', en: 'Janmashtami', next: { mr: 'दहीहंडी', en: 'Dahi Handi' } },
  { m: 5, t: 4, at: 'midday', mr: 'श्री गणेश चतुर्थी', en: 'Ganesh Chaturthi', holiday: true }, { m: 5, t: 14, mr: 'अनंत चतुर्दशी', en: 'Anant Chaturdashi' },
  { m: 6, t: 1, mr: 'घटस्थापना (नवरात्र)', en: 'Navratri begins' }, { m: 6, t: 10, mr: 'दसरा', en: 'Dussehra', holiday: true },
  { m: 6, t: 15, at: 'midnight', mr: 'कोजागिरी पौर्णिमा', en: 'Kojagiri Purnima' }, { m: 6, t: 28, at: 'sunset', mr: 'धनत्रयोदशी', en: 'Dhanteras' },
  { m: 6, t: 29, mr: 'नरक चतुर्दशी', en: 'Narak Chaturdashi' }, { m: 6, t: 30, at: 'sunset', mr: 'लक्ष्मीपूजन', en: 'Diwali – Lakshmi Puja', holiday: true },
  { m: 7, t: 1, mr: 'दिवाळी पाडवा (बलिप्रतिपदा)', en: 'Diwali Padwa', holiday: true }, { m: 7, t: 2, mr: 'भाऊबीज', en: 'Bhaubeej' },
  { m: 7, t: 11, mr: 'कार्तिकी एकादशी', en: 'Kartiki Ekadashi' }, { m: 7, t: 15, mr: 'गुरु नानक जयंती', en: 'Guru Nanak Jayanti', holiday: true },
  { m: 8, t: 15, mr: 'दत्त जयंती', en: 'Datta Jayanti' },
  { m: 10, t: 5, mr: 'वसंत पंचमी', en: 'Vasant Panchami' }, { m: 10, t: 29, at: 'midnight', mr: 'महाशिवरात्री', en: 'Mahashivratri', holiday: true },
  { m: 11, t: 15, at: 'sunset', mr: 'होळी (होलिका दहन)', en: 'Holika Dahan', next: { mr: 'धूलिवंदन', en: 'Holi (Dhulivandan)', holiday: true } },
];
const FIXED: [number, number, string, string, Festival['kind']][] = [
  [1, 26, 'प्रजासत्ताक दिन', 'Republic Day', 'national'], [2, 19, 'छ. शिवाजी महाराज जयंती', 'Chhatrapati Shivaji Maharaj Jayanti', 'state'],
  [4, 14, 'डॉ. बाबासाहेब आंबेडकर जयंती', 'Dr. Ambedkar Jayanti', 'national'], [5, 1, 'महाराष्ट्र दिन', 'Maharashtra Day', 'state'],
  [8, 15, 'स्वातंत्र्य दिन', 'Independence Day', 'national'], [10, 2, 'गांधी जयंती', 'Gandhi Jayanti', 'national'], [12, 25, 'नाताळ', 'Christmas', 'national'],
];

function easter(y: number) { // Anonymous Gregorian algorithm
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mo = Math.floor((h + l - 7 * m + 114) / 31), da = ((h + l - 7 * m + 114) % 31) + 1;
  return ymd(new Date(y, mo - 1, da));
}
/* Tabular Islamic calendar (approx; real date depends on moon sighting in India). */
const IEPOCH = 1948439.5;
const islToJd = (y: number, m: number, d: number) => d + Math.ceil(29.5 * (m - 1)) + (y - 1) * 354 + Math.floor((3 + 11 * y) / 30) + IEPOCH - 1;
function islamicDatesInYear(gy: number, hm: number, hd: number) {
  const out: string[] = [];
  const startHy = Math.floor((30 * (jdOf(Date.UTC(gy, 0, 1)) - IEPOCH) + 10646) / 10631);
  for (const hy of [startHy - 1, startHy, startHy + 1]) {
    const dt = new Date(msOf(islToJd(hy, hm, hd) + 1)); // +1 day: Indian sighting usually trails the tabular date
    if (dt.getUTCFullYear() === gy) out.push(ymd(new Date(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate())));
  }
  return out;
}

const yearCache = new Map<number, Festival[]>();
export function festivalsForYear(y: number): Festival[] {
  const hit = yearCache.get(y); if (hit) return hit;
  const out: Festival[] = [];
  FIXED.forEach(([m, d, mr, en, kind]) => out.push({ date: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, mr, en, holiday: true, kind }));
  out.push({ date: addDays(easter(y), -2), mr: 'गुड फ्रायडे', en: 'Good Friday', holiday: true, kind: 'national' });
  for (const [hm, hd, mr, en] of [[10, 1, 'रमजान ईद', 'Eid al-Fitr'], [12, 10, 'बकरी ईद', 'Bakri Eid'], [1, 10, 'मोहरम', 'Muharram'], [3, 12, 'ईद-ए-मिलाद', 'Eid-e-Milad']] as const)
    islamicDatesInYear(y, hm, hd).forEach(date => out.push({ date, mr, en, holiday: true, approx: true, kind: 'national' }));

  // Walk the year (plus margins) once, recording the tithi at sunrise/sunset/midnight.
  const start = `${y - 1}-12-01`, days: { date: string; p: DayPanchang; md: number; ss: number; mn: number }[] = [];
  for (let i = 0; i < 400; i++) {
    const date = addDays(start, i);
    const p = panchang(date);
    const sr = sunEvent(date, true), ss = sunEvent(date, false);
    days.push({ date, p, md: tithiAt((sr + ss) / 2), ss: tithiAt(ss), mn: tithiAt(ss + (sunEvent(addDays(date, 1), true) - ss) / 2) });
  }
  for (const r of RULES) {
    const at = r.at || 'sunrise';
    const val = (x: typeof days[number]) => (at === 'sunrise' ? x.p.tithi : at === 'midday' ? x.md : at === 'sunset' ? x.ss : x.mn);
    const emit = (date: string) => {
      if (date.startsWith(String(y))) out.push({ date, mr: r.mr, en: r.en, holiday: !!r.holiday, approx: true, kind: 'festival' });
      const nx = addDays(date, 1);
      if (r.next && nx.startsWith(String(y))) out.push({ date: nx, mr: r.next.mr, en: r.next.en, holiday: !!r.next.holiday, approx: true, kind: 'festival' });
    };
    for (let i = 0; i < days.length; i++) {
      const x = days[i];
      if (x.p.month !== r.m || x.p.adhik || val(x) !== r.t) continue;
      if (i > 0 && val(days[i - 1]) === r.t && days[i - 1].p.month === r.m) continue; // tithi spans two days → first one
      emit(x.date);
    }
    // Kshaya (skipped) tithi: it begins and ends between two sunrises → observed on the day it begins.
    for (let i = 0; i + 1 < days.length; i++) {
      const a = val(days[i]), b = val(days[i + 1]), nb = days[i + 1].p;
      const ahead = (from: number, to: number) => (to - from + 30) % 30;
      if (nb.month === r.m && !nb.adhik && ahead(a, r.t) > 0 && ahead(a, r.t) < ahead(a, b)) emit(days[i].date);
    }
  }
  // Makar Sankranti: sidereal sun enters Capricorn (270°)
  for (let d = 10; d <= 17; d++) {
    const a = sidSun(jdOf(Date.UTC(y, 0, d) - LOCATION.tz * 36e5)), b = sidSun(jdOf(Date.UTC(y, 0, d + 1) - LOCATION.tz * 36e5));
    if (a < 270 && b >= 270) { out.push({ date: `${y}-01-${String(d).padStart(2, '0')}`, mr: 'मकर संक्रांती', en: 'Makar Sankranti', holiday: false, approx: true, kind: 'festival' }); break; }
  }
  // Every Ekadashi and Sankashti Chaturthi (vrat days, shown small)
  for (const x of days) {
    if (!x.date.startsWith(String(y))) continue;
    if (x.p.tithi === 11 || x.p.tithi === 26) if (!out.some(f => f.date === x.date && /Ekadashi/.test(f.en))) out.push({ date: x.date, mr: 'एकादशी', en: 'Ekadashi', holiday: false, kind: 'vrat' });
    const prev = days.find(d => d.date === addDays(x.date, -1));
    if (x.mn === 19 && !(prev && prev.mn === 19)) out.push({ date: x.date, mr: 'संकष्टी चतुर्थी', en: 'Sankashti Chaturthi', holiday: false, kind: 'vrat' });
  }
  out.sort((a, b) => a.date.localeCompare(b.date) || Number(b.holiday) - Number(a.holiday));
  yearCache.set(y, out);
  return out;
}

export function festivalsOn(date: string) { return festivalsForYear(+date.slice(0, 4)).filter(f => f.date === date); }
