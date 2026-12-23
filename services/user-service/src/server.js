import pg from 'pg';
import { createApp, start } from './platform.js';
import { cleanName, parseId } from './validate.js';

const pool = new pg.Pool({ max: 4, connectionTimeoutMillis: 3000 });
pool.on('error', (err) => console.error('idle db client error', err.message));

const app = createApp({ ready: () => pool.query('SELECT 1') });

// Guest profiles only. There is deliberately no login in this demo.
app.post('/api/users', async (req, res) => {
  const name = cleanName(req.body?.name);
  if (!name) return res.status(400).json({ error: 'name must be 1-80 characters' });
  const { rows } = await pool.query('INSERT INTO users (name) VALUES ($1) RETURNING id, name', [name]);
  res.status(201).json(rows[0]);
});

app.get('/api/users/:id', async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'invalid user id' });
  const { rows } = await pool.query('SELECT id, name FROM users WHERE id = $1', [id]);
  if (!rows.length) return res.status(404).json({ error: 'user not found' });
  res.json(rows[0]);
});

start(app, 'user-service', () => pool.end());
