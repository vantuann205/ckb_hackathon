'use client';

import React, { useState } from 'react';
import type { AuctionRoom, HoldInvoiceBid } from '@/types/auction';
import { ckbToUsd } from '@/utils/format';
import { RoomHeader } from './RoomHeader';
import { BidConsole } from './BidConsole';
import { BidStream } from './BidStream';
import { SettlementInspector } from './SettlementInspector';

interface RoomDetailClientProps {
  room: AuctionRoom;
}

export function RoomDetailClient({ room }: RoomDetailClientProps) {
  const [bids, setBids] = useState<HoldInvoiceBid[]>(room.bids);
  const [currentBidCkb, setCurrentBidCkb] = useState<number>(room.currentBidCkb);

  const handleSimulateHoldBid = (amountCkb: number, bidderLabel: string, invoiceHash: string) => {
    const now = new Date();
    const ts = now.toTimeString().slice(0, 8);
    const newBid: HoldInvoiceBid = {
      id: `bid-${Date.now()}`,
      bidder: bidderLabel,
      amountCkb,
      amountUsd: ckbToUsd(amountCkb),
      invoiceHash,
      paymentHash: `0x${Math.random().toString(16).slice(2, 6)}...${Math.random().toString(16).slice(2, 6)}`,
      state: 'HOLD_LOCKED',
      latencyMs: 36,
      timestamp: ts,
    };

    setBids((prev) => [
      newBid,
      ...prev.map((item) => (item.state === 'HOLD_LOCKED' ? { ...item, state: 'OUTBID_CANCELLED' as const } : item)),
    ]);
    setCurrentBidCkb(amountCkb);
  };

  return (
    <section className="section shell room-detail-section">
      <RoomHeader room={room} />
      <div className="room-detail-grid">
        <div className="room-detail-left">
          <BidConsole room={room} currentBidCkb={currentBidCkb} onSimulateHoldBid={handleSimulateHoldBid} />
          <SettlementInspector room={room} currentBidCkb={currentBidCkb} />
        </div>
        <div className="room-detail-right">
          <BidStream bids={bids} />
        </div>
      </div>
    </section>
  );
}
