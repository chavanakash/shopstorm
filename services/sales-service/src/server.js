// sales-service shows the shop's owner what was sold, paid and declined.
// It only reads the database, and answers only to the owner's session.
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { createApp, start } from './platform.js';
import { bucket, parseFilters, where } from './query.js';
import { readCookie, requireKey, verify } from './session.js';

const key = requireKey();
const pool = new pg.Pool({
  max: 4, connectionTimeoutMillis: 3000, statement_timeout: 5000,
  options: '-c default_transaction_read_only=on',
});
pool.on('error', (err) => console.error('idle db client error', err.message));

// Ready once user-service and order-service have added the columns and tables read here.
const app = createApp({
  ready: () => pool.query('SELECT u.email, p.id, i.name FROM users u, payments p, order_items i LIMIT 0'),
});

const web = (file) => fileURLToPath(new URL(`./web/${file}`, import.meta.url));
for (const [route, file] of [['/owner', 'index.html'], ['/owner/app.js', 'app.js'], ['/owner/style.css', 'style.css']]) {
  app.get(route, (_req, res) => res.set('Cache-Control', 'no-cache').sendFile(web(file)));
}

app.use('/owner/api', (req, res, next) => {
  const user = verify(readCookie(req.headers.cookie), key);
  if (!user) return res.status(401).json({ error: 'not signed in' });
  if (user.role !== 'owner') return res.status(403).json({ error: 'Only the shop owner can see this page.' });
  const filters = parseFilters(req.query);
  if (!filters) return res.status(400).json({ error: 'invalid filter' });
  req.filters = filters;
  res.set('Cache-Control', 'no-store');
  next();
});

const JOIN = 'LEFT JOIN users u ON u.id =';
const numbers = (row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, Number(v)]));

app.get('/owner/api/summary', async (req, res) => {
  const f = req.filters;
  const all = (sql, extra = []) => pool.query(sql, [f.tz, ...extra]).then((r) => r.rows);
  const [[totals], payments, products] = await Promise.all([
    all(`SELECT count(*) AS orders, coalesce(sum(o.total_cents), 0) AS "revenueCents", count(DISTINCT o.user_id) AS customers,
           coalesce(max((now() AT TIME ZONE $1)::date - (o.created_at AT TIME ZONE $1)::date), 0) AS span
         FROM orders o ${JOIN} o.user_id WHERE ${where('o', f)}`),
    all(`SELECT p.status, p.reason, count(*) AS count, sum(p.amount_cents) AS "amountCents"
         FROM payments p ${JOIN} p.user_id WHERE ${where('p', f)} GROUP BY 1, 2 ORDER BY 3 DESC`),
    all(`SELECT i.product_id AS id, max(i.name) AS name, sum(i.quantity) AS sold, sum(i.quantity * i.price_cents) AS "revenueCents"
         FROM order_items i JOIN orders o ON o.id = i.order_id ${JOIN} o.user_id WHERE ${where('o', f)}
         GROUP BY 1 ORDER BY 4 DESC LIMIT 12`),
  ]);
  const unit = bucket(f.days, Number(totals.span));
  const days = f.days ?? Number(totals.span) + 1;
  // Includes the empty hours, days or months, so that a quiet time shows as a gap.
  const series = await all(`
    WITH sold AS (
      SELECT date_trunc($2, o.created_at AT TIME ZONE $1) AS t, count(*) AS n, sum(o.total_cents) AS cents
      FROM orders o ${JOIN} o.user_id WHERE ${where('o', f)} GROUP BY 1)
    SELECT to_char(g, 'YYYY-MM-DD"T"HH24:MI') AS start, coalesce(n, 0) AS orders, coalesce(cents, 0) AS "revenueCents"
    FROM generate_series(
      date_trunc($2, date_trunc('day', now() AT TIME ZONE $1) - ($3::int - 1) * interval '1 day'),
      date_trunc($2, now() AT TIME ZONE $1), ('1 ' || $2)::interval) g LEFT JOIN sold ON sold.t = g ORDER BY g`, [unit, days]);
  const { span, ...sums } = numbers(totals);
  res.json({
    totals: sums, unit,
    payments: payments.map((p) => ({ ...p, count: Number(p.count), amountCents: Number(p.amountCents) })),
    products: products.map((p) => ({ ...p, sold: Number(p.sold), revenueCents: Number(p.revenueCents) })),
    series: series.map((s) => ({ start: s.start, orders: Number(s.orders), revenueCents: Number(s.revenueCents) })),
  });
});

// Newest first. `before` is the last order id of the previous page.
app.get('/owner/api/orders', async (req, res) => {
  const before = /^\d{1,15}$/.test(req.query.before ?? '') ? req.query.before : null;
  const { rows } = await pool.query(
    `SELECT o.id, o.created_at AS "createdAt", o.total_cents AS "totalCents", o.status, u.name AS customer, u.email,
       p.card_brand AS "cardBrand", p.card_last4 AS "cardLast4",
       (SELECT string_agg(i.quantity || ' × ' || i.name, ', ' ORDER BY i.product_id) FROM order_items i WHERE i.order_id = o.id) AS items
     FROM orders o ${JOIN} o.user_id LEFT JOIN payments p ON p.order_ref = o.ref AND p.status = 'approved'
     WHERE ${where('o', req.filters)} AND ($2::bigint IS NULL OR o.id < $2) ORDER BY o.id DESC LIMIT 26`, [req.filters.tz, before]);
  res.json({
    orders: rows.slice(0, 25).map((o) => ({ ...o, id: Number(o.id), totalCents: Number(o.totalCents) })),
    more: rows.length > 25,
  });
});

app.get('/owner/api/declined', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT p.created_at AS "createdAt", p.amount_cents AS "amountCents", p.reason, p.card_brand AS "cardBrand",
       p.card_last4 AS "cardLast4", u.name AS customer, u.email
     FROM payments p ${JOIN} p.user_id WHERE p.status = 'declined' AND ${where('p', req.filters)}
     ORDER BY p.created_at DESC LIMIT 20`, [req.filters.tz]);
  res.json({ payments: rows.map((p) => ({ ...p, amountCents: Number(p.amountCents) })) });
});

start(app, 'sales-service', () => pool.end());
