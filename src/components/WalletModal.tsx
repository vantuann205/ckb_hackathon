'use client';

import React, { useEffect } from 'react';
import { Icon } from './Icon';
import { shortenHash } from '@/utils/format';

interface WalletModalProps {
  isOpen: boolean;
  connectedAddress: string | null;
  connectedProvider: string | null;
  authenticated: boolean;
  authError: string | null;
  signingIn: boolean;
  onClose: () => void;
  onOpenRealWallet: () => void;
  onRetrySignIn: () => void;
  onDisconnect: () => void;
}

export function WalletModal({
  isOpen,
  connectedAddress,
  connectedProvider,
  authenticated,
  authError,
  signingIn,
  onClose,
  onOpenRealWallet,
  onRetrySignIn,
  onDisconnect,
}: WalletModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div className="wallet-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="wallet-modal-title">
      <div className="wallet-modal-card">
        <div className="wallet-modal-head">
          <div>
            <span className="section-kicker">Non-Custodial Signer</span>
            <h2 id="wallet-modal-title">Connect CKB Wallet</h2>
          </div>
          <button type="button" className="wallet-close-btn" onClick={onClose} aria-label="Close wallet dialog">
            <Icon name="close" size={18} />
          </button>
        </div>

        <p className="wallet-modal-sub">
          Sign a one-time login message with JoyID, MetaMask via CCC, OKX, or another CKB signer. BidLock never stores your keys.
        </p>

        {connectedAddress ? (
          <div className="wallet-connected-banner">
            <div className="wallet-connected-copy">
              <small>
                {signingIn
                  ? 'Waiting for wallet signature...'
                  : authenticated
                    ? `Verified signer${connectedProvider ? ` (${connectedProvider})` : ''}`
                    : 'Signature required'}
              </small>
              <strong title={connectedAddress}>{shortenHash(connectedAddress, 10, 8)}</strong>
            </div>
            <div className="bid-console-actions">
              {!authenticated && !signingIn && (
                <button type="button" className="button button-primary" onClick={onRetrySignIn}>
                  Sign Login Message
                </button>
              )}
              <button
                type="button"
                className="wallet-disconnect-btn"
                onClick={() => {
                  onDisconnect();
                  onClose();
                }}
              >
                Disconnect
              </button>
            </div>
          </div>
        ) : (
          <button type="button" className="button button-primary wallet-connect-cta" onClick={onOpenRealWallet}>
            Connect &amp; Sign with Wallet
          </button>
        )}

        {authError && (
          <p className="wallet-auth-error" role="alert">
            {authError}
          </p>
        )}

        <ul className="wallet-hint-list">
          <li>CCC opens the wallet picker for JoyID, MetaMask, OKX, UniSat, and local Fiber nodes.</li>
          <li>The signed nonce is valid for five minutes and can be used only once.</li>
          <li>Seller bonds and bids still settle through the BidLock coordinator after this login.</li>
        </ul>
      </div>
    </div>
  );
}
