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
