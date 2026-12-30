import Dexie, { type Table } from 'dexie';

/* ---------------- Types ---------------- */
export type Priority = 'high' | 'med' | 'low' | '';
export type Src = { source?: string }; // where a record came from (e.g. "xlsx:17_Govt_Exam_Tracker")

export interface Task extends Src {
  id: string; title: string; date: string; time: string; priority: Priority;
  category: string; done: boolean; doneAt: number | null; carried: number; created: number;
  notified: boolean; preNotified: boolean; snoozeUntil: number | null;
}

export type Difficulty = 'Easy' | 'Medium' | 'Hard';
export interface DsaProblem extends Src {
  id: string; date: string; name: string; link: string; topic: string; difficulty: Difficulty;
  pattern: string; status: 'solved' | 'unsolved' | 'revise'; solvedAlone: boolean; timeTaken: number;
  confidence: number; solution: string; notes: string; nextRevision: string; revisionStage: number; created: number;
}
export interface DsaTopic extends Src {
  id: string; order: number; topic: string; level: string; concepts: string; patterns: string;
  target: number; scheduled: string; link: string; relevance: string; revisionNote: string;
}

export type Track = 'DSA' | 'Development' | 'System Design' | 'Projects' | 'GitHub' | 'Resume' | 'Interviews' | 'Skills' | 'Research' | 'Applications' | 'Core CS' | 'Govt Syllabus' | 'Roadmap';
export interface RoadmapItem extends Src {
  id: string; track: Track | string; title: string; detail: string; month: string;
  status: 'Not started' | 'In progress' | 'Done'; percent: number; proof: string; notes: string; order: number;
}

export interface Job extends Src {
  id: string; company: string; role: string; link: string; location: string; category: string;
  priority: string; status: string; appliedOn: string; followUp: string; interviewDate: string; notes: string; skills: string;
}

export type Category = 'GEN' | 'EWS' | 'OBC' | 'SC' | 'ST';
export interface Exam extends Src {
  id: string; name: string; org: string; role: string; url: string; notificationStatus: string;
  appStart: string; lastDate: string; examDate: string; fee: string;
  minAge: number | null; maxAge: number | null; ageCutoffDate: string; // DOB is checked against this date
  relaxation: Partial<Record<Category | 'PwBD', number>>;
  education: string; finalYearAllowed: 'yes' | 'no' | 'unknown';
  eligibilityText: string; selection: string; syllabus: string; priority: string; difficulty: string;
  documents: string; notes: string; applied: boolean; dateVerified: string;
}

export interface CalEvent extends Src {
  id: string; title: string; date: string; time: string; endTime: string;
  kind: 'event' | 'study' | 'exam' | 'deadline' | 'personal' | 'reminder' | 'holiday';
  notes: string; done: boolean; remind: number; // minutes before (-1 = none)
  notified: boolean; repeat: 'none' | 'daily' | 'weekly' | 'monthly';
}

export interface Note extends Src {
  id: string; title: string; body: string; category: string; tags: string[]; pinned: boolean;
  created: number; updated: number;
}

export interface Research extends Src {
  id: string; topic: string; status: 'Idea' | 'Active' | 'Paused' | 'Done'; summary: string; findings: string;
  links: string[]; progress: number; tags: string[]; created: number; updated: number;
  history: { at: number; text: string }[];
}

export interface Goal extends Src {
  id: string; title: string; category: string; targetDate: string; progress: number; notes: string; important: boolean; created: number;
}

export interface HabitLog extends Src {
  date: string; studyMinutes: number; dsaSolved: number; csTopic: boolean; govt: boolean;
  applications: number; project: boolean; slept7: boolean; notes: string;
}

export interface Dataset {
  id: string; name: string; fileName: string; created: number; updated: number;
  sheets: { name: string; columns: string[]; rows: Record<string, unknown>[] }[];
}

/** 2027 study planner: one table, rows distinguished by `kind`. */
export type StudyKind = 'day' | 'challenge' | 'lesson' | 'mock' | 'block';
export interface StudyItem extends Src {
  id: string; kind: StudyKind; date: string; title: string; order: number;
  // day: plan for the date
  dayType?: string; phase?: string; dsa?: string; apt?: string; college?: string;
  plan?: { dsa: number; apt: number; college: number };
  actual?: { dsa: number; apt: number; college: number };
  focus?: number; slept?: boolean; remarks?: string;
  // challenge
  learn?: string; problems?: { name: string; url: string; stretch?: boolean; done?: boolean }[]; target?: number; hours?: number;
  confidence?: number; resolveOn?: string; notes?: string;
  // lesson / mock
  section?: string; cover?: string; questions?: number; attempted?: number; correct?: number; score?: number; outOf?: number; minutes?: number;
  // block (timetable)
  start?: string; end?: string; type?: string;
  done?: boolean;
}

export interface KV { key: string; value: unknown }

/* ---------------- Database ---------------- */
class LifeDB extends Dexie {
  tasks!: Table<Task, string>;
  dsa!: Table<DsaProblem, string>;
  dsaTopics!: Table<DsaTopic, string>;
  roadmap!: Table<RoadmapItem, string>;
  jobs!: Table<Job, string>;
  exams!: Table<Exam, string>;
  events!: Table<CalEvent, string>;
  notes!: Table<Note, string>;
  research!: Table<Research, string>;
  goals!: Table<Goal, string>;
  habits!: Table<HabitLog, string>;
  datasets!: Table<Dataset, string>;
  study!: Table<StudyItem, string>;
  kv!: Table<KV, string>;

  constructor() {
    super('life-os');
    this.version(1).stores({
      tasks: 'id, date, done, source',
      dsa: 'id, date, status, topic, difficulty, nextRevision, source',
      dsaTopics: 'id, order, source',
      roadmap: 'id, track, status, source',
      jobs: 'id, status, company, source',
      exams: 'id, lastDate, examDate, source',
      events: 'id, date, kind, source',
      notes: 'id, pinned, category, updated, *tags, source',
      research: 'id, status, updated, source',
      goals: 'id, targetDate, source',
      habits: 'date, source',
      datasets: 'id, updated',
      kv: 'key',
    });
    this.version(2).stores({ study: 'id, kind, date, source' });
  }
}
export const db = new LifeDB();
export const TABLES = ['tasks', 'dsa', 'dsaTopics', 'roadmap', 'jobs', 'exams', 'events', 'notes', 'research', 'goals', 'habits', 'study', 'datasets'] as const;
export type TableName = typeof TABLES[number];

/* ---------------- Settings / profile ---------------- */
export interface Settings {
  theme: 'system' | 'light' | 'dark';
  name: string;
  dob: string; category: Category; pwbd: boolean;
  education: string; gradYear: number; finalYear: boolean; percentage: number;
  dsaDailyTarget: number;
  notifications: boolean; morning: string; evening: string; nudgeHours: number; leadMinutes: number;
  quietEnabled: boolean; quietStart: string; quietEnd: string; sound: boolean; vibrate: boolean;
  examAlertDays: number[]; // remind N days before exam deadlines
  githubRepo: string; // owner/repo for live commit list
  gistToken: string; gistId: string; autoSync: boolean; // optional cloud backup
  lastBackup: number; lastSync: number;
  serverUrl: string; serverToken: string; serverAutoSync: boolean; lastServerSync: number; // PostgreSQL backend
}
export const DEFAULT_SETTINGS: Settings = {
  theme: 'system', name: '',
  dob: '', category: 'GEN', pwbd: false, education: 'B.E./B.Tech (CSE)', gradYear: 2027, finalYear: true, percentage: 70,
  dsaDailyTarget: 2,
  notifications: true, morning: '08:00', evening: '20:30', nudgeHours: 3, leadMinutes: 10,
  quietEnabled: true, quietStart: '23:00', quietEnd: '07:00', sound: true, vibrate: true,
  examAlertDays: [30, 7, 3, 1, 0],
  githubRepo: '', gistToken: '', gistId: '', autoSync: false, lastBackup: 0, lastSync: 0,
  serverUrl: '', serverToken: '', serverAutoSync: false, lastServerSync: 0,
};
export async function getSettings(): Promise<Settings> {
  const row = await db.kv.get('settings');
  return { ...DEFAULT_SETTINGS, ...((row?.value as Partial<Settings>) || {}) };
}
export async function saveSettings(patch: Partial<Settings>) {
  const s = { ...(await getSettings()), ...patch };
  await db.kv.put({ key: 'settings', value: s });
  if (patch.theme && typeof localStorage !== 'undefined') localStorage.setItem('theme', JSON.stringify(patch.theme));
  return s;
}
export async function getMeta<T>(key: string, def: T): Promise<T> {
  const r = await db.kv.get('meta:' + key);
  return r === undefined ? def : (r.value as T);
}
export const setMeta = (key: string, value: unknown) => db.kv.put({ key: 'meta:' + key, value });

export const uid = () => (typeof globalThis.crypto?.randomUUID === "function" ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
