import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

async function main() {
  const db = new PGlite();
  try {
    const migrationPath = join(dirname(fileURLToPath(import.meta.url)), '../../migrations/0001_initial.sql');
    await db.exec(await readFile(migrationPath, 'utf8'));

    const tables = await db.query<{ tablename: string }>(`
      SELECT tablename FROM pg_tables
      WHERE schemaname = 'public' AND tablename IN
        ('users', 'auctions', 'bids', 'hold_invoices', 'auction_events', 'settlement_jobs')`);
    assert.equal(tables.rows.length, 6);

    await db.exec(`
      INSERT INTO users (id, wallet_address) VALUES
        ('11111111-1111-4111-8111-111111111111', 'test:seller'),
        ('22222222-2222-4222-8222-222222222222', 'test:bidder');
      INSERT INTO auctions (id, seller_id, title, reserve_amount_shannons,
        min_increment_shannons, seller_bond_amount_shannons, start_at, end_at)
      VALUES ('33333333-3333-4333-8333-333333333333',
        '11111111-1111-4111-8111-111111111111', 'Test', 100, 10, 5,
        now(), now() + interval '1 day');
      INSERT INTO bids (id, auction_id, bidder_id, amount_shannons, idempotency_key, status)
      VALUES ('44444444-4444-4444-8444-444444444444',
        '33333333-3333-4333-8333-333333333333',
        '22222222-2222-4222-8222-222222222222', 100, 'test-1', 'LOCKED_HIGHEST');
      UPDATE auctions SET highest_bid_id = '44444444-4444-4444-8444-444444444444',
        highest_amount_shannons = 100 WHERE id = '33333333-3333-4333-8333-333333333333';
    `);

    await assert.rejects(db.exec(`
      INSERT INTO bids (auction_id, bidder_id, amount_shannons, idempotency_key, status)
      VALUES ('33333333-3333-4333-8333-333333333333',
        '22222222-2222-4222-8222-222222222222', 110, 'test-2', 'LOCKED_HIGHEST')
    `), /duplicate key/);

    await assert.rejects(db.exec(`
      INSERT INTO hold_invoices (payment_hash, payment_request, preimage_ciphertext,
        amount_shannons, payment_deadline_at, hold_expires_at)
      VALUES ('hash', 'invoice', decode('aa', 'hex'), 100,
        now() + interval '1 minute', now() + interval '1 day')
    `), /invoice_exactly_one_owner/);

    await assert.rejects(db.exec(`
      INSERT INTO hold_invoices (bid_id, payment_hash, payment_request, preimage_ciphertext,
        amount_shannons, payment_deadline_at, hold_expires_at)
      VALUES ('44444444-4444-4444-8444-444444444444', 'hash2', 'invoice',
        decode('aa', 'hex'), 100, now() + interval '1 day', now() + interval '1 minute')
    `), /invoice_expiry_order/);

    await db.exec(`
      INSERT INTO auction_events (auction_id, event_type)
      VALUES ('33333333-3333-4333-8333-333333333333', 'TEST')
    `);
    await assert.rejects(db.exec(`UPDATE auction_events SET event_type = 'CHANGED'`), /append-only/);

    console.log('Migration verified: six tables, highest-bid uniqueness, invoice ownership/expiry, immutable events.');
  } finally {
    await db.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
