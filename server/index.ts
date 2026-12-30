/* Life OS backend — Express + PostgreSQL.
   - Stores every synced record as JSONB, keyed by (table, id), with a global revision
     counter so devices can pull "everything changed since revision N".
   - Single-owner auth: APP_PASSWORD → signed bearer token (HMAC, no session table).
   - Serves the built PWA from dist/ so one Railway service hosts everything.
   Run: node server/index.ts   (Node ≥ 22.18 strips TypeScript types natively) */
import express, { type Request, type Response, type NextFunction } from 'express';
import pg from 'pg';
import { createHmac, timingSafeEqual, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

// ---------------- Config ----------------
const env = (k: string, def?: string) => { const v = process.env[k] ?? def; if (v === undefined) throw new Error(`Missing env var ${k} — see .env.example`); return v; };
const PORT = Number(process.env.PORT || 8080);
const DATABASE_URL = env('DATABASE_URL');
const APP_PASSWORD = env('APP_PASSWORD');
const SESSION_SECRET = env('SESSION_SECRET');
const TOKEN_DAYS = Number(process.env.TOKEN_DAYS || 90);
const CORS_ORIGIN = process.env.CORS_ORIGIN || ''; // only needed if the frontend is hosted elsewhere
if (APP_PASSWORD.length < 8) throw new Error('APP_PASSWORD must be at least 8 characters');
if (SESSION_SECRET.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters (use: openssl rand -hex 32)');

const TABLES = new Set(['tasks', 'dsa', 'dsaTopics', 'roadmap', 'jobs', 'exams', 'events', 'notes', 'research', 'goals', 'habits', 'study', 'datasets', 'settings']);

// Railway's private URL (*.railway.internal) and localhost don't use TLS; public proxy URLs do.
const host = (() => { try { return new URL(DATABASE_URL).hostname; } catch { return ''; } })();
const useSsl = process.env.PGSSL ? process.env.PGSSL === 'true' : !/^(localhost|127\.0\.0\.1|.*\.railway\.internal)$/.test(host);
const pool = new pg.Pool({ connectionString: DATABASE_URL, ssl: useSsl ? { rejectUnauthorized: false } : undefined, max: 10 });

async function migrate() {
  await pool.query(`
    CREATE SEQUENCE IF NOT EXISTS rev_seq;
    CREATE TABLE IF NOT EXISTS records (
      tbl        text        NOT NULL,
      id         text        NOT NULL,
      data       jsonb,
      deleted    boolean     NOT NULL DEFAULT false,
      rev        bigint      NOT NULL DEFAULT nextval('rev_seq'),
      device     text,
      updated_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (tbl, id)
    );
    CREATE INDEX IF NOT EXISTS records_rev_idx ON records (rev);
  `);
}

// ---------------- Auth ----------------
// The signing key includes the password, so changing APP_PASSWORD logs out every device.
const signKey = createHmac('sha256', SESSION_SECRET).update(APP_PASSWORD).digest();
const sign = (payload: string) => createHmac('sha256', signKey).update(payload).digest('base64url');
function issueToken() {
  const payload = Buffer.from(JSON.stringify({ exp: Date.now() + TOKEN_DAYS * 864e5, n: randomBytes(6).toString('hex') })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}
function verifyToken(t: string) {
  const [payload, sig] = t.split('.');
  if (!payload || !sig) return false;
  const a = Buffer.from(sig), b = Buffer.from(sign(payload));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
  try { return JSON.parse(Buffer.from(payload, 'base64url').toString()).exp > Date.now(); } catch { return false; }
}
const safeEqual = (a: string, b: string) => { const x = createHmac('sha256', signKey).update(a).digest(), y = createHmac('sha256', signKey).update(b).digest(); return timingSafeEqual(x, y); };

const failures = new Map<string, { n: number; until: number }>();
function requireAuth(req: Request, res: Response, next: NextFunction) {
  const h = req.headers.authorization || '';
  if (h.startsWith('Bearer ') && verifyToken(h.slice(7))) return next();
  res.status(401).json({ error: 'Not signed in or session expired' });
}

// ---------------- App ----------------
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '25mb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  if (CORS_ORIGIN && req.path.startsWith('/api/')) {
    res.setHeader('Access-Control-Allow-Origin', CORS_ORIGIN);
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
  }
  next();
});

app.get('/api/health', async (_req, res) => {
  try { await pool.query('SELECT 1'); res.json({ ok: true, db: 'up', time: new Date().toISOString() }); }
  catch (e) { res.status(503).json({ ok: false, db: 'down', error: (e as Error).message }); }
});

app.post('/api/auth/login', (req, res) => {
  const ip = req.ip || 'x';
  const f = failures.get(ip);
  if (f && f.until > Date.now()) return res.status(429).json({ error: 'Too many attempts — try again in a few minutes' });
  const pw = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!pw || !safeEqual(pw, APP_PASSWORD)) {
    const n = (f?.n || 0) + 1;
    failures.set(ip, { n, until: n >= 5 ? Date.now() + 10 * 6e4 : 0 });
    return res.status(401).json({ error: 'Wrong password' });
  }
  failures.delete(ip);
  res.json({ token: issueToken(), expiresInDays: TOKEN_DAYS });
});

app.get('/api/auth/check', requireAuth, (_req, res) => res.json({ ok: true }));

/* Pull: everything with rev > since (paged). */
app.get('/api/sync/pull', requireAuth, async (req, res) => {
  const since = Number(req.query.since || 0) || 0;
  const limit = Math.min(Number(req.query.limit || 2000) || 2000, 5000);
  const { rows } = await pool.query('SELECT tbl, id, data, deleted, rev FROM records WHERE rev > $1 ORDER BY rev LIMIT $2', [since, limit + 1]);
  const more = rows.length > limit;
  const page = rows.slice(0, limit);
  res.json({ changes: page.map(r => ({ tbl: r.tbl, id: r.id, data: r.data, deleted: r.deleted, rev: Number(r.rev) })), cursor: page.length ? Number(page[page.length - 1].rev) : since, more });
});

/* Push: upsert / soft-delete records. Last write wins. */
app.post('/api/sync/push', requireAuth, async (req, res) => {
  const changes = Array.isArray(req.body?.changes) ? req.body.changes : null;
  const device = String(req.body?.device || '').slice(0, 64);
  if (!changes) return res.status(400).json({ error: 'Expected { changes: [] }' });
  if (changes.length > 5000) return res.status(413).json({ error: 'Max 5000 changes per request' });
  for (const c of changes) {
    if (!TABLES.has(c?.tbl) || typeof c?.id !== 'string' || !c.id || c.id.length > 300) return res.status(400).json({ error: `Invalid change for table "${c?.tbl}"` });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const revs: number[] = [];
    for (const c of changes) {
      const r = await client.query(
        `INSERT INTO records (tbl, id, data, deleted, device, rev, updated_at) VALUES ($1, $2, $3, $4, $5, nextval('rev_seq'), now())
         ON CONFLICT (tbl, id) DO UPDATE SET data = EXCLUDED.data, deleted = EXCLUDED.deleted, device = EXCLUDED.device, rev = nextval('rev_seq'), updated_at = now()
         RETURNING rev`,
        [c.tbl, c.id, c.deleted ? null : JSON.stringify(c.data ?? null), !!c.deleted, device]);
      revs.push(Number(r.rows[0].rev));
    }
    await client.query('COMMIT');
    res.json({ ok: true, applied: changes.length, maxRev: revs.length ? Math.max(...revs) : 0 });
  } catch (e) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: (e as Error).message });
  } finally { client.release(); }
});

app.get('/api/stats', requireAuth, async (_req, res) => {
  const { rows } = await pool.query(`SELECT tbl, count(*)::int AS n, max(updated_at) AS last FROM records WHERE NOT deleted GROUP BY tbl ORDER BY tbl`);
  const size = await pool.query(`SELECT pg_size_pretty(pg_total_relation_size('records')) AS size`);
  res.json({ tables: rows, size: size.rows[0].size });
});

/* Danger: wipe server copy (local data on devices is untouched). */
app.post('/api/sync/reset', requireAuth, async (req, res) => {
  if (req.body?.confirm !== 'DELETE') return res.status(400).json({ error: 'Send { confirm: "DELETE" }' });
  await pool.query('TRUNCATE records');
  res.json({ ok: true });
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

// ---------------- Static PWA ----------------
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist, {
    index: false,
    setHeaders(res, file) {
      // Hashed assets are immutable; the SW and HTML must always revalidate.
      if (/[\\/]assets[\\/]/.test(file)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      else res.setHeader('Cache-Control', 'no-cache');
    },
  }));
  app.get(/^(?!\/api\/).*/, (_req, res) => { res.setHeader('Cache-Control', 'no-cache'); res.sendFile(path.join(dist, 'index.html')); });
} else console.warn('dist/ not found — run `npm run build` to serve the frontend');

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error(err);
  res.status(500).json({ error: 'Server error' });
});

migrate()
  .then(() => app.listen(PORT, '0.0.0.0', () => console.log(`Life OS server on :${PORT} (db ssl: ${useSsl})`)))
  .catch(e => { console.error('Database migration failed:', e.message); process.exit(1); });
