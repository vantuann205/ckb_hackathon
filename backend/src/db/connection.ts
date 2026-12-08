import 'dotenv/config';
import pg from 'pg';

export function createDatabaseClient(): pg.Client {
  const connectionString = process.env.DIRECT_URL;
  if (!connectionString) {
    throw new Error('DIRECT_URL is required. Copy backend/.env.example to backend/.env and set your Neon direct connection URL.');
  }
  return new pg.Client({ connectionString });
}
