'use client';

import React, { useEffect } from 'react';
import { Icon } from './Icon';
import { AlertBanner } from './AlertBanner';
import type { BrowserNodeState } from './FiberBrowserNodeContext';
import { formatCkb } from '@/utils/format';

interface L2FundingPromptModalProps {
  isOpen: boolean;
  roomTitle: string;
  requiredCkb: number;
  availableL2Ckb: number;
  l1BalanceCkb: number | null;
  nodeState: BrowserNodeState;
  nodeError: string | null;
  pendingChannelCount: number;
  onClose: () => void;
  onNavigateToDeposit: (suggestedDepositCkb: number) => void;
}

/** Guides users joining or bidding in a room without enough Fiber L2 balance directly to L2 deposit. */
export function L2FundingPromptModal({
  isOpen,
  roomTitle,
  requiredCkb,
  availableL2Ckb,
  l1BalanceCkb,
  nodeState,
  nodeError,
  pendingChannelCount,
  onClose,
  onNavigateToDeposit,
}: L2FundingPromptModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const suggestedDepositCkb = Math.max(450, Math.ceil((Math.max(100, requiredCkb) + 120) / 50) * 50);
  const isNodeError = nodeState === 'error';
  const isPending = pendingChannelCount > 0;

  return (
    <div
      className="l2-prompt-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="l2-prompt-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="l2-prompt-card" translate="no">
        <div className="wallet-modal-head">
          <div>
            <span className="section-kicker">Fiber L2 Liquidity Check</span>
            <h2 id="l2-prompt-title">
              {isNodeError
                ? 'Fiber Light Node Needs Setup'
                : isPending
                  ? 'Fiber Channel Confirming'
                  : 'Top Up Fiber L2 to Place Bids'}
            </h2>
          </div>
          <button type="button" className="wallet-close-btn" onClick={onClose} aria-label="Close L2 liquidity modal">
            <Icon name="close" size={18} />
          </button>
        </div>

        <p className="wallet-modal-sub">
          Room: <strong>{roomTitle}</strong>
        </p>

        <div className="l2-compare-strip">
          <div>
            <small>Required Bid</small>
            <strong>{formatCkb(requiredCkb)}</strong>
          </div>
          <div className="is-l2-shortfall">
            <small>Your Spendable L2</small>
            <strong>{formatCkb(availableL2Ckb)}</strong>
          </div>
          <div>
            <small>Your L1 Wallet</small>
            <strong>{l1BalanceCkb === null ? 'Loading...' : formatCkb(l1BalanceCkb)}</strong>
          </div>
        </div>

        {isNodeError ? (
          <AlertBanner
            variant="error"
            title="In-Browser Fiber Node Unavailable"
            message={
              nodeError?.includes('CROSS_ORIGIN_ISOLATION') || nodeError?.includes('SharedArrayBuffer')
                ? 'Cross-origin isolation (SharedArrayBuffer) is required to run Fiber WASM. Open Wallet & Fiber L2 to reload or retry.'
                : nodeError ?? 'Your in-browser Fiber light node encountered an error. Open Wallet & Fiber L2 to inspect or retry.'
            }
          />
        ) : isPending ? (
          <AlertBanner
            variant="info"
            title="Channel Funding Confirming on CKB L1"
            message="Your Fiber channel transaction is confirming on Layer 1 (~20–40s). Open Wallet & Fiber L2 to check its live status."
          />
        ) : (
          <AlertBanner
            variant="warning"
            title="Insufficient Spendable L2 Balance"
            message={`Bidding happens off-chain on Fiber L2 with 0 gas. Deposit at least ${formatCkb(suggestedDepositCkb)} (includes ~100 CKB channel reserve) once from your L1 wallet to unlock instant bidding.`}
          />
        )}

        <div className="l2-prompt-actions">
          <button
            type="button"
            className="button button-primary"
            onClick={() => onNavigateToDeposit(suggestedDepositCkb)}
          >
            <Icon name="arrow-down-circle" size={17} />
            {isNodeError || isPending
              ? 'Open Wallet & Fiber L2'
              : `Deposit ${suggestedDepositCkb.toLocaleString()} CKB to L2`}
          </button>
          <button type="button" className="button button-ghost" onClick={onClose}>
            Continue Viewing Room
          </button>
        </div>
      </div>
    </div>
  );
}
