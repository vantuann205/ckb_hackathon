export type InvoiceState = 'HOLD_LOCKED' | 'OUTBID_CANCELLED' | 'SETTLED_L1' | 'BOND_LOCKED';

export type RoomStatus = 'LIVE' | 'ENDING_SOON' | 'SETTLED';

export const REAL_WORLD_CATEGORIES = [
  'Sneakers & Streetwear',
  'Watches & Jewelry',
  'Tech & Hardware',
  'Trading Cards',
  'Art & Antiques',
  'Collectibles',
  'Real-World Goods',
] as const;

export const DIGITAL_CATEGORIES = [
  'Spore NFT',
  'Node Pass',
  'OTC Bundle',
] as const;

export const ROOM_CATEGORIES = [
  ...REAL_WORLD_CATEGORIES,
  ...DIGITAL_CATEGORIES,
  'Other',
] as const;

export type RoomCategory = (typeof ROOM_CATEGORIES)[number];

export type CardAccent = 'teal' | 'violet' | 'orange';

export interface HoldInvoiceBid {
  id: string;
  bidder: string;
  amountCkb: number;
  amountUsd: number;
  invoiceHash: string;
  paymentHash: string;
  state: InvoiceState;
  latencyMs: number;
  timestamp: string;
}

export interface AuctionRoom {
  slug: string;
  index: string;
  title: string;
  subtitle: string;
  category: RoomCategory;
  status: RoomStatus;
  accent: CardAccent;
  featuredPinned: boolean;
  sellerAddress: string;
  sellerBondCkb: number;
  communityHost: string;
  referralSplitPct: number;
  reserveCkb: number;
  currentBidCkb: number;
  minIncrementCkb: number;
  bidCount: number;
  remainingSeconds: number;
  ckbAnchorTx: string;
  fiberChannelId: string;
  assetTypeTag: string;
  stack: string[];
  outcomeSummary: string;
  bids: HoldInvoiceBid[];
}

export interface FeeBreakdown {
  winningBidUsd: number;
  grossFeeUsd: number;
  appliedFloor: boolean;
  adminShareUsd: number;
  protocolNetUsd: number;
  infraCostUsd: number;
}
