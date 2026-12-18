# BidLock

**Fiber-speed auctions. CKB finality.**

BidLock is a live auction protocol for Nervos CKB. Sellers list physical or digital goods; bidders compete off-chain with Fiber hold invoices (zero Layer-1 gas). An outbid cancels the previous hold immediately so the loser reuses the same L2 deposit. Only the winner settles, then the result is anchored on CKB.

Built for collectors and Discord / Telegram sellers who cannot pay L1 gas on every bid.

| | |
| --- | --- |
| **Live app** | [bidlock.dpaii.id.vn](https://bidlock.dpaii.id.vn) |
| **Demo video** | [youtu.be/7pqHei9U6Cw](https://youtu.be/7pqHei9U6Cw) |
| **Pitch deck** | [Canva - BidLock](https://www.canva.com/design/DAHeGKfwr-M/LS57YelR_idNmWjFab1hjQ/view?utm_content=DAHeGKfwr-M&utm_campaign=designshare&utm_medium=link2&utm_source=uniquelinks&utlId=h0b8e2c0e0a) |
| **Network** | CKB Pudge testnet · Fiber RPC · in-browser `fiber-wasm` |
| **Health** | `GET https://bidlock.dpaii.id.vn/api/health` → `{ "fiber": "rpc", "settlement": "ckb" }` |

CKBoost / Nervos Fiber Quest 3.

---

## Why Fiber

| Step | Fiber primitive | What the user sees |
| --- | --- | --- |
| Open liquidity | Channel open (≈100 CKB one-time reserve, not per bid) | `/funds` - L1 deposit, spendable L2 |
| Seller bond | `new_invoice` hold | Room goes live after the bond locks |
| Bid | `new_invoice` hold, 0 L1 gas | Lock bid & pay via Fiber |
| Outbid | `cancel_invoice` on the previous hold | **OUTBID (REFUNDED)** - same L2, bid again |
| Close | `settle_invoice` on the winner | CKB L1 escrow + explorer hash |

Coordinator + browser node: not a click dummy. The demo video walks one full two-bidder room on Pudge.

---

## Architecture

```mermaid
sequenceDiagram
    autonumber
    actor Seller
    participant Coord as BidLock Coordinator
    actor BidA as Bidder A
    actor BidB as Bidder B
    participant Fiber as Fiber Network
    participant CKB as CKB L1

    Seller->>Fiber: Seller bond hold invoice
    Coord-->>Seller: Room live
    BidA->>Fiber: Hold invoice H_A (0 L1 gas)
    Coord-->>BidA: Leading
    BidB->>Fiber: Higher hold invoice H_B
    Coord->>Fiber: cancel_invoice H_A
    Coord-->>BidA: Refunded - reuse same L2
    Note over Coord: Timer ends
    Coord->>Fiber: settle_invoice H_B
    Coord->>CKB: Anchor settlement + 7-day escrow
```

Off-chain speed, on-chain finality. Funds stay in the bidder’s Fiber channel until a hold locks; they are never custodied by BidLock.

---

## Product

| Route | Live today |
| --- | --- |
| [`/`](https://bidlock.dpaii.id.vn) | Protocol story, economics, hold-invoice simulator |
| [`/funds`](https://bidlock.dpaii.id.vn/funds) | CCC login, L1 ↔ Fiber L2, spendable vs channel reserve |
| [`/create`](https://bidlock.dpaii.id.vn/create) | Asset (physical + digital: Spore NFT, node pass, OTC), bidding, boost, seller bond |
| [`/rooms`](https://bidlock.dpaii.id.vn/rooms) | Live directory - **create a room**; landing showcase cards can be preview |
| [`/rooms/[id]`](https://bidlock.dpaii.id.vn/rooms) | Live bids, instant refunds, L1 escrow, in-app handoff, explorer tx |
| [`/dashboard`](https://bidlock.dpaii.id.vn/dashboard) | Seller inventory from Neon |

**Shipped:** CCC wallets, `fiber-wasm` light node, Fiber hold invoices, instant outbid refunds, CKB L1 settlement memo, 7-day delivery escrow, physical handoff thread.

**Not shipped (UI / copy only):** Discord/Telegram bots, 20% host split payouts, Pro $19/mo, paid Featured Pin. L2 → L1 withdraw is still unreliable - omitted from the demo video.

---

## Stack

- **App:** Next.js 16, React 19, TypeScript
- **Coordinator:** Fastify, Neon Postgres
- **Wallets:** `@ckb-ccc/core` (MetaMask, JoyID, OKX, …)
- **Fiber:** in-browser `fiber-wasm` + node RPC (`new_invoice`, `cancel_invoice`, `settle_invoice`)
- **Settlement:** CKB Pudge L1

---

## Try it

1. Open the [live app](https://bidlock.dpaii.id.vn) in Chrome/Edge (desktop).
2. Sign in on **Funds**. Deposit testnet CKB (e.g. 1000). Wait until the Fiber channel is **Ready**. Spendable L2 = deposit minus ~100 CKB reserve.
3. **Create room** → lock the seller bond.
4. Bid from a second wallet above the required next bid. The first wallet should show **OUTBID (REFUNDED)** and can bid again on the same L2.
5. After close: confirm delivery (physical) or skip shipping (digital), then **Inspect CKB Testnet Tx**.

Need Pudge CKB. First channel open takes about 20–40 seconds. If **Max** errors, type the withdrawable amount shown on the page.

Watch the [demo](https://youtu.be/7pqHei9U6Cw) if you only have time for one pass.

---

## Local development

```bash
npm install
npm run dev
```

Coordinator (second terminal):

```bash
cd backend
npm ci
npm run db:migrate
npm run dev
```

Copy `backend/.env.example` → `backend/.env`. See [backend/README.md](backend/README.md). Set `FIBER_RPC_URL` and `CKB_PRIVATE_KEY` for live Fiber / CKB (otherwise adapters stay mock). UI: [http://localhost:3000](http://localhost:3000).

---

## Links

- App: https://bidlock.dpaii.id.vn
- Video: https://youtu.be/7pqHei9U6Cw
- Pitch: https://www.canva.com/design/DAHeGKfwr-M/LS57YelR_idNmWjFab1hjQ/view
- Repo: https://github.com/vantuann205/ckb_hackathon
