const $ = (id) => document.getElementById(id);
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const short = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 });
const count = new Intl.NumberFormat('en-US');
const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const money = (cents) => usd.format(cents / 100);
const filters = { days: '7', customers: 'all', tz: Intl.DateTimeFormat().resolvedOptions().timeZone };
let last = null, orders = [], more = false, version = 0;

const el = (tag, props = {}, ...children) => { const n = Object.assign(document.createElement(tag), props); n.append(...children); return n; };

async function get(path, extra = {}) {
  const res = await fetch(`/owner/api/${path}?${new URLSearchParams({ ...filters, ...extra })}`);
  if (res.status === 401) { location.href = '/signin?next=/owner'; throw new Error('signed out'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error ?? `request failed (${res.status})`), { status: res.status });
  return data;
}

// Columns: [heading, value(row), is it a number?]
function table(id, columns, rows, empty) {
  const cell = (tag, text, num) => el(tag, { className: num ? 'num' : '', textContent: text });
  $(id).replaceChildren(
    el('thead', {}, el('tr', {}, ...columns.map(([h, , num]) => cell('th', h, num)))),
    el('tbody', {}, ...(rows.length ? rows.map((r) => el('tr', {}, ...columns.map(([, value, num]) => cell('td', value(r), num))))
      : [el('tr', {}, el('td', { colSpan: columns.length, className: 'none', textContent: empty }))])));
}

const LABELS = {
  hour: { hour: 'numeric' }, day: { weekday: 'short', day: 'numeric', month: 'short' }, month: { month: 'short', year: 'numeric' },
};
const label = (start, unit) => new Date(start).toLocaleString(undefined, LABELS[unit]);

function chart({ series, unit }) {
  $('chart-title').textContent = `Revenue by ${unit}`;
  const top = Math.max(...series.map((s) => s.revenueCents), 1);
  const best = series.findIndex((s) => s.revenueCents === top);
  const every = Math.ceil(series.length / Math.max(2, Math.floor($('chart').clientWidth / 110))); // room for each label
  $('chart').replaceChildren(...series.map((s, i) => {
    const col = el('div', { className: 'col' }, el('i', { textContent: i === best ? short.format(top / 100) : '' }),
      el('span'), el('small', { textContent: i % every ? '' : label(s.start, unit) }));
    col.children[1].style.height = `${(s.revenueCents / top) * 170}px`;
    col.onpointerenter = col.onpointermove = (e) => {
      $('tip').replaceChildren(el('b', { textContent: money(s.revenueCents) }), `${label(s.start, unit)}, ${count.format(s.orders)} orders`);
      $('tip').hidden = false;
      $('tip').style.left = `${Math.min(e.clientX + 12, innerWidth - $('tip').offsetWidth - 8)}px`;
      $('tip').style.top = `${e.clientY - 56}px`;
    };
    col.onpointerleave = () => { $('tip').hidden = true; };
    return col;
  }));
  table('series', [['Start', (s) => label(s.start, unit)], ['Orders', (s) => count.format(s.orders), true], ['Revenue', (s) => money(s.revenueCents), true]], series);
}

function summary(d) {
  const { orders: n, revenueCents, customers } = d.totals;
  const sum = (status, key) => d.payments.filter((p) => p.status === status).reduce((t, p) => t + p[key], 0);
  const declined = sum('declined', 'count'), tried = declined + sum('approved', 'count');
  $('kpis').replaceChildren(...[
    ['Revenue', money(revenueCents)], ['Orders', count.format(n)], ['Average order', n ? money(revenueCents / n) : 'None yet'],
    ['Customers', count.format(customers)], ['Payments declined', tried ? `${((100 * declined) / tried).toFixed(1)}%` : 'None yet'],
  ].map(([k, v]) => el('div', {}, el('span', { textContent: k }), el('b', { textContent: v }))));
  chart(d);
  table('payments', [['Result', (p) => (p.status === 'approved' ? 'Approved' : p.reason)], ['Payments', (p) => count.format(p.count), true], ['Amount', (p) => money(p.amountCents), true]], d.payments, 'No payments in this period.');
  table('products', [['Product', (p) => p.name], ['Sold', (p) => count.format(p.sold), true], ['Revenue', (p) => money(p.revenueCents), true]], d.products, 'No products sold in this period.');
}

const person = (r) => r.email ?? (r.customer ? 'Guest' : 'Unknown');
const paid = (r) => (r.cardLast4 ? `${r.cardBrand} ending ${r.cardLast4}` : 'Not recorded');
function showOrders() {
  table('orders', [['Order', (o) => o.id], ['Placed', (o) => when.format(new Date(o.createdAt))], ['Customer', person], ['Items', (o) => o.items ?? 'Not recorded'], ['Card', paid], ['Total', (o) => money(o.totalCents), true]], orders, 'No orders in this period.');
  $('more').hidden = !more;
}

/** Loads everything. Answers for filters that have changed since are dropped. */
async function load() {
  const mine = ++version;
  try {
    const [s, page, refused] = await Promise.all([get('summary'), get('orders'), get('declined')]);
    if (mine !== version) return;
    $('main').hidden = false;
    $('error').hidden = true;
    if (JSON.stringify(s) !== last) { summary(s); last = JSON.stringify(s); }
    // Keep older pages that the owner has already opened.
    const oldest = page.orders.at(-1)?.id ?? 0;
    const older = orders.filter((o) => o.id < oldest);
    if (!older.length) more = page.more;
    orders = [...page.orders, ...older];
    showOrders();
    $('declined-section').hidden = !refused.payments.length;
    table('declined', [['Time', (p) => when.format(new Date(p.createdAt))], ['Customer', person], ['Card', paid], ['Reason', (p) => p.reason], ['Amount', (p) => money(p.amountCents), true]], refused.payments);
  } catch (e) {
    if (e.status === 403) { $('main').hidden = true; $('denied').hidden = false; clearInterval(timer); return; }
    $('main').hidden = false;
    $('error').hidden = false;
    $('error').textContent = `The figures could not be updated: ${e.message}.`;
  }
}

function change() { orders = []; last = null; load(); }
$('days').onclick = (e) => {
  if (!e.target.dataset.v) return;
  for (const b of $('days').children) b.setAttribute('aria-pressed', b === e.target);
  filters.days = e.target.dataset.v;
  change();
};
$('customers').onchange = (e) => { filters.customers = e.target.value; change(); };
$('more').onclick = async () => {
  const mine = version;
  try {
    const page = await get('orders', { before: orders.at(-1).id });
    if (mine !== version) return;
    orders.push(...page.orders); more = page.more; showOrders();
  } catch (e) { $('error').hidden = false; $('error').textContent = `Older orders could not be loaded: ${e.message}.`; }
};
$('signout').onclick = async () => { await fetch('/api/users/signout', { method: 'POST' }); location.href = '/'; };
window.onresize = () => { if (last) chart(JSON.parse(last)); };
const timer = setInterval(() => { if (!document.hidden) load(); }, 15_000);
load();
