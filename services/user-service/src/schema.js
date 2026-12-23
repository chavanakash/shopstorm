// Adds accounts to the original users table. Safe to run on every start; the
// lock stops two pods from changing the table at the same moment.
const SQL = `
  BEGIN;
  SELECT pg_advisory_xact_lock(727001);
  ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash TEXT;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'guest';
  ALTER TABLE users ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
  CREATE UNIQUE INDEX IF NOT EXISTS users_email ON users (email);
  COMMIT;`;

export async function migrate(pool) {
  const db = await pool.connect();
  try {
    await db.query(SQL);
  } catch (err) {
    await db.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    db.release();
  }
}
