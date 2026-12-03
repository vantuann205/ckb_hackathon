export type InvoiceState = 'HOLD_LOCKED' | 'OUTBID_CANCELLED' | 'SETTLED_L1' | 'BOND_LOCKED';

export type RoomStatus = 'LIVE' | 'ENDING_SOON' | 'SETTLED';

export type RoomCategory = 'Spore NFT' | 'Node Pass' | 'Collectibles' | 'OTC Bundle';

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

export interface WalletProviderOption {
  id: 'joyid' | 'metamask-ckb' | 'okx' | 'fiber-rpc';
  name: string;
  tag: string;
  description: string;
  mockAddress: string;
}

export interface FeeBreakdown {
  winningBidUsd: number;
  grossFeeUsd: number;
  appliedFloor: boolean;
  adminShareUsd: number;
  protocolNetUsd: number;
  infraCostUsd: number;
}
