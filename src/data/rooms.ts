import type { AuctionRoom } from '@/types/auction';

export { CKB_USD_RATE } from '@/utils/format';

export const AUCTION_ROOMS: AuctionRoom[] = [];

export function getRoomBySlug(slug: string): AuctionRoom | undefined {
  return AUCTION_ROOMS.find((room) => room.slug === slug);
}
