# BidLock — Real-Time Fiber Hold-Invoice Auction Rooms on CKB

BidLock separates **high-frequency off-chain bidding** (Fiber Network Hold Invoices) from **verifiable final settlement** (Nervos CKB Layer 1). Sellers lock a bond via hold invoice before room activation, bidders compete with zero L1 gas, and outbid hold invoices are cancelled immediately to free liquidity in real time.

Live app: [https://bidlock.dpaii.id.vn](https://bidlock.dpaii.id.vn)

## Architecture Flow

```mermaid
sequenceDiagram
    autonumber
    actor Seller
    participant Coord as BidLock Coordinator
    actor BidA as Bidder A
    actor BidB as Bidder B
    participant CKB as CKB L1 Settlement

    Seller->>Coord: 1. Lock Seller Bond (Hold Invoice)
    BidA->>Coord: 2. Pay Hold Invoice H_A (0 L1 gas)
    Coord-->>BidA: Bid A Locked on UI
    BidB->>Coord: 3. Pay Higher Hold Invoice H_B
    Coord-->>BidB: Bid B Accepted (New Highest)
    Coord->>BidA: 4. Cancel Hold Invoice H_A (<50ms Refund)
    Note over Coord: 5. Auction Timer Ends
    Coord->>BidB: Settle Winning Hold Invoice H_B
    Coord->>CKB: Anchor Final Auction State & Release Bond
```

## UI Routes Implemented

| Route | Description |
| --- | --- |
| `/` | Protocol showcase, interactive Fiber hold-invoice simulator, unit economics calculator, architecture pillars, and 3-phase roadmap |
| `/rooms` | Filterable auction directory with status tabs (`Live`, `Ending Soon`, `Settled`), category chips, search, and Featured Pin badges |
| `/rooms/[slug]` | Live auction room console with countdown, Seller Bond status, hold-invoice bid flow, real-time bid stream, and CKB L1 proof inspector |
| `/create` | 4-step seller room wizard with sticky live preview card and Seller Bond Hold Invoice confirmation |
| `/dashboard` | Community Host & Moderator studio showing tracked GMV, 20% admin referral split earnings, Discord/Telegram attribution link, and Pro Seller (`$19/mo`) preview |

## Tech Stack

- **Framework:** Next.js 16 (App Router) + React 19 + TypeScript
- **Typography & Design System:** `@fontsource-variable/instrument-sans`, `@fontsource-variable/newsreader`, custom layered editorial CSS tokens (Light & Dark themes)
- **Planned Protocol Integrations (Next Phase):** `@ckb-ccc/core` (CKB L1 wallet & settlement anchor) + Fiber Node RPC (`new_invoice`, `cancel_invoice`, `settle_invoice`)

## Local Setup

```bash
npm install
npm run dev
```

In a second terminal, start the Neon-backed coordinator:

```bash
cd backend
npm ci
npm run db:migrate
npm run dev
```

Configure `backend/.env` as described in [backend/README.md](backend/README.md). The wallet modal uses CCC signed login only. Invoice and CKB settlement adapters still simulate payments until a Fiber node is wired. Newly created rooms appear in the **Live Backend Rooms** section of `/rooms`; the seller dashboard reads Neon. Original showcase rooms remain preview data.

Open [http://localhost:3000](http://localhost:3000) to explore the full UI.
