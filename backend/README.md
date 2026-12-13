# BidLock database

The coordinator is a Fastify API backed by Neon PostgreSQL. All monetary amounts are integer **shannons** (100,000,000 shannons = 1 CKB). The SQL migration is the schema source of truth. Fiber invoices and CKB anchoring currently use explicit mock adapters.

## Local schema check (no Neon account needed)

```bash
cd backend
npm ci
npm run db:verify
```

`db:verify` runs the migration and key constraint checks in an in-memory PostgreSQL build. It does not create a persistent database.

## Apply to Neon

1. Create a Neon database and copy `.env.example` to `.env` in this folder.
2. Set `DIRECT_URL` to its **direct** PostgreSQL connection string. Set `DATABASE_URL` to the **pooled** connection string for the future API/worker.
3. Run:

```bash
cd backend
npm ci
npm run db:migrate
npm run db:seed
```

Run `npm run db:status` to list tables and applied migrations. Use `db:seed` only on a development database or branch; it inserts demo records.

## Run the coordinator locally

Set `DATABASE_URL` (pooled), `DIRECT_URL` (direct), `JWT_SECRET` (at least 32 characters), and `INVOICE_ENCRYPTION_KEY` (64 random hex characters) in `backend/.env`. The API binds to `127.0.0.1:4000` by default.

```bash
cd backend
npm ci
npm run dev
```

The web UI uses `NEXT_PUBLIC_BACKEND_URL=http://127.0.0.1:4000` by default. Run `npm run dev` separately from the repository root for the UI. The wallet modal offers CCC wallet signing through `/api/auth/nonce` and `/api/auth/verify`. Demo identities use `/api/auth/dev-login`, which is registered only in development on a loopback host.

Useful endpoints: `GET /api/health`, `POST /api/auth/nonce`, `POST /api/auth/verify`, `GET /api/auctions`, `GET /api/auctions/:id`, `POST /api/auctions`, `POST /api/auctions/:id/bids`, `GET /api/dashboard/me`, `POST /api/invoices/:paymentHash/accept`, `GET /api/bids/me`, `GET /api/invoices/:paymentHash/status`, and `WS /ws/auctions/:id`. Protected routes require a bearer JWT. `POST /api/dev/invoices/:paymentHash/accept` remains as a local-only alias for tests.

`/api/auth/verify` accepts `{ walletAddress, nonce, signature }`, where `signature` is the CCC `signMessage` result. The signed message is returned by `/api/auth/nonce`; it includes the configured `CORS_ORIGIN` and a 5-minute nonce. Nonces are consumed once.

Set `FIBER_WEBHOOK_SECRET` to enable `POST /api/webhooks/fiber-invoice`. This is a **BidLock bridge callback**, not a built-in Fiber node webhook. A trusted bridge sends JSON `{ "paymentHash": "...", "status": "ACCEPTED" }` and `x-bidlock-signature: sha256=<HMAC-SHA256 hex of exact request body>`. `SETTLED` and `CANCELLED` callbacks are also accepted for reconciliation. Keep this secret outside source control.

Run `npm run test:e2e` for an isolated in-memory PostgreSQL test of auth, webhook, mock auction lifecycle and failure states. It does not write to Neon. Run `npm run test:neon-concurrency` for a direct Neon row-lock check in a randomly named temporary schema that the script removes afterward. Run `npm run typecheck` to check TypeScript.

Set `FIBER_RPC_URL` (and optional `FIBER_RPC_TOKEN`) to switch hold invoices to a Fiber node (`new_invoice` / `cancel_invoice` / `settle_invoice`). Set `CKB_PRIVATE_KEY` plus `CKB_NETWORK=testnet` to broadcast a tiny CKB L1 memo tx when an auction settles. Without those env vars the coordinator still uses mock invoices and `mock_` hashes. `GET /api/health` reports `{ fiber, settlement }` as `rpc`/`ckb` or `mock`. The seller dashboard reads Neon; showcase rooms remain preview data. Referral payouts and Pro subscriptions are not implemented.

Dependency audit currently reports four high-severity advisories in the transitive `@joyid/common` / `abitype` / Zod dependency chain used by CCC. npm's suggested fix downgrades CCC across a major version, so this needs an upstream-compatible update before a production release.

`db:migrate` records SHA-256 checksums in `schema_migrations`, skips previously applied migrations, and refuses an edited applied migration. Add a new numbered `.sql` file for future schema changes. `db:seed` adds a seller, bidder, and draft auction; it creates no fake accepted invoice and is safe to run twice.

The six application tables are `users`, `auctions`, `bids`, `hold_invoices`, `auction_events`, and `settlement_jobs`. The extra `schema_migrations` table tracks deploys.

## Rules for the API implementation

- Create a bid and its invoice in one transaction. On invoice acceptance, lock the auction row with `SELECT ... FOR UPDATE`, recheck price and end time, then update the highest bid.
- Mark an outbid bid `CANCEL_PENDING` and insert a `CANCEL_OUTBID` job in that same transaction. Mark it `OUTBID_REFUNDED` only after invoice cancellation succeeds. Use `dedupe_key` to make retries safe.
- `payment_deadline_at` is the window to accept an invoice. `hold_expires_at` must cover the auction end and settlement buffer for a winning bid. The Fiber adapter must enforce that policy when integrated.
- Store only AES-GCM ciphertext in `preimage_ciphertext`. Keep the encryption key outside the database. Do not log or return plaintext preimages.
- The schema records fee basis points and settlement results, but does not itself transfer seller payout or protocol fees. That requires a settlement adapter design before real funds are used.
