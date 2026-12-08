export const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL ?? 'http://127.0.0.1:4000';

export type ApiAuction = {
  id: string; sellerId: string; title: string; description: string;
  imageUrl: string | null; assetReference: string | null; category: string | null;
  communityHost: string | null; featuredPinned: boolean;
  reserveAmountShannons: string; minIncrementShannons: string;
  sellerBondAmountShannons: string; highestBidId: string | null;
  highestAmountShannons: string; feeBps: number;
  status: 'DRAFT' | 'AWAITING_BOND' | 'ACTIVE' | 'SETTLING' | 'SETTLED' | 'CANCELLED' | 'DISPUTED';
  startAt: string; endAt: string; settlementTxHash: string | null; createdAt: string;
};

export type ApiBid = {
  id: string; auctionId: string; bidderId: string; amountShannons: string;
  status: string; createdAt: string; lockedAt: string | null; resolvedAt: string | null;
};

export type ApiInvoice = {
  paymentHash: string; paymentRequest: string;
  paymentDeadlineAt: string; holdExpiresAt: string;
};

export async function api<T>(path: string, options: { method?: string; token?: string | null; body?: unknown } = {}): Promise<T> {
  const response = await fetch(`${BACKEND_URL}${path}`, {
    method: options.method ?? 'GET',
    headers: {
      ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    cache: 'no-store',
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error ?? `API request failed (${response.status})`);
  return data as T;
}

export function ckbToShannons(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Invalid CKB amount');
  return BigInt(Math.round(amount * 100_000_000)).toString();
}

export function shannonsToCkb(amount: string): number {
  return Number(BigInt(amount)) / 100_000_000;
}

export function wsUrl(auctionId: string): string {
  return `${BACKEND_URL.replace(/^http/, 'ws')}/ws/auctions/${auctionId}`;
}
