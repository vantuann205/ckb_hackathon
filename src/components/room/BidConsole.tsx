'use client';

import React from 'react';
import Link from 'next/link';
import type { AuctionRoom } from '@/types/auction';
import { ckbToUsd, formatCkb, formatUsd } from '@/utils/format';
import { useWallet } from '../AppShell';
import { Icon } from '../Icon';

interface BidConsoleProps {
  room: AuctionRoom;
  currentBidCkb: number;
}

export function BidConsole({ room, currentBidCkb }: BidConsoleProps) {
  const { connectedAddress, openWalletModal } = useWallet();
  const minNextBid = currentBidCkb + room.minIncrementCkb;
  const isSettled = room.status === 'SETTLED';

  return (
    <div className="bid-console-card" data-reveal>
      <div className="bid-console-top">
        <div>
          <span className="section-kicker">{isSettled ? 'Final Winning Bid' : 'Current Highest Bid'}</span>
          <div className="bid-price-readout">
            <strong>{formatCkb(currentBidCkb)}</strong>
            <span>{formatUsd(ckbToUsd(currentBidCkb))}</span>
          </div>
        </div>
        <div className="bid-gas-badge">
          <Icon name="bolt" size={15} />
          <span>0 CKB L1 Gas</span>
        </div>
      </div>

      {isSettled ? (
        <div className="settled-notice-box">
          <strong>Winning Hold Invoice Settled on CKB L1</strong>
          <p>
            This room completed cleanly. Losing hold invoices were cancelled in real time and the seller bond was released alongside L1 state anchoring.
          </p>
        </div>
      ) : (
        <>
          <p className="sheet-desc">
            This directory card is protocol preview data. Live bidding writes hold invoices to Neon through a connected CKB wallet.
          </p>
          <p>
            Next live bid would need at least <strong>{formatCkb(minNextBid)}</strong>.
          </p>
          <div className="bid-console-actions">
            <Link className="button button-primary bid-submit-btn" href="/create">
              Open a live room <Icon name="arrow-right" size={16} />
            </Link>
            {!connectedAddress && (
              <button type="button" className="button button-ghost" onClick={openWalletModal}>
                Connect Wallet
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
