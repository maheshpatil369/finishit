import { dayNum, today } from './dates';

const QUOTES = [
  ['Small daily improvements are the key to staggering long-term results.', 'Robin Sharma'],
  ['The expert in anything was once a beginner.', 'Helen Hayes'],
  ['Discipline is choosing between what you want now and what you want most.', 'Augusta F. Kantra'],
  ['It always seems impossible until it’s done.', 'Nelson Mandela'],
  ['Don’t watch the clock; do what it does. Keep going.', 'Sam Levenson'],
  ['Success is the sum of small efforts, repeated day in and day out.', 'Robert Collier'],
  ['First, solve the problem. Then, write the code.', 'John Johnson'],
  ['You don’t have to be great to start, but you have to start to be great.', 'Zig Ziglar'],
  ['Arise, awake, and stop not till the goal is reached.', 'Swami Vivekananda'],
  ['Dream is not that which you see while sleeping; it is something that does not let you sleep.', 'A. P. J. Abdul Kalam'],
  ['The best way to predict the future is to create it.', 'Peter Drucker'],
  ['Hard work beats talent when talent doesn’t work hard.', 'Tim Notke'],
  ['Consistency is what transforms average into excellence.', 'Unknown'],
  ['Two problems a day keeps the rejection away.', 'Life OS'],
  ['Every form you fill today is a door you might walk through tomorrow.', 'Life OS'],
  ['Focus on being productive instead of busy.', 'Tim Ferriss'],
  ['If you are not willing to learn, no one can help you. If you are determined to learn, no one can stop you.', 'Zig Ziglar'],
  ['Push yourself, because no one else is going to do it for you.', 'Unknown'],
  ['Talk is cheap. Show me the code.', 'Linus Torvalds'],
  ['You miss 100% of the shots you don’t take.', 'Wayne Gretzky'],
];
export function quoteOfDay() { const [text, author] = QUOTES[dayNum(today()) % QUOTES.length]; return { text, author }; }

export function greeting(name: string) {
  const h = new Date().getHours();
  const g = h < 5 ? 'Burning the midnight oil' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  return name ? `${g}, ${name}` : g;
}

/* Context-aware nudge based on today's numbers. */
export function smartMessage(o: { dsaToday: number; dsaTarget: number; streak: number; pending: number; done: number; urgentExams: number }) {
  if (o.urgentExams) return `🚨 ${o.urgentExams} exam registration${o.urgentExams > 1 ? 's close' : ' closes'} within 7 days — handle ${o.urgentExams > 1 ? 'them' : 'it'} first.`;
  if (o.dsaToday >= o.dsaTarget && !o.pending && o.done) return '🏆 Perfect day — every task done and DSA target hit. Rest well.';
  if (o.dsaToday >= o.dsaTarget) return `🔥 DSA target done${o.streak > 1 ? ` — ${o.streak}-day streak` : ''}. ${o.pending ? `Now clear ${o.pending} task${o.pending > 1 ? 's' : ''}.` : ''}`;
  if (o.streak > 0) return `⚡ Keep your ${o.streak}-day streak alive: ${o.dsaTarget - o.dsaToday} DSA problem${o.dsaTarget - o.dsaToday > 1 ? 's' : ''} to go today.`;
  return `🎯 Start with ${o.dsaTarget - o.dsaToday} DSA problem${o.dsaTarget - o.dsaToday > 1 ? 's' : ''} — momentum beats motivation.`;
}
