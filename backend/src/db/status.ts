import { createDatabaseClient } from './connection.js';
import pg from 'pg';

async function main() {
  const client = createDatabaseClient();
  await client.connect();
  try {
    const tables = await client.query<{ tablename: string }>(`
      SELECT tablename FROM pg_tables
      WHERE schemaname = 'public'
      ORDER BY tablename`);
    const migrations = await client.query<{ name: string; applied_at: Date }>(`
      SELECT name, applied_at FROM schema_migrations ORDER BY name`);
    console.log('Tables:', tables.rows.map((row) => row.tablename).join(', '));
    console.log('Migrations:', migrations.rows.map((row) => `${row.name} (${row.applied_at.toISOString()})`).join(', '));
    if (process.env.DATABASE_URL) {
      const pooled = new pg.Client({ connectionString: process.env.DATABASE_URL });
      await pooled.connect();
      try {
        const result = await pooled.query<{ current_database: string }>('SELECT current_database()');
        console.log('Pooled connection: OK (' + result.rows[0].current_database + ')');
      } finally {
        await pooled.end();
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
