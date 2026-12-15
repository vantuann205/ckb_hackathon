'use client';

import React, { useEffect, useState } from 'react';
import { Icon } from './Icon';
import { useFiberBrowserNode } from './FiberBrowserNodeContext';
import { explorerAddressUrl, explorerTxUrl } from '@/lib/network';
import { formatCkb, shortenHash } from '@/utils/format';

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
  const {
    networkInfo,
    nodeState,
    nodeError,
    peerConnected,
    l1BalanceCkb,
    availableL2Ckb,
    lockedTlcCkb,
    readyChannels,
    pendingChannels,
    busyAction,
    actionError,
    clearActionError,
    openChannel,
    closeChannel,
    abandonChannel,
    resetNodeStore,
  } = useFiberBrowserNode();
  const [depositCkb, setDepositCkb] = useState(700);
  const [lastFundingTx, setLastFundingTx] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleOpenChannel = async () => {
    clearActionError();
    setLocalError(null);
    setLastFundingTx(null);
    try {
      const res = await openChannel(depositCkb);
      setLastFundingTx(res.fundingTxHash);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Failed to open Fiber channel');
    }
  };

  const handleCloseChannel = async (channelId: string) => {
    clearActionError();
    setLocalError(null);
    try {
      await closeChannel(channelId);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Failed to close Fiber channel');
    }
  };

  const handleAbandonChannel = async (channelId: string) => {
    clearActionError();
    setLocalError(null);
    try {
      await abandonChannel(channelId);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Failed to abandon pending channel');
    }
  };

  const handleResetStore = async () => {
    clearActionError();
    setLocalError(null);
    try {
      await resetNodeStore();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Failed to reset local WASM store');
    }
  };

  const displayError = localError ?? actionError ?? nodeError;

  return (
    <div className="wallet-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="wallet-modal-title">
      <div className="wallet-modal-card">
        <div className="wallet-modal-head">
          <div>
            <span className="section-kicker">Non-Custodial Signer &amp; Fiber Light Node</span>
            <h2 id="wallet-modal-title">Connect CKB Wallet</h2>
          </div>
          <button type="button" className="wallet-close-btn" onClick={onClose} aria-label="Close wallet dialog">
            <Icon name="close" size={18} />
          </button>
        </div>

        <p className="wallet-modal-sub">
          Sign in with JoyID, MetaMask, OKX, or another CCC wallet. Bids run from your own In-Browser{' '}
          <code>fiber-wasm</code> light node; outbids refund in &lt;1s with 0 L1 gas.
        </p>

        {connectedAddress ? (
          <>
            <div className="wallet-connected-banner">
              <div className="wallet-connected-copy">
                <small>
                  {signingIn
                    ? 'Waiting for wallet signature...'
                    : authenticated
                      ? `Verified signer${connectedProvider ? ` (${connectedProvider})` : ''}`
                      : 'Signature required'}
                </small>
                <strong title={connectedAddress}>
                  <a
                    href={explorerAddressUrl(connectedAddress, networkInfo.explorerBaseUrl)}
                    target="_blank"
                    rel="noreferrer"
                    className="inspector-tx-link"
                  >
                    {shortenHash(connectedAddress, 10, 8)} ↗
                  </a>
                </strong>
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

            {authenticated && (
              <div className="browser-fiber-panel" translate="no">
                <div className="browser-fiber-head">
                  <div>
                    <small>In-Browser Fiber WASM Node</small>
                    <strong>
                      {nodeState === 'ready'
                        ? peerConnected
                          ? 'Ready · Peered with Coordinator WSS'
                          : 'Ready · Connecting to Coordinator WSS...'
                        : nodeState === 'starting'
                          ? 'Starting fiber-wasm workers...'
                          : nodeState === 'error'
                            ? 'WASM Node Error'
                            : networkInfo.coordinator
                              ? 'Initializing...'
                              : 'Coordinator Peer Not Configured'}
                    </strong>
                  </div>
                  <span className={`room-status-pill ${nodeState === 'ready' ? 'status-live' : 'status-ending_soon'}`}>
                    {networkInfo.network.toUpperCase()} · {networkInfo.fiberCurrency}
                  </span>
                </div>

                <div className="browser-fiber-balances">
                  <div>
                    <small>Wallet L1 Balance</small>
                    <strong>{l1BalanceCkb === null ? 'Loading...' : formatCkb(l1BalanceCkb)}</strong>
                  </div>
                  <div>
                    <small>Spendable L2 Channel</small>
                    <strong>{formatCkb(availableL2Ckb)}</strong>
                  </div>
                  <div>
                    <small>Locked in Hold Bids</small>
                    <strong>{formatCkb(lockedTlcCkb)}</strong>
                  </div>
                </div>

                {pendingChannels.length > 0 && (
                  <div className="channel-list-box">
                    {pendingChannels.map((ch) => (
                      <div key={ch.channel_id} className="channel-row">
                        <div>
                          <small>Pending Channel {shortenHash(ch.channel_id, 8, 6)}</small>
                          <strong>
                            Confirming on CKB L1 (~20–40s): {ch.state?.state_name ?? 'PENDING'}
                          </strong>
                        </div>
                        <div className="bid-console-actions">
                          <button
                            type="button"
                            className="wallet-disconnect-btn"
                            disabled={Boolean(busyAction)}
                            onClick={() => void handleAbandonChannel(ch.channel_id)}
                          >
                            Cancel Pending
                          </button>
                          {readyChannels.length === 0 && (
                            <button
                              type="button"
                              className="wallet-disconnect-btn"
                              disabled={Boolean(busyAction)}
                              title="Clear unconfirmed pending channel from browser IndexedDB"
                              onClick={() => void handleResetStore()}
                            >
                              Reset Pending DB
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {readyChannels.length > 0 && (
                  <div className="channel-list-box">
                    {readyChannels.map((ch) => {
                      const localCkb = Number(BigInt(ch.local_balance || '0x0')) / 100_000_000;
                      const pendingOutCkb = Number(BigInt(ch.offered_tlc_balance || '0x0')) / 100_000_000;
                      return (
                        <div key={ch.channel_id} className="channel-row">
                          <div>
                            <small>Ready Channel {shortenHash(ch.channel_id, 8, 6)}</small>
                            <strong>
                              {formatCkb(localCkb)} available
                              {pendingOutCkb > 0 ? ` · ${formatCkb(pendingOutCkb)} hold locked` : ''}
                            </strong>
                          </div>
                          <button
                            type="button"
                            className="wallet-disconnect-btn"
                            disabled={Boolean(busyAction) || pendingOutCkb > 0}
                            title={
                              pendingOutCkb > 0
                                ? 'Cannot close channel while a Hold Bid TLC is still locked'
                                : 'Close channel and return remaining CKB to your L1 wallet'
                            }
                            onClick={() => void handleCloseChannel(ch.channel_id)}
                          >
                            Close &amp; Withdraw L1
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {networkInfo.coordinator && nodeState === 'ready' && (
                  <div className="open-channel-controls">
                    <label>
                      <span>Open / Top-Up Channel Deposit (CKB · 1x L1 Sign)</span>
                      <div className="bid-input-wrap">
                        <input
                          type="number"
                          min={100}
                          step={50}
                          value={depositCkb}
                          onChange={(e) => setDepositCkb(Number(e.target.value))}
                        />
                        <span>CKB (~62 CKB reserve)</span>
                      </div>
                    </label>
                    <div className="calc-presets">
                      {[450, 700, 1000, 2000].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          className={depositCkb === preset ? 'is-active' : ''}
                          onClick={() => setDepositCkb(preset)}
                        >
                          {preset} CKB
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      className="button button-primary wallet-connect-cta"
                      disabled={Boolean(busyAction)}
                      onClick={() => void handleOpenChannel()}
                    >
                      {busyAction ?? `Open ${formatCkb(depositCkb)} Fiber Channel (1x Wallet Sign)`}
                    </button>
                  </div>
                )}

                {lastFundingTx && (
                  <p className="preview-sub">
                    Channel funding tx:{' '}
                    <a
                      href={explorerTxUrl(lastFundingTx, networkInfo.explorerBaseUrl)}
                      target="_blank"
                      rel="noreferrer"
                      className="inspector-tx-link"
                    >
                      {shortenHash(lastFundingTx, 10, 8)} ↗
                    </a>
                  </p>
                )}

                {displayError && (
                  <p className="wallet-auth-error" role="alert">
                    {displayError}
                  </p>
                )}
              </div>
            )}
          </>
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
          <li>Open a Fiber channel once from MetaMask or JoyID, then place unlimited &lt;1s zero-gas bids.</li>
          <li>Outbid holds cancel immediately back to your Spendable L2 balance.</li>
          <li>Winning seller payout settles directly to the seller&apos;s L1 CKB address at auction close.</li>
        </ul>
      </div>
    </div>
  );
}
