import React from 'react';
import type { HoldInvoiceBid, InvoiceState } from '@/types/auction';
import { formatCkb, formatUsd } from '@/utils/format';

interface BidStreamProps {
  bids: HoldInvoiceBid[];
}

const STATE_LABELS: Record<InvoiceState, string> = {
  HOLD_LOCKED: 'HOLD LOCKED',
  OUTBID_CANCELLED: 'OUTBID · REFUNDED',
  SETTLED_L1: 'SETTLED ON CKB',
  BOND_LOCKED: 'SELLER BOND',
};

export function BidStream({ bids }: BidStreamProps) {
  return (
    <div className="bid-stream-card" data-reveal>
      <div className="bid-stream-head">
        <div>
          <span className="section-kicker">Hold Invoice Stream</span>
          <h2>Real-Time State Transitions</h2>
        </div>
        <span className="stream-count-badge">{bids.length} events</span>
      </div>

      <div className="bid-stream-list">
        {bids.map((bid) => (
          <div key={bid.id} className={`bid-stream-row state-${bid.state.toLowerCase()}`}>
            <div className="bid-row-left">
              <strong>
                {bid.bidder} · {formatCkb(bid.amountCkb)}
              </strong>
              <small>
                {bid.timestamp} · {formatUsd(bid.amountUsd)} · Invoice {bid.paymentHash}
              </small>
            </div>
            <div className="bid-row-right">
              <span className={`invoice-badge state-${bid.state.toLowerCase()}`}>{STATE_LABELS[bid.state]}</span>
              <small>{bid.latencyMs}ms</small>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
