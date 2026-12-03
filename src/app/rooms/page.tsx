import React from 'react';
import type { Metadata } from 'next';
import { RoomDirectoryClient } from '@/components/RoomDirectoryClient';

export const metadata: Metadata = {
  title: 'Live Auction Rooms — BidLock',
  description: 'Browse active Fiber Network hold-invoice auctions and settled CKB L1 rooms.',
};

export default function RoomsPage() {
  return <RoomDirectoryClient />;
}
