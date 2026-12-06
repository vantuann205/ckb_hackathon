import React from 'react';
import type { AuctionRoom } from '@/types/auction';
import { formatCkb, formatCountdown, formatUsd, ckbToUsd } from '@/utils/format';

interface AuctionCardVisualProps {
  room: AuctionRoom;
}

export function AuctionCardVisual({ room }: AuctionCardVisualProps) {
  const topThreeBids = room.bids.slice(0, 3);

  return (
    <div className="project-visual visual-rag" aria-hidden="true">
      <div className="visual-head">
        <span>room/{room.slug}</span>
        <i>{room.status === 'SETTLED' ? 'SETTLED' : formatCountdown(room.remainingSeconds)}</i>
      </div>
      <div className="rag-query">
        <span>
          {formatCkb(room.currentBidCkb)} ({formatUsd(ckbToUsd(room.currentBidCkb))})
        </span>
        <b>{room.sellerBondCkb} CKB Bond</b>
      </div>
      <div className="rag-results">
        {topThreeBids.map((bid, idx) => (
          <div key={bid.id}>
            <i>0{idx + 1}</i>
            <span>
              <b>
                {bid.bidder} · {formatCkb(bid.amountCkb)}
              </b>
              <small>
                {bid.state === 'HOLD_LOCKED'
                  ? `Hold Locked · ${bid.latencyMs}ms`
                  : bid.state === 'OUTBID_CANCELLED'
                    ? `Outbid · Cancelled in ${bid.latencyMs}ms`
                    : bid.state === 'SETTLED_L1'
                      ? 'Settled on CKB L1'
                      : 'Seller Bond Verified'}
              </small>
            </span>
          </div>
        ))}
      </div>
      <div className="rag-score">
        <span>{room.communityHost}</span>
        <strong>{room.referralSplitPct}% Split</strong>
      </div>
    </div>
  );
}
