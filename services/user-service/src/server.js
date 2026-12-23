// user-service: guest profiles, accounts and sessions.
import pg from 'pg';
import { FailureLimiter } from './limiter.js';
import { checkPassword, hashPassword } from './password.js';
import { createApp, start } from './platform.js';
import { migrate } from './schema.js';
import { SESSION_SECONDS, readCookie, requireKey, sign, verify } from './session.js';
import { cleanEmail, cleanName, passwordProblem } from './validate.js';

const key = requireKey();
const pool = new pg.Pool({ max: 4, connectionTimeoutMillis: 3000 });
pool.on('error', (err) => console.error('idle db client error', err.message));

// The owner account comes from a cluster secret. Nobody can sign up as an owner.
async function ensureOwner() {
  const email = cleanEmail(process.env.OWNER_EMAIL);
  const password = process.env.OWNER_PASSWORD;
  if (!email || !password) return;
  await pool.query(
    `INSERT INTO users (name, email, password_hash, role) VALUES ('Shop owner', $1, $2, 'owner')
     ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, role = 'owner'`,
    [email, await hashPassword(password)],
  );
}

// Runs once. If the database is still starting, the next readiness check retries.
let prepared;
function prepare() {
  prepared ??= migrate(pool).then(ensureOwner).catch((err) => { prepared = undefined; throw err; });
  return prepared;
}

const app = createApp({ ready: async () => { await prepare(); await pool.query('SELECT 1'); } });
const failures = new FailureLimiter();
const session = (req) => verify(readCookie(req.headers.cookie), key);
const view = ({ id, name, email, role }) => ({ id, name, email: email ?? null, role });

const cookieOptions = (req) => ({
  httpOnly: true, sameSite: 'lax', path: '/', secure: req.get('x-forwarded-proto') === 'https',
});
function startSession(req, res, status, user) {
  res.cookie('session', sign(user, key), { ...cookieOptions(req), maxAge: SESSION_SECONDS * 1000 });
  res.status(status).json(view(user));
}

// A guest can fill a cart and order without an account.
app.post('/api/users', async (req, res) => {
  const name = cleanName(req.body?.name);
  if (!name) return res.status(400).json({ error: 'name must be 1-80 characters' });
  const { rows } = await pool.query("INSERT INTO users (name, role) VALUES ($1, 'guest') RETURNING *", [name]);
  startSession(req, res, 201, rows[0]);
});

app.post('/api/users/signup', async (req, res) => {
  const name = cleanName(req.body?.name);
  const email = cleanEmail(req.body?.email);
  const problem = !name ? 'Enter a name of up to 80 characters.'
    : !email ? 'Enter a valid email address.' : passwordProblem(req.body?.password);
  if (problem) return res.status(400).json({ error: problem });

  const values = [name, email, await hashPassword(req.body.password)];
  const current = session(req);
  try {
    // A guest keeps their cart and orders: the same user becomes an account.
    let rows = [];
    if (current?.role === 'guest') {
      ({ rows } = await pool.query(
        `UPDATE users SET name = $1, email = $2, password_hash = $3, role = 'customer'
         WHERE id = $4 AND role = 'guest' RETURNING *`, [...values, current.id]));
    }
    if (!rows.length) {
      ({ rows } = await pool.query(
        "INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, 'customer') RETURNING *", values));
    }
    startSession(req, res, 201, rows[0]);
  } catch (err) {
    if (err.code !== '23505') throw err;
    res.status(409).json({ error: 'An account with this email already exists. Sign in instead.' });
  }
});

app.post('/api/users/signin', async (req, res) => {
  const email = cleanEmail(req.body?.email);
  const password = req.body?.password;
  const wrong = { error: 'The email or password is not correct.' };
  if (!email || typeof password !== 'string' || password.length > 200) return res.status(401).json(wrong);
  if (failures.blocked(email)) return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });
  const { rows } = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
  if (!await checkPassword(password, rows[0]?.password_hash)) {
    failures.fail(email);
    return res.status(401).json(wrong);
  }
  failures.clear(email);
  startSession(req, res, 200, rows[0]);
});

app.post('/api/users/signout', (req, res) => {
  res.clearCookie('session', cookieOptions(req)).json({ status: 'signed out' });
});

app.get('/api/users/me', async (req, res) => {
  const current = session(req);
  const { rows } = current ? await pool.query('SELECT * FROM users WHERE id = $1', [current.id]) : { rows: [] };
  if (!rows.length) return res.status(401).json({ error: 'not signed in' });
  res.json(view(rows[0]));
});

start(app, 'user-service', () => pool.end());
