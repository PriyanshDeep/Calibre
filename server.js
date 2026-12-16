'use strict';
// Calibre server: static files + JSON API using only Node built-ins.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Store } = require('./lib/store');
const auth = require('./lib/auth');
const validate = require('./lib/validate');
const { compute } = require('./lib/stats');

const PUBLIC = path.join(__dirname, 'public');
const COOKIE = 'calibre_sid';
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml' };
const HEADERS = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Cache-Control': 'no-store',
};

class HttpError extends Error { constructor(status, message, fields) { super(message); this.status = status; this.fields = fields; } }

function send(res, status, body, extra = {}) {
  const isJson = typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(status, { ...HEADERS, 'Content-Type': isJson ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8', ...extra });
  res.end(isJson ? JSON.stringify(body) : body);
}
function readJson(req) {
  return new Promise((resolve, reject) => {
    if (!/application\/json/.test(req.headers['content-type'] || '')) return reject(new HttpError(415, 'Send JSON.'));
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > 20000) { reject(new HttpError(413, 'Request too large.')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { const v = JSON.parse(Buffer.concat(chunks).toString() || '{}'); resolve(v && typeof v === 'object' ? v : {}); } catch { reject(new HttpError(400, 'Invalid JSON.')); } });
    req.on('error', reject);
  });
}
const cookies = (req) => Object.fromEntries((req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter((p) => p[0]));
const csvCell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
const publicUser = (u) => ({ id: u.id, email: u.email });

function createApp({ store, production = false, trustProxy = false }) {
  const attempts = new Map(); // ip -> {n, reset}
  function limit(req) {
    const ip = (trustProxy && req.headers['x-forwarded-for']?.split(',')[0].trim()) || req.socket.remoteAddress;
    const now = Date.now(); let a = attempts.get(ip);
    if (!a || a.reset < now) a = { n: 0, reset: now + 15 * 60 * 1000 };
    a.n++; attempts.set(ip, a);
    if (a.n > 30) throw new HttpError(429, 'Too many attempts. Try again in a few minutes.');
  }
  const setCookie = (token, maxAge) => `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${production ? '; Secure' : ''}`;

  async function api(req, res, url) {
    const method = req.method;
    if (method !== 'GET') { // CSRF defence in depth: SameSite=Strict cookie + same-origin check
      const o = req.headers.origin;
      if (o && new URL(o).host !== req.headers.host) throw new HttpError(403, 'Cross-origin request blocked.');
    }
    const route = url.pathname.replace(/^\/api/, '');
    const token = cookies(req)[COOKIE];
    const session = auth.findSession(store, token);
    const user = session && store.data.users.find((u) => u.id === session.userId);

    if (method === 'POST' && (route === '/register' || route === '/login')) {
      limit(req);
      const { value, errors } = validate.credentials(await readJson(req));
      if (errors) throw new HttpError(400, 'Please fix the highlighted fields.', errors);
      let u;
      if (route === '/register') {
        if (store.data.users.some((x) => x.email === value.email)) throw new HttpError(409, 'An account with that email already exists.', { email: 'Already registered.' });
        u = { id: crypto.randomUUID(), email: value.email, passwordHash: auth.hashPassword(value.password), createdAt: new Date().toISOString() };
        store.data.users.push(u); store.save();
      } else {
        u = store.data.users.find((x) => x.email === value.email);
        const ok = u ? auth.verifyPassword(value.password, u.passwordHash) : (auth.verifyPassword(value.password, 'aa:bb'), false);
        if (!ok) throw new HttpError(401, 'Email or password is incorrect.');
      }
      return send(res, route === '/register' ? 201 : 200, { user: publicUser(u) }, { 'Set-Cookie': setCookie(auth.createSession(store, u.id), auth.SESSION_MS / 1000) });
    }
    if (method === 'POST' && route === '/logout') { auth.destroySession(store, token); return send(res, 200, { ok: true }, { 'Set-Cookie': setCookie('', 0) }); }
    if (!user) throw new HttpError(401, 'Sign in to continue.');
    if (method === 'GET' && route === '/me') return send(res, 200, { user: publicUser(user) });

    const mine = () => store.data.predictions.filter((p) => p.userId === user.id);
    if (route === '/predictions' && method === 'GET') {
      const q = url.searchParams, today = new Date().toISOString().slice(0, 10);
      const text = (q.get('q') || '').toLowerCase(), tag = (q.get('tag') || '').toLowerCase(), status = q.get('status') || 'all';
      let list = mine().filter((p) => {
        const open = p.outcome === null;
        if (status === 'open' && !open) return false;
        if (status === 'due' && !(open && p.deadline <= today)) return false;
        if (status === 'resolved' && open) return false;
        if (tag && !p.tags.includes(tag)) return false;
        return !text || p.statement.toLowerCase().includes(text) || p.tags.some((t) => t.includes(text));
      });
      const key = { deadline: 'deadline', confidence: 'confidence', created: 'createdAt' }[q.get('sort')] || 'createdAt';
      const dir = q.get('dir') === 'asc' ? 1 : -1;
      list.sort((a, b) => (a[key] > b[key] ? 1 : a[key] < b[key] ? -1 : 0) * dir);
      return send(res, 200, { predictions: list.map(({ userId, ...p }) => p), tags: [...new Set(mine().flatMap((p) => p.tags))].sort() });
    }
    if (route === '/predictions' && method === 'POST') {
      const { value, errors } = validate.prediction(await readJson(req));
      if (errors) throw new HttpError(400, 'Please fix the highlighted fields.', errors);
      if (mine().length >= 5000) throw new HttpError(409, 'Prediction limit reached.');
      const p = { id: crypto.randomUUID(), userId: user.id, ...value, outcome: null, resolvedAt: null, note: '', createdAt: new Date().toISOString() };
      store.data.predictions.push(p); store.save();
      const { userId, ...out } = p; return send(res, 201, { prediction: out });
    }
    if (route === '/stats' && method === 'GET') return send(res, 200, compute(mine()));
    if (route === '/export.csv' && method === 'GET') {
      const rows = [['statement', 'confidence', 'deadline', 'tags', 'outcome', 'resolved_at', 'reasoning', 'note', 'created_at']];
      for (const p of mine()) rows.push([p.statement, p.confidence, p.deadline, p.tags.join(' '), p.outcome === null ? '' : p.outcome ? 'true' : 'false', p.resolvedAt || '', p.reasoning, p.note, p.createdAt]);
      return send(res, 200, rows.map((r) => r.map(csvCell).join(',')).join('\n'), { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="calibre-export.csv"' });
    }
    const m = route.match(/^\/predictions\/([0-9a-f-]{36})$/);
    if (m) {
      const p = mine().find((x) => x.id === m[1]);
      if (!p) throw new HttpError(404, 'Prediction not found.');
      if (method === 'PATCH') {
        const b = await readJson(req);
        if (typeof b.outcome !== 'boolean') throw new HttpError(400, 'Say whether it happened.', { outcome: 'Required.' });
        if (p.outcome !== null) throw new HttpError(409, 'Already resolved.');
        p.outcome = b.outcome; p.resolvedAt = new Date().toISOString(); p.note = String(b.note || '').trim().slice(0, 500);
        store.save(); const { userId, ...out } = p; return send(res, 200, { prediction: out });
      }
      if (method === 'DELETE') { store.data.predictions = store.data.predictions.filter((x) => x !== p); store.save(); return send(res, 200, { ok: true }); }
    }
    throw new HttpError(404, 'Not found.');
  }

  function serveStatic(req, res, url) {
    if (req.method !== 'GET') throw new HttpError(405, 'Method not allowed.');
    let rel = decodeURIComponent(url.pathname); if (rel === '/') rel = '/index.html';
    const file = path.join(PUBLIC, path.normalize(rel));
    if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) throw new HttpError(404, 'Not found.');
    res.writeHead(200, { ...HEADERS, 'Cache-Control': 'no-cache', 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  }

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.startsWith('/api/')) await api(req, res, url); else serveStatic(req, res, url);
    } catch (e) {
      if (e instanceof HttpError) send(res, e.status, { error: e.message, fields: e.fields });
      else if (e instanceof URIError) send(res, 400, { error: 'Bad request.' });
      else { console.error(e); send(res, 500, { error: 'Something went wrong on the server.' }); }
    }
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  const store = new Store(process.env.DATA_FILE || path.join(__dirname, 'data', 'calibre.json'));
  createApp({ store, production: process.env.NODE_ENV === 'production', trustProxy: process.env.TRUST_PROXY === '1' })
    .listen(port, () => console.log(`Calibre running at http://localhost:${port}`));
}
module.exports = { createApp };