// One tiny interface, query(sql, params) -> rows, over two Postgres engines:
// a real server when DATABASE_URL is set, or PGlite (Postgres inside Node) for local work and tests.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
  password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'fan');
CREATE TABLE IF NOT EXISTS balls (
  match_id TEXT NOT NULL, seq INTEGER NOT NULL, game INTEGER NOT NULL,
  innings INTEGER NOT NULL, over_no INTEGER NOT NULL, data TEXT NOT NULL, commentary TEXT,
  PRIMARY KEY (match_id, seq));
CREATE INDEX IF NOT EXISTS balls_over ON balls (match_id, game, innings, over_no);
CREATE TABLE IF NOT EXISTS predictions (
  match_id TEXT NOT NULL, game INTEGER NOT NULL, innings INTEGER NOT NULL, over_no INTEGER NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id), bucket TEXT NOT NULL, points INTEGER,
  PRIMARY KEY (match_id, game, innings, over_no, user_id));
CREATE TABLE IF NOT EXISTS chat (
  id SERIAL PRIMARY KEY, match_id TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id),
  text TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS summaries (
  match_id TEXT NOT NULL, game INTEGER NOT NULL, innings INTEGER NOT NULL, data TEXT NOT NULL,
  PRIMARY KEY (match_id, game, innings));
CREATE TABLE IF NOT EXISTS push_subs (endpoint TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ai_lines (key TEXT NOT NULL, line TEXT NOT NULL, PRIMARY KEY (key, line));
`;

export async function openDb({ databaseUrl, dataDir }) {
  let db;
  if (databaseUrl) {
    const { default: pg } = await import('pg');
    const pool = new pg.Pool({ connectionString: databaseUrl, max: 10 });
    pool.on('error', (e) => console.error('database connection error:', e.message));
    await pool.query(SCHEMA);
    db = { query: async (sql, p) => (await pool.query(sql, p)).rows, close: () => pool.end() };
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    const lite = new PGlite(dataDir || undefined); // empty dataDir = in memory
    await lite.exec(SCHEMA);
    db = { query: async (sql, p) => (await lite.query(sql, p)).rows, close: () => lite.close() };
  }
  // Read a setting, creating it once. Used for secrets we generate ourselves.
  db.setting = async (key, make) => {
    await db.query('INSERT INTO settings VALUES ($1,$2) ON CONFLICT DO NOTHING', [key, make()]);
    return (await db.query('SELECT value FROM settings WHERE key=$1', [key]))[0].value;
  };
  return db;
}
