import { createDatabaseClient } from './connection.js';

async function main() {
  const client = createDatabaseClient();
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query(`INSERT INTO users (id, wallet_address, display_name) VALUES
      ('11111111-1111-4111-8111-111111111111', 'demo:seller', 'Demo Seller'),
      ('22222222-2222-4222-8222-222222222222', 'demo:bidder', 'Demo Bidder')
      ON CONFLICT (id) DO NOTHING`);
    await client.query(`INSERT INTO auctions (
      id, seller_id, title, description, asset_reference, category,
      reserve_amount_shannons, min_increment_shannons, seller_bond_amount_shannons,
      status, start_at, end_at
    ) VALUES (
      '33333333-3333-4333-8333-333333333333',
      '11111111-1111-4111-8111-111111111111',
      'Demo Spore Auction', 'Database seed only; no invoice or payment has been created.',
      'demo:spore:001', 'Spore NFT',
      1000000000000, 25000000000, 50000000000,
      'DRAFT', now(), now() + interval '1 day'
    ) ON CONFLICT (id) DO NOTHING`);
    await client.query('COMMIT');
    console.log('Seeded demo seller, bidder and draft auction. Safe to run again.');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
