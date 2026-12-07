import type { WalletProviderOption } from '@/types/auction';

export const PROOF_POINTS = [
  { value: '0 CKB', label: 'L1 gas per off-chain bid' },
  { value: '<50ms', label: 'Instant outbid liquidity release' },
  { value: '2.0%', label: 'Success-based settlement fee' },
  { value: '20%', label: 'Community admin referral split' },
  { value: '>90%', label: 'Winner settlement SLA target' },
  { value: '$0.02', label: 'Estimated CKB L1 anchor cost' },
];

export const ARCHITECTURE_PILLARS = [
  {
    number: '01',
    title: 'Seller Bond Hold Invoice',
    description:
      'Sellers lock an upfront bond via Fiber hold invoice before activating any room, preventing phantom listings and post-auction non-delivery.',
    tools: ['new_invoice', 'BOND_LOCKED', 'Seller SLA', 'Pre-flight'],
  },
  {
    number: '02',
    title: 'Zero-Gas Off-Chain Bidding',
    description:
      'Bidders submit conditional Fiber hold invoices (H_A, H_B) instead of waiting on L1 blocks, keeping bidding sub-second with zero gas per bid.',
    tools: ['Hold Invoice', 'WebSocket', '0 CKB Gas', 'TTL Buffer'],
  },
  {
    number: '03',
    title: 'Instant Outbid Cancellation',
    description:
      'As soon as Bidder B locks a higher hold invoice, the coordinator fires cancel_invoice on H_A so Bidder A recovers liquidity immediately.',
    tools: ['cancel_invoice', '<50ms Refund', 'Non-Custodial', 'Liquidity Reuse'],
  },
  {
    number: '04',
    title: 'CKB L1 Final State Anchor',
    description:
      'When the auction countdown ends, only the winning hold invoice settles via settle_invoice and anchors final ownership and payout proofs on CKB L1.',
    tools: ['settle_invoice', '@ckb-ccc/core', 'Spore DOB', 'Meepo L1'],
  },
];

export const ROADMAP_PHASES = [
  {
    marker: 'Phase 01',
    phase: 'Hackathon MVP',
    timeline: 'Current Milestone',
    note: 'End-to-end auction rooms running on Fiber hold invoices, deterministic coordinator transitions (locked -> outbid/cancelled -> settled), and CKB L1 final state anchoring.',
    deliverables: ['Fiber Hold Invoice Bidding', 'Instant Outbid Refund', 'CKB L1 Settlement Anchor'],
  },
  {
    marker: 'Phase 02',
    phase: 'Closed Beta',
    timeline: 'Months 1 - 2',
    note: 'Activate Discord & Telegram room alert bots, onboard 20+ community pilot rooms, and turn on the 20% admin referral split while measuring live PMF habits.',
    deliverables: ['Discord & TG Bot Alerts', '20+ Community Pilot Rooms', '20% Admin Referral Split'],
  },
  {
    marker: 'Phase 03',
    phase: 'Public Launch',
    timeline: 'Months 3 - 4',
    note: 'Ship Pro Seller dashboards ($19/mo), Featured Room discovery slots ($5-$15/room), and multi-asset CKB support with open webhook integrations.',
    deliverables: ['Pro Seller Plan ($19/mo)', 'Featured Room Discovery', 'Multi-Asset CKB Support'],
  },
];

export const REVENUE_STREAMS = [
  {
    category: 'Core Transaction Fee',
    source: 'Settled Volume',
    title: '2.0% Success-Based Settlement Fee',
    description:
      'Charged strictly when an auction completes and settles on CKB/Fiber, backed by a $0.50 minimum fee floor for micro-rooms.',
    badge: 'Min $0.50 floor',
  },
  {
    category: 'Community Growth',
    source: 'Admin Incentive',
    title: '20% Admin Referral Split',
    description:
      'Community admins and Discord/Telegram moderators earn 20% of the settlement fee on every room they bring onto BidLock.',
    badge: 'Zero token subsidies',
  },
  {
    category: 'Host SaaS',
    source: 'Monthly Plan',
    title: 'Pro Seller & Host Plan ($19/mo)',
    description:
      'Recurring SaaS tooling for high-frequency hosts featuring custom room branding, CSV bid analytics, and priority webhook alerts.',
    badge: 'Recurring SaaS',
  },
  {
    category: 'Discovery Boost',
    source: 'Pinned Placement',
    title: 'Featured Room Placement ($5-$15/room)',
    description:
      'Optional flat-rate visibility boost that pins an active room at the top of the /rooms directory to capture immediate bidder liquidity.',
    badge: 'High-margin boost',
  },
];

export const PMF_TARGETS = [
  { metric: 'Winner Settlement Rate', target: '> 90%', note: 'Won auctions settled within SLA' },
  { metric: 'Repeat Weekly Rooms', target: '> 40%', note: 'Hosts opening 2+ rooms/week' },
  { metric: 'Outbid Liquidity Reuse', target: '> 35%', note: 'Re-bid within 24h after refund' },
];

export const WALLET_OPTIONS: WalletProviderOption[] = [
  {
    id: 'joyid',
    name: 'JoyID Passkey',
    tag: 'Recommended',
    description: 'Biometric CKB L1 & CoTA/Spore passkey signer with zero seed phrase friction.',
    mockAddress: 'ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsq2f8k9a',
  },
  {
    id: 'metamask-ckb',
    name: 'MetaMask via @ckb-ccc/core',
    tag: 'EVM Bridge',
    description: 'Sign CKB transactions and room anchor proofs through CCC wallet adapter.',
    mockAddress: 'ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsq9m4p2c',
  },
  {
    id: 'okx',
    name: 'OKX Web3 Wallet',
    tag: 'Multi-Chain',
    description: 'Connect CKB address directly for seller bond verification and L1 claims.',
    mockAddress: 'ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsq7x1r5e',
  },
  {
    id: 'fiber-rpc',
    name: 'Fiber Local Node RPC',
    tag: 'Channel Native',
    description: 'Pair local Fiber node pubkey for direct zero-hop hold invoice settlement.',
    mockAddress: 'fibt1node0peer7742coordinator9a8b1c2d3e4f5',
  },
];

export const COORDINATOR_PEER_URI = 'fiber://bidlock-coord.testnet.ckb.dev:8228';
export const VALIDATION_SHEET_URL =
  'https://docs.google.com/spreadsheets/d/1xlpbtiGfS-wyUy80cNxkBMIaCErA0DN-swiZmZxt9hA/edit?usp=drivesdk';
