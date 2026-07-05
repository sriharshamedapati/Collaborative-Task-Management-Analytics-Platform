import * as fs from 'fs';
import * as path from 'path';
import { pool } from './pool';
import { logger } from '../utils/logger';

export async function runMigrations() {
  const client = await pool.connect();
  try {
    // Create migrations tracking table
    await client.query(`
      CREATE TABLE IF NOT EXISTS _migrations (
        id SERIAL PRIMARY KEY,
        filename VARCHAR(255) UNIQUE NOT NULL,
        executed_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    const migrationsDir = path.join(__dirname, '../../migrations');
    const files = fs.readdirSync(migrationsDir)
      .filter(f => f.endsWith('.sql'))
      .sort();

    for (const file of files) {
      const { rows } = await client.query('SELECT id FROM _migrations WHERE filename = $1', [file]);
      if (rows.length === 0) {
        const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
        await client.query('BEGIN');
        try {
          await client.query(sql);
          await client.query('INSERT INTO _migrations (filename) VALUES ($1)', [file]);
          await client.query('COMMIT');
          logger.info({ message: `Migration executed: ${file}` });
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        }
      }
    }

    // Auto-seed on first boot: run dev-seed.sql if seed users don't exist
    await runSeedIfNeeded(client);
  } finally {
    client.release();
  }
}

async function runSeedIfNeeded(client: import('pg').PoolClient) {
  try {
    const { rows } = await client.query(`SELECT id FROM users WHERE username = 'alice' LIMIT 1`);
    if (rows.length > 0) return; // already seeded

    const seedFile = path.join(__dirname, '../../seeds/dev-seed.sql');
    if (!fs.existsSync(seedFile)) return;

    const sql = fs.readFileSync(seedFile, 'utf8');
    await client.query('BEGIN');
    try {
      await client.query(sql);
      await client.query('COMMIT');
      logger.info({ message: 'Dev seed applied successfully' });
    } catch (err) {
      await client.query('ROLLBACK');
      logger.warn({ message: 'Dev seed failed (non-fatal)', errorMessage: String(err) });
    }
  } catch {
    // Non-fatal — seed failure should not block server startup
  }
}
