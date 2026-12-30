# Life OS — personal operating system

An offline-first PWA for your daily life, developer career and government-exam journey.
Built with React + Vite + TypeScript + Tailwind CSS. All data is stored in IndexedDB on your device.

| Module | What it does |
|---|---|
| **Dashboard** | Greeting, a day score, a context-aware message, today's priorities, deadlines from every module, goal countdowns, today's schedule and a quote |
| **Tasks** | Smart quick-add (`Submit form tomorrow at 5pm !high #exam`). Unfinished tasks carry over to the next day, and you can undo actions |
| **DSA Coach** | A daily target (default 2), streaks, a 16-week heatmap, revision at +3/+7/+21 days, a topic roadmap, solutions and notes |
| **Career** | Roadmap tracks (DSA, Development, System Design, Core CS, Interviews, Govt syllabus…), a job pipeline with automatic follow-ups, and goals with countdowns |
| **Govt Exams** | Eligible / Not Eligible / Needs Verification, based on DOB, category relaxation (none for defence officer entries), education and final-year rules. Tracks registration windows and adds dates to the calendar |
| **Calendar** | Month, week and day views. Repeating events with reminders. Tasks, exam dates, goals and interviews show up automatically |
| **Notepad** | Categories, tags, pinning, search, code blocks, autosave |
| **Research** | Topics with status, progress, findings, links and a dated log |
| **Excel Analyzer** | Upload xlsx/xls/csv. Column types and stats, upcoming dates, editable table, export to CSV/XLSX. Smart-fill sends recognised sheets to the matching modules |
| **Analytics** | Streaks, daily habit log, 7/30-day charts (each with a table view), an 8-week report, and progress toward goals |
| **Settings** | Profile, targets, notifications, theme, backup and restore, Excel export, source re-import, storage persistence, per-module clearing, factory reset, Gist sync, version and GitHub commits, shortcuts |

## Your data (`source/`)
Spreadsheets in `source/` are bundled into the build and imported on **first launch**.
Sheets are recognised by their column headers, not by name, so you can add new files.
Use **Settings → Data → Re-import** to keep your edits, or **Reset from source** to restore the original rows.
> ⚠ Anything in `source/` ships with the website. Don't deploy it publicly if it contains personal data.

## Run
```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # type-check + production build → dist/
npm run preview    # serve dist/ (PWA + offline work here)
```
Deploy `dist/` to any static HTTPS host (Netlify, Vercel, GitHub Pages). It uses hash routing and relative paths.

## Notifications
- While the app is open (including in a background tab), checks run every 30 s. They cover task reminders and heads-ups, calendar reminders, exam deadlines (30/7/3/1/0 days before opening, closing and exam day), goal deadlines, job follow-ups, due DSA revisions, a morning brief, an evening check-in (DSA target and unfinished tasks) and nudges. Quiet hours are respected.
- When the app is **installed** in Chrome, Periodic Background Sync runs the same checks while the app is closed. The browser decides how often. Exact-time alerts with the app fully closed would need a push server; `src/sw.ts` already handles `push`.

## Backup & sync
- Settings → Data → **Download backup** (JSON) and **Restore** (replace or merge). Your GitHub token is never included in backups.
- Optional **Gist sync** pushes to a private GitHub Gist after edits and when you come back online.

The previous vanilla-JS version is kept in `legacy/`.

## Backend (Node + PostgreSQL) — deploy on Railway
One Railway service runs `server/index.ts`. It serves the app **and** the sync API (`/api/*`), with a Railway PostgreSQL database behind it.

### 1. Create the services
1. Push this repo to GitHub.
2. Railway → **New Project → Deploy from GitHub repo** → pick this repo. `railway.json` already sets build `npm run build`, start `npm start` and healthcheck `/api/health`.
3. In the same project: **+ New → Database → PostgreSQL**.

### 2. Where to find each env value
Open your **app service → Variables** and add:

| Variable | Where to get it |
|---|---|
| `DATABASE_URL` | Don't copy it by hand. Click **Add Reference** → choose the Postgres service → `DATABASE_URL`. The value becomes `${{Postgres.DATABASE_URL}}`. It uses Railway's private network, so it's fast and needs no TLS. (You can also see it under Postgres service → **Variables** → `DATABASE_URL`.) |
| `APP_PASSWORD` | Make one up (8+ chars). You type it in the app under **Settings → Server sync** to sign in. |
| `SESSION_SECRET` | Run `openssl rand -hex 32` in a terminal and paste the result. |
| `PORT` | Don't set it. Railway provides it. |
| `CORS_ORIGIN` | Only needed if the frontend runs on a different domain (e.g. the Android app: `https://localhost`). |

Then go to **app service → Settings → Networking → Generate Domain**. Open that URL: the app loads, and `/api/health` should return `{"ok":true,"db":"up"}`.

### 3. Connect your devices
On each device: open the Railway URL → **Settings → Server sync** → enter `APP_PASSWORD` → **Sign in & sync**. Leave Server URL empty when you use the Railway URL itself.
Data stays offline-first in IndexedDB. Changes sync every few minutes, when the app opens, and when the internet comes back. If the same record changes on two devices, the local edit wins and is pushed.

### Local development
```bash
cp .env.example .env           # fill DATABASE_URL (local Postgres), APP_PASSWORD, SESSION_SECRET
npm run server                 # API on :8080 (auto-restarts)
npm run dev                    # app on :5173, /api is proxied to :8080
```
The database table (`records`) is created automatically on first start.

## Calendar (Kalnirnay style)
The month grid starts on Sunday. **Sundays and public holidays are red**, festivals are orange, and each day shows its Marathi tithi, 🌕 Purnima / 🌑 Amavasya, sunrise/sunset and the Shaka year. You can switch between मराठी and English.
Tithis, lunar months (amanta, adhik months detected) and Hindu festivals are **computed on the device** for any year (Mumbai). They can occasionally differ by a day from the printed almanac. Eid/Muharram use the tabular Hijri calendar and depend on moon sighting. Add your own holidays (shown in red) from a day's panel.
