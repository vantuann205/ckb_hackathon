'use client';

import React, { useState } from 'react';
import type { AuctionRoom } from '@/types/auction';
import { calculateFeeSplit, ckbToUsd, formatCkb, formatUsd, shortenHash } from '@/utils/format';

interface SettlementInspectorProps {
  room: AuctionRoom;
  currentBidCkb: number;
}

export function SettlementInspector({ room, currentBidCkb }: SettlementInspectorProps) {
  const [tab, setTab] = useState<'rules' | 'ckb' | 'fees'>('rules');
  const split = calculateFeeSplit(ckbToUsd(currentBidCkb));

  return (
    <div className="settlement-inspector-card" data-reveal>
      <div className="inspector-tabs" role="tablist" aria-label="Room technical details">
        <button type="button" role="tab" aria-selected={tab === 'rules'} className={tab === 'rules' ? 'is-active' : ''} onClick={() => setTab('rules')}>
          Hold Invoice Rules
        </button>
        <button type="button" role="tab" aria-selected={tab === 'ckb'} className={tab === 'ckb' ? 'is-active' : ''} onClick={() => setTab('ckb')}>
          CKB L1 Cell Anchor
        </button>
        <button type="button" role="tab" aria-selected={tab === 'fees'} className={tab === 'fees' ? 'is-active' : ''} onClick={() => setTab('fees')}>
          2% Fee & Referral Split
        </button>
      </div>

      <div className="inspector-body">
        {tab === 'rules' && (
          <div className="inspector-kv-grid">
            <div>
              <small>Seller Bond Locked</small>
              <strong>{formatCkb(room.sellerBondCkb)}</strong>
            </div>
            <div>
              <small>Min Bid Increment</small>
              <strong>+{formatCkb(room.minIncrementCkb)}</strong>
            </div>
            <div>
              <small>Outbid Handling</small>
              <strong>cancel_invoice (&lt;50ms)</strong>
            </div>
            <div>
              <small>Fiber Channel ID</small>
              <strong>{shortenHash(room.fiberChannelId, 10, 6)}</strong>
            </div>
          </div>
        )}

        {tab === 'ckb' && (
          <div className="inspector-kv-grid">
            <div>
              <small>Asset Verification Tag</small>
              <strong>{room.assetTypeTag}</strong>
            </div>
            <div>
              <small>Anchor Tx Hash</small>
              <strong>{shortenHash(room.ckbAnchorTx, 10, 8)}</strong>
            </div>
            <div>
              <small>Settlement SDK</small>
              <strong>@ckb-ccc/core + Spore</strong>
            </div>
            <div>
              <small>Est. L1 Finality Cost</small>
              <strong>~0.02 USD / room</strong>
            </div>
          </div>
        )}

        {tab === 'fees' && (
          <div className="inspector-kv-grid">
            <div>
              <small>Est. Winning Bid (USD)</small>
              <strong>{formatUsd(split.winningBidUsd)}</strong>
            </div>
            <div>
              <small>Gross Fee (2.0%{split.appliedFloor ? ' · $0.50 Floor' : ''})</small>
              <strong>{formatUsd(split.grossFeeUsd)}</strong>
            </div>
            <div>
              <small>Host Split ({room.referralSplitPct}%)</small>
              <strong>{formatUsd(split.adminShareUsd)}</strong>
            </div>
            <div>
              <small>Net Protocol Revenue</small>
              <strong>{formatUsd(split.protocolNetUsd)}</strong>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
