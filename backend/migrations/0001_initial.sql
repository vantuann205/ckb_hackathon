-- Monetary amounts are integer CKB shannons (1 CKB = 100,000,000 shannons).
CREATE TYPE auction_status AS ENUM (
  'DRAFT', 'AWAITING_BOND', 'ACTIVE', 'SETTLING', 'SETTLED', 'CANCELLED', 'DISPUTED'
);
CREATE TYPE bid_status AS ENUM (
  'PENDING_PAYMENT', 'LOCKED_HIGHEST', 'CANCEL_PENDING', 'OUTBID_REFUNDED',
  'SETTLED_WINNER', 'EXPIRED', 'CANCEL_FAILED'
);
CREATE TYPE invoice_status AS ENUM ('OPEN', 'ACCEPTED', 'SETTLED', 'CANCELLED', 'EXPIRED');
CREATE TYPE job_status AS ENUM ('PENDING', 'PROCESSING', 'DONE', 'FAILED');
CREATE TYPE job_type AS ENUM ('CANCEL_OUTBID', 'CANCEL_BOND', 'SETTLE_WINNER', 'ANCHOR_L1');

CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_address TEXT NOT NULL UNIQUE,
  display_name TEXT,
  auth_nonce_hash TEXT,
  auth_nonce_expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT users_nonce_pair CHECK ((auth_nonce_hash IS NULL) = (auth_nonce_expires_at IS NULL))
);

CREATE TABLE auctions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id UUID NOT NULL REFERENCES users(id),
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  description TEXT NOT NULL DEFAULT '',
  image_url TEXT,
  asset_reference TEXT,
  category TEXT,
  community_host TEXT,
  featured_pinned BOOLEAN NOT NULL DEFAULT false,
  reserve_amount_shannons BIGINT NOT NULL CHECK (reserve_amount_shannons > 0),
  min_increment_shannons BIGINT NOT NULL CHECK (min_increment_shannons > 0),
  seller_bond_amount_shannons BIGINT NOT NULL CHECK (seller_bond_amount_shannons > 0),
  highest_bid_id UUID,
  highest_amount_shannons BIGINT NOT NULL DEFAULT 0 CHECK (highest_amount_shannons >= 0),
  fee_bps INTEGER NOT NULL DEFAULT 200 CHECK (fee_bps BETWEEN 0 AND 10000),
  status auction_status NOT NULL DEFAULT 'DRAFT',
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL,
  settlement_tx_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT auctions_time_order CHECK (end_at > start_at),
  CONSTRAINT auctions_highest_pair CHECK ((highest_bid_id IS NULL) = (highest_amount_shannons = 0))
);
CREATE INDEX auctions_status_end_idx ON auctions(status, end_at);
CREATE INDEX auctions_seller_idx ON auctions(seller_id);

CREATE TABLE bids (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auction_id UUID NOT NULL REFERENCES auctions(id),
  bidder_id UUID NOT NULL REFERENCES users(id),
  amount_shannons BIGINT NOT NULL CHECK (amount_shannons > 0),
  status bid_status NOT NULL DEFAULT 'PENDING_PAYMENT',
  idempotency_key TEXT NOT NULL CHECK (length(trim(idempotency_key)) > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  locked_at TIMESTAMPTZ,
  resolved_at TIMESTAMPTZ,
  UNIQUE (bidder_id, idempotency_key),
  UNIQUE (id, auction_id)
);
CREATE INDEX bids_auction_status_idx ON bids(auction_id, status);
CREATE INDEX bids_auction_amount_idx ON bids(auction_id, amount_shannons DESC);
CREATE UNIQUE INDEX bids_one_highest_idx ON bids(auction_id) WHERE status = 'LOCKED_HIGHEST';

-- The composite FK prevents an auction from pointing to a bid in another auction.
ALTER TABLE auctions ADD CONSTRAINT auctions_highest_bid_fk
  FOREIGN KEY (highest_bid_id, id) REFERENCES bids(id, auction_id)
  DEFERRABLE INITIALLY DEFERRED;

CREATE TABLE hold_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_bond_auction_id UUID UNIQUE REFERENCES auctions(id),
  bid_id UUID UNIQUE REFERENCES bids(id),
  payment_hash TEXT NOT NULL UNIQUE,
  payment_request TEXT NOT NULL,
  -- AES-GCM ciphertext; encryption key is never stored in PostgreSQL.
  preimage_ciphertext BYTEA NOT NULL,
  amount_shannons BIGINT NOT NULL CHECK (amount_shannons > 0),
  status invoice_status NOT NULL DEFAULT 'OPEN',
  payment_deadline_at TIMESTAMPTZ NOT NULL,
  hold_expires_at TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ,
  settled_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT invoice_exactly_one_owner CHECK (num_nonnulls(seller_bond_auction_id, bid_id) = 1),
  CONSTRAINT invoice_expiry_order CHECK (hold_expires_at > payment_deadline_at)
);
CREATE INDEX hold_invoices_status_deadline_idx ON hold_invoices(status, payment_deadline_at);
CREATE INDEX hold_invoices_status_expiry_idx ON hold_invoices(status, hold_expires_at);

CREATE TABLE auction_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  auction_id UUID NOT NULL REFERENCES auctions(id),
  event_type TEXT NOT NULL,
  actor_id UUID REFERENCES users(id),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX auction_events_auction_time_idx ON auction_events(auction_id, created_at, id);

CREATE TABLE settlement_jobs (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  auction_id UUID NOT NULL REFERENCES auctions(id),
  job_type job_type NOT NULL,
  target_invoice_id UUID REFERENCES hold_invoices(id),
  dedupe_key TEXT NOT NULL UNIQUE,
  status job_status NOT NULL DEFAULT 'PENDING',
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error TEXT,
  next_retry_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  locked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT jobs_target_required CHECK (
    (job_type = 'ANCHOR_L1' AND target_invoice_id IS NULL)
    OR (job_type <> 'ANCHOR_L1' AND target_invoice_id IS NOT NULL)
  )
);
CREATE INDEX settlement_jobs_poll_idx ON settlement_jobs(next_retry_at, id)
  WHERE status IN ('PENDING', 'FAILED');
CREATE INDEX settlement_jobs_auction_idx ON settlement_jobs(auction_id);

CREATE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;
CREATE TRIGGER users_updated_at BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER auctions_updated_at BEFORE UPDATE ON auctions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER jobs_updated_at BEFORE UPDATE ON settlement_jobs
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE FUNCTION reject_auction_event_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'auction_events is append-only';
END;
$$;
CREATE TRIGGER auction_events_immutable BEFORE UPDATE OR DELETE ON auction_events
  FOR EACH ROW EXECUTE FUNCTION reject_auction_event_change();
