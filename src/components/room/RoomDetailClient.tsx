'use client';

import React from 'react';
import type { AuctionRoom } from '@/types/auction';
import { RoomHeader } from './RoomHeader';
import { BidConsole } from './BidConsole';
import { BidStream } from './BidStream';
import { SettlementInspector } from './SettlementInspector';

interface RoomDetailClientProps {
  room: AuctionRoom;
}

export function RoomDetailClient({ room }: RoomDetailClientProps) {
  return (
    <section className="section shell room-detail-section">
      <RoomHeader room={room} />
      <div className="room-detail-grid">
        <div className="room-detail-left">
          <BidConsole room={room} currentBidCkb={room.currentBidCkb} />
          <SettlementInspector room={room} currentBidCkb={room.currentBidCkb} />
        </div>
        <div className="room-detail-right">
          <BidStream bids={room.bids} />
        </div>
      </div>
    </section>
  );
}
