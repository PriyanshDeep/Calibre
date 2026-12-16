'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server');
const { Store } = require('../lib/store');
const { compute } = require('../lib/stats');

let server, base;
test.before(async () => {
  server = createApp({ store: new Store(null) });
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
});
test.after(() => server.close());

async function call(path, { method = 'GET', body, cookie } = {}) {
  const r = await fetch(base + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const ct = r.headers.get('content-type') || '';
  return { status: r.status, headers: r.headers, data: ct.includes('json') ? await r.json() : await r.text() };
}
async function signup(email) {
  const r = await call('/api/register', { method: 'POST', body: { email, password: 'correct-horse' } });
  assert.strictEqual(r.status, 201);
  return r.headers.get('set-cookie').split(';')[0];
}
const good = { statement: 'It rains in Delhi on 1 Aug', confidence: 70, deadline: '2030-08-01', tags: ['weather'] };

test('stats: brier and buckets', () => {
  const s = compute([{ confidence: 90, outcome: true, deadline: 'x' }, { confidence: 90, outcome: false, deadline: 'x' }]);
  assert.ok(Math.abs(s.brier - (0.01 + 0.81) / 2) < 1e-9);
  assert.strictEqual(s.buckets[9].count, 2);
  assert.strictEqual(s.buckets[9].hitRate, 0.5);
});
test('requires auth', async () => { assert.strictEqual((await call('/api/predictions')).status, 401); });
test('validation errors', async () => {
  assert.strictEqual((await call('/api/register', { method: 'POST', body: { email: 'bad', password: 'x' } })).status, 400);
  const c = await signup('v@example.com');
  const r = await call('/api/predictions', { method: 'POST', body: { ...good, confidence: 100, deadline: '2030-02-31' }, cookie: c });
  assert.strictEqual(r.status, 400); assert.ok(r.data.fields.confidence && r.data.fields.deadline);
});
test('duplicate email and bad login', async () => {
  await signup('dup@example.com');
  assert.strictEqual((await call('/api/register', { method: 'POST', body: { email: 'dup@example.com', password: 'correct-horse' } })).status, 409);
  assert.strictEqual((await call('/api/login', { method: 'POST', body: { email: 'dup@example.com', password: 'wrong-pass-1' } })).status, 401);
  assert.strictEqual((await call('/api/login', { method: 'POST', body: { email: 'dup@example.com', password: 'correct-horse' } })).status, 200);
});
test('create, filter, resolve, stats, delete, isolation', async () => {
  const a = await signup('a@example.com'), b = await signup('b@example.com');
  const created = await call('/api/predictions', { method: 'POST', body: good, cookie: a });
  assert.strictEqual(created.status, 201);
  const id = created.data.prediction.id;
  assert.strictEqual((await call('/api/predictions?q=delhi&status=open', { cookie: a })).data.predictions.length, 1);
  assert.strictEqual((await call('/api/predictions', { cookie: b })).data.predictions.length, 0);
  assert.strictEqual((await call('/api/predictions/' + id, { method: 'PATCH', body: { outcome: true }, cookie: b })).status, 404);
  assert.strictEqual((await call('/api/predictions/' + id, { method: 'PATCH', body: { outcome: true }, cookie: a })).status, 200);
  assert.strictEqual((await call('/api/predictions/' + id, { method: 'PATCH', body: { outcome: false }, cookie: a })).status, 409);
  const st = await call('/api/stats', { cookie: a });
  assert.strictEqual(st.data.resolved, 1); assert.ok(Math.abs(st.data.brier - 0.09) < 1e-9);
  const csv = await call('/api/export.csv', { cookie: a }); assert.ok(csv.data.includes('It rains in Delhi'));
  assert.strictEqual((await call('/api/predictions/' + id, { method: 'DELETE', cookie: a })).status, 200);
});
test('logout invalidates session', async () => {
  const c = await signup('out@example.com');
  await call('/api/logout', { method: 'POST', body: {}, cookie: c });
  assert.strictEqual((await call('/api/me', { cookie: c })).status, 401);
});
test('csv formula injection is neutralised', async () => {
  const c = await signup('csv@example.com');
  await call('/api/predictions', { method: 'POST', body: { ...good, statement: '=HYPERLINK("http://x")' }, cookie: c });
  assert.ok((await call('/api/export.csv', { cookie: c })).data.includes('"\'=HYPERLINK'));
});
test('static serving, headers and path traversal', async () => {
  const r = await call('/'); assert.strictEqual(r.status, 200); assert.ok(r.headers.get('content-security-policy'));
  assert.strictEqual((await call('/..%2fserver.js')).status, 404);
  assert.strictEqual((await call('/nope.txt')).status, 404);
  const cross = await fetch(base + '/api/logout', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://evil.test' }, body: '{}' });
  assert.strictEqual(cross.status, 403);
});