const $ = (id) => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';
const CHARTS = [
  ['nodes', 'Nodes', (v) => v.toFixed(0)],
  ['pods', 'Ready pods', (v) => v.toFixed(0)],
  ['rps', 'Requests per second', (v) => v.toFixed(v < 10 ? 1 : 0)],
  ['p95', 'p95 latency', (v) => `${v.toFixed(0)} ms`],
];

function el(tag, props = {}, ...children) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
}
function svg(tag, attrs) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}
const time = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
function age(s) {
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  return s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`;
}
function niceMax(v) {
  const p = 10 ** Math.floor(Math.log10(Math.max(v, 1)));
  return [1, 2, 4, 6, 8, 10].map((m) => m * p).find((m) => m >= v);
}

function drawChart(fig, points, format) {
  const now = fig.querySelector('.now'), plot = fig.querySelector('svg'), tip = fig.querySelector('.tip');
  plot.replaceChildren(); tip.textContent = ''; plot.onpointermove = plot.onpointerleave = null;
  if (!points?.length) { now.textContent = 'No data yet'; return; }
  now.textContent = format(points.at(-1).v);

  const W = plot.clientWidth, H = 120, L = 34, B = 18, T = 8, R = 6;
  plot.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const top = niceMax(Math.max(...points.map((p) => p.v)) * 1.05);
  const t0 = points[0].t, span = Math.max(points.at(-1).t - t0, 1);
  const x = (t) => L + ((t - t0) / span) * (W - L - R), y = (v) => T + (1 - v / top) * (H - T - B);

  for (const v of [0, top / 2, top]) {
    plot.append(svg('line', { class: 'grid', x1: L, x2: W - R, y1: y(v), y2: y(v) }));
    const t = svg('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end' });
    t.textContent = v; plot.append(t);
  }
  for (const [p, anchor] of [[points[0], 'start'], [points.at(-1), 'end']]) {
    const t = svg('text', { x: x(p.t), y: H - 3, 'text-anchor': anchor });
    t.textContent = time(p.t * 1000).slice(0, 5); plot.append(t);
  }
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
  plot.append(svg('path', { class: 'area', d: `${d}L${x(points.at(-1).t)},${y(0)}L${L},${y(0)}Z` }), svg('path', { class: 'line', d }));

  const cross = svg('line', { class: 'cross', y1: T, y2: H - B, visibility: 'hidden' });
  const dot = svg('circle', { class: 'dot', r: 5, visibility: 'hidden' });
  plot.append(cross, dot);
  plot.onpointermove = (e) => {
    const t = t0 + ((e.offsetX - L) / (W - L - R)) * span;
    const p = points.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
    cross.setAttribute('x1', x(p.t)); cross.setAttribute('x2', x(p.t));
    dot.setAttribute('cx', x(p.t)); dot.setAttribute('cy', y(p.v));
    cross.setAttribute('visibility', 'visible'); dot.setAttribute('visibility', 'visible');
    tip.textContent = `${time(p.t * 1000)}  ${format(p.v)}`;
  };
  plot.onpointerleave = () => {
    cross.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); tip.textContent = '';
  };
}

function fill(id, rows, empty, span) {
  $(id).replaceChildren(...(rows.length ? rows.map((cells) => el('tr', {}, ...cells))
    : [el('tr', {}, el('td', { colSpan: span, className: 'muted', textContent: empty }))]));
}
const td = (text, className = '') => el('td', { textContent: text, className });
const num = (v, f) => (v == null ? td('–', 'n muted') : td(f(v), 'n'));
const ROLLOUT = { healthy: ['✓ Healthy', 'good'], rolling: ['↻ Rolling out', 'warn'], starting: ['▲ Starting pods', 'warn'], down: ['✕ Down', 'bad'], failed: ['✕ Failed', 'bad'] };

function renderOverview(o) {
  fill('services', o.services.map((s) => [
    td(s.name), td(...ROLLOUT[s.rollout]), td(s.version, 'muted'),
    td(`${s.ready} of ${s.desired}${s.pending ? `, ${s.pending} pending` : ''}`, `n ${s.ready < s.desired ? 'warn' : ''}`),
    td(s.min === s.max ? 'fixed' : `${s.min}–${s.max}`, 'n muted'),
    s.cpuTarget ? td(`${s.cpu ?? '–'}% / ${s.cpuTarget}%`, `n ${s.cpu > s.cpuTarget ? 'warn' : ''}`) : td('–', 'n muted'),
    num(s.rps, (v) => v.toFixed(1)), num(s.p95, (v) => `${(v * 1000).toFixed(0)} ms`),
    s.errorRate == null ? td('–', 'n muted') : td(`${(s.errorRate * 100).toFixed(1)}%`, `n ${s.errorRate > 0.01 ? 'bad' : ''}`),
    td(s.restarts, `n ${s.restarts ? 'warn' : ''}`),
  ]), 'No services are deployed yet.', 10);

  const pct = (used, total) => (used && total ? `${Math.round((used / total) * 100)}%` : '–');
  fill('nodes', o.nodes.map((n) => [
    td(n.name), n.ready ? td('✓ Ready', 'good') : td('✕ Not ready', 'bad'),
    td((n.pool || '–') + (n.autoscaled ? ' (added by autoscaler)' : '')), td(n.pods, 'n'),
    td(pct(n.cpuUsed, n.cpuTotal), 'n'), td(pct(n.memoryUsed, n.memoryTotal), 'n'), td(age(n.ageSeconds), 'n'),
  ]), 'No nodes found.', 7);

  fill('events', o.events.map((e) => [td(time(e.time)), td(e.reason), td(e.object), td(e.message)]), 'No recent events.', 4);
  $('updated').className = o.prometheusOk ? '' : 'error';
  $('updated').textContent = `Updated ${time(o.generatedAt)}${o.prometheusOk ? '' : '. Prometheus is unreachable, so traffic data is missing.'}`;
}

for (const [key, title] of CHARTS) {
  const fig = el('figure', { id: `chart-${key}` }, el('figcaption', { textContent: title }), el('div', { className: 'now' }), el('div', { className: 'tip' }));
  fig.append(svg('svg', { role: 'img', 'aria-label': `${title} over time` }));
  $('charts').append(fig);
}

async function get(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || res.statusText);
  return res.json();
}
let history = {};
const drawAll = () => CHARTS.forEach(([key, , format]) => drawChart($(`chart-${key}`), history[key], format));
async function refreshOverview() {
  try { renderOverview(await get('api/overview')); }
  catch (e) { $('updated').className = 'error'; $('updated').textContent = `Update failed: ${e.message}`; }
}
async function refreshHistory() {
  try { history = await get(`api/history?minutes=${$('range').value}`); drawAll(); } catch { /* the header reports it */ }
}
$('range').onchange = refreshHistory;
addEventListener('resize', drawAll);
refreshOverview(); refreshHistory();
setInterval(refreshOverview, 5000); setInterval(refreshHistory, 15000);
