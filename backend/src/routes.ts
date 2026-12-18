import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { ccc } from '@ckb-ccc/core';
import { transaction } from './db/pool.js';
import { RoomEvents } from './events.js';
import { amountSchema, ApiError, deriveWsMultiaddr, optionalUserId, parseAmount, pubkeyToPeerId, userId } from './utils.js';
import { createRateLimiter } from './rateLimit.js';
import type { IHoldInvoiceAdapter, ISettlementAdapter } from './adapters/interfaces.js';

type Config = {
  devMode: boolean; host: string; corsOrigin: string; webhookSecret?: string;
  fiberMode?: 'rpc' | 'mock'; settlementMode?: 'ckb' | 'mock'; cronSecret?: string;
  fiberRpcUrl?: string; fiberRpcToken?: string; fiberP2pWsMultiaddr?: string;
  fiberCurrency?: 'Fibt' | 'Fibb' | 'Fibd'; ckbNetwork?: 'testnet' | 'mainnet';
};
type Row = Record<string, unknown>;

const idParams = z.object({ id: z.string().uuid() });
const invoiceParams = z.object({ paymentHash: z.string().regex(/^(0x)?[a-fA-F0-9]{64}$/) });

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function signInMessage(walletAddress: string, nonce: string, origin: string) {
  return `Sign in to BidLock\nOrigin: ${origin}\nWallet: ${walletAddress}\nNonce: ${nonce}`;
}

function appOrigin(corsOrigin: string) {
  return corsOrigin.split(',')[0]?.trim() || 'http://localhost:3000';
}

function sameWalletAddress(left: string, right: string): boolean {
  if (/^0x[0-9a-fA-F]{40}$/.test(left) && /^0x[0-9a-fA-F]{40}$/.test(right)) {
    return left.toLowerCase() === right.toLowerCase();
  }
  return left === right;
}

async function signatureMatchesWallet(identity: string, signType: string, requestedAddress: string): Promise<boolean> {
  if (sameWalletAddress(identity, requestedAddress)) return true;
  try {
    const parsed: unknown = JSON.parse(identity);
    if (parsed && typeof parsed === 'object' && 'address' in parsed && typeof parsed.address === 'string') {
      if (sameWalletAddress(parsed.address, requestedAddress)) return true;
    }
  } catch { /* Non-JSON identity. */ }

  const owner = requestedAddress.startsWith('ckb1')
    ? ccc.ClientPublicMainnet.open() : ccc.ClientPublicTestnet.open();
  try {
    let candidates: string[] = [];
    if (signType === ccc.SignerSignType.EvmPersonal && /^0x[0-9a-fA-F]{40}$/.test(identity)) {
      candidates = await new ccc.SignerEvmAddressReadonly(owner.value, identity).getAddresses();
    } else if (signType === ccc.SignerSignType.CkbSecp256k1 && /^0x[0-9a-fA-F]{66}$/.test(identity)) {
      candidates = await new ccc.SignerCkbPublicKey(owner.value, identity).getAddresses();
    } else if (signType === ccc.SignerSignType.NostrEvent) {
      candidates = await new ccc.SignerNostrPublicKeyReadonly(owner.value, identity).getAddresses();
    } else if (signType === ccc.SignerSignType.DogeEcdsa) {
      candidates = await new ccc.SignerDogeAddressReadonly(owner.value, identity).getAddresses();
    } else if (signType === ccc.SignerSignType.BtcEcdsa) {
      try {
        const parsed = JSON.parse(identity) as { address?: string; publicKey?: string };
        if (typeof parsed.address === 'string' && typeof parsed.publicKey === 'string') {
          candidates = await new ccc.SignerBtcPublicKeyReadonly(owner.value, parsed.address, parsed.publicKey).getAddresses();
        }
      } catch {
        if (/^(0x)?[0-9a-fA-F]{66}$/.test(identity)) {
          const pubKey = identity.startsWith('0x') ? identity : `0x${identity}`;
          const btcAddr = ccc.btcP2pkhAddressFromPublicKey(pubKey, requestedAddress.startsWith('ckb1') ? 0x00 : 0x6f);
          candidates = await new ccc.SignerBtcPublicKeyReadonly(owner.value, btcAddr, pubKey).getAddresses();
        }
      }
    }
    return candidates.some((addr) => sameWalletAddress(addr, requestedAddress));
  } catch {
    return false;
  } finally {
    await owner.dispose();
  }
}

function parseStoredImages(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  const trimmed = raw.trim();
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) {
        return parsed.filter((x): x is string => typeof x === 'string' && x.length > 0).slice(0, 10);
      }
    } catch {
      /* Fall back to single URL. */
    }
  }
  return [trimmed];
}

function auctionJson(row: Row) {
  const images = parseStoredImages(row.image_url);
  return {
    id: row.id, sellerId: row.seller_id, title: row.title, description: row.description,
    imageUrl: images[0] ?? null, images,
    assetReference: row.asset_reference, category: row.category,
    communityHost: row.community_host, featuredPinned: row.featured_pinned,
    reserveAmountShannons: row.reserve_amount_shannons,
    minIncrementShannons: row.min_increment_shannons,
    sellerBondAmountShannons: row.seller_bond_amount_shannons,
    highestBidId: row.highest_bid_id, highestAmountShannons: row.highest_amount_shannons,
    feeBps: row.fee_bps, status: row.status, startAt: row.start_at,
    endAt: row.end_at, settlementTxHash: row.settlement_tx_hash,
    createdAt: row.created_at,
  };
}

function bidJson(row: Row) {
  return {
    id: row.id, auctionId: row.auction_id, bidderId: row.bidder_id,
    amountShannons: row.amount_shannons, status: row.status,
    createdAt: row.created_at, lockedAt: row.locked_at, resolvedAt: row.resolved_at,
  };
}

async function insertInvoice(
  client: pg.PoolClient, owner: { auctionId?: string; bidId?: string }, amount: bigint,
  paymentDeadline: Date, holdExpiry: Date, adapter: IHoldInvoiceAdapter,
) {
  const memo = owner.auctionId ? `seller-bond:${owner.auctionId}` : `bid:${owner.bidId}`;
  const invoice = await adapter.createHoldInvoice(amount, memo, holdExpiry);
  const result = await client.query<Row>(`
    INSERT INTO hold_invoices (seller_bond_auction_id, bid_id, payment_hash,
      payment_request, preimage_ciphertext, amount_shannons, payment_deadline_at, hold_expires_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [owner.auctionId ?? null, owner.bidId ?? null, invoice.paymentHash, invoice.paymentRequest,
      invoice.preimageCiphertext, amount.toString(), paymentDeadline, holdExpiry]);
  return { id: result.rows[0].id, paymentHash: invoice.paymentHash,
    paymentRequest: invoice.paymentRequest, paymentDeadlineAt: paymentDeadline,
    holdExpiresAt: holdExpiry };
}

export function registerRoutes(app: FastifyInstance, pool: pg.Pool, events: RoomEvents, config: Config,
  holdAdapter: IHoldInvoiceAdapter, runWorkers?: () => Promise<void>, settlementAdapter?: ISettlementAdapter) {
  let handoffTablePromise: Promise<void> | null = null;
  const ensureHandoffsTable = () => {
    if (!handoffTablePromise) {
      handoffTablePromise = pool.query(`
        CREATE TABLE IF NOT EXISTS auction_handoffs (
          auction_id UUID PRIMARY KEY REFERENCES auctions(id) ON DELETE CASCADE,
          seller_contact TEXT,
          require_delivery_confirm BOOLEAN NOT NULL DEFAULT false,
          handoff_status TEXT NOT NULL DEFAULT 'PENDING_DELIVERY',
          shipping_note TEXT,
          tracking_info TEXT,
          bond_released BOOLEAN NOT NULL DEFAULT false,
          escrow_release_at TIMESTAMPTZ,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        ALTER TABLE auction_handoffs ADD COLUMN IF NOT EXISTS escrow_release_at TIMESTAMPTZ;
        ALTER TABLE auction_handoffs ADD COLUMN IF NOT EXISTS seller_note TEXT;
      `).then(() => undefined);
    }
    return handoffTablePromise;
  };

  let walletTablePromise: Promise<void> | null = null;
  const ensureWalletTransfersTable = () => {
    if (!walletTablePromise) {
      walletTablePromise = pool.query(`
        CREATE TABLE IF NOT EXISTS wallet_transfers (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          direction TEXT NOT NULL,
          amount_shannons BIGINT NOT NULL,
          l1_delta_shannons BIGINT NOT NULL,
          l2_delta_shannons BIGINT NOT NULL,
          payment_hash TEXT UNIQUE,
          tx_hash TEXT,
          channel_id TEXT,
          status TEXT NOT NULL DEFAULT 'PENDING',
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          confirmed_at TIMESTAMPTZ
        );
        CREATE INDEX IF NOT EXISTS idx_wallet_transfers_user ON wallet_transfers(user_id, created_at DESC);
      `).then(() => undefined);
    }
    return walletTablePromise;
  };

  const payoutSettledWithdraw = async (uid: string, paymentHash: string) => {
    if (!settlementAdapter?.sendL1Transfer) {
      throw new ApiError(503, 'CKB L1 settlement adapter is not configured');
    }
    const cleanHash = paymentHash.replace(/^0x/i, '').toLowerCase();
    const row = await transaction(pool, async (client) => {
      const found = await client.query<Row>(
        `SELECT wt.*, u.wallet_address
         FROM wallet_transfers wt
         JOIN users u ON u.id = wt.user_id
         WHERE wt.payment_hash = $1 AND wt.user_id = $2 AND wt.direction = 'WITHDRAW'
         FOR UPDATE OF wt`,
        [cleanHash, uid],
      );
      if (!found.rowCount) throw new ApiError(404, 'Withdraw request not found');
      const wt = found.rows[0];
      if (wt.status === 'CONFIRMED' && wt.tx_hash) {
        return { alreadyDone: true, txHash: String(wt.tx_hash), amountShannons: String(wt.amount_shannons) };
      }
      if (wt.status === 'PROCESSING') {
        throw new ApiError(409, 'Withdraw payout already in progress');
      }
      await client.query(`UPDATE wallet_transfers SET status = 'PROCESSING' WHERE id = $1`, [wt.id]);
      return {
        alreadyDone: false,
        id: String(wt.id),
        walletAddress: String(wt.wallet_address),
        amountShannons: String(wt.amount_shannons),
      };
    });
    if (row.alreadyDone) {
      return { status: 'CONFIRMED' as const, txHash: row.txHash, amountShannons: row.amountShannons };
    }
    try {
      const { txHash } = await settlementAdapter.sendL1Transfer(row.walletAddress!, BigInt(row.amountShannons));
      await pool.query(
        `UPDATE wallet_transfers SET status = 'CONFIRMED', tx_hash = $1, confirmed_at = now() WHERE id = $2`,
        [txHash, row.id],
      );
      return { status: 'CONFIRMED' as const, txHash, amountShannons: row.amountShannons };
    } catch (err) {
      await pool.query(`UPDATE wallet_transfers SET status = 'PENDING' WHERE id = $1`, [row.id]);
      throw new ApiError(502, err instanceof Error ? err.message : 'L1 withdraw transfer failed');
    }
  };

  const verifyCkbTransferToAddress = async (
    txHash: string,
    recipientAddress: string,
    expectedSporeId?: string | null,
  ): Promise<{ ok: boolean; reason?: string }> => {
    const network = config.ckbNetwork ?? 'testnet';
    const ckbRpcUrl = network === 'mainnet' ? 'https://mainnet.ckb.dev/' : 'https://testnet.ckbapp.dev/';
    const owner = network === 'mainnet' ? ccc.ClientPublicMainnet.open() : ccc.ClientPublicTestnet.open();
    try {
      const targetAddr = await ccc.Address.fromString(recipientAddress, owner.value);
      const targetLock = targetAddr.script;
      const resp = await fetch(ckbRpcUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'get_transaction', params: [txHash] }),
        signal: AbortSignal.timeout(8_000),
      });
      if (!resp.ok) return { ok: false, reason: `CKB RPC HTTP ${resp.status}` };
      const data = await resp.json() as {
        result?: {
          tx_status?: { status?: string };
          transaction?: {
            outputs?: Array<{
              lock?: { code_hash?: string; hash_type?: string; args?: string };
              type?: { code_hash?: string; hash_type?: string; args?: string } | null;
            }>;
          };
        };
      };
      const txStatus = data.result?.tx_status?.status;
      if (txStatus !== 'committed') {
        return { ok: false, reason: `Transaction is ${txStatus ?? 'not found'} (must be committed on CKB L1)` };
      }
      const outputs = data.result?.transaction?.outputs ?? [];
      const matchingOutputs = outputs.filter(
        (out) =>
          out.lock?.code_hash?.toLowerCase() === targetLock.codeHash.toLowerCase() &&
          out.lock?.hash_type?.toLowerCase() === targetLock.hashType.toLowerCase() &&
          out.lock?.args?.toLowerCase() === targetLock.args.toLowerCase(),
      );
      if (matchingOutputs.length === 0) {
        return { ok: false, reason: 'Transaction has no output transferring to the winning bidder address' };
      }
      const cleanSpore = expectedSporeId?.trim();
      if (cleanSpore && /^0x[0-9a-fA-F]{64}$/.test(cleanSpore)) {
        const sporeMatch = matchingOutputs.some(
          (out) => out.type?.args?.toLowerCase() === cleanSpore.toLowerCase(),
        );
        if (!sporeMatch) {
          return { ok: false, reason: 'Transaction output to winner does not carry the expected Spore / Type ID' };
        }
      }
      return { ok: true };
    } catch (error) {
      return { ok: false, reason: error instanceof Error ? error.message : 'Could not verify CKB L1 transaction' };
    }
  };

  const checkCkbTxCommitted = async (txHash: string): Promise<boolean> => {
    const network = config.ckbNetwork ?? 'testnet';
    const ckbRpcUrl = network === 'mainnet' ? 'https://mainnet.ckb.dev/' : 'https://testnet.ckbapp.dev/';
    try {
      const resp = await fetch(ckbRpcUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'get_transaction', params: [txHash] }),
        signal: AbortSignal.timeout(5_000),
      });
      if (!resp.ok) return false;
      const data = await resp.json() as { result?: { tx_status?: { status?: string } } };
      return data.result?.tx_status?.status === 'committed';
    } catch {
      return false;
    }
  };
  let cachedCoordinator: {
    expiresAt: number;
    value: {
      pubkey: string;
      peerId: string;
      nodeName: string;
      wsMultiaddr: string;
      minChannelFundingShannons: string;
    } | null;
  } = { expiresAt: 0, value: null };

  let ckbUsdCache: { usd: number; source: string; fetchedAt: number } | null = null;

  async function fetchCkbUsdQuote() {
    if (ckbUsdCache && Date.now() - ckbUsdCache.fetchedAt < 60_000) return ckbUsdCache;

    try {
      const resp = await fetch('https://api.binance.com/api/v3/ticker/price?symbol=CKBUSDT', {
        signal: AbortSignal.timeout(8_000),
      });
      if (resp.ok) {
        const body = await resp.json() as { price?: string };
        const usd = Number(body.price);
        if (Number.isFinite(usd) && usd > 0) {
          ckbUsdCache = { usd, source: 'binance', fetchedAt: Date.now() };
          return ckbUsdCache;
        }
      }
    } catch { /* try CoinGecko */ }

    const gecko = await fetch(
      'https://api.coingecko.com/api/v3/simple/price?ids=nervos-network&vs_currencies=usd',
      { signal: AbortSignal.timeout(8_000), headers: { accept: 'application/json' } },
    );
    if (!gecko.ok) throw new ApiError(502, 'CKB USD quote unavailable');
    const body = await gecko.json() as { 'nervos-network'?: { usd?: number } };
    const usd = Number(body['nervos-network']?.usd);
    if (!Number.isFinite(usd) || usd <= 0) throw new ApiError(502, 'CKB USD quote unavailable');
    ckbUsdCache = { usd, source: 'coingecko', fetchedAt: Date.now() };
    return ckbUsdCache;
  }

  app.get('/api/health', async () => {
    await pool.query('SELECT 1');
    return {
      ok: true,
      fiber: config.fiberMode ?? 'mock',
      settlement: config.settlementMode ?? 'mock',
    };
  });

  app.get('/api/market', async () => {
    const quote = await fetchCkbUsdQuote();
    return { usd: quote.usd, source: quote.source, fetchedAt: new Date(quote.fetchedAt).toISOString() };
  });

  app.get('/api/network-info', async () => {
    const network = config.ckbNetwork ?? 'testnet';
    const ckbRpcUrl = network === 'mainnet' ? 'https://mainnet.ckb.dev/' : 'https://testnet.ckbapp.dev/';
    const explorerBaseUrl = network === 'mainnet' ? 'https://explorer.nervos.org' : 'https://pudge.explorer.nervos.org';
    const fiberCurrency = config.fiberCurrency ?? (network === 'mainnet' ? 'Fibb' : 'Fibt');
    let coordinator = cachedCoordinator.value;

    if (config.fiberRpcUrl && Date.now() >= cachedCoordinator.expiresAt) {
      try {
        const rpcResp = await fetch(config.fiberRpcUrl, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(config.fiberRpcToken ? { authorization: `Bearer ${config.fiberRpcToken}` } : {}),
          },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'node_info', params: [] }),
        });
        if (rpcResp.ok) {
          const payload = await rpcResp.json() as {
            result?: {
              pubkey?: string;
              node_name?: string;
              open_channel_auto_accept_min_ckb_funding_amount?: string;
            };
          };
          const pubkeyRaw = payload.result?.pubkey;
          if (pubkeyRaw) {
            const pubkey = pubkeyRaw.startsWith('0x') ? pubkeyRaw : `0x${pubkeyRaw}`;
            const peerId = pubkeyToPeerId(pubkey);
            const wsMultiaddr = deriveWsMultiaddr(config.fiberRpcUrl, peerId, config.fiberP2pWsMultiaddr);
            const minFundingHex = payload.result?.open_channel_auto_accept_min_ckb_funding_amount;
            const minChannelFundingShannons = minFundingHex ? BigInt(minFundingHex).toString() : '10000000000';
            coordinator = {
              pubkey,
              peerId,
              nodeName: payload.result?.node_name ?? 'bidlock-coordinator',
              wsMultiaddr,
              minChannelFundingShannons,
            };
            cachedCoordinator = { expiresAt: Date.now() + 60_000, value: coordinator };
          }
        }
      } catch {
        // Keep previously cached coordinator info if node_info momentarily fails.
      }
    }

    return {
      network,
      fiberCurrency,
      ckbRpcUrl,
      explorerBaseUrl,
      fiberMode: config.fiberMode ?? 'mock',
      settlementMode: config.settlementMode ?? 'mock',
      coordinator,
    };
  });

  app.post('/api/jobs/tick', async (request) => {
    if (config.cronSecret) {
      const given = request.headers.authorization;
      const expected = `Bearer ${config.cronSecret}`;
      if (typeof given !== 'string' || given.length !== expected.length
        || !timingSafeEqual(Buffer.from(given), Buffer.from(expected))) {
        throw new ApiError(401, 'Invalid cron secret');
      }
    }
    await runWorkers?.();
    return { ok: true };
  });

  const authLimiter = createRateLimiter({ keyPrefix: 'auth', windowMs: 60_000, max: 25 });
  const createRoomLimiter = createRateLimiter({ keyPrefix: 'create-room', windowMs: 60_000, max: 12 });
  const bidLimiter = createRateLimiter({ keyPrefix: 'bid', windowMs: 60_000, max: 45 });
  const invoiceLimiter = createRateLimiter({ keyPrefix: 'invoice', windowMs: 60_000, max: 60 });

  app.post('/api/auth/nonce', { preHandler: authLimiter }, async (request) => {
    const { walletAddress } = z.object({ walletAddress: z.string().trim().min(3).max(500) }).parse(request.body);
    const nonce = randomBytes(32).toString('hex');
    const nonceHash = createHash('sha256').update(nonce).digest('hex');
    await pool.query(`INSERT INTO users (wallet_address, auth_nonce_hash, auth_nonce_expires_at)
      VALUES ($1, $2, now() + interval '5 minutes')
      ON CONFLICT (wallet_address) DO UPDATE SET
        auth_nonce_hash = EXCLUDED.auth_nonce_hash,
        auth_nonce_expires_at = EXCLUDED.auth_nonce_expires_at`, [walletAddress, nonceHash]);
    return { nonce, message: signInMessage(walletAddress, nonce, appOrigin(config.corsOrigin)), expiresInSeconds: 300 };
  });

  app.post('/api/auth/verify', { preHandler: authLimiter }, async (request) => {
    const body = z.object({ walletAddress: z.string().min(3).max(500), nonce: z.string().regex(/^[a-f0-9]{64}$/),
      signature: z.object({ signature: z.string().min(1), identity: z.string().min(1),
        signType: z.string().min(1) }) }).parse(request.body);
    if (!(await signatureMatchesWallet(body.signature.identity, body.signature.signType, body.walletAddress))) {
      throw new ApiError(401, 'Signature identity does not match wallet');
    }
    const message = signInMessage(body.walletAddress, body.nonce, appOrigin(config.corsOrigin));
    let valid = false;
    try {
      valid = await ccc.Signer.verifyMessage(message,
        new ccc.Signature(body.signature.signature, body.signature.identity,
          body.signature.signType as ccc.SignerSignType));
    } catch { valid = false; }
    if (!valid) throw new ApiError(401, 'Invalid wallet signature');
    const nonceHash = createHash('sha256').update(body.nonce).digest('hex');
    const result = await pool.query<Row>(`UPDATE users SET auth_nonce_hash = NULL,
      auth_nonce_expires_at = NULL WHERE wallet_address = $1 AND auth_nonce_hash = $2
      AND auth_nonce_expires_at > now() RETURNING id, wallet_address, display_name`,
      [body.walletAddress, nonceHash]);
    if (!result.rowCount) throw new ApiError(401, 'Nonce expired or already used');
    const user = result.rows[0];
    return { token: app.jwt.sign({ sub: user.id }, { expiresIn: '12h' }), user: {
      id: user.id, walletAddress: user.wallet_address, displayName: user.display_name,
    } };
  });

  app.post('/api/auth/dev-login', async (request) => {
    if (!config.devMode || !['127.0.0.1', 'localhost', '::1'].includes(config.host)) {
      throw new ApiError(404, 'Not found');
    }
    const body = z.object({ walletAddress: z.string().min(3).max(200), displayName: z.string().max(100).optional() }).parse(request.body);
    const result = await pool.query<Row>(`
      INSERT INTO users (wallet_address, display_name) VALUES ($1, $2)
      ON CONFLICT (wallet_address) DO UPDATE SET display_name = COALESCE(EXCLUDED.display_name, users.display_name)
      RETURNING id, wallet_address, display_name`, [body.walletAddress, body.displayName ?? null]);
    const user = result.rows[0];
    return { token: app.jwt.sign({ sub: user.id }, { expiresIn: '12h' }), user: {
      id: user.id, walletAddress: user.wallet_address, displayName: user.display_name,
    } };
  });

  app.get('/api/auctions', async (request) => {
    const query = z.object({ status: z.enum(['DRAFT','AWAITING_BOND','ACTIVE','SETTLING','SETTLED','CANCELLED','DISPUTED']).optional(),
      category: z.string().optional(), search: z.string().max(100).optional(),
      limit: z.coerce.number().int().min(1).max(100).default(30),
      offset: z.coerce.number().int().min(0).default(0) }).parse(request.query);
    const escapedSearch = query.search ? escapeLikePattern(query.search.trim()) : null;
    const result = await pool.query<Row>(`
      SELECT * FROM auctions WHERE ($1::auction_status IS NULL OR status = $1)
        AND ($2::text IS NULL OR category = $2)
        AND ($3::text IS NULL OR title ILIKE '%' || $3 || '%' ESCAPE '\\' OR community_host ILIKE '%' || $3 || '%' ESCAPE '\\')
      ORDER BY featured_pinned DESC, created_at DESC, id DESC LIMIT $4 OFFSET $5`,
      [query.status ?? null, query.category ?? null, escapedSearch || null, query.limit, query.offset]);
    return { auctions: result.rows.map(auctionJson), limit: query.limit, offset: query.offset };
  });

  /** Tiny stamp so directory/home can poll without pulling the full auction JSON. */
  app.get('/api/auctions/rev', async () => {
    const stamp = await pool.query<Row>(
      `SELECT COUNT(*)::text AS n,
              COALESCE(MAX(updated_at), TIMESTAMPTZ '1970-01-01') AS updated_at,
              COALESCE(SUM(highest_amount_shannons), 0)::text AS vol
       FROM auctions`,
    );
    const row = stamp.rows[0] ?? {};
    return {
      rev: `${String(row.n ?? '0')}:${new Date(String(row.updated_at ?? 0)).getTime()}:${String(row.vol ?? '0')}`,
    };
  });

  app.get('/api/auctions/:id', async (request) => {
    const { id } = idParams.parse(request.params);
    await ensureHandoffsTable();
    // Eagerly expire overdue unpaid invoices for this room so serverless deployments reflect EXPIRED immediately.
    await pool.query(`
      WITH expired_inv AS (
        UPDATE hold_invoices hi
        SET status = 'EXPIRED'
        FROM bids b
        WHERE hi.bid_id = b.id
          AND b.auction_id = $1
          AND hi.status = 'OPEN'
          AND hi.payment_deadline_at <= now()
        RETURNING hi.bid_id
      )
      UPDATE bids
      SET status = 'EXPIRED', resolved_at = now()
      WHERE id IN (SELECT bid_id FROM expired_inv WHERE bid_id IS NOT NULL)
        AND status = 'PENDING_PAYMENT'
    `, [id]);
    const auction = await pool.query<Row>(
      `SELECT a.*, u.wallet_address AS seller_wallet_address,
              h.seller_contact, h.require_delivery_confirm, h.handoff_status,
              h.shipping_note, h.seller_note, h.tracking_info, h.bond_released, h.escrow_release_at
       FROM auctions a
       JOIN users u ON u.id = a.seller_id
       LEFT JOIN auction_handoffs h ON h.auction_id = a.id
       WHERE a.id = $1`,
      [id],
    );
    if (!auction.rowCount) throw new ApiError(404, 'Auction not found');
    const row = auction.rows[0];
    let winnerId: string | null = null;
    if (row.highest_bid_id) {
      const winBid = await pool.query<Row>('SELECT bidder_id FROM bids WHERE id = $1', [row.highest_bid_id]);
      winnerId = winBid.rows[0]?.bidder_id ? String(winBid.rows[0].bidder_id) : null;
    }
    const viewerId = await optionalUserId(request);
    const isHandoffParty = Boolean(viewerId && (viewerId === String(row.seller_id) || (winnerId && viewerId === winnerId)));
    const trackingRaw = row.tracking_info ? String(row.tracking_info) : null;
    const publicOnchainProof = trackingRaw && /^0x[0-9a-fA-F]{64}$/.test(trackingRaw) ? trackingRaw : null;
    const [bids, topBids, history] = await Promise.all([
      pool.query<Row>('SELECT * FROM bids WHERE auction_id = $1 ORDER BY created_at DESC LIMIT 50', [id]),
      pool.query<Row>(`SELECT * FROM bids WHERE auction_id = $1 AND status IN
        ('LOCKED_HIGHEST','OUTBID_REFUNDED','SETTLED_WINNER')
        ORDER BY amount_shannons DESC, created_at ASC LIMIT 10`, [id]),
      pool.query<Row>('SELECT id, event_type, actor_id, payload, created_at FROM auction_events WHERE auction_id = $1 ORDER BY id DESC LIMIT 100', [id]),
    ]);
    return {
      auction: {
        ...auctionJson(row),
        sellerWalletAddress: row.seller_wallet_address ? String(row.seller_wallet_address) : null,
        winnerId,
        sellerContact: isHandoffParty && row.seller_contact ? String(row.seller_contact) : null,
        requireDeliveryConfirm: Boolean(row.require_delivery_confirm),
        handoffStatus: row.handoff_status ? String(row.handoff_status) : 'PENDING_DELIVERY',
        shippingNote: isHandoffParty && row.shipping_note ? String(row.shipping_note) : null,
        sellerNote: isHandoffParty && row.seller_note ? String(row.seller_note) : null,
        trackingInfo: isHandoffParty ? trackingRaw : publicOnchainProof,
        bondReleased: Boolean(row.bond_released),
        escrowReleaseAt: row.escrow_release_at ? String(row.escrow_release_at) : null,
      },
      bids: bids.rows.map(bidJson),
      topBids: topBids.rows.map(bidJson),
      events: history.rows,
    };
  });

  app.post('/api/auctions', { preHandler: createRoomLimiter }, async (request, reply) => {
    const sellerId = await userId(request);
    await ensureHandoffsTable();
    const imageSchema = z
      .string()
      .max(240_000)
      .refine(
        (v) =>
          /^https?:\/\/\S+$/i.test(v) ||
          /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(v),
        'Image must be an https:// URL or PNG/JPEG/WebP data URI',
      );
    const body = z.object({ title: z.string().trim().min(1).max(200), description: z.string().max(5000).default(''),
      imageUrl: imageSchema.optional(),
      images: z.array(imageSchema).max(10).optional(),
      assetReference: z.string().max(300).optional(),
      category: z.string().max(100).optional(), communityHost: z.string().max(200).optional(),
      sellerTelegram: z.string().trim().min(2, 'Telegram handle is required').max(100),
      sellerDiscord: z.string().trim().min(2, 'Discord username is required').max(100),
      sellerEmail: z.string().trim().email('Valid email is required').max(120),
      sellerContact: z.string().trim().max(350).optional(),
      requireDeliveryConfirm: z.boolean().default(false),
      featuredPinned: z.boolean().default(false), reserveAmountShannons: amountSchema,
      minIncrementShannons: amountSchema, durationSeconds: z.number().int().min(60).max(86400) }).parse(request.body);
    const normalizedImages = body.images?.length
      ? body.images.slice(0, 10)
      : body.imageUrl
        ? [body.imageUrl]
        : [];
    const storedImageValue =
      normalizedImages.length === 0
        ? null
        : normalizedImages.length === 1
          ? normalizedImages[0]
          : JSON.stringify(normalizedImages);
    const reserve = parseAmount(body.reserveAmountShannons);
    const increment = parseAmount(body.minIncrementShannons);
    const bond = reserve / 20n > 30000000000n ? reserve / 20n : 30000000000n;
    const now = new Date();
    const end = new Date(now.getTime() + body.durationSeconds * 1000);
    const bondHoldExpiry = body.requireDeliveryConfirm
      ? new Date(end.getTime() + 7 * 24 * 60 * 60_000)
      : new Date(end.getTime() + 24 * 60 * 60_000);
    const result = await transaction(pool, async (client) => {
      const created = await client.query<Row>(`
        INSERT INTO auctions (seller_id, title, description, image_url, asset_reference, category,
          community_host, featured_pinned, reserve_amount_shannons, min_increment_shannons,
          seller_bond_amount_shannons, status, start_at, end_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'AWAITING_BOND',$12,$13) RETURNING *`,
        [sellerId, body.title, body.description, storedImageValue, body.assetReference ?? null,
          body.category ?? null, body.communityHost ?? null, body.featuredPinned,
          reserve.toString(), increment.toString(), bond.toString(), now, end]);
      const auction = created.rows[0];
      const formattedContact =
        body.sellerContact?.trim() ||
        `Telegram: ${body.sellerTelegram} · Discord: ${body.sellerDiscord} · Email: ${body.sellerEmail}`;
      await client.query(
        `INSERT INTO auction_handoffs (auction_id, seller_contact, require_delivery_confirm)
         VALUES ($1, $2, $3)
         ON CONFLICT (auction_id) DO UPDATE SET
           seller_contact = EXCLUDED.seller_contact,
           require_delivery_confirm = EXCLUDED.require_delivery_confirm`,
        [auction.id, formattedContact, body.requireDeliveryConfirm],
      );
      const invoice = await insertInvoice(client, { auctionId: String(auction.id) }, bond,
        new Date(now.getTime() + 5 * 60_000), bondHoldExpiry, holdAdapter);
      await client.query(`INSERT INTO auction_events (auction_id, event_type, actor_id)
        VALUES ($1, 'AUCTION_CREATED', $2)`, [auction.id, sellerId]);
      return { auction: auctionJson(auction), invoice };
    });
    return reply.code(201).send(result);
  });

  app.post('/api/auctions/:id/handoff', { preHandler: invoiceLimiter }, async (request) => {
    const actorId = await userId(request);
    const { id } = idParams.parse(request.params);
    await ensureHandoffsTable();
    const body = z.object({
      action: z.enum(['UPDATE_SHIPPING', 'UPDATE_SELLER_NOTE', 'MARK_SHIPPED', 'CONFIRM_RECEIVED', 'VERIFY_ONCHAIN_TRANSFER', 'REPORT_DISPUTE']),
      shippingNote: z.string().trim().max(500).optional(),
      sellerNote: z.string().trim().max(500).optional(),
      trackingInfo: z.string().trim().max(300).optional(),
      txHash: z.string().trim().regex(/^0x[0-9a-fA-F]{64}$/, 'Invalid CKB transaction hash').optional(),
    }).parse(request.body);

    let verifiedTxHash: string | null = null;
    if (body.action === 'VERIFY_ONCHAIN_TRANSFER') {
      if (!body.txHash) throw new ApiError(400, 'CKB transaction hash (0x...) is required');
      const precheck = await pool.query<Row>(
        `SELECT a.seller_id, a.highest_bid_id, a.asset_reference, u.wallet_address AS winner_wallet
         FROM auctions a
         LEFT JOIN bids b ON b.id = a.highest_bid_id
         LEFT JOIN users u ON u.id = b.bidder_id
         WHERE a.id = $1`,
        [id],
      );
      if (!precheck.rowCount) throw new ApiError(404, 'Auction not found');
      const row = precheck.rows[0];
      if (String(row.seller_id) !== actorId) {
        throw new ApiError(403, 'Only the seller can submit an on-chain transfer proof');
      }
      const winnerWallet = row.winner_wallet ? String(row.winner_wallet) : null;
      if (!winnerWallet) throw new ApiError(409, 'Winning bidder wallet not found');
      if (config.settlementMode === 'mock' && winnerWallet.startsWith('test:')) {
        if (body.txHash === `0x${'0'.repeat(64)}`) {
          throw new ApiError(409, 'Transaction is not committed on CKB L1');
        }
        verifiedTxHash = body.txHash;
      } else {
        const assetRef = row.asset_reference ? String(row.asset_reference) : null;
        const verified = await verifyCkbTransferToAddress(body.txHash, winnerWallet, assetRef);
        if (!verified.ok) {
          throw new ApiError(409, verified.reason ?? 'On-chain transfer verification failed');
        }
        verifiedTxHash = body.txHash;
      }
    }

    const outcome = await transaction(pool, async (client) => {
      const found = await client.query<Row>('SELECT * FROM auctions WHERE id = $1 FOR UPDATE', [id]);
      if (!found.rowCount) throw new ApiError(404, 'Auction not found');
      const auction = found.rows[0];
      if (!['SETTLING', 'SETTLED', 'DISPUTED'].includes(String(auction.status))) {
        throw new ApiError(409, 'Delivery handoff is only available after bidding ends');
      }
      let winnerId: string | null = null;
      if (auction.highest_bid_id) {
        const winBid = await client.query<Row>('SELECT bidder_id FROM bids WHERE id = $1', [auction.highest_bid_id]);
        winnerId = winBid.rows[0]?.bidder_id ? String(winBid.rows[0].bidder_id) : null;
      }
      const isSeller = String(auction.seller_id) === actorId;
      const isWinner = winnerId === actorId;
      if (!isSeller && !isWinner) {
        throw new ApiError(403, 'Only the seller or winning bidder can update delivery handoff');
      }

      await client.query(
        `INSERT INTO auction_handoffs (auction_id) VALUES ($1) ON CONFLICT (auction_id) DO NOTHING`,
        [id],
      );

      if (body.action === 'UPDATE_SHIPPING') {
        if (!isWinner) throw new ApiError(403, 'Only the winning bidder can send in this thread');
        const note = (body.shippingNote ?? '').trim();
        if (!note) throw new ApiError(400, 'Message is required');
        await client.query(
          `UPDATE auction_handoffs
           SET shipping_note = CASE
             WHEN shipping_note IS NULL OR btrim(shipping_note) = '' THEN $1
             ELSE shipping_note || E'\n' || $1
           END, updated_at = now()
           WHERE auction_id = $2`,
          [note, id],
        );
        return { handoffStatus: 'UPDATED', shouldRunWorkers: false };
      }

      if (body.action === 'UPDATE_SELLER_NOTE') {
        if (!isSeller) throw new ApiError(403, 'Only the seller can send in this thread');
        const note = (body.sellerNote ?? '').trim();
        if (!note) throw new ApiError(400, 'Message is required');
        await client.query(
          `UPDATE auction_handoffs
           SET seller_note = CASE
             WHEN seller_note IS NULL OR btrim(seller_note) = '' THEN $1
             ELSE seller_note || E'\n' || $1
           END, updated_at = now()
           WHERE auction_id = $2`,
          [note, id],
        );
        return { handoffStatus: 'UPDATED', shouldRunWorkers: false };
      }

      if (body.action === 'MARK_SHIPPED') {
        if (!isSeller) throw new ApiError(403, 'Only the seller can mark the item shipped');
        await client.query(
          `UPDATE auction_handoffs SET handoff_status = 'SHIPPED', tracking_info = COALESCE($1, tracking_info), updated_at = now() WHERE auction_id = $2`,
          [body.trackingInfo ?? null, id],
        );
        await client.query(
          `INSERT INTO auction_events (auction_id, event_type, actor_id, payload) VALUES ($1, 'ITEM_SHIPPED', $2, $3)`,
          [id, actorId, JSON.stringify({ trackingInfo: body.trackingInfo ?? '' })],
        );
        return { handoffStatus: 'SHIPPED', shouldRunWorkers: false };
      }

      if (body.action === 'CONFIRM_RECEIVED' || body.action === 'VERIFY_ONCHAIN_TRANSFER') {
        if (body.action === 'CONFIRM_RECEIVED' && !isWinner) {
          throw new ApiError(403, 'Only the winning bidder can confirm delivery');
        }
        if (body.action === 'VERIFY_ONCHAIN_TRANSFER' && !isSeller) {
          throw new ApiError(403, 'Only the seller can submit an on-chain transfer proof');
        }
        if (String(auction.status) === 'DISPUTED') {
          throw new ApiError(409, 'Cannot confirm delivery on a disputed auction');
        }
        const existingHandoff = await client.query<Row>(
          'SELECT handoff_status FROM auction_handoffs WHERE auction_id = $1',
          [id],
        );
        if (existingHandoff.rows[0]?.handoff_status === 'DISPUTED') {
          throw new ApiError(409, 'Cannot confirm delivery on a disputed auction');
        }
        const nextHandoffStatus = body.action === 'VERIFY_ONCHAIN_TRANSFER' ? 'VERIFIED_ONCHAIN' : 'CONFIRMED';
        await client.query(
          `UPDATE auction_handoffs
           SET handoff_status = $1,
               bond_released = true,
               tracking_info = COALESCE($2, tracking_info),
               updated_at = now()
           WHERE auction_id = $3`,
          [nextHandoffStatus, verifiedTxHash, id],
        );
        const bond = await client.query<Row>('SELECT id, status FROM hold_invoices WHERE seller_bond_auction_id = $1', [id]);
        if (bond.rowCount && bond.rows[0].status === 'ACCEPTED') {
          await client.query(
            `INSERT INTO settlement_jobs (auction_id, job_type, target_invoice_id, dedupe_key)
             VALUES ($1, 'CANCEL_BOND', $2, $3) ON CONFLICT (dedupe_key) DO NOTHING`,
            [id, bond.rows[0].id, `cancel-bond:${id}`],
          );
        }
        if (auction.highest_bid_id) {
          const winnerInv = await client.query<Row>('SELECT id, status FROM hold_invoices WHERE bid_id = $1', [auction.highest_bid_id]);
          if (winnerInv.rowCount && winnerInv.rows[0].status === 'ACCEPTED') {
            await client.query(
              `INSERT INTO settlement_jobs (auction_id, job_type, target_invoice_id, dedupe_key)
               VALUES ($1, 'SETTLE_WINNER', $2, $3) ON CONFLICT (dedupe_key) DO NOTHING`,
              [id, winnerInv.rows[0].id, `settle-winner:${id}`],
            );
          } else if (!auction.settlement_tx_hash) {
            await client.query(
              `INSERT INTO settlement_jobs (auction_id, job_type, dedupe_key)
               VALUES ($1, 'ANCHOR_L1', $2) ON CONFLICT (dedupe_key) DO NOTHING`,
              [id, `anchor-l1:${id}`],
            );
          }
        }
        await client.query(
          `INSERT INTO auction_events (auction_id, event_type, actor_id, payload) VALUES ($1, $2, $3, $4)`,
          [
            id,
            body.action === 'VERIFY_ONCHAIN_TRANSFER' ? 'ONCHAIN_TRANSFER_VERIFIED' : 'DELIVERY_CONFIRMED',
            actorId,
            JSON.stringify(verifiedTxHash ? { txHash: verifiedTxHash } : {}),
          ],
        );
        return { handoffStatus: nextHandoffStatus, shouldRunWorkers: true };
      }

      await client.query(
        `UPDATE auction_handoffs SET handoff_status = 'DISPUTED', updated_at = now() WHERE auction_id = $1`,
        [id],
      );
      await client.query(
        `UPDATE auctions SET status = 'DISPUTED' WHERE id = $1 AND status IN ('SETTLED', 'SETTLING')`,
        [id],
      );
      await client.query(
        `INSERT INTO auction_events (auction_id, event_type, actor_id) VALUES ($1, 'DELIVERY_DISPUTED', $2)`,
        [id, actorId],
      );
      return { handoffStatus: 'DISPUTED', shouldRunWorkers: false };
    });

    if (outcome.shouldRunWorkers) {
      await runWorkers?.();
    }
    events.publish(id, 'HANDOFF_UPDATED', { handoffStatus: outcome.handoffStatus });
    return outcome;
  });

  app.post('/api/auctions/:id/cancel', async (request) => {
    const sellerId = await userId(request);
    const { id } = idParams.parse(request.params);
    const result = await transaction(pool, async (client) => {
      const found = await client.query<Row>('SELECT * FROM auctions WHERE id = $1 FOR UPDATE', [id]);
      if (!found.rowCount) throw new ApiError(404, 'Auction not found');
      const auction = found.rows[0];
      if (auction.seller_id !== sellerId) throw new ApiError(403, 'Seller only');
      if (!['AWAITING_BOND','ACTIVE'].includes(String(auction.status)) || auction.highest_bid_id) {
        throw new ApiError(409, 'Auction cannot be cancelled');
      }
      const bond = await client.query<Row>('SELECT id FROM hold_invoices WHERE seller_bond_auction_id = $1', [id]);
      await client.query("UPDATE auctions SET status = 'SETTLING' WHERE id = $1", [id]);
      await client.query(`INSERT INTO settlement_jobs (auction_id, job_type, target_invoice_id, dedupe_key)
        VALUES ($1, 'CANCEL_BOND', $2, $3) ON CONFLICT (dedupe_key) DO NOTHING`,
        [id, bond.rows[0].id, `cancel-bond:${id}`]);
      await client.query(`INSERT INTO auction_events (auction_id, event_type, actor_id)
        VALUES ($1, 'AUCTION_CANCEL_REQUESTED', $2)`, [id, sellerId]);
      return { status: 'SETTLING' };
    });
    events.publish(id, 'AUCTION_SETTLING');
    await runWorkers?.();
    return result;
  });

  app.post('/api/auctions/:id/bids', { preHandler: bidLimiter }, async (request, reply) => {
    const bidderId = await userId(request);
    const { id } = idParams.parse(request.params);
    const body = z.object({ amountShannons: amountSchema, idempotencyKey: z.string().min(1).max(100) }).parse(request.body);
    const amount = parseAmount(body.amountShannons);
    const result = await transaction(pool, async (client) => {
      const found = await client.query<Row>('SELECT * FROM auctions WHERE id = $1 FOR UPDATE', [id]);
      if (!found.rowCount) throw new ApiError(404, 'Auction not found');
      const auction = found.rows[0];
      const existing = await client.query<Row>(`
        SELECT b.*, i.payment_hash, i.payment_request, i.payment_deadline_at, i.hold_expires_at
        FROM bids b JOIN hold_invoices i ON i.bid_id = b.id
        WHERE b.bidder_id = $1 AND b.idempotency_key = $2`, [bidderId, body.idempotencyKey]);
      if (existing.rowCount) {
        const old = existing.rows[0];
        if (old.auction_id !== id || BigInt(String(old.amount_shannons)) !== amount) {
          throw new ApiError(409, 'Idempotency key already used for another bid');
        }
        return { bid: bidJson(old), invoice: { paymentHash: old.payment_hash,
          paymentRequest: old.payment_request, paymentDeadlineAt: old.payment_deadline_at,
          holdExpiresAt: old.hold_expires_at } };
      }
      if (auction.seller_id === bidderId) throw new ApiError(403, 'Seller cannot bid');
      if (auction.status !== 'ACTIVE' || new Date(String(auction.end_at)) <= new Date()) {
        throw new ApiError(409, 'Auction is not accepting bids');
      }
      const highest = BigInt(String(auction.highest_amount_shannons));
      const reserve = BigInt(String(auction.reserve_amount_shannons));
      const increment = BigInt(String(auction.min_increment_shannons));
      const minimum = (highest > 0n ? highest : reserve) + increment;
      if (amount < minimum) {
        const minCkb = Number(minimum) / 1e8;
        throw new ApiError(409, `Minimum bid is ${minCkb} CKB (${minimum} shannons)`);
      }
      const created = await client.query<Row>(`
        INSERT INTO bids (auction_id, bidder_id, amount_shannons, idempotency_key)
        VALUES ($1,$2,$3,$4) RETURNING *`, [id, bidderId, amount.toString(), body.idempotencyKey]);
      const handoffCfg = await client.query<Row>(
        'SELECT require_delivery_confirm FROM auction_handoffs WHERE auction_id = $1',
        [id],
      );
      const isEscrowed = Boolean(handoffCfg.rows[0]?.require_delivery_confirm);
      const holdExpiry = isEscrowed
        ? new Date(new Date(String(auction.end_at)).getTime() + 60 * 60_000)
        : new Date(new Date(String(auction.end_at)).getTime() + 24 * 60 * 60_000);
      const now = new Date();
      const invoice = await insertInvoice(client, { bidId: String(created.rows[0].id) }, amount,
        new Date(now.getTime() + 90_000), holdExpiry, holdAdapter);
      return { bid: bidJson(created.rows[0]), invoice };
    });
    return reply.code(201).send(result);
  });

  app.get('/api/bids/me', async (request) => {
    const bidderId = await userId(request);
    const bids = await pool.query<Row>(`
      SELECT * FROM bids WHERE bidder_id = $1 ORDER BY created_at DESC LIMIT 100`, [bidderId]);
    return { bids: bids.rows.map(bidJson) };
  });

  app.get('/api/dashboard/me', async (request) => {
    const sellerId = await userId(request);
    const result = await pool.query<Row>('SELECT * FROM auctions WHERE seller_id = $1 ORDER BY created_at DESC LIMIT 100', [sellerId]);
    let settledVolume = 0n;
    let feeTotal = 0n;
    for (const row of result.rows) {
      if (row.status !== 'SETTLED') continue;
      const amount = BigInt(String(row.highest_amount_shannons));
      settledVolume += amount;
      feeTotal += amount * BigInt(String(row.fee_bps)) / 10000n;
    }
    return { auctions: result.rows.map(auctionJson),
      activeCount: result.rows.filter((row) => row.status === 'ACTIVE').length,
      settledCount: result.rows.filter((row) => row.status === 'SETTLED').length,
      settledVolumeShannons: settledVolume.toString(), feeShannons: feeTotal.toString() };
  });

  app.get('/api/invoices/:paymentHash/status', async (request) => {
    const actorId = await userId(request);
    const { paymentHash } = invoiceParams.parse(request.params);
    const result = await pool.query<Row>(`
      SELECT i.status, i.payment_hash, i.payment_deadline_at, i.hold_expires_at,
        a.seller_id, b.bidder_id
      FROM hold_invoices i
      LEFT JOIN auctions a ON a.id = i.seller_bond_auction_id
      LEFT JOIN bids b ON b.id = i.bid_id
      WHERE i.payment_hash = $1`, [paymentHash]);
    if (!result.rowCount) throw new ApiError(404, 'Invoice not found');
    const row = result.rows[0];
    if (row.seller_id !== actorId && row.bidder_id !== actorId) throw new ApiError(403, 'Forbidden');
    let status = String(row.status);
    if (status === 'OPEN' && config.fiberMode === 'rpc') {
      const liveStatus = await holdAdapter.getInvoiceStatus(paymentHash);
      if (liveStatus === 'ACCEPTED' || liveStatus === 'SETTLED') {
        await acceptInvoice(paymentHash);
        status = 'ACCEPTED';
      } else if (liveStatus === 'CANCELLED' || liveStatus === 'EXPIRED') {
        status = liveStatus;
      }
    }
    return { paymentHash: row.payment_hash, status,
      paymentDeadlineAt: row.payment_deadline_at, holdExpiresAt: row.hold_expires_at };
  });

  const acceptInvoice = async (paymentHash: string, actorId?: string) => {
      const initial = await pool.query<Row>(`
        SELECT i.seller_bond_auction_id, b.auction_id AS bid_auction_id
        FROM hold_invoices i LEFT JOIN bids b ON b.id = i.bid_id
        WHERE i.payment_hash = $1`, [paymentHash]);
      if (!initial.rowCount) throw new ApiError(404, 'Invoice not found');
      const auctionId = String(initial.rows[0].seller_bond_auction_id ?? initial.rows[0].bid_auction_id);
      const result = await transaction(pool, async (client) => {
        const found = await client.query<Row>('SELECT * FROM auctions WHERE id = $1 FOR UPDATE', [auctionId]);
        const auction = found.rows[0];
        const invoices = await client.query<Row>(`
          SELECT i.*, b.bidder_id, b.amount_shannons AS bid_amount, b.status AS bid_status
          FROM hold_invoices i LEFT JOIN bids b ON b.id = i.bid_id
          WHERE i.payment_hash = $1 FOR UPDATE OF i`, [paymentHash]);
        const invoice = invoices.rows[0];
        if (actorId && (invoice.seller_bond_auction_id ? auction.seller_id !== actorId : invoice.bidder_id !== actorId)) {
          throw new ApiError(403, 'Invoice owner only');
        }
        const eventActorId = actorId ?? String(invoice.seller_bond_auction_id ? auction.seller_id : invoice.bidder_id);
        if (invoice.status === 'EXPIRED' && !actorId) {
          await client.query("UPDATE hold_invoices SET status = 'ACCEPTED', accepted_at = now() WHERE id = $1", [invoice.id]);
          if (invoice.bid_id) {
            await client.query("UPDATE bids SET status = 'CANCEL_PENDING' WHERE id = $1 AND status = 'EXPIRED'", [invoice.bid_id]);
            await client.query(`INSERT INTO settlement_jobs (auction_id, job_type, target_invoice_id, dedupe_key)
              VALUES ($1, 'CANCEL_OUTBID', $2, $3) ON CONFLICT (dedupe_key) DO NOTHING`,
              [auctionId, invoice.id, `cancel-outbid:${invoice.bid_id}`]);
          } else {
            await client.query(`INSERT INTO settlement_jobs (auction_id, job_type, target_invoice_id, dedupe_key)
              VALUES ($1, 'CANCEL_BOND', $2, $3) ON CONFLICT (dedupe_key) DO NOTHING`,
              [auctionId, invoice.id, `cancel-bond:${auctionId}`]);
          }
          await client.query(`INSERT INTO auction_events (auction_id, event_type, payload)
            VALUES ($1, 'LATE_ACCEPTANCE_CANCEL_PENDING', $2)`, [auctionId,
            JSON.stringify({ invoiceId: invoice.id })]);
          return { auctionId, status: 'CANCEL_PENDING', changed: true,
            event: invoice.bid_id ? 'BID_CANCEL_PENDING' : 'BOND_CANCEL_PENDING',
            refundPaymentHash: String(invoice.payment_hash) };
        }
        if (invoice.status === 'CANCELLED' && !actorId) {
          await client.query("UPDATE auctions SET status = 'DISPUTED' WHERE id = $1 AND status NOT IN ('SETTLED','CANCELLED')", [auctionId]);
          await client.query(`INSERT INTO auction_events (auction_id, event_type, payload)
            VALUES ($1, 'ACCEPTED_AFTER_CANCEL', $2)`, [auctionId, JSON.stringify({ invoiceId: invoice.id })]);
          return { auctionId, status: 'DISPUTED', changed: true, event: 'AUCTION_DISPUTED' };
        }
        if (invoice.status !== 'OPEN') return { auctionId, status: invoice.status, changed: false };
        if (actorId && new Date(String(invoice.payment_deadline_at)) <= new Date()) throw new ApiError(409, 'Payment deadline passed');
        await client.query("UPDATE hold_invoices SET status = 'ACCEPTED', accepted_at = now() WHERE id = $1", [invoice.id]);
        if (invoice.seller_bond_auction_id) {
          if (auction.status !== 'AWAITING_BOND') {
            await client.query(`INSERT INTO settlement_jobs (auction_id, job_type, target_invoice_id, dedupe_key)
              VALUES ($1, 'CANCEL_BOND', $2, $3) ON CONFLICT (dedupe_key) DO NOTHING`,
              [auctionId, invoice.id, `cancel-bond:${auctionId}`]);
            return { auctionId, status: 'CANCEL_PENDING', changed: true, event: 'BOND_CANCEL_PENDING',
              refundPaymentHash: String(invoice.payment_hash) };
          }
          await client.query("UPDATE auctions SET status = 'ACTIVE' WHERE id = $1", [auctionId]);
          await client.query(`INSERT INTO auction_events (auction_id, event_type, actor_id)
            VALUES ($1, 'BOND_LOCKED', $2)`, [auctionId, eventActorId]);
          return { auctionId, status: 'ACTIVE', changed: true, event: 'AUCTION_ACTIVATED' };
        }
        const bidId = String(invoice.bid_id);
        if (invoice.bid_status !== 'PENDING_PAYMENT') return { auctionId, status: invoice.bid_status, changed: false };
        const amount = BigInt(String(invoice.bid_amount));
        const highest = BigInt(String(auction.highest_amount_shannons));
        const reserve = BigInt(String(auction.reserve_amount_shannons));
        const increment = BigInt(String(auction.min_increment_shannons));
        const minimum = highest ? (highest + increment > reserve ? highest + increment : reserve) : reserve;
        if (auction.status === 'ACTIVE' && new Date(String(auction.end_at)) > new Date() && amount >= minimum) {
          let refundPaymentHash: string | undefined;
          if (auction.highest_bid_id) {
            await client.query("UPDATE bids SET status = 'CANCEL_PENDING', resolved_at = now() WHERE id = $1", [auction.highest_bid_id]);
            const oldInvoice = await client.query<Row>('SELECT id, payment_hash FROM hold_invoices WHERE bid_id = $1', [auction.highest_bid_id]);
            await client.query(`INSERT INTO settlement_jobs (auction_id, job_type, target_invoice_id, dedupe_key)
              VALUES ($1, 'CANCEL_OUTBID', $2, $3) ON CONFLICT (dedupe_key) DO NOTHING`,
              [auctionId, oldInvoice.rows[0].id, `cancel-outbid:${auction.highest_bid_id}`]);
            refundPaymentHash = String(oldInvoice.rows[0].payment_hash);
          }
          await client.query("UPDATE bids SET status = 'LOCKED_HIGHEST', locked_at = now() WHERE id = $1", [bidId]);
          await client.query('UPDATE auctions SET highest_bid_id = $1, highest_amount_shannons = $2 WHERE id = $3',
            [bidId, amount.toString(), auctionId]);
          await client.query(`INSERT INTO auction_events (auction_id, event_type, actor_id, payload)
            VALUES ($1, 'BID_LOCKED', $2, $3)`, [auctionId, eventActorId, JSON.stringify({ bidId, amountShannons: amount.toString() })]);
          return { auctionId, status: 'LOCKED_HIGHEST', changed: true, event: 'NEW_HIGHEST_BID',
            payload: { bidId, amountShannons: amount.toString() }, refundPaymentHash };
        }
        await client.query("UPDATE bids SET status = 'CANCEL_PENDING', resolved_at = now() WHERE id = $1", [bidId]);
        await client.query(`INSERT INTO settlement_jobs (auction_id, job_type, target_invoice_id, dedupe_key)
          VALUES ($1, 'CANCEL_OUTBID', $2, $3) ON CONFLICT (dedupe_key) DO NOTHING`,
          [auctionId, invoice.id, `cancel-outbid:${bidId}`]);
        await client.query(`INSERT INTO auction_events (auction_id, event_type, actor_id, payload)
          VALUES ($1, 'LATE_BID_CANCEL_PENDING', $2, $3)`, [auctionId, eventActorId, JSON.stringify({ bidId })]);
        return { auctionId, status: 'CANCEL_PENDING', changed: true, event: 'BID_CANCEL_PENDING',
          payload: { bidId }, refundPaymentHash: String(invoice.payment_hash) };
      });
      if ('refundPaymentHash' in result && result.refundPaymentHash) {
        try {
          await holdAdapter.cancelHoldInvoice(String(result.refundPaymentHash));
        } catch (error) {
          app.log.warn({ err: error, paymentHash: result.refundPaymentHash }, 'Immediate Fiber cancel failed; worker will retry');
        }
      }
      if (result.changed && result.event) events.publish(auctionId, result.event, result.payload);
      if (result.changed) await runWorkers?.();
      return result;
  };

  if (config.webhookSecret && !config.webhookSecret.startsWith('replace-with-')) {
    app.post('/api/webhooks/fiber-invoice', { config: { rawBody: true } }, async (request) => {
      const raw = request.rawBody;
      const given = request.headers['x-bidlock-signature'];
      if (!raw || typeof given !== 'string' || !/^sha256=[a-f0-9]{64}$/.test(given)) {
        throw new ApiError(401, 'Invalid webhook signature');
      }
      const expected = createHmac('sha256', config.webhookSecret!).update(raw).digest('hex');
      if (!timingSafeEqual(Buffer.from(given.slice(7), 'hex'), Buffer.from(expected, 'hex'))) {
        throw new ApiError(401, 'Invalid webhook signature');
      }
      const body = z.object({ paymentHash: z.string().min(1),
        status: z.enum(['ACCEPTED', 'SETTLED', 'CANCELLED']) }).parse(request.body);
      if (body.status === 'ACCEPTED') return acceptInvoice(body.paymentHash);
      const initial = await pool.query<Row>(`SELECT i.seller_bond_auction_id, b.auction_id AS bid_auction_id
        FROM hold_invoices i LEFT JOIN bids b ON b.id = i.bid_id WHERE i.payment_hash = $1`, [body.paymentHash]);
      if (!initial.rowCount) throw new ApiError(404, 'Invoice not found');
      const auctionId = String(initial.rows[0].seller_bond_auction_id ?? initial.rows[0].bid_auction_id);
      const changed = await transaction(pool, async (client) => {
        await client.query('SELECT id FROM auctions WHERE id = $1 FOR UPDATE', [auctionId]);
        const result = await client.query<Row>('SELECT * FROM hold_invoices WHERE payment_hash = $1 FOR UPDATE', [body.paymentHash]);
        const invoice = result.rows[0];
        if (invoice.status === body.status) return false;
        if (body.status === 'SETTLED' && invoice.status !== 'ACCEPTED') {
          throw new ApiError(409, 'Unexpected invoice settlement');
        }
        if (body.status === 'CANCELLED' && invoice.status === 'SETTLED') {
          throw new ApiError(409, 'Settled invoice cannot be cancelled');
        }
        await client.query(`UPDATE hold_invoices SET status = $1,
          settled_at = CASE WHEN $1 = 'SETTLED' THEN now() ELSE settled_at END,
          cancelled_at = CASE WHEN $1 = 'CANCELLED' THEN now() ELSE cancelled_at END
          WHERE id = $2`, [body.status, invoice.id]);
        const job = await client.query(`SELECT 1 FROM settlement_jobs
          WHERE target_invoice_id = $1 AND status <> 'DONE' LIMIT 1`, [invoice.id]);
        if (!job.rowCount) {
          await client.query("UPDATE auctions SET status = 'DISPUTED' WHERE id = $1 AND status NOT IN ('CANCELLED','SETTLED')", [auctionId]);
        }
        await client.query(`INSERT INTO auction_events (auction_id, event_type, payload)
          VALUES ($1, 'INVOICE_RECONCILED', $2)`, [auctionId,
          JSON.stringify({ paymentHash: body.paymentHash, status: body.status })]);
        return true;
      });
      if (changed) events.publish(auctionId, 'INVOICE_RECONCILED', { paymentHash: body.paymentHash, status: body.status });
      return { changed };
    });
  }

  const confirmInvoice = async (request: Parameters<typeof userId>[0]) => {
    const actorId = await userId(request);
    const { paymentHash } = invoiceParams.parse(request.params);
    if (config.fiberMode === 'rpc') {
      const liveStatus = await holdAdapter.getInvoiceStatus(paymentHash);
      if (liveStatus !== 'ACCEPTED' && liveStatus !== 'SETTLED') {
        throw new ApiError(409, `Fiber invoice is not paid yet (node status: ${liveStatus ?? 'OPEN'}). Pay the fibt1 invoice via a Fiber node/wallet first.`);
      }
    }
    return acceptInvoice(paymentHash, actorId);
  };
  app.post('/api/invoices/:paymentHash/accept', { preHandler: invoiceLimiter }, confirmInvoice);

  if (config.devMode && ['127.0.0.1', 'localhost', '::1'].includes(config.host)) {
    app.post('/api/dev/invoices/:paymentHash/accept', async (request) => {
      const actorId = await userId(request);
      const { paymentHash } = invoiceParams.parse(request.params);
      return acceptInvoice(paymentHash, actorId);
    });
  }

  app.get('/api/wallet/overview', async (request) => {
    const uid = await userId(request);
    await ensureWalletTransfersTable();

    const pendingTxs = await pool.query<Row>(
      `SELECT id, tx_hash FROM wallet_transfers
       WHERE user_id = $1 AND status = 'PENDING' AND tx_hash IS NOT NULL
       ORDER BY created_at DESC LIMIT 10`,
      [uid],
    );
    await Promise.all(
      pendingTxs.rows.map(async (row) => {
        const committed = await checkCkbTxCommitted(String(row.tx_hash));
        if (committed) {
          await pool.query(
            `UPDATE wallet_transfers SET status = 'CONFIRMED', confirmed_at = now() WHERE id = $1 AND status = 'PENDING'`,
            [row.id],
          );
        }
      }),
    );

    const pendingWithdraws = await pool.query<Row>(
      `SELECT id, payment_hash, created_at FROM wallet_transfers
       WHERE user_id = $1 AND direction = 'WITHDRAW' AND status IN ('PENDING', 'PROCESSING') AND tx_hash IS NULL
       ORDER BY created_at DESC LIMIT 20`,
      [uid],
    );
    await Promise.all(
      pendingWithdraws.rows.map(async (row) => {
        const hash = row.payment_hash ? String(row.payment_hash).replace(/^0x/i, '').toLowerCase() : '';
        if (!hash) {
          await pool.query(`UPDATE wallet_transfers SET status = 'FAILED' WHERE id = $1 AND tx_hash IS NULL`, [row.id]);
          return;
        }
        let live: string | null = null;
        try {
          live = await holdAdapter.getInvoiceStatus(hash);
        } catch {
          live = null;
        }
        const ageMs = Date.now() - new Date(String(row.created_at)).getTime();
        if (live === 'SETTLED' || live === 'ACCEPTED') {
          if (live === 'SETTLED') {
            try {
              await payoutSettledWithdraw(uid, hash);
            } catch {
              /* Leave PENDING so the next overview can retry L1 payout. */
            }
          }
          return;
        }
        if (
          live === 'EXPIRED' ||
          live === 'CANCELLED' ||
          ((live === 'OPEN' || !live) && ageMs > 4 * 60_000)
        ) {
          await pool.query(
            `UPDATE wallet_transfers SET status = 'FAILED' WHERE id = $1 AND status IN ('PENDING', 'PROCESSING') AND tx_hash IS NULL`,
            [row.id],
          );
        }
      }),
    );

    const [activeBidsRes, activeBondsRes, transfersRes, bidEventsRes, bondEventsRes] = await Promise.all([
      pool.query<Row>(
        `SELECT b.id, b.auction_id, b.amount_shannons, b.status, b.created_at, a.title AS auction_title
         FROM bids b
         JOIN auctions a ON a.id = b.auction_id
         WHERE b.bidder_id = $1 AND b.status IN ('LOCKED_HIGHEST', 'PENDING_PAYMENT', 'CANCEL_PENDING')
         ORDER BY b.created_at DESC`,
        [uid],
      ),
      pool.query<Row>(
        `SELECT a.id AS auction_id, a.title AS auction_title, a.seller_bond_amount_shannons AS amount_shannons,
                a.status, a.created_at
         FROM auctions a
         JOIN hold_invoices hi ON hi.seller_bond_auction_id = a.id
         WHERE a.seller_id = $1 AND a.status IN ('AWAITING_BOND', 'ACTIVE', 'SETTLING')
           AND hi.status = 'ACCEPTED'
         ORDER BY a.created_at DESC`,
        [uid],
      ),
      pool.query<Row>(
        `SELECT id, direction, amount_shannons, l1_delta_shannons, l2_delta_shannons,
                payment_hash, tx_hash, channel_id, status, created_at, confirmed_at
         FROM wallet_transfers
         WHERE user_id = $1
         ORDER BY created_at DESC LIMIT 100`,
        [uid],
      ),
      pool.query<Row>(
        `SELECT b.id, b.auction_id, b.amount_shannons, b.status, b.created_at, b.resolved_at,
                a.title AS auction_title, a.settlement_tx_hash
         FROM bids b
         JOIN auctions a ON a.id = b.auction_id
         WHERE b.bidder_id = $1 AND b.status IN ('LOCKED_HIGHEST', 'OUTBID_REFUNDED', 'SETTLED_WINNER', 'CANCEL_PENDING')
         ORDER BY b.created_at DESC LIMIT 100`,
        [uid],
      ),
      pool.query<Row>(
        `SELECT a.id AS auction_id, a.title AS auction_title, a.seller_bond_amount_shannons AS amount_shannons,
                a.status, a.created_at, a.settlement_tx_hash, hi.status AS invoice_status
         FROM auctions a
         JOIN hold_invoices hi ON hi.seller_bond_auction_id = a.id
         WHERE a.seller_id = $1 AND hi.status IN ('ACCEPTED', 'CANCELLED', 'SETTLED')
         ORDER BY a.created_at DESC LIMIT 100`,
        [uid],
      ),
    ]);

    let lockedInBids = 0n;
    for (const r of activeBidsRes.rows) lockedInBids += BigInt(String(r.amount_shannons));
    let lockedInBonds = 0n;
    for (const r of activeBondsRes.rows) lockedInBonds += BigInt(String(r.amount_shannons));

    type HistoryItem = {
      id: string;
      kind: 'DEPOSIT' | 'WITHDRAW' | 'BID_LOCK' | 'BID_REFUND' | 'BID_SETTLE' | 'BOND_LOCK' | 'BOND_RELEASE';
      title: string;
      subtitle: string;
      l1DeltaShannons: string;
      l2DeltaShannons: string;
      status: 'PENDING' | 'CONFIRMED' | 'FAILED';
      txHash: string | null;
      channelId: string | null;
      auctionId: string | null;
      createdAt: string;
    };

    const history: HistoryItem[] = [];
    for (const t of transfersRes.rows) {
      const dir = String(t.direction) === 'WITHDRAW' ? 'WITHDRAW' : 'DEPOSIT';
      const rowStatus = String(t.status);
      const confirmed = rowStatus === 'CONFIRMED';
      const failed = rowStatus === 'FAILED';
      const amountCkb = Number(BigInt(String(t.amount_shannons || '0'))) / 100_000_000;
      history.push({
        id: `tx-${t.id}`,
        kind: dir,
        title: dir === 'DEPOSIT' ? 'Deposit L1 to Fiber L2' : 'Withdraw Fiber L2 to L1',
        subtitle: failed
          ? `Invoice ${amountCkb.toLocaleString()} CKB was not paid on Fiber (route/liquidity). No L1 credit.`
          : t.channel_id
            ? `Channel ${String(t.channel_id).slice(0, 10)}...`
            : 'Coordinator L2-L1 Swap',
        l1DeltaShannons: confirmed ? String(t.l1_delta_shannons) : '0',
        l2DeltaShannons: confirmed ? String(t.l2_delta_shannons) : '0',
        status: confirmed ? 'CONFIRMED' : failed ? 'FAILED' : 'PENDING',
        txHash: t.tx_hash ? String(t.tx_hash) : null,
        channelId: t.channel_id ? String(t.channel_id) : null,
        auctionId: null,
        createdAt: new Date(String(t.created_at)).toISOString(),
      });
    }

    for (const b of bidEventsRes.rows) {
      const amt = String(b.amount_shannons);
      const st = String(b.status);
      const title = String(b.auction_title);
      if (st === 'LOCKED_HIGHEST' || st === 'CANCEL_PENDING') {
        history.push({
          id: `bid-lock-${b.id}`,
          kind: 'BID_LOCK',
          title: `Bid Locked: ${title}`,
          subtitle: st === 'CANCEL_PENDING' ? 'Refunding to L2...' : 'Active Top 1 Hold',
          l1DeltaShannons: '0',
          l2DeltaShannons: `-${amt}`,
          status: st === 'CANCEL_PENDING' ? 'PENDING' : 'CONFIRMED',
          txHash: null,
          channelId: null,
          auctionId: String(b.auction_id),
          createdAt: new Date(String(b.created_at)).toISOString(),
        });
      } else if (st === 'OUTBID_REFUNDED') {
        history.push({
          id: `bid-refund-${b.id}`,
          kind: 'BID_REFUND',
          title: `Outbid Refunded: ${title}`,
          subtitle: 'Hold cancelled back to L2',
          l1DeltaShannons: '0',
          l2DeltaShannons: `+${amt}`,
          status: 'CONFIRMED',
          txHash: null,
          channelId: null,
          auctionId: String(b.auction_id),
          createdAt: new Date(String(b.resolved_at ?? b.created_at)).toISOString(),
        });
      } else if (st === 'SETTLED_WINNER') {
        history.push({
          id: `bid-settle-${b.id}`,
          kind: 'BID_SETTLE',
          title: `Auction Won: ${title}`,
          subtitle: 'Settled to seller on CKB L1',
          l1DeltaShannons: '0',
          l2DeltaShannons: `-${amt}`,
          status: 'CONFIRMED',
          txHash: b.settlement_tx_hash ? String(b.settlement_tx_hash) : null,
          channelId: null,
          auctionId: String(b.auction_id),
          createdAt: new Date(String(b.resolved_at ?? b.created_at)).toISOString(),
        });
      }
    }

    for (const r of bondEventsRes.rows) {
      const amt = String(r.amount_shannons);
      const invSt = String(r.invoice_status);
      const title = String(r.auction_title);
      if (invSt === 'ACCEPTED') {
        history.push({
          id: `bond-lock-${r.auction_id}`,
          kind: 'BOND_LOCK',
          title: `Seller Bond Locked: ${title}`,
          subtitle: 'Held until auction closes',
          l1DeltaShannons: '0',
          l2DeltaShannons: `-${amt}`,
          status: 'CONFIRMED',
          txHash: null,
          channelId: null,
          auctionId: String(r.auction_id),
          createdAt: new Date(String(r.created_at)).toISOString(),
        });
      } else if (invSt === 'CANCELLED') {
        history.push({
          id: `bond-release-${r.auction_id}`,
          kind: 'BOND_RELEASE',
          title: `Seller Bond Released: ${title}`,
          subtitle: 'Returned 100% to Spendable L2',
          l1DeltaShannons: '0',
          l2DeltaShannons: `+${amt}`,
          status: 'CONFIRMED',
          txHash: r.settlement_tx_hash ? String(r.settlement_tx_hash) : null,
          channelId: null,
          auctionId: String(r.auction_id),
          createdAt: new Date(String(r.created_at)).toISOString(),
        });
      }
    }

    history.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    return {
      lockedInBidsShannons: lockedInBids.toString(),
      lockedInBondsShannons: lockedInBonds.toString(),
      activeBidLocks: activeBidsRes.rows.map((r) => ({
        bidId: r.id,
        auctionId: r.auction_id,
        auctionTitle: r.auction_title,
        amountShannons: r.amount_shannons,
        status: r.status,
      })),
      activeBondLocks: activeBondsRes.rows.map((r) => ({
        auctionId: r.auction_id,
        auctionTitle: r.auction_title,
        amountShannons: r.amount_shannons,
        status: r.status,
      })),
      history: history.slice(0, 100),
    };
  });

  app.post('/api/wallet/deposits', { preHandler: invoiceLimiter }, async (request) => {
    const uid = await userId(request);
    await ensureWalletTransfersTable();
    const body = z.object({
      amountShannons: amountSchema,
      l2CreditedShannons: amountSchema,
      txHash: z.string().regex(/^0x[a-fA-F0-9]{64}$/),
      channelId: z.string().min(4).max(100),
    }).parse(request.body);
    const l1Delta = -BigInt(body.amountShannons);
    const committed = await checkCkbTxCommitted(body.txHash);
    const status = committed ? 'CONFIRMED' : 'PENDING';
    const res = await pool.query<Row>(
      `INSERT INTO wallet_transfers (user_id, direction, amount_shannons, l1_delta_shannons, l2_delta_shannons, tx_hash, channel_id, status, confirmed_at)
       VALUES ($1, 'DEPOSIT', $2, $3, $4, $5, $6, $7, CASE WHEN $7 = 'CONFIRMED' THEN now() ELSE NULL END)
       RETURNING id, status`,
      [uid, body.amountShannons, l1Delta.toString(), body.l2CreditedShannons, body.txHash, body.channelId, status],
    );
    return { id: res.rows[0].id, status: res.rows[0].status };
  });

  app.post('/api/wallet/withdraw/request', { preHandler: invoiceLimiter }, async (request) => {
    const uid = await userId(request);
    await ensureWalletTransfersTable();
    if (!holdAdapter.createRegularInvoice || !settlementAdapter?.sendL1Transfer) {
      throw new ApiError(503, 'L2-to-L1 instant withdraw is only available when Fiber RPC and CKB L1 settlement are enabled');
    }
    const body = z.object({ amountShannons: amountSchema }).parse(request.body);
    const amount = parseAmount(body.amountShannons);
    if (amount < 10_000_000_000n) {
      throw new ApiError(400, 'Minimum L2-to-L1 withdraw is 100 CKB (CKB L1 cell capacity floor)');
    }
    const expiresAt = new Date(Date.now() + 3 * 60_000);
    const inv = await holdAdapter.createRegularInvoice(amount, `bidlock-withdraw:${uid}`, expiresAt);
    await pool.query(
      `INSERT INTO wallet_transfers (user_id, direction, amount_shannons, l1_delta_shannons, l2_delta_shannons, payment_hash, status)
       VALUES ($1, 'WITHDRAW', $2, $2, $3, $4, 'PENDING')`,
      [uid, amount.toString(), (-amount).toString(), inv.paymentHash],
    );
    return { paymentHash: inv.paymentHash, paymentRequest: inv.paymentRequest };
  });

  app.post('/api/wallet/withdraw/complete', { preHandler: invoiceLimiter }, async (request) => {
    const uid = await userId(request);
    await ensureWalletTransfersTable();
    const body = z.object({ paymentHash: z.string().regex(/^(0x)?[a-fA-F0-9]{64}$/) }).parse(request.body);
    const cleanHash = body.paymentHash.replace(/^0x/i, '').toLowerCase();

    let liveStatus = await holdAdapter.getInvoiceStatus(cleanHash);
    for (let i = 0; i < 20 && (liveStatus === 'ACCEPTED' || liveStatus === 'OPEN'); i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 400));
      liveStatus = await holdAdapter.getInvoiceStatus(cleanHash);
    }
    if (liveStatus !== 'SETTLED') {
      if (liveStatus === 'ACCEPTED') {
        throw new ApiError(
          409,
          'Fiber received the withdraw (ACCEPTED) and is still settling to Paid. Wait a few seconds and Sync Balances — do not pay again.',
        );
      }
      throw new ApiError(409, `L2 withdraw invoice not paid yet (status: ${liveStatus ?? 'OPEN'}).`);
    }

    return payoutSettledWithdraw(uid, cleanHash);
  });

  app.get('/ws/auctions/:id', { websocket: true }, (socket, request) => {
    const parsed = idParams.safeParse(request.params);
    if (!parsed.success) { socket.close(1008, 'Invalid auction ID'); return; }
    events.add(parsed.data.id, socket);
    socket.send(JSON.stringify({ type: 'CONNECTED', auctionId: parsed.data.id }));
  });
}
