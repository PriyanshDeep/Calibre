'use strict';
// Calibre front end: vanilla JS single-page app. All user text is inserted with
// textContent / text nodes (never innerHTML), so stored content cannot inject markup.
const $ = (s) => document.querySelector(s);
const app = $('#app');
let user = null;

function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
  return e;
}
const svg = (tag, attrs, ...kids) => {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v);
  kids.forEach((k) => e.append(k));
  return e;
};
async function api(path, { method = 'GET', body } = {}) {
  let r;
  try {
    r = await fetch('/api' + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
  } catch { throw Object.assign(new Error('Cannot reach the server. Check your connection and try again.'), { status: 0 }); }
  let data = null; try { data = await r.json(); } catch { /* non-JSON */ }
  if (!r.ok) throw Object.assign(new Error((data && data.error) || 'Request failed.'), { status: r.status, fields: data && data.fields });
  return data;
}
function toast(msg, bad) {
  const t = h('div', { class: bad ? 'bad' : '' }, msg);
  $('#toast').append(t); setTimeout(() => t.remove(), 3500);
}
const pct = (x) => (x == null ? '–' : Math.round(x * 100) + '%');
const fmtDate = (d) => new Date(d + 'T00:00:00').toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
const today = () => new Date().toISOString().slice(0, 10);
const loading = () => app.replaceChildren(h('div', { class: 'skeleton', 'aria-label': 'Loading' }));
const failBox = (e, retry) => app.replaceChildren(h('div', { class: 'card errbox', role: 'alert' }, h('h2', {}, 'Something went wrong'), h('p', { class: 'muted' }, e.message), h('button', { onclick: retry }, 'Try again')));

function field(label, input, error, hint) {
  const err = h('span', { class: 'err', role: 'alert' }, error || '');
  if (error) input.setAttribute('aria-invalid', 'true');
  return h('label', {}, label, hint && h('small', {}, hint), input, err);
}
function showFieldErrors(form, fields) {
  form.querySelectorAll('.err').forEach((s) => (s.textContent = ''));
  form.querySelectorAll('[aria-invalid]').forEach((i) => i.removeAttribute('aria-invalid'));
  for (const [name, msg] of Object.entries(fields || {})) {
    const input = form.elements[name]; if (!input) continue;
    input.setAttribute('aria-invalid', 'true'); input.closest('label').querySelector('.err').textContent = msg;
  }
  const first = form.querySelector('[aria-invalid]'); if (first) first.focus();
}

/* ---------- Auth ---------- */
function authView(mode = 'login') {
  $('#top').hidden = true;
  const form = h('form', { class: 'stack', novalidate: true, onsubmit: async (e) => {
    e.preventDefault(); const btn = form.querySelector('button[type=submit]'); btn.disabled = true;
    try {
      const res = await api('/' + mode, { method: 'POST', body: { email: form.elements.email.value, password: form.elements.password.value } });
      user = res.user; location.hash = '#/'; route();
    } catch (err) {
      if (err.fields) showFieldErrors(form, err.fields);
      toast(err.message, true);
    } finally { btn.disabled = false; }
  } },
  field('Email', h('input', { name: 'email', type: 'email', autocomplete: 'email', required: true })),
  field('Password', h('input', { name: 'password', type: 'password', autocomplete: mode === 'login' ? 'current-password' : 'new-password', minlength: 8, required: true }), '', mode === 'register' ? 'At least 8 characters.' : ''),
  h('button', { type: 'submit' }, mode === 'login' ? 'Sign in' : 'Create account'));
  app.replaceChildren(h('div', { class: 'auth card' },
    h('h1', {}, 'Calibre'),
    h('p', {}, 'Write down what you expect to happen, say how sure you are, and find out later how often you were right.'),
    h('div', { class: 'tabs' },
      h('button', { type: 'button', 'aria-pressed': String(mode === 'login'), onclick: () => authView('login') }, 'Sign in'),
      h('button', { type: 'button', 'aria-pressed': String(mode === 'register'), onclick: () => authView('register') }, 'Create account')),
    form));
  form.elements.email.focus();
}

/* ---------- Calibration chart ---------- */
function calibrationChart(buckets) {
  const S = 360, P = 36, x = (v) => P + v * (S - P - 10), y = (v) => S - P - v * (S - P - 10);
  const el = svg('svg', { class: 'chart', viewBox: `0 0 ${S} ${S}`, role: 'img', 'aria-label': 'Calibration chart: stated confidence versus how often predictions came true' });
  for (let i = 0; i <= 10; i += 2) {
    const v = i / 10;
    el.append(svg('line', { class: 'grid-l', x1: x(0), x2: x(1), y1: y(v), y2: y(v) }), svg('line', { class: 'grid-l', y1: y(0), y2: y(1), x1: x(v), x2: x(v) }));
    const tx = svg('text', { x: x(v), y: S - P + 16, 'text-anchor': 'middle' }); tx.textContent = i * 10 + '%'; el.append(tx);
    const ty = svg('text', { x: P - 6, y: y(v) + 4, 'text-anchor': 'end' }); ty.textContent = i * 10 + '%'; el.append(ty);
  }
  el.append(svg('line', { class: 'diag', x1: x(0), y1: y(0), x2: x(1), y2: y(1) }));
  const pts = buckets.filter((b) => b.count);
  if (pts.length > 1) el.append(svg('polyline', { class: 'curve', points: pts.map((b) => `${x(b.avgConfidence)},${y(b.hitRate)}`).join(' ') }));
  for (const b of pts) {
    const dot = svg('circle', { class: 'dot', cx: x(b.avgConfidence), cy: y(b.hitRate), r: Math.min(5 + b.count, 14) });
    const t = svg('title', {}); t.textContent = `Said ${pct(b.avgConfidence)} – came true ${pct(b.hitRate)} (${b.count} predictions)`; dot.append(t); el.append(dot);
  }
  const lx = svg('text', { x: S / 2, y: S - 4, 'text-anchor': 'middle' }); lx.textContent = 'How sure you said you were'; el.append(lx);
  const ly = svg('text', { transform: `translate(12 ${S / 2}) rotate(-90)`, 'text-anchor': 'middle' }); ly.textContent = 'How often it came true'; el.append(ly);
  return el;
}

/* ---------- Dashboard ---------- */
async function dashboardView() {
  loading();
  try {
    const [s, due] = await Promise.all([api('/stats'), api('/predictions?status=due&sort=deadline&dir=asc')]);
    const hero = h('div', { class: 'hero' },
      h('div', {}, h('h1', {}, 'Your calibration'),
        s.resolved ? h('div', {}, h('span', { class: 'score' }, s.brier.toFixed(3)), ' ', h('span', { class: 'muted' }, 'Brier score (0 is perfect, 0.25 is always guessing 50%)')) : h('p', { class: 'muted' }, 'No resolved predictions yet.'),
        s.grade && h('p', {}, h('b', {}, s.grade))),
      h('a', { class: 'btn', href: '#/new' }, 'New prediction'));
    const stats = h('div', { class: 'statrow' },
      [['Logged', s.total], ['Open', s.open], ['Due now', s.due], ['Resolved', s.resolved], ['Hit rate', pct(s.hitRate)], ['Avg confidence', pct(s.avgConfidence)]].map(([k, v]) => h('div', {}, h('b', {}, v), h('span', {}, k))));
    const chartCard = h('section', { class: 'card' }, h('h2', {}, 'Confidence vs. reality'),
      s.resolved ? calibrationChart(s.buckets) : h('div', { class: 'empty' }, h('p', { class: 'muted' }, 'Resolve a prediction to draw your first point. The dashed line is perfect calibration.')),
      h('p', { class: 'muted' }, 'Points on the dashed line mean your confidence matched reality. Points below it mean you were overconfident.'));
    const dueCard = h('section', { class: 'card' }, h('h2', {}, 'Ready to resolve'),
      due.predictions.length ? h('ul', { class: 'list' }, due.predictions.slice(0, 5).map(predItem)) :
        h('div', { class: 'empty' }, h('p', { class: 'muted' }, s.total ? 'Nothing is due. Check back after your next deadline.' : 'Start by writing down one thing you expect to happen.'), s.total ? null : h('a', { class: 'btn', href: '#/new' }, 'Log your first prediction')),
      due.predictions.length > 5 && h('a', { href: '#/predictions' }, 'See all due predictions'));
    app.replaceChildren(hero, stats, h('div', { class: 'insight' }, s.insight), h('div', { class: 'grid dash' }, chartCard, dueCard));
  } catch (e) { handleErr(e, dashboardView); }
}

/* ---------- Prediction list ---------- */
function predItem(p, reload) {
  const isDue = p.outcome === null && p.deadline <= today();
  const status = p.outcome === null ? (isDue ? h('span', { class: 'badge due' }, 'Due') : null) : h('span', { class: 'badge ' + (p.outcome ? 'ok' : 'bad') }, p.outcome ? 'Happened' : 'Did not happen');
  const refresh = reload || route;
  const resolve = async (outcome) => { try { await api('/predictions/' + p.id, { method: 'PATCH', body: { outcome } }); toast('Resolved'); refresh(); } catch (e) { toast(e.message, true); } };
  const remove = async () => { if (!confirm('Delete this prediction? This cannot be undone.')) return; try { await api('/predictions/' + p.id, { method: 'DELETE' }); toast('Deleted'); refresh(); } catch (e) { toast(e.message, true); } };
  return h('li', { class: 'card pred ' + (p.outcome === null ? '' : p.outcome) },
    h('div', { class: 'pct', 'aria-label': p.confidence + ' percent confident' }, p.confidence + '%'),
    h('div', {}, h('p', {}, p.statement),
      h('div', { class: 'meta' }, 'By ' + fmtDate(p.deadline), status, p.tags.map((t) => h('span', { class: 'tag' }, t))),
      p.reasoning && h('p', { class: 'muted' }, p.reasoning),
      h('div', { class: 'actions' },
        p.outcome === null && [h('button', { class: 'yes', onclick: () => resolve(true) }, 'It happened'), h('button', { class: 'no', onclick: () => resolve(false) }, 'It did not happen')],
        h('button', { class: 'danger', onclick: remove }, 'Delete'))));
}
async function listView() {
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  const form = h('form', { class: 'filters', onsubmit: (e) => { e.preventDefault(); apply(); } },
    h('label', {}, 'Search', h('input', { name: 'q', type: 'search', value: params.get('q') || '' })),
    h('label', {}, 'Status', h('select', { name: 'status' }, ['all', 'open', 'due', 'resolved'].map((v) => h('option', { value: v, selected: (params.get('status') || 'all') === v }, v[0].toUpperCase() + v.slice(1))))),
    h('label', {}, 'Tag', h('select', { name: 'tag' }, h('option', { value: '' }, 'Any'))),
    h('label', {}, 'Sort', h('select', { name: 'sort' }, [['created', 'Newest'], ['deadline', 'Deadline'], ['confidence', 'Confidence']].map(([v, t]) => h('option', { value: v, selected: (params.get('sort') || 'created') === v }, t)))),
    h('button', { type: 'submit' }, 'Apply'));
  const results = h('div', {});
  app.replaceChildren(h('h1', {}, 'Predictions'), form, results,
    h('p', {}, h('a', { href: '/api/export.csv', download: '' }, 'Download all as CSV')));
  function apply() {
    const p = new URLSearchParams(); for (const k of ['q', 'status', 'tag', 'sort']) if (form.elements[k].value) p.set(k, form.elements[k].value);
    if (p.get('sort') === 'deadline') p.set('dir', 'asc');
    location.hash = '#/predictions' + (p.toString() ? '?' + p : '');
  }
  async function load() {
    results.replaceChildren(h('div', { class: 'skeleton' }));
    try {
      const q = new URLSearchParams(params); if (q.get('sort') === 'deadline') q.set('dir', 'asc');
      const { predictions, tags } = await api('/predictions?' + q);
      const sel = form.elements.tag; tags.forEach((t) => sel.append(h('option', { value: t, selected: params.get('tag') === t }, t)));
      results.replaceChildren(predictions.length ? h('ul', { class: 'list' }, predictions.map((p) => predItem(p, load))) :
        h('div', { class: 'card empty' }, h('p', { class: 'muted' }, params.toString() ? 'No predictions match these filters.' : 'No predictions yet.'), h('a', { class: 'btn', href: '#/new' }, 'New prediction')));
    } catch (e) { handleErr(e, load); }
  }
  load();
}

/* ---------- New prediction ---------- */
function newView() {
  const out = h('output', { for: 'confidence' }, '70%');
  const form = h('form', { class: 'stack', novalidate: true, onsubmit: async (e) => {
    e.preventDefault(); const btn = form.querySelector('button[type=submit]'); btn.disabled = true;
    const el = form.elements;
    try {
      await api('/predictions', { method: 'POST', body: { statement: el.statement.value, confidence: Number(el.confidence.value), deadline: el.deadline.value,
        tags: el.tags.value.split(',').map((t) => t.trim()).filter(Boolean), reasoning: el.reasoning.value } });
      toast('Prediction saved'); location.hash = '#/predictions';
    } catch (err) { if (err.fields) showFieldErrors(form, err.fields); toast(err.message, true); } finally { btn.disabled = false; }
  } },
  field('What do you expect to happen?', h('textarea', { name: 'statement', rows: 2, maxlength: 280, required: true }), '', 'Make it checkable: it should be clearly true or false by the deadline.'),
  h('label', {}, 'How sure are you?', h('div', { class: 'conf' }, h('input', { id: 'confidence', name: 'confidence', type: 'range', min: 1, max: 99, value: 70, oninput: (e) => (out.textContent = e.target.value + '%') }), out), h('span', { class: 'err' })),
  field('Resolve by', h('input', { name: 'deadline', type: 'date', min: today(), required: true })),
  field('Tags', h('input', { name: 'tags', placeholder: 'work, markets, sport' }), '', 'Optional, comma-separated, up to 5.'),
  field('Why do you think so?', h('textarea', { name: 'reasoning', rows: 3, maxlength: 1000 }), '', 'Optional. Future you will want to know.'),
  h('button', { type: 'submit' }, 'Save prediction'));
  app.replaceChildren(h('h1', {}, 'New prediction'), form); form.elements.statement.focus();
}

/* ---------- Routing ---------- */
function handleErr(e, retry) {
  if (e.status === 401) { user = null; return authView(); }
  failBox(e, retry);
}
async function route() {
  if (!user) {
    try { user = (await api('/me')).user; } catch (e) { if (e.status !== 401) return failBox(e, route); return authView(); }
  }
  $('#top').hidden = false; $('#whoami').textContent = user.email;
  const path = (location.hash.slice(1) || '/').split('?')[0];
  document.querySelectorAll('[data-nav]').forEach((a) => (a.getAttribute('data-nav') === path ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  ({ '/': dashboardView, '/predictions': listView, '/new': newView }[path] || dashboardView)();
  app.focus({ preventScroll: true });
}
$('#logout').addEventListener('click', async () => { try { await api('/logout', { method: 'POST', body: {} }); } catch { /* ignore */ } user = null; authView(); });
window.addEventListener('hashchange', route);
route();