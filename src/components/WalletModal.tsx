'use client';

import React from 'react';
import { WALLET_OPTIONS } from '@/data/protocol';
import { Icon } from './Icon';
import { shortenHash } from '@/utils/format';

interface WalletModalProps {
  isOpen: boolean;
  connectedAddress: string | null;
  connectedProvider: string | null;
  onClose: () => void;
  onConnect: (address: string, providerName: string) => void;
  onOpenRealWallet: () => void;
  onDisconnect: () => void;
}

export function WalletModal({
  isOpen,
  connectedAddress,
  connectedProvider,
  onClose,
  onConnect,
  onOpenRealWallet,
  onDisconnect,
}: WalletModalProps) {
  if (!isOpen) return null;

  return (
    <div className="wallet-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="wallet-modal-title">
      <div className="wallet-modal-card">
        <div className="wallet-modal-head">
          <div>
            <span className="section-kicker">Non-Custodial Signer</span>
            <h2 id="wallet-modal-title">Connect CKB or Fiber Wallet</h2>
          </div>
          <button type="button" className="wallet-close-btn" onClick={onClose} aria-label="Close wallet dialog">
            <Icon name="close" size={18} />
          </button>
        </div>

        <p className="wallet-modal-sub">
          Sign in with a real wallet, or choose a demo identity for the mock invoice flow.
        </p>

        <button type="button" className="button button-primary" onClick={onOpenRealWallet}>
          Connect & Sign with Real Wallet
        </button>

        {connectedAddress && (
          <div className="wallet-connected-banner">
            <div>
              <small>Active Signer ({connectedProvider})</small>
              <strong>{shortenHash(connectedAddress, 12, 8)}</strong>
            </div>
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
        )}

        <p className="wallet-modal-sub">Demo wallets (development only)</p>
        <div className="wallet-option-list">
          {WALLET_OPTIONS.map((option) => {
            const isSelected = connectedAddress === option.mockAddress;
            return (
              <button
                key={option.id}
                type="button"
                className={`wallet-option-item${isSelected ? ' is-selected' : ''}`}
                onClick={() => {
                  onConnect(option.mockAddress, option.name);
                  onClose();
                }}
              >
                <div className="wallet-option-main">
                  <div className="wallet-option-top">
                    <strong>{option.name}</strong>
                    <span className="wallet-tag">{option.tag}</span>
                  </div>
                  <p>{option.description}</p>
                </div>
                <Icon name={isSelected ? 'check' : 'arrow-right'} size={17} />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
