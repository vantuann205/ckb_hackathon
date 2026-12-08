import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

async function main() {
  const url = process.env.DIRECT_URL;
  if (!url) throw new Error('DIRECT_URL is required');
  const schema = `bidlock_test_${randomBytes(8).toString('hex')}`;
  const migration = await readFile(join(dirname(fileURLToPath(import.meta.url)), '../../migrations/0001_initial.sql'), 'utf8');
  const admin = new pg.Client({ connectionString: url });
  const a = new pg.Client({ connectionString: url });
  const b = new pg.Client({ connectionString: url });
  await admin.connect();
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    await admin.query(`SET search_path TO "${schema}"`);
    await admin.query(migration);
    await admin.query(`INSERT INTO users (id, wallet_address) VALUES
      ('11111111-1111-4111-8111-111111111111', 'test:seller'),
      ('22222222-2222-4222-8222-222222222222', 'test:a'),
      ('33333333-3333-4333-8333-333333333333', 'test:b')`);
    await admin.query(`INSERT INTO auctions (id, seller_id, title, reserve_amount_shannons,
      min_increment_shannons, seller_bond_amount_shannons, status, start_at, end_at)
      VALUES ('44444444-4444-4444-8444-444444444444',
      '11111111-1111-4111-8111-111111111111', 'Concurrency test', 100, 10, 5,
      'ACTIVE', now(), now() + interval '1 hour')`);
    await admin.query(`INSERT INTO bids (id, auction_id, bidder_id, amount_shannons, idempotency_key)
      VALUES
      ('55555555-5555-4555-8555-555555555555', '44444444-4444-4444-8444-444444444444',
       '22222222-2222-4222-8222-222222222222', 100, 'a'),
      ('66666666-6666-4666-8666-666666666666', '44444444-4444-4444-8444-444444444444',
       '33333333-3333-4333-8333-333333333333', 120, 'b')`);
    await Promise.all([a.connect(), b.connect()]);
    await Promise.all([a.query(`SET search_path TO "${schema}"`), b.query(`SET search_path TO "${schema}"`)]);
    await a.query('BEGIN');
    await b.query('BEGIN');
    await a.query(`SELECT * FROM auctions WHERE id = '44444444-4444-4444-8444-444444444444' FOR UPDATE`);
    let bAcquired = false;
    const bLock = b.query(`SELECT * FROM auctions WHERE id = '44444444-4444-4444-8444-444444444444' FOR UPDATE`)
      .then((result) => { bAcquired = true; return result; });
    await new Promise((resolve) => setTimeout(resolve, 150));
    assert.equal(bAcquired, false, 'Second bidder must wait for auction row lock');
    await a.query("UPDATE bids SET status = 'LOCKED_HIGHEST' WHERE id = '55555555-5555-4555-8555-555555555555'");
    await a.query(`UPDATE auctions SET highest_bid_id = '55555555-5555-4555-8555-555555555555',
      highest_amount_shannons = 100 WHERE id = '44444444-4444-4444-8444-444444444444'`);
    await a.query('COMMIT');
    const locked = await bLock;
    assert.equal(locked.rows[0].highest_amount_shannons, '100');
    await b.query("UPDATE bids SET status = 'CANCEL_PENDING' WHERE id = '55555555-5555-4555-8555-555555555555'");
    await b.query("UPDATE bids SET status = 'LOCKED_HIGHEST' WHERE id = '66666666-6666-4666-8666-666666666666'");
    await b.query(`UPDATE auctions SET highest_bid_id = '66666666-6666-4666-8666-666666666666',
      highest_amount_shannons = 120 WHERE id = '44444444-4444-4444-8444-444444444444'`);
    await b.query('COMMIT');
    const winner = await admin.query(`SELECT highest_bid_id, highest_amount_shannons FROM auctions
      WHERE id = '44444444-4444-4444-8444-444444444444'`);
    const count = await admin.query("SELECT count(*)::int AS count FROM bids WHERE status = 'LOCKED_HIGHEST'");
    assert.equal(winner.rows[0].highest_bid_id, '66666666-6666-4666-8666-666666666666');
    assert.equal(count.rows[0].count, 1);
    console.log('Neon concurrency passed: second transaction waited, observed updated price, one highest bid.');
  } finally {
    await Promise.allSettled([a.query('ROLLBACK'), b.query('ROLLBACK')]);
    await Promise.allSettled([a.end(), b.end()]);
    // This exact randomly generated schema contains all test objects and no app data.
    await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await admin.end();
  }
}

main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
