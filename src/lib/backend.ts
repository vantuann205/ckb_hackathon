function resolveBackendUrl(): string {
  const configured = process.env.NEXT_PUBLIC_BACKEND_URL?.replace(/\/$/, '');
  if (configured) return configured;
  if (typeof window !== 'undefined') return '';
  return 'http://127.0.0.1:4000';
}

export const BACKEND_URL = resolveBackendUrl();

export type ApiAuction = {
  id: string; sellerId: string; title: string; description: string;
  imageUrl: string | null; images?: string[]; assetReference: string | null; category: string | null;
  communityHost: string | null; featuredPinned: boolean;
  reserveAmountShannons: string; minIncrementShannons: string;
  sellerBondAmountShannons: string; highestBidId: string | null;
  highestAmountShannons: string; feeBps: number;
  status: 'DRAFT' | 'AWAITING_BOND' | 'ACTIVE' | 'SETTLING' | 'SETTLED' | 'CANCELLED' | 'DISPUTED';
  startAt: string; endAt: string; settlementTxHash: string | null; createdAt: string;
  sellerWalletAddress?: string | null;
  winnerId?: string | null;
  sellerContact?: string | null;
  requireDeliveryConfirm?: boolean;
  handoffStatus?: 'PENDING_DELIVERY' | 'SHIPPED' | 'CONFIRMED' | 'AUTO_RELEASED' | 'DISPUTED' | string;
  shippingNote?: string | null;
  sellerNote?: string | null;
  trackingInfo?: string | null;
  bondReleased?: boolean;
  escrowReleaseAt?: string | null;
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
  const method = options.method ?? 'GET';
  const timeoutMs = method === 'GET' ? 15_000 : 45_000;
  const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(timeoutMs)
    : undefined;
  const response = await fetch(`${BACKEND_URL}${path}`, {
    method,
    headers: {
      ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    cache: 'no-store',
    signal,
  });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && options.token && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bidlock:auth-expired'));
  }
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
  const origin = BACKEND_URL || (typeof window === 'undefined'
    ? 'http://127.0.0.1:4000'
    : window.location.origin);
  return `${origin.replace(/^http/, 'ws')}/ws/auctions/${auctionId}`;
}

function decodeJwtPayload(token: string | null): { sub?: unknown; exp?: unknown } | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length < 2) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    return JSON.parse(atob(padded)) as { sub?: unknown; exp?: unknown };
  } catch {
    return null;
  }
}

export function readJwtSubject(token: string | null): string | null {
  const payload = decodeJwtPayload(token);
  return payload && typeof payload.sub === 'string' ? payload.sub : null;
}

export function isJwtExpired(token: string | null): boolean {
  const payload = decodeJwtPayload(token);
  if (!payload || typeof payload.exp !== 'number') return true;
  return payload.exp * 1000 <= Date.now() + 10_000;
}
