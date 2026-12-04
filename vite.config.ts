import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

/* Build-time info shown in Settings → About: version + recent git commits. */
function git(cmd: string) {
  try { return execSync(cmd, { encoding: 'utf8' }).trim(); } catch { return ''; }
}
const pkg = JSON.parse(readFileSync('./package.json', 'utf8'));
const commits = git('git log -n 50 --pretty=format:%H%x1f%an%x1f%aI%x1f%s')
  .split('\n').filter(Boolean)
  .map(l => { const [hash, author, date, subject] = l.split('\x1f'); return { hash, author, date, subject }; });
const buildInfo = {
  version: pkg.version,
  builtAt: new Date().toISOString(),
  branch: git('git rev-parse --abbrev-ref HEAD'),
  commit: git('git rev-parse --short HEAD'),
  dirty: git('git status --porcelain') !== '',
  remote: git('git config --get remote.origin.url'),
  commits,
};

export default defineConfig({
  base: './',
  server: { proxy: { '/api': 'http://localhost:8080' } }, // dev: forward API calls to the Node server
  define: { __BUILD_INFO__: JSON.stringify(buildInfo) },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'prompt',
      injectRegister: false,
      injectManifest: { globPatterns: ['**/*.{js,css,html,svg,png,xlsx,csv,woff2}'], maximumFileSizeToCacheInBytes: 8 * 1024 * 1024 },
      devOptions: { enabled: true, type: 'module' },
      manifest: {
        name: 'Life OS — Personal Operating System',
        short_name: 'Life OS',
        description: 'Daily dashboard, DSA coach, career roadmap, govt exams, calendar, notes and research — offline.',
        id: './',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#0b1020',
        theme_color: '#6366f1',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          { name: 'Add task', url: './#/tasks?add=1' },
          { name: 'DSA Coach', url: './#/dsa' },
          { name: 'Govt Exams', url: './#/exams' },
        ],
      },
    }),
  ],
});
