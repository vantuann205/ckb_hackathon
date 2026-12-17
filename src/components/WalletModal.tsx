'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { AlertBanner } from './AlertBanner';
import { useFiberBrowserNode } from './FiberBrowserNodeContext';
import { useToast } from './ToastContext';
import { explorerAddressUrl, explorerTxUrl } from '@/lib/network';
import { readDraft, writeDraft } from '@/lib/storage';
import { formatCkb, parseNumericInput, sanitizeNumericInput, shortenHash } from '@/utils/format';

const WALLET_DEPOSIT_KEY = 'bidlock:wallet-deposit-draft:v1';

type L2HistoryItem = {
  id: string;
  type: 'DEPOSIT' | 'WITHDRAW';
  amountCkb: number;
  txHash?: string;
  channelId?: string;
  createdAt: string;
};

interface WalletModalProps {
  isOpen: boolean;
  connectedAddress: string | null;
  connectedProvider: string | null;
  authenticated: boolean;
  authError: string | null;
  signingIn: boolean;
  focusDeposit?: boolean;
  suggestedDepositCkb?: number;
  promptMessage?: string;
  onClose: () => void;
  onOpenRealWallet: () => void;
  onRetrySignIn: () => void;
  onDisconnect: () => void;
}

function isIsolationErrorMessage(message: string | null): boolean {
  if (!message) return false;
  return (
    message.includes('CROSS_ORIGIN_ISOLATION') ||
    message.includes('SharedArrayBuffer') ||
    message.toLowerCase().includes('cross-origin isolation')
  );
}

export function WalletModal({
  isOpen,
  connectedAddress,
  connectedProvider,
  authenticated,
  authError,
  signingIn,
  focusDeposit = false,
  suggestedDepositCkb,
  promptMessage,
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
    refresh,
    openChannel,
    closeChannel,
    abandonChannel,
    resetNodeStore,
    retryNode,
  } = useFiberBrowserNode();
  const toast = useToast();

  const [depositInput, setDepositInput] = useState(String(suggestedDepositCkb ?? 700));
  const depositCkb = parseNumericInput(depositInput, 0);
  const [lastFundingTx, setLastFundingTx] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [l2History, setL2History] = useState<L2HistoryItem[]>([]);
  const depositSectionRef = useRef<HTMLDivElement | null>(null);
  const notifiedNodeErrRef = useRef<string | null>(null);
  const depositHydratedRef = useRef(false);

  const historyStorageKey =
    connectedAddress
      ? `bidlock:l2-history:v1:${networkInfo.network}:${connectedAddress.toLowerCase()}`
      : null;

  useEffect(() => {
    if (!historyStorageKey) {
      setL2History([]);
      return;
    }
    const saved = readDraft<L2HistoryItem[]>(historyStorageKey);
    setL2History(Array.isArray(saved) ? saved : []);
  }, [historyStorageKey]);

  const appendHistory = (entry: Omit<L2HistoryItem, 'id' | 'createdAt'>) => {
    if (!historyStorageKey) return;
    const item: L2HistoryItem = {
      ...entry,
      id: `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
      createdAt: new Date().toISOString(),
    };
    setL2History((prev) => {
      const next = [item, ...prev].slice(0, 20);
      writeDraft(historyStorageKey, next);
      return next;
    });
  };

  useEffect(() => {
    const saved = readDraft<{ depositInput?: string }>(WALLET_DEPOSIT_KEY);
    if (saved?.depositInput && !suggestedDepositCkb) {
      setDepositInput(saved.depositInput);
    }
    depositHydratedRef.current = true;
  }, [suggestedDepositCkb]);

  useEffect(() => {
    if (!depositHydratedRef.current) return;
    writeDraft(WALLET_DEPOSIT_KEY, { depositInput });
  }, [depositInput]);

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

  useEffect(() => {
    if (isOpen && suggestedDepositCkb && suggestedDepositCkb >= 100) {
      setDepositInput(String(suggestedDepositCkb));
    }
  }, [isOpen, suggestedDepositCkb]);

  useEffect(() => {
    if (!isOpen || !focusDeposit || !depositSectionRef.current) return;
    const timer = window.setTimeout(() => {
      depositSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [isOpen, focusDeposit, nodeState]);

  useEffect(() => {
    if (nodeState === 'error' && nodeError && notifiedNodeErrRef.current !== nodeError) {
      notifiedNodeErrRef.current = nodeError;
      if (isOpen) {
        const isIso = isIsolationErrorMessage(nodeError);
        toast.error(
          isIso ? 'Browser Isolation Required' : 'Fiber WASM Node Error',
          isIso
            ? 'Cross-origin isolation (SharedArrayBuffer) is needed. Hard-reload or open over HTTPS.'
            : nodeError,
          { id: 'fiber-wasm-node-error' },
        );
      }
    }
    if (nodeState === 'ready') {
      notifiedNodeErrRef.current = null;
    }
  }, [isOpen, nodeState, nodeError, toast]);

  if (!isOpen) return null;

  const handleCopyAddress = async () => {
    if (!connectedAddress) return;
    try {
      await navigator.clipboard.writeText(connectedAddress);
      setCopiedAddr(true);
      toast.success('Address Copied', shortenHash(connectedAddress, 10, 8));
      window.setTimeout(() => setCopiedAddr(false), 1800);
    } catch {
      toast.warning('Clipboard Blocked', 'Copy your address directly from the explorer link.');
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refresh();
      toast.info('Balances Refreshed', 'Synced latest L1 & Fiber L2 channel state.');
    } finally {
      setRefreshing(false);
    }
  };

  const handleOpenChannel = async () => {
    clearActionError();
    setLocalError(null);
    setLastFundingTx(null);
    try {
      const res = await openChannel(depositCkb);
      setLastFundingTx(res.fundingTxHash);
      appendHistory({
        type: 'DEPOSIT',
        amountCkb: depositCkb,
        txHash: res.fundingTxHash,
        channelId: res.channelId,
      });
      toast.success(
        'Fiber Channel Opening',
        `Signed ${formatCkb(depositCkb)} funding tx (${shortenHash(res.fundingTxHash, 8, 6)}). Confirming on L1 (~20–40s).`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to open Fiber channel';
      setLocalError(msg);
      toast.error('Channel Open Failed', msg);
    }
  };

  const handleCloseChannel = async (channelId: string, localCkb: number) => {
    clearActionError();
    setLocalError(null);
    try {
      await closeChannel(channelId);
      appendHistory({
        type: 'WITHDRAW',
        amountCkb: localCkb,
        channelId,
      });
      toast.success('Channel Closing', `Withdrawing ${formatCkb(localCkb)} back to your CKB L1 wallet.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to close Fiber channel';
      setLocalError(msg);
      toast.error('Channel Close Failed', msg);
    }
  };

  const handleAbandonChannel = async (channelId: string) => {
    clearActionError();
    setLocalError(null);
    try {
      await abandonChannel(channelId);
      toast.info('Pending Channel Cancelled', 'Removed unconfirmed pending channel.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to abandon pending channel';
      setLocalError(msg);
      toast.error('Cancel Pending Failed', msg);
    }
  };

  const handleResetStore = async () => {
    clearActionError();
    setLocalError(null);
    try {
      await resetNodeStore();
      toast.info('Local Node Store Reset', 'Cleared pending IndexedDB cache and restarting light node.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to reset local WASM store';
      setLocalError(msg);
      toast.error('Store Reset Failed', msg);
    }
  };

  const displayError = localError ?? actionError ?? nodeError;
  const isIsoError = isIsolationErrorMessage(displayError);

  const nodeStatusLabel =
    nodeState === 'ready'
      ? peerConnected
        ? 'Connected to Coordinator'
        : 'Ready (Connecting Peer...)'
      : nodeState === 'starting'
        ? 'Starting Light Node...'
        : nodeState === 'error'
          ? isIsoError
            ? 'Cross-Origin Isolation Needed'
            : 'Node Connection Error'
          : networkInfo.coordinator
            ? 'Initializing...'
            : 'Coordinator Offline';

  const statusDotClass =
    nodeState === 'ready' ? 'is-ready' : nodeState === 'error' ? 'is-error' : 'is-starting';

  const estimatedSpendableCkb = Math.max(0, (Number.isFinite(depositCkb) ? depositCkb : 0) - 100);

  return (
    <div
      className="wallet-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wallet-modal-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="wallet-modal-card">
        <div className="wallet-modal-head">
          <div>
            <span className="section-kicker">
              {connectedAddress ? 'Fiber L2 Wallet' : 'Non-Custodial Wallet'}
            </span>
            <h2 id="wallet-modal-title">
              {connectedAddress ? 'Wallet & Fiber L2' : 'Connect CKB Wallet'}
            </h2>
          </div>
          <button type="button" className="wallet-close-btn" onClick={onClose} aria-label="Close wallet dialog">
            <Icon name="close" size={18} />
          </button>
        </div>

        {!connectedAddress && (
          <p className="wallet-modal-sub">
            Connect MetaMask, JoyID, or OKX to bid off-chain on Fiber L2 with 0 gas.
          </p>
        )}

        {connectedAddress ? (
          <>
            <div className="wallet-identity-bar">
              <div className="wallet-connected-copy">
                <small>
                  {signingIn
                    ? 'Waiting for wallet signature...'
                    : authenticated
                      ? `Verified Signer (${connectedProvider ?? 'CKB Wallet'})`
                      : 'Signature Required'}
                </small>
                <div className="wallet-addr-row">
                  <a
                    href={explorerAddressUrl(connectedAddress, networkInfo.explorerBaseUrl)}
                    target="_blank"
                    rel="noreferrer"
                    className="inspector-tx-link wallet-addr-link"
                    title={connectedAddress}
                  >
                    {shortenHash(connectedAddress, 10, 8)} <Icon name="external-link" size={13} />
                  </a>
                  <button
                    type="button"
                    className="wallet-copy-btn"
                    onClick={() => void handleCopyAddress()}
                    title="Copy CKB address"
                    aria-label="Copy CKB address"
                  >
                    <Icon name={copiedAddr ? 'check' : 'copy'} size={13} />
                    <span>{copiedAddr ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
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

            {authError && (
              <AlertBanner
                variant="error"
                title="Sign-In Error"
                message={authError}
                action={!authenticated && !signingIn ? { label: 'Retry Sign-In', onClick: onRetrySignIn } : undefined}
              />
            )}

            {authenticated && (
              <div className="browser-fiber-panel" translate="no">
                <div className="wallet-node-bar">
                  <div className="wallet-node-status">
                    <span className={`wallet-status-dot ${statusDotClass}`} aria-hidden="true" />
                    <div>
                      <small>In-Browser Fiber Light Node</small>
                      <strong>{nodeStatusLabel}</strong>
                    </div>
                  </div>
                  <div className="wallet-node-tools">
                    <span className={`room-status-pill ${nodeState === 'ready' ? 'status-live' : 'status-ending_soon'}`}>
                      {networkInfo.network.toUpperCase()} / {networkInfo.fiberCurrency}
                    </span>
                    <button
                      type="button"
                      className="wallet-refresh-btn"
                      onClick={() => void handleRefresh()}
                      disabled={refreshing}
                      aria-label="Refresh L1 and L2 balances"
                      title="Refresh balances"
                    >
                      <Icon name="refresh" size={14} />
                    </button>
                  </div>
                </div>

                <div className="browser-fiber-balances">
                  <div>
                    <small>Layer 1 Wallet</small>
                    <strong>{l1BalanceCkb === null ? 'Loading...' : formatCkb(l1BalanceCkb)}</strong>
                  </div>
                  <div>
                    <small>Layer 2 Total</small>
                    <strong>{formatCkb(availableL2Ckb + lockedTlcCkb)}</strong>
                  </div>
                  <div className="is-l2-highlight">
                    <small>Available / Withdrawable</small>
                    <strong>{formatCkb(availableL2Ckb)}</strong>
                  </div>
                  <div>
                    <small>Locked in Holds</small>
                    <strong>{formatCkb(lockedTlcCkb)}</strong>
                  </div>
                </div>

                {(isIsoError || (nodeState === 'error' && displayError)) && (
                  <AlertBanner
                    variant="error"
                    title={
                      isIsoError
                        ? 'Browser Isolation Required for Fiber WASM'
                        : 'Fiber Node Error'
                    }
                    message={
                      isIsoError
                        ? 'Cross-origin isolation (SharedArrayBuffer) is not active in this tab yet. Hard-reload the page over HTTPS in Chrome, Brave, Edge, or Safari 15.2+.'
                        : displayError ?? 'Failed to start In-Browser Fiber node.'
                    }
                    action={
                      isIsoError
                        ? { label: 'Reload Page', onClick: () => window.location.reload() }
                        : { label: 'Retry Node', onClick: retryNode }
                    }
                    secondaryAction={isIsoError ? { label: 'Retry Node', onClick: retryNode } : undefined}
                  />
                )}

                {pendingChannels.length > 0 && (
                  <div className="channel-list-box">
                    {pendingChannels.map((ch) => (
                      <div key={ch.channel_id} className="channel-row is-pending">
                        <div>
                          <small>Pending Channel ({shortenHash(ch.channel_id, 8, 6)})</small>
                          <strong>Confirming on L1 (~20–40s): {ch.state?.state_name ?? 'PENDING'}</strong>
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
                              Reset DB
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
                            <small>Ready Channel ({shortenHash(ch.channel_id, 8, 6)})</small>
                            <strong>
                              {formatCkb(localCkb)} withdrawable
                              {pendingOutCkb > 0 ? ` / ${formatCkb(pendingOutCkb)} locked` : ''}
                            </strong>
                            {pendingOutCkb > 0 && (
                              <small style={{ display: 'block', marginTop: 4 }}>
                                Channel has an active Hold TLC — locked funds cannot be withdrawn until outbid, settled, or cancelled in Host Studio.
                              </small>
                            )}
                          </div>
                          <button
                            type="button"
                            className="wallet-disconnect-btn"
                            disabled={Boolean(busyAction) || pendingOutCkb > 0}
                            title={
                              pendingOutCkb > 0
                                ? 'Locked funds cannot be withdrawn while a Hold TLC is active'
                                : 'Close this channel and withdraw available CKB to L1'
                            }
                            onClick={() => void handleCloseChannel(ch.channel_id, localCkb)}
                          >
                            {pendingOutCkb > 0 ? `Locked (${formatCkb(pendingOutCkb)})` : `Withdraw ${formatCkb(localCkb)}`}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {networkInfo.coordinator && nodeState === 'ready' && (
                  <div
                    ref={depositSectionRef}
                    className={`wallet-deposit-card${focusDeposit ? ' is-highlighted' : ''}`}
                  >
                    {promptMessage && <AlertBanner variant="info" compact message={promptMessage} />}
                    <div className="wallet-deposit-head">
                      <strong>Deposit to Fiber L2 Channel</strong>
                      <small>1x L1 signature (~100 CKB channel reserve)</small>
                    </div>
                    <div className="bid-input-wrap">
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        placeholder="700"
                        value={depositInput}
                        onChange={(e) => setDepositInput(sanitizeNumericInput(e.target.value))}
                        aria-label="Fiber L2 channel deposit in CKB"
                      />
                      <span>≈ {formatCkb(estimatedSpendableCkb)} spendable</span>
                    </div>
                    <div className="calc-presets">
                      {[450, 700, 1000, 2000].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          className={depositCkb === preset ? 'is-active' : ''}
                          onClick={() => setDepositInput(String(preset))}
                        >
                          {preset.toLocaleString()} CKB
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      className="button button-primary wallet-connect-cta"
                      disabled={Boolean(busyAction)}
                      onClick={() => void handleOpenChannel()}
                    >
                      {busyAction ?? `Deposit ${formatCkb(depositCkb)} to Fiber L2 (1x Sign)`}
                    </button>
                  </div>
                )}

                {l2History.length > 0 && (
                  <div className="wallet-history-box">
                    <div className="wallet-history-head">
                      <strong>Deposit &amp; Withdraw History</strong>
                      <small>{l2History.length} recent</small>
                    </div>
                    <div className="wallet-history-list">
                      {l2History.map((item) => (
                        <div key={item.id} className="wallet-history-row">
                          <div>
                            <strong>
                              {item.type === 'DEPOSIT' ? '+' : '-'}
                              {formatCkb(item.amountCkb)} ({item.type === 'DEPOSIT' ? 'Deposit to L2' : 'Withdraw to L1'})
                            </strong>
                            <small>
                              {new Date(item.createdAt).toLocaleString()}
                              {item.channelId ? ` (${shortenHash(item.channelId, 6, 4)})` : ''}
                            </small>
                          </div>
                          <div className="wallet-history-right">
                            {item.txHash && (
                              <a
                                href={explorerTxUrl(item.txHash, networkInfo.explorerBaseUrl)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="table-action-link"
                              >
                                Tx ↗
                              </a>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {lastFundingTx && (
                  <AlertBanner
                    variant="success"
                    compact
                    title="Channel Funding Broadcast"
                    message={`Tx ${shortenHash(lastFundingTx, 10, 8)} is confirming on CKB L1 (~20–40s).`}
                    action={{
                      label: 'View in Explorer ↗',
                      onClick: () =>
                        window.open(explorerTxUrl(lastFundingTx, networkInfo.explorerBaseUrl), '_blank', 'noopener,noreferrer'),
                    }}
                  />
                )}
              </div>
            )}
          </>
        ) : (
          <>
            {authError && <AlertBanner variant="error" title="Sign-In Error" message={authError} />}
            <button type="button" className="button button-primary wallet-connect-cta" onClick={onOpenRealWallet}>
              Connect &amp; Sign with Wallet <Icon name="wallet" size={16} />
            </button>
            <div className="wallet-steps-mini" aria-label="How Fiber auctions work">
              <div>
                <span>01</span>
                <strong>Connect</strong>
                <small>1x signature</small>
              </div>
              <div>
                <span>02</span>
                <strong>Deposit L2</strong>
                <small>Open channel</small>
              </div>
              <div>
                <span>03</span>
                <strong>Instant Bids</strong>
                <small>0 L1 gas</small>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
