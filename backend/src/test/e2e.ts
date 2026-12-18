import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createHmac, randomBytes } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import pg from 'pg';
import { Wallet } from 'ethers';
import { ccc } from '@ckb-ccc/core';
import { createApp } from '../app.js';

async function main() {
  const db = await PGlite.create();
  const sql = await readFile(join(dirname(fileURLToPath(import.meta.url)), '../../migrations/0001_initial.sql'), 'utf8');
  await db.exec(sql);
  const socket = new PGLiteSocketServer({ db, host: '127.0.0.1', port: 55432 });
  await socket.start();
  const pool = new pg.Pool({ connectionString: 'postgresql://postgres:postgres@127.0.0.1:55432/postgres?sslmode=disable', max: 1 });
  await pool.query('SELECT 1');
  const app = await createApp(pool, {
    jwtSecret: 'test-secret-with-at-least-thirty-two-characters',
    encryptionKey: randomBytes(32), corsOrigin: 'http://localhost:3000',
    devMode: true, host: '127.0.0.1', webhookSecret: 'test-webhook-secret-at-least-32-characters',
  });
  try {
    async function call(method: 'GET' | 'POST', url: string, token?: string, payload?: unknown) {
      const response = await app.inject({ method, url,
        headers: { ...(token ? { authorization: `Bearer ${token}` } : {}),
          ...(payload === undefined ? {} : { 'content-type': 'application/json' }) },
        payload: payload === undefined ? undefined : JSON.stringify(payload) });
      if (response.statusCode >= 400) throw new Error(`${method} ${url}: ${response.statusCode} ${response.body}`);
      return response.json();
    }
    const owner = ccc.ClientPublicTestnet.open();
    try {
      const signer = new ccc.SignerCkbPrivateKey(owner.value, `0x${'01'.repeat(32)}`);
      const walletAddress = await signer.getRecommendedAddress();
      const challenge = await call('POST', '/api/auth/nonce', undefined, { walletAddress });
      const signature = await signer.signMessage(challenge.message);
      const verified = await call('POST', '/api/auth/verify', undefined,
        { walletAddress, nonce: challenge.nonce, signature });
      assert.ok(verified.token);
      const replay = await app.inject({ method: 'POST', url: '/api/auth/verify',
        headers: { 'content-type': 'application/json' },
        payload: JSON.stringify({ walletAddress, nonce: challenge.nonce, signature }) });
      assert.equal(replay.statusCode, 401);

      const evmWallet = Wallet.createRandom();
      const evmCkbAddress = await new ccc.SignerEvmAddressReadonly(owner.value, evmWallet.address).getRecommendedAddress();
      const evmChallenge = await call('POST', '/api/auth/nonce', undefined, { walletAddress: evmCkbAddress });
      const evmSig = await evmWallet.signMessage(evmChallenge.message);
      const evmVerified = await call('POST', '/api/auth/verify', undefined, {
        walletAddress: evmCkbAddress,
        nonce: evmChallenge.nonce,
        signature: { signature: evmSig, identity: evmWallet.address, signType: ccc.SignerSignType.EvmPersonal },
      });
      assert.ok(evmVerified.token);
      const wrongWalletRes = await app.inject({
        method: 'POST', url: '/api/auth/verify',
        headers: { 'content-type': 'application/json' },
        payload: JSON.stringify({
          walletAddress,
          nonce: evmChallenge.nonce,
          signature: { signature: evmSig, identity: evmWallet.address, signType: ccc.SignerSignType.EvmPersonal },
        }),
      });
      assert.equal(wrongWalletRes.statusCode, 401);
    } finally { await owner.dispose(); }
    const seller = await call('POST', '/api/auth/dev-login', undefined, { walletAddress: 'test:seller' });
    const bidderA = await call('POST', '/api/auth/dev-login', undefined, { walletAddress: 'test:bidder-a' });
    const bidderB = await call('POST', '/api/auth/dev-login', undefined, { walletAddress: 'test:bidder-b' });
    const created = await call('POST', '/api/auctions', seller.token, {
      title: 'Integration test', reserveAmountShannons: '10000000000',
      minIncrementShannons: '1000000000', durationSeconds: 60,
      sellerTelegram: '@seller_test', sellerDiscord: 'seller_test', sellerEmail: 'seller@test.local',
    });
    const auctionId = created.auction.id;
    assert.equal(created.auction.status, 'AWAITING_BOND');
    const webhookBody = JSON.stringify({ paymentHash: created.invoice.paymentHash, status: 'ACCEPTED' });
    const rejectedWebhook = await app.inject({ method: 'POST', url: '/api/webhooks/fiber-invoice',
      headers: { 'content-type': 'application/json', 'x-bidlock-signature': `sha256=${'0'.repeat(64)}` },
      payload: webhookBody });
    assert.equal(rejectedWebhook.statusCode, 401);
    const webhookSignature = createHmac('sha256', 'test-webhook-secret-at-least-32-characters')
      .update(webhookBody).digest('hex');
    const acceptedWebhook = await app.inject({ method: 'POST', url: '/api/webhooks/fiber-invoice',
      headers: { 'content-type': 'application/json', 'x-bidlock-signature': `sha256=${webhookSignature}` },
      payload: webhookBody });
    assert.equal(acceptedWebhook.statusCode, 200);
    const a = await call('POST', `/api/auctions/${auctionId}/bids`, bidderA.token,
      { amountShannons: '11000000000', idempotencyKey: 'a-1' });
    const repeat = await call('POST', `/api/auctions/${auctionId}/bids`, bidderA.token,
      { amountShannons: '11000000000', idempotencyKey: 'a-1' });
    assert.equal(repeat.bid.id, a.bid.id);
    await call('POST', `/api/dev/invoices/${a.invoice.paymentHash}/accept`, bidderA.token);
    const tooLow = await app.inject({ method: 'POST', url: `/api/auctions/${auctionId}/bids`,
      headers: { authorization: `Bearer ${bidderB.token}`, 'content-type': 'application/json' },
      payload: JSON.stringify({ amountShannons: '11500000000', idempotencyKey: 'b-too-low' }) });
    assert.equal(tooLow.statusCode, 409);
    assert.match(tooLow.body, /Minimum bid is/);
    const b = await call('POST', `/api/auctions/${auctionId}/bids`, bidderB.token,
      { amountShannons: '12000000000', idempotencyKey: 'b-1' });
    await call('POST', `/api/dev/invoices/${b.invoice.paymentHash}/accept`, bidderB.token);
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      const status = await call('GET', `/api/auctions/${auctionId}`);
      if (status.bids.some((bid: { id: string; status: string }) =>
        bid.id === a.bid.id && bid.status === 'OUTBID_REFUNDED')) break;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    const outbid = await call('GET', `/api/auctions/${auctionId}`);
    assert.equal(outbid.auction.highestBidId, b.bid.id);
    assert.equal(outbid.bids.find((bid: { id: string }) => bid.id === a.bid.id).status, 'OUTBID_REFUNDED');
    await pool.query(`UPDATE auctions SET start_at = now() - interval '2 seconds',
      end_at = now() - interval '1 second' WHERE id = $1`, [auctionId]);
    while (Date.now() < deadline + 10000) {
      const status = await call('GET', `/api/auctions/${auctionId}`);
      if (status.auction.status === 'SETTLING' && status.auction.escrowReleaseAt) break;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    const l2Held = await call('GET', `/api/auctions/${auctionId}`);
    assert.equal(l2Held.auction.status, 'SETTLING');
    assert.equal(l2Held.auction.settlementTxHash, null);
    assert.equal((await call('GET', `/api/invoices/${b.invoice.paymentHash}/status`, bidderB.token)).status, 'ACCEPTED');

    const badTxRes = await app.inject({
      method: 'POST', url: `/api/auctions/${auctionId}/handoff`,
      headers: { authorization: `Bearer ${seller.token}` },
      payload: { action: 'VERIFY_ONCHAIN_TRANSFER', txHash: `0x${'0'.repeat(64)}` },
    });
    assert.equal(badTxRes.statusCode, 409);

    await call('POST', `/api/auctions/${auctionId}/handoff`, seller.token, {
      action: 'VERIFY_ONCHAIN_TRANSFER', txHash: `0x${'a'.repeat(64)}`,
    });
    const settled = await call('GET', `/api/auctions/${auctionId}`);
    assert.equal(settled.auction.status, 'SETTLED');
    assert.equal(settled.auction.handoffStatus, 'VERIFIED_ONCHAIN');
    assert.equal(settled.bids.find((bid: { id: string }) => bid.id === b.bid.id).status, 'SETTLED_WINNER');
    assert.match(settled.auction.settlementTxHash, /^mock_/);
    assert.equal(settled.topBids[0].id, b.bid.id);
    const dashboard = await call('GET', '/api/dashboard/me', seller.token);
    assert.equal(dashboard.settledCount, 1);
    assert.equal(dashboard.settledVolumeShannons, '12000000000');
    const winnerInvoice = await call('GET', `/api/invoices/${b.invoice.paymentHash}/status`, bidderB.token);
    assert.equal(winnerInvoice.status, 'SETTLED');
    const expiring = await call('POST', '/api/auctions', seller.token, {
      title: 'Expired hold test', reserveAmountShannons: '10000000000',
      minIncrementShannons: '1000000000', durationSeconds: 60,
      sellerTelegram: '@seller_test', sellerDiscord: 'seller_test', sellerEmail: 'seller@test.local',
    });
    await call('POST', `/api/dev/invoices/${expiring.invoice.paymentHash}/accept`, seller.token);
    await pool.query(`UPDATE hold_invoices SET payment_deadline_at = now() - interval '2 seconds',
      hold_expires_at = now() - interval '1 second' WHERE payment_hash = $1`, [expiring.invoice.paymentHash]);
    const failed = await call('POST', '/api/auctions', seller.token, {
      title: 'Failed job test', reserveAmountShannons: '10000000000',
      minIncrementShannons: '1000000000', durationSeconds: 60,
      sellerTelegram: '@seller_test', sellerDiscord: 'seller_test', sellerEmail: 'seller@test.local',
    });
    await pool.query(`INSERT INTO settlement_jobs (auction_id, job_type, target_invoice_id,
      dedupe_key, attempts) VALUES ($1, 'SETTLE_WINNER', $2, $3, 5)`,
      [failed.auction.id, failed.invoice.id, `test-failure:${failed.auction.id}`]);
    const hardeningDeadline = Date.now() + 10000;
    while (Date.now() < hardeningDeadline) {
      const [expiredRoom, failedRoom] = await Promise.all([
        call('GET', `/api/auctions/${expiring.auction.id}`),
        call('GET', `/api/auctions/${failed.auction.id}`),
      ]);
      if (expiredRoom.auction.status === 'DISPUTED' && failedRoom.auction.status === 'DISPUTED') break;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    assert.equal((await call('GET', `/api/auctions/${expiring.auction.id}`)).auction.status, 'DISPUTED');
    assert.equal((await call('GET', `/api/auctions/${failed.auction.id}`)).auction.status, 'DISPUTED');
    const late = await call('POST', '/api/auctions', seller.token, {
      title: 'Late callback test', reserveAmountShannons: '10000000000',
      minIncrementShannons: '1000000000', durationSeconds: 60,
      sellerTelegram: '@seller_test', sellerDiscord: 'seller_test', sellerEmail: 'seller@test.local',
    });
    await pool.query("UPDATE hold_invoices SET status = 'EXPIRED' WHERE payment_hash = $1", [late.invoice.paymentHash]);
    await pool.query("UPDATE auctions SET status = 'CANCELLED' WHERE id = $1", [late.auction.id]);
    const lateBody = JSON.stringify({ paymentHash: late.invoice.paymentHash, status: 'ACCEPTED' });
    const lateSig = createHmac('sha256', 'test-webhook-secret-at-least-32-characters').update(lateBody).digest('hex');
    const lateResponse = await app.inject({ method: 'POST', url: '/api/webhooks/fiber-invoice',
      headers: { 'content-type': 'application/json', 'x-bidlock-signature': `sha256=${lateSig}` },
      payload: lateBody });
    assert.equal(lateResponse.statusCode, 200);
    const lateDeadline = Date.now() + 5000;
    while (Date.now() < lateDeadline) {
      const invoiceStatus = await call('GET', `/api/invoices/${late.invoice.paymentHash}/status`, seller.token);
      if (invoiceStatus.status === 'CANCELLED') break;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    assert.equal((await call('GET', `/api/invoices/${late.invoice.paymentHash}/status`, seller.token)).status, 'CANCELLED');

    const escrowed = await call('POST', '/api/auctions', seller.token, {
      title: 'Hybrid L1 Escrow Test', reserveAmountShannons: '10000000000',
      minIncrementShannons: '1000000000', durationSeconds: 60, requireDeliveryConfirm: true,
      sellerTelegram: '@seller_escrow', sellerDiscord: 'seller_escrow', sellerEmail: 'escrow@test.local',
    });
    await call('POST', `/api/dev/invoices/${escrowed.invoice.paymentHash}/accept`, seller.token);
    const escBid = await call('POST', `/api/auctions/${escrowed.auction.id}/bids`, bidderA.token,
      { amountShannons: '11000000000', idempotencyKey: 'escrow-bid-1' });
    await call('POST', `/api/dev/invoices/${escBid.invoice.paymentHash}/accept`, bidderA.token);
    await pool.query("UPDATE auctions SET start_at = now() - interval '61 seconds', end_at = now() - interval '1 second' WHERE id = $1", [escrowed.auction.id]);
    const escrowWait = Date.now() + 8000;
    while (Date.now() < escrowWait) {
      const st = await call('GET', `/api/auctions/${escrowed.auction.id}`);
      if (st.auction.escrowReleaseAt) break;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    const heldRoom = await call('GET', `/api/auctions/${escrowed.auction.id}`);
    assert.equal(heldRoom.auction.status, 'SETTLING');
    assert.equal(heldRoom.auction.settlementTxHash, null);
    assert.equal(heldRoom.auction.bondReleased, false);
    assert.ok(heldRoom.auction.escrowReleaseAt);
    assert.equal(heldRoom.bids.find((bid: { id: string }) => bid.id === escBid.bid.id).status, 'SETTLED_WINNER');
    await call('POST', `/api/auctions/${escrowed.auction.id}/handoff`, seller.token,
      { action: 'MARK_SHIPPED', trackingInfo: 'DHL-998877' });
    await call('POST', `/api/auctions/${escrowed.auction.id}/handoff`, bidderA.token,
      { action: 'CONFIRM_RECEIVED' });
    const releasedRoom = await call('GET', `/api/auctions/${escrowed.auction.id}`);
    assert.equal(releasedRoom.auction.status, 'SETTLED');
    assert.equal(releasedRoom.auction.bondReleased, true);
    assert.match(releasedRoom.auction.settlementTxHash, /^mock_/);

    console.log('E2E passed: wallet auth, webhook HMAC, lifecycle, hybrid L1 escrow, disputes and late acceptance.');
  } finally {
    await app.close();
    await socket.stop();
    await db.close();
  }
}

main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
