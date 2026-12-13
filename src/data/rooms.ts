import type { AuctionRoom } from '@/types/auction';

export const CKB_USD_RATE = 0.012;

export const AUCTION_ROOMS: AuctionRoom[] = [];

export function getRoomBySlug(slug: string): AuctionRoom | undefined {
  return AUCTION_ROOMS.find((room) => room.slug === slug);
}
