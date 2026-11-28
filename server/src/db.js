'use strict';
const fs = require('fs'), path = require('path'), { Pool } = require('pg');
function makePool(url) {
  const u = url || process.env.DATABASE_URL;
  if (!u) throw new Error('DATABASE_URL is required');
  const ssl = /sslmode=require/.test(u) || process.env.PGSSL === '1' ? { rejectUnauthorized: false } : undefined;
  return new Pool({ connectionString: u, ssl, max: 10 });
}
async function migrate(pool) {
  const dir = path.join(__dirname, '..', 'migrations');
  const c = await pool.connect();
  try {
    await c.query('SELECT pg_advisory_lock(727001)');
    await c.query('CREATE TABLE IF NOT EXISTS schema_migrations(name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const done = new Set((await c.query('SELECT name FROM schema_migrations')).rows.map(r => r.name));
    const applied = [];
    for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) {
      if (done.has(f)) continue;
      await c.query('BEGIN');
      try {
        await c.query(fs.readFileSync(path.join(dir, f), 'utf8'));
        await c.query('INSERT INTO schema_migrations(name) VALUES($1)', [f]);
        await c.query('COMMIT');
        applied.push(f);
      } catch (e) { await c.query('ROLLBACK'); throw e; }
    }
    return applied;
  } finally { try { await c.query('SELECT pg_advisory_unlock(727001)'); } catch (e) {} c.release(); }
}
module.exports = { makePool, migrate };
