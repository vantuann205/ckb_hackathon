import type pg from 'pg';
import { transaction } from './db/pool.js';
import { RoomEvents } from './events.js';
import type { IHoldInvoiceAdapter, ISettlementAdapter } from './adapters/interfaces.js';

type Row = Record<string, unknown>;

async function closeExpiredAuctions(pool: pg.Pool, events: RoomEvents) {
  const closed = await transaction(pool, async (client) => {
    const result = await client.query<Row>(`
      SELECT id, highest_bid_id FROM auctions
      WHERE status = 'ACTIVE' AND end_at <= now()
      ORDER BY end_at FOR UPDATE SKIP LOCKED LIMIT 20`);
    for (const auction of result.rows) {
      const id = String(auction.id);
      const bond = await client.query<Row>('SELECT id FROM hold_invoices WHERE seller_bond_auction_id = $1', [id]);
      const handoff = await client.query<Row>(
        'SELECT require_delivery_confirm FROM auction_handoffs WHERE auction_id = $1',
        [id],
      ).catch(() => ({ rowCount: 0, rows: [] as Row[] }));
      const hasWinner = Boolean(auction.highest_bid_id);
      const requireDelivery = Boolean(handoff.rows[0]?.require_delivery_confirm);
      await client.query("UPDATE auctions SET status = 'SETTLING' WHERE id = $1", [id]);
      if (!hasWinner) {
        await client.query(`INSERT INTO settlement_jobs (auction_id, job_type, target_invoice_id, dedupe_key)
          VALUES ($1, 'CANCEL_BOND', $2, $3) ON CONFLICT (dedupe_key) DO NOTHING`,
          [id, bond.rows[0].id, `cancel-bond:${id}`]);
      } else if (requireDelivery) {
        const winner = await client.query<Row>('SELECT id FROM hold_invoices WHERE bid_id = $1', [auction.highest_bid_id]);
        await client.query(`INSERT INTO settlement_jobs (auction_id, job_type, target_invoice_id, dedupe_key)
          VALUES ($1, 'SETTLE_WINNER', $2, $3) ON CONFLICT (dedupe_key) DO NOTHING`,
          [id, winner.rows[0].id, `settle-winner:${id}`]);
      } else {
        const releaseAt = new Date(Date.now() + 24 * 60 * 60_000);
        await client.query(`
          INSERT INTO auction_handoffs (auction_id, require_delivery_confirm, escrow_release_at)
          VALUES ($1, false, $2)
          ON CONFLICT (auction_id) DO UPDATE SET
            escrow_release_at = COALESCE(auction_handoffs.escrow_release_at, EXCLUDED.escrow_release_at),
            updated_at = now()
        `, [id, releaseAt]).catch(() => undefined);
      }
      await client.query(`INSERT INTO auction_events (auction_id, event_type)
        VALUES ($1, 'AUCTION_SETTLING')`, [id]);
    }
    return result.rows.map((row) => String(row.id));
  });
  for (const id of closed) events.publish(id, 'AUCTION_SETTLING');
}

async function expireOpenInvoices(pool: pg.Pool, events: RoomEvents) {
  const candidates = await pool.query<Row>(`
      SELECT i.id, i.seller_bond_auction_id, b.auction_id
      FROM hold_invoices i LEFT JOIN bids b ON b.id = i.bid_id
      WHERE i.status = 'OPEN' AND i.payment_deadline_at <= now()
      ORDER BY i.payment_deadline_at LIMIT 20`);
  for (const candidate of candidates.rows) {
    const auctionId = String(candidate.auction_id ?? candidate.seller_bond_auction_id);
    const changed = await transaction(pool, async (client) => {
      // Keep the same lock order as invoice acceptance: auction, then invoice.
      await client.query('SELECT id FROM auctions WHERE id = $1 FOR UPDATE', [auctionId]);
      const result = await client.query<Row>('SELECT * FROM hold_invoices WHERE id = $1 FOR UPDATE', [candidate.id]);
      const invoice = result.rows[0];
      if (invoice.status !== 'OPEN' || new Date(String(invoice.payment_deadline_at)) > new Date()) return false;
      await client.query("UPDATE hold_invoices SET status = 'EXPIRED' WHERE id = $1", [invoice.id]);
      if (invoice.bid_id) {
        await client.query("UPDATE bids SET status = 'EXPIRED', resolved_at = now() WHERE id = $1 AND status = 'PENDING_PAYMENT'", [invoice.bid_id]);
      } else {
        await client.query("UPDATE auctions SET status = 'CANCELLED' WHERE id = $1 AND status = 'AWAITING_BOND'", [invoice.seller_bond_auction_id]);
      }
      await client.query(`INSERT INTO auction_events (auction_id, event_type, payload)
        VALUES ($1, 'INVOICE_EXPIRED', $2)`, [auctionId, JSON.stringify({ invoiceId: invoice.id })]);
      return true;
    });
    if (changed) events.publish(auctionId, 'INVOICE_EXPIRED');
  }
}

async function disputeExpiredHolds(pool: pg.Pool, events: RoomEvents) {
  const candidates = await pool.query<Row>(`
    SELECT i.id, i.seller_bond_auction_id, b.auction_id
    FROM hold_invoices i LEFT JOIN bids b ON b.id = i.bid_id
    WHERE i.status = 'ACCEPTED' AND i.hold_expires_at <= now()
    ORDER BY i.hold_expires_at LIMIT 20`);
  for (const candidate of candidates.rows) {
    const auctionId = String(candidate.auction_id ?? candidate.seller_bond_auction_id);
    const changed = await transaction(pool, async (client) => {
      await client.query('SELECT id FROM auctions WHERE id = $1 FOR UPDATE', [auctionId]);
      const result = await client.query<Row>('SELECT * FROM hold_invoices WHERE id = $1 FOR UPDATE', [candidate.id]);
      const invoice = result.rows[0];
      if (invoice.status !== 'ACCEPTED' || new Date(String(invoice.hold_expires_at)) > new Date()) return false;
      await client.query("UPDATE hold_invoices SET status = 'EXPIRED' WHERE id = $1", [invoice.id]);
      await client.query("UPDATE auctions SET status = 'DISPUTED' WHERE id = $1 AND status NOT IN ('CANCELLED','SETTLED')", [auctionId]);
      if (invoice.bid_id) {
        await client.query("UPDATE bids SET status = 'EXPIRED', resolved_at = now() WHERE id = $1 AND status <> 'SETTLED_WINNER'", [invoice.bid_id]);
      }
      await client.query(`INSERT INTO auction_events (auction_id, event_type, payload)
        VALUES ($1, 'ACCEPTED_HOLD_EXPIRED', $2)`, [auctionId, JSON.stringify({ invoiceId: invoice.id })]);
      return true;
    });
    if (changed) events.publish(auctionId, 'AUCTION_DISPUTED', { reason: 'ACCEPTED_HOLD_EXPIRED' });
  }
}

async function publishCountdowns(pool: pg.Pool, events: RoomEvents) {
  const ids = events.activeRoomIds();
  if (!ids.length) return;
  const result = await pool.query<Row>(`SELECT id, status,
    GREATEST(0, floor(extract(epoch FROM end_at - now())))::int AS seconds_left
    FROM auctions WHERE id = ANY($1::uuid[])`, [ids]);
  for (const row of result.rows) {
    events.publish(String(row.id), 'TIMER_TICK', {
      status: row.status, secondsLeft: row.seconds_left,
    });
  }
}

async function claimJob(pool: pg.Pool): Promise<Row | null> {
  return transaction(pool, async (client) => {
    const result = await client.query<Row>(`
      SELECT * FROM settlement_jobs
      WHERE ((status IN ('PENDING','FAILED') AND next_retry_at <= now())
        OR (status = 'PROCESSING' AND locked_at < now() - interval '30 seconds'))
      ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1`);
    if (!result.rowCount) return null;
    const job = result.rows[0];
    await client.query(`UPDATE settlement_jobs SET status = 'PROCESSING',
      attempts = attempts + 1, locked_at = now() WHERE id = $1`, [job.id]);
    return job;
  });
}

async function processJob(pool: pg.Pool, events: RoomEvents,
  holdAdapter: IHoldInvoiceAdapter, settlementAdapter: ISettlementAdapter, job: Row) {
  const auctionId = String(job.auction_id);
  // External effects must happen outside the database transaction. Adapters must make
  // retries idempotent because a network call can succeed before the DB commit fails.
  const snapshotAuction = await pool.query<Row>(
    'SELECT a.*, u.wallet_address AS seller_wallet_address FROM auctions a JOIN users u ON u.id = a.seller_id WHERE a.id = $1',
    [auctionId],
  );
  const snapshotInvoice = job.target_invoice_id
    ? await pool.query<Row>('SELECT * FROM hold_invoices WHERE id = $1', [job.target_invoice_id]) : null;
  const externalInvoice = snapshotInvoice?.rows[0];
  let externalTxHash: string | null = null;
  let externalAnchorMeta: { paidOutShannons?: string; sellerAddress?: string } = {};
  if (job.job_type === 'CANCEL_OUTBID' || job.job_type === 'CANCEL_BOND') {
    if (!externalInvoice) throw new Error('Cancel job invoice missing');
    const status = await holdAdapter.getInvoiceStatus(String(externalInvoice.payment_hash));
    if (status === 'SETTLED') throw new Error('Cannot cancel a settled invoice');
    if (status !== 'CANCELLED') await holdAdapter.cancelHoldInvoice(String(externalInvoice.payment_hash));
  } else if (job.job_type === 'SETTLE_WINNER') {
    if (!externalInvoice) throw new Error('Winner invoice missing');
    const status = await holdAdapter.getInvoiceStatus(String(externalInvoice.payment_hash));
    if (status !== 'SETTLED') {
      if (status !== 'ACCEPTED') throw new Error('Winner invoice is not accepted');
      await holdAdapter.settleHoldInvoice(String(externalInvoice.payment_hash), externalInvoice.preimage_ciphertext as Buffer);
    }
  } else if (job.job_type === 'ANCHOR_L1') {
    const auction = snapshotAuction.rows[0];
    const amount = BigInt(String(auction.highest_amount_shannons));
    const fee = amount * BigInt(String(auction.fee_bps)) / 10000n;
    const sellerWalletAddress = auction.seller_wallet_address ? String(auction.seller_wallet_address) : undefined;
    const anchor = await settlementAdapter.anchorAuctionResult(
      auctionId,
      String(auction.highest_bid_id),
      amount - fee,
      fee,
      sellerWalletAddress,
    );
    externalTxHash = anchor.txHash;
    externalAnchorMeta = {
      ...(anchor.paidOutShannons ? { paidOutShannons: anchor.paidOutShannons } : {}),
      ...(anchor.sellerAddress ? { sellerAddress: anchor.sellerAddress } : {}),
    };
  }
  const result = await transaction(pool, async (client) => {
    const auctions = await client.query<Row>('SELECT * FROM auctions WHERE id = $1 FOR UPDATE', [auctionId]);
    const auction = auctions.rows[0];
    const invoices = job.target_invoice_id
      ? await client.query<Row>('SELECT * FROM hold_invoices WHERE id = $1 FOR UPDATE', [job.target_invoice_id])
      : null;
    const invoice = invoices?.rows[0];
    let eventType = '';
    let payload: Record<string, string> = {};

    if (job.job_type === 'CANCEL_OUTBID') {
      if (!invoice || !invoice.bid_id) throw new Error('Outbid job invoice missing');
      if (!['CANCELLED','SETTLED'].includes(String(invoice.status))) {
        await client.query("UPDATE hold_invoices SET status = 'CANCELLED', cancelled_at = now() WHERE id = $1", [invoice.id]);
      }
      await client.query("UPDATE bids SET status = 'OUTBID_REFUNDED', resolved_at = now() WHERE id = $1 AND status IN ('CANCEL_PENDING','CANCEL_FAILED')", [invoice.bid_id]);
      eventType = 'OUTBID_REFUNDED';
      payload = { bidId: String(invoice.bid_id) };
    } else if (job.job_type === 'CANCEL_BOND') {
      if (!invoice || !invoice.seller_bond_auction_id) throw new Error('Bond invoice missing');
      if (invoice.status !== 'CANCELLED') {
        await client.query("UPDATE hold_invoices SET status = 'CANCELLED', cancelled_at = now() WHERE id = $1", [invoice.id]);
      }
      eventType = 'BOND_RELEASED';
    } else if (job.job_type === 'SETTLE_WINNER') {
      if (!invoice || !invoice.bid_id) throw new Error('Winner invoice missing');
      if (invoice.status !== 'SETTLED') {
        if (invoice.status !== 'ACCEPTED') throw new Error('Winner invoice is not accepted');
        await client.query("UPDATE hold_invoices SET status = 'SETTLED', settled_at = now() WHERE id = $1", [invoice.id]);
      }
      await client.query("UPDATE bids SET status = 'SETTLED_WINNER', resolved_at = now() WHERE id = $1", [invoice.bid_id]);
      const handoff = await client.query<Row>(
        'SELECT require_delivery_confirm, handoff_status FROM auction_handoffs WHERE auction_id = $1',
        [auctionId],
      ).catch(() => ({ rowCount: 0, rows: [] as Row[] }));
      const holdForDelivery = Boolean(handoff.rows[0]?.require_delivery_confirm)
        && !['CONFIRMED', 'VERIFIED_ONCHAIN', 'AUTO_RELEASED'].includes(String(handoff.rows[0]?.handoff_status ?? ''));
      const amount = BigInt(String(auction.highest_amount_shannons));
      const fee = amount * BigInt(String(auction.fee_bps)) / 10000n;
      if (holdForDelivery) {
        const releaseAt = new Date(Date.now() + 7 * 24 * 60 * 60_000);
        await client.query(`
          INSERT INTO auction_handoffs (auction_id, require_delivery_confirm, escrow_release_at)
          VALUES ($1, true, $2)
          ON CONFLICT (auction_id) DO UPDATE SET
            escrow_release_at = COALESCE(auction_handoffs.escrow_release_at, EXCLUDED.escrow_release_at),
            updated_at = now()
        `, [auctionId, releaseAt]);
        await client.query(`INSERT INTO auction_events (auction_id, event_type, payload)
          VALUES ($1, 'ESCROW_LOCKED_L1', $2)`, [auctionId, JSON.stringify({
            escrowReleaseAt: releaseAt.toISOString(),
            feeShannons: fee.toString(),
            sellerPayoutShannons: (amount - fee).toString(),
          })]);
      } else {
        await client.query(`INSERT INTO settlement_jobs (auction_id, job_type, dedupe_key)
          VALUES ($1, 'ANCHOR_L1', $2) ON CONFLICT (dedupe_key) DO NOTHING`,
          [auctionId, `anchor-l1:${auctionId}`]);
      }
      eventType = 'WINNER_INVOICE_SETTLED';
      payload = { bidId: String(invoice.bid_id), feeShannons: fee.toString(),
        sellerPayoutShannons: (amount - fee).toString() };
    } else if (job.job_type === 'ANCHOR_L1') {
      if (!externalTxHash) throw new Error('Anchor result missing');
      await client.query('UPDATE auctions SET settlement_tx_hash = $1 WHERE id = $2', [externalTxHash, auctionId]);
      eventType = 'RESULT_ANCHORED';
      payload = { txHash: externalTxHash, ...externalAnchorMeta };
    } else {
      throw new Error(`Unknown job type: ${job.job_type}`);
    }

    await client.query(`INSERT INTO auction_events (auction_id, event_type, payload)
      VALUES ($1, $2, $3)`, [auctionId, eventType, JSON.stringify(payload)]);
    await client.query("UPDATE settlement_jobs SET status = 'DONE', last_error = NULL, locked_at = NULL WHERE id = $1", [job.id]);

    const unfinished = await client.query(`SELECT 1 FROM settlement_jobs
      WHERE auction_id = $1 AND status <> 'DONE' LIMIT 1`, [auctionId]);
    let finalStatus: string | null = null;
    if (auction.status === 'SETTLING' && !unfinished.rowCount) {
      if (!auction.highest_bid_id) {
        finalStatus = 'CANCELLED';
      } else {
        const winner = await client.query<Row>('SELECT status FROM bids WHERE id = $1', [auction.highest_bid_id]);
        const anchor = await client.query<Row>('SELECT settlement_tx_hash FROM auctions WHERE id = $1', [auctionId]);
        if (winner.rows[0].status === 'SETTLED_WINNER' && anchor.rows[0].settlement_tx_hash) finalStatus = 'SETTLED';
      }
    }
    if (finalStatus) {
      await client.query('UPDATE auctions SET status = $1 WHERE id = $2', [finalStatus, auctionId]);
      await client.query(`INSERT INTO auction_events (auction_id, event_type)
        VALUES ($1, $2)`, [auctionId, `AUCTION_${finalStatus}`]);
    }
    return { eventType, payload, finalStatus };
  });
  events.publish(auctionId, result.eventType, result.payload);
  if (result.finalStatus) events.publish(auctionId, `AUCTION_${result.finalStatus}`);
}

async function runJobs(pool: pg.Pool, events: RoomEvents,
  holdAdapter: IHoldInvoiceAdapter, settlementAdapter: ISettlementAdapter) {
  for (let i = 0; i < 20; i++) {
    const job = await claimJob(pool);
    if (!job) return;
    try {
      await processJob(pool, events, holdAdapter, settlementAdapter, job);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const attempts = Number(job.attempts) + 1;
      if (attempts >= 6) {
        await transaction(pool, async (client) => {
          await client.query('SELECT id FROM auctions WHERE id = $1 FOR UPDATE', [job.auction_id]);
          await client.query(`UPDATE settlement_jobs SET status = 'FAILED', last_error = $1,
            next_retry_at = 'infinity', locked_at = NULL WHERE id = $2`, [message, job.id]);
          await client.query("UPDATE auctions SET status = 'DISPUTED' WHERE id = $1 AND status NOT IN ('CANCELLED','SETTLED')", [job.auction_id]);
          if (job.job_type === 'CANCEL_OUTBID') {
            await client.query(`UPDATE bids SET status = 'CANCEL_FAILED' WHERE id =
              (SELECT bid_id FROM hold_invoices WHERE id = $1) AND status = 'CANCEL_PENDING'`, [job.target_invoice_id]);
          }
          await client.query(`INSERT INTO auction_events (auction_id, event_type, payload)
            VALUES ($1, 'JOB_DISPUTED', $2)`, [job.auction_id,
            JSON.stringify({ jobId: job.id, jobType: job.job_type, attempts, error: message })]);
        });
        events.publish(String(job.auction_id), 'AUCTION_DISPUTED', { jobId: job.id, reason: 'JOB_FAILED' });
      } else {
        const seconds = Math.min(60, 2 ** attempts);
        await pool.query(`UPDATE settlement_jobs SET status = 'FAILED', last_error = $1,
          next_retry_at = now() + ($2 * interval '1 second'), locked_at = NULL WHERE id = $3`,
          [message, seconds, job.id]);
      }
      console.error('Settlement job failed', job.id, message);
    }
  }
}

async function autoReleaseExpiredEscrows(pool: pg.Pool, events: RoomEvents) {
  const candidates = await pool.query<Row>(`
    SELECT a.id
    FROM auctions a
    JOIN auction_handoffs h ON h.auction_id = a.id
    WHERE a.status = 'SETTLING'
      AND a.highest_bid_id IS NOT NULL
      AND a.settlement_tx_hash IS NULL
      AND h.handoff_status NOT IN ('CONFIRMED', 'VERIFIED_ONCHAIN', 'AUTO_RELEASED', 'DISPUTED')
      AND h.escrow_release_at IS NOT NULL
      AND h.escrow_release_at <= now()
    LIMIT 20
  `).catch(() => ({ rows: [] as Row[] }));
  for (const candidate of candidates.rows) {
    const auctionId = String(candidate.id);
    const released = await transaction(pool, async (client) => {
      const found = await client.query<Row>('SELECT * FROM auctions WHERE id = $1 FOR UPDATE', [auctionId]);
      const auction = found.rows[0];
      if (!auction || auction.status !== 'SETTLING' || auction.settlement_tx_hash) return false;
      const hRes = await client.query<Row>('SELECT * FROM auction_handoffs WHERE auction_id = $1 FOR UPDATE', [auctionId]);
      const h = hRes.rows[0];
      if (!h || ['CONFIRMED', 'VERIFIED_ONCHAIN', 'AUTO_RELEASED', 'DISPUTED'].includes(String(h.handoff_status))) {
        return false;
      }
      await client.query(
        `UPDATE auction_handoffs SET handoff_status = 'AUTO_RELEASED', bond_released = true, updated_at = now() WHERE auction_id = $1`,
        [auctionId],
      );
      const bond = await client.query<Row>('SELECT id, status FROM hold_invoices WHERE seller_bond_auction_id = $1', [auctionId]);
      if (bond.rowCount && bond.rows[0].status === 'ACCEPTED') {
        await client.query(
          `INSERT INTO settlement_jobs (auction_id, job_type, target_invoice_id, dedupe_key)
           VALUES ($1, 'CANCEL_BOND', $2, $3) ON CONFLICT (dedupe_key) DO NOTHING`,
          [auctionId, bond.rows[0].id, `cancel-bond:${auctionId}`],
        );
      }
      if (auction.highest_bid_id) {
        const winnerInv = await client.query<Row>('SELECT id, status FROM hold_invoices WHERE bid_id = $1', [auction.highest_bid_id]);
        if (winnerInv.rowCount && winnerInv.rows[0].status === 'ACCEPTED') {
          await client.query(
            `INSERT INTO settlement_jobs (auction_id, job_type, target_invoice_id, dedupe_key)
             VALUES ($1, 'SETTLE_WINNER', $2, $3) ON CONFLICT (dedupe_key) DO NOTHING`,
            [auctionId, winnerInv.rows[0].id, `settle-winner:${auctionId}`],
          );
        } else {
          await client.query(
            `INSERT INTO settlement_jobs (auction_id, job_type, dedupe_key)
             VALUES ($1, 'ANCHOR_L1', $2) ON CONFLICT (dedupe_key) DO NOTHING`,
            [auctionId, `anchor-l1:${auctionId}`],
          );
        }
      }
      await client.query(
        `INSERT INTO auction_events (auction_id, event_type) VALUES ($1, 'ESCROW_AUTO_RELEASED')`,
        [auctionId],
      );
      return true;
    });
    if (released) events.publish(auctionId, 'ESCROW_AUTO_RELEASED');
  }
}

export function startWorkers(pool: pg.Pool, events: RoomEvents,
  holdAdapter: IHoldInvoiceAdapter, settlementAdapter: ISettlementAdapter) {
  let running: Promise<void> | null = null;
  let retrigger = false;
  const tick = () => {
    if (running) {
      retrigger = true;
      return running;
    }
    running = (async () => {
      do {
        retrigger = false;
        try {
          await expireOpenInvoices(pool, events);
          await disputeExpiredHolds(pool, events);
          await closeExpiredAuctions(pool, events);
          await autoReleaseExpiredEscrows(pool, events);
          await runJobs(pool, events, holdAdapter, settlementAdapter);
          await publishCountdowns(pool, events);
        } catch (error) {
          console.error('Worker tick failed', error);
        }
      } while (retrigger);
    })().finally(() => { running = null; });
    return running;
  };
  const timer = setInterval(() => void tick(), 1000);
  void tick();
  return {
    tick,
    stop: async () => { clearInterval(timer); await running; },
  };
}
