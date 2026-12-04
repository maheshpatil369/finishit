# Finish It — offline PWA to-do

Unfinished tasks automatically carry over to today and are flagged "Pending from yesterday".

```
finishit/
├── index.html        # UI shell (Today + Settings views, edit dialog)
├── styles.css        # mobile-first, light/dark
├── app.js            # UI logic, install prompt, scheduler loop
├── db.js             # IndexedDB, carry-over, notification engine (shared with SW)
├── sw.js             # offline cache, periodic sync, push, notification actions
├── manifest.json     # standalone, icons, "Add Task"/"Today" shortcuts
├── icons/            # icon.svg, icon-192.png, icon-512.png, maskable-512.png
└── tools/make_icons.py  # regenerates the PNG icons (optional)
```

## Run locally
Service workers need `localhost` or HTTPS:
```bash
cd finishit
python3 -m http.server 8080     # or: npx serve .
```
Open http://localhost:8080 in Chrome.

## Deploy (HTTPS)
No build step. Deploy the folder as-is.
- **Netlify:** drag the `finishit` folder onto https://app.netlify.com/drop
- **Vercel:** `npx vercel` inside `finishit` (framework: Other, no build command)
- **GitHub Pages:** push the files to a repo, then go to Settings → Pages → deploy from branch `main` / root.
  All paths are relative, so `/<repo>/` subpaths work.

After changing any file, bump `CACHE` in `sw.js` (e.g. `finishit-v2`) so installed users get the update.

## Install from Chrome
- **Desktop:** click the **Install app** button in the header, or the install icon in the address bar.
  The app opens in its own window and adds a desktop/Start-menu shortcut.
- **Android:** use the **Install app** button, or ⋮ → *Install app / Add to Home screen*.
- Long-press (Android) or right-click (desktop) the icon to get the **Add Task** and **Today** shortcuts.
- Open ⚙ Settings → enable notifications → **Send test notification**.

## Notification behaviour and limits
- While the app is open (including in the background), checks run every 30 s: task-time reminders, nudges, and the morning and evening alerts. Reminders have **Mark done** and **Snooze 15m** buttons. The nudge and morning/evening alerts have **Snooze 1h**.
- Quiet hours mute nudges and the morning/evening alerts. Reminders for tasks with a set time still fire.
- When the app is closed, Chrome's **Periodic Background Sync** runs the same checks. It only works for an installed PWA, and Chrome decides how often it runs (often a few times a day, based on how much you use the app). Exact-time alerts with the app fully closed need a Web Push server. `sw.js` already handles `push` events, but no server is included.
- The app icon shows the pending count as a badge where the system supports it.

## Smart features
- **Quick add:** type `Call mom at 5pm !high`. It sets the time and priority and removes those words from the title. Understands `at 5`, `5:30pm`, `17:45`, `@9`, `in 30m`, `in 2h`, `noon`, `tonight`, and `!high` / `!med` / `!low` / `#high` / `!`–`!!!`. A live preview shows what it understood.
- **Notifications:** an optional heads-up before a task's time (5–30 min), a one-time overdue follow-up 1 h after the due time, a 🎉 message when everything is done, morning and evening summaries ranked by priority, and nudges that don't fire right after another alert.
- **List:** All/Pending/Done filters, *Clear done*, delete with **Undo**, "in N min" / "Late" / snooze badges, a duplicate-task warning, and the pending count in the tab title.
- **Keyboard:** `N` or `/` focuses the add box, and `,` opens Settings.
- **Responsive:** small phones get stacked controls and a bottom-sheet editor. Tablets get a one-line add form. Desktops get two-column settings and row actions that appear on hover.
