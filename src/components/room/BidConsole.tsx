'use client';

import React, { useState } from 'react';
import type { AuctionRoom } from '@/types/auction';
import { ckbToUsd, formatCkb, formatUsd } from '@/utils/format';
import { useWallet } from '../AppShell';
import { Icon } from '../Icon';

interface BidConsoleProps {
  room: AuctionRoom;
  currentBidCkb: number;
  onSimulateHoldBid: (amountCkb: number, bidderLabel: string, invoiceHash: string) => void;
}

export function BidConsole({ room, currentBidCkb, onSimulateHoldBid }: BidConsoleProps) {
  const { connectedAddress, openWalletModal } = useWallet();
  const minNextBid = currentBidCkb + room.minIncrementCkb;
  const [bidAmount, setBidAmount] = useState(minNextBid);
  const [showInvoicePreview, setShowInvoicePreview] = useState(false);

  const isSettled = room.status === 'SETTLED';
  const incrementSteps = [room.minIncrementCkb, room.minIncrementCkb * 2, room.minIncrementCkb * 5];

  const previewInvoice = `fibt1${bidAmount}u1pj${room.slug.slice(0, 6)}hold9a8b7c6d5e4f3a2b1c0d9e8f7a6b`;

  const handleOpenInvoicePreview = () => {
    if (bidAmount < minNextBid) {
      setBidAmount(minNextBid);
    }
    setShowInvoicePreview(true);
  };

  const handleConfirmMockHold = () => {
    const bidder = connectedAddress ? `${connectedAddress.slice(0, 6)}...${connectedAddress.slice(-4)}` : 'ckt1qz...demo';
    onSimulateHoldBid(Math.max(bidAmount, minNextBid), bidder, previewInvoice);
    setBidAmount(Math.max(bidAmount, minNextBid) + room.minIncrementCkb);
    setShowInvoicePreview(false);
  };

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
          <div className="bid-increment-row">
            {incrementSteps.map((step) => {
              const target = currentBidCkb + step;
              return (
                <button
                  key={step}
                  type="button"
                  className={`increment-chip${bidAmount === target ? ' is-selected' : ''}`}
                  onClick={() => setBidAmount(target)}
                >
                  +{step} CKB
                </button>
              );
            })}
          </div>

          <div className="bid-input-group">
            <label htmlFor="custom-bid-input">Your Hold-Invoice Bid (min {formatCkb(minNextBid)})</label>
            <div className="bid-input-wrap">
              <input
                id="custom-bid-input"
                type="number"
                min={minNextBid}
                step={room.minIncrementCkb}
                value={bidAmount}
                onChange={(e) => setBidAmount(Number(e.target.value))}
              />
              <span>CKB</span>
            </div>
          </div>

          <div className="bid-console-actions">
            <button type="button" className="button button-primary bid-submit-btn" onClick={handleOpenInvoicePreview}>
              Lock Bid via Hold Invoice <Icon name="lock" size={16} />
            </button>
            {!connectedAddress && (
              <button type="button" className="button button-ghost" onClick={openWalletModal}>
                Connect Wallet
              </button>
            )}
          </div>

          {showInvoicePreview && (
            <div className="hold-invoice-sheet" role="region" aria-label="Hold invoice payment preview">
              <div className="sheet-head">
                <strong>Fiber Hold Invoice Preview</strong>
                <span>TTL Buffer: 120s</span>
              </div>
              <p className="sheet-desc">
                Paying this conditional invoice locks <strong>{formatCkb(Math.max(bidAmount, minNextBid))}</strong> off-chain. If you are outbid, the coordinator fires <code>cancel_invoice</code> immediately.
              </p>
              <div className="sheet-hash-box">{previewInvoice}</div>
              <div className="sheet-actions">
                <button type="button" className="button button-primary" onClick={handleConfirmMockHold}>
                  Simulate Hold Payment <Icon name="check" size={16} />
                </button>
                <button type="button" className="button button-ghost" onClick={() => setShowInvoicePreview(false)}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
