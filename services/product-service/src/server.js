import pg from 'pg';
import { createApp, start } from './platform.js';
import { parseId } from './validate.js';

// Connection settings come from the standard PG* environment variables.
const pool = new pg.Pool({ max: 4, connectionTimeoutMillis: 3000 });
pool.on('error', (err) => console.error('idle db client error', err.message));

const app = createApp({ ready: () => pool.query('SELECT 1') });
const COLUMNS = 'id, name, description, price_cents AS "priceCents", tags';

app.get('/api/products', async (_req, res) => {
  const { rows } = await pool.query(`SELECT ${COLUMNS} FROM products ORDER BY id`);
  res.json({ products: rows });
});

app.get('/api/products/:id', async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'invalid product id' });
  const { rows } = await pool.query(`SELECT ${COLUMNS} FROM products WHERE id = $1`, [id]);
  if (!rows.length) return res.status(404).json({ error: 'product not found' });
  res.json(rows[0]);
});

start(app, 'product-service', () => pool.end());
