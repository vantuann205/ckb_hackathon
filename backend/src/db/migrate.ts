import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createHash } from 'node:crypto';
import { createDatabaseClient } from './connection.js';

const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), '../../migrations');

async function main() {
  const client = createDatabaseClient();
  await client.connect();
  try {
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      checksum TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);

    for (const name of (await readdir(migrationsDir)).filter((file) => file.endsWith('.sql')).sort()) {
      const sql = await readFile(join(migrationsDir, name), 'utf8');
      const checksum = createHash('sha256').update(sql).digest('hex');
      await client.query('BEGIN');
      try {
        // Serialize concurrent deploys without locking application tables.
        await client.query('SELECT pg_advisory_xact_lock($1)', [7242026]);
        const existing = await client.query<{ checksum: string }>('SELECT checksum FROM schema_migrations WHERE name = $1', [name]);
        if (existing.rowCount) {
          if (existing.rows[0].checksum !== checksum) throw new Error(`Applied migration changed: ${name}`);
          console.log(`skip ${name}`);
        } else {
          await client.query(sql);
          await client.query('INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)', [name, checksum]);
          console.log(`applied ${name}`);
        }
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
