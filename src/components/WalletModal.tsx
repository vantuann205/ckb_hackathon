'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Icon } from './Icon';
import { AlertBanner } from './AlertBanner';
import { useFiberBrowserNode } from './FiberBrowserNodeContext';
import { useToast } from './ToastContext';
import { explorerAddressUrl, explorerTxUrl } from '@/lib/network';
import { readDraft, writeDraft } from '@/lib/storage';
import { formatCkb, parseNumericInput, sanitizeNumericInput, shortenHash } from '@/utils/format';

const WALLET_DEPOSIT_KEY = 'bidlock:wallet-deposit-draft:v1';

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
    message.includes('Cross-origin isolation')
  );
}

export function WalletModal({
  isOpen,
  connectedAddress,
  connectedProvider,
  authenticated,
  authError,
  signingIn,
  focusDeposit,
  suggestedDepositCkb,
  promptMessage,
  onClose,
  onOpenRealWallet,
  onRetrySignIn,
  onDisconnect,
}: WalletModalProps) {
  const router = useRouter();
  const {
    networkInfo,
    nodeState,
    nodeError,
    peerConnected,
    l1BalanceCkb,
    availableL2Ckb,
    lockedTlcCkb,
    busyAction,
    clearActionError,
    refresh,
    openChannel,
    retryNode,
  } = useFiberBrowserNode();
  const toast = useToast();

  const [depositInput, setDepositInput] = useState(String(suggestedDepositCkb ?? 700));
  const depositCkb = parseNumericInput(depositInput, 0);
  const [lastFundingTx, setLastFundingTx] = useState<string | null>(null);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const depositSectionRef = useRef<HTMLDivElement | null>(null);
  const notifiedNodeErrRef = useRef<string | null>(null);
  const depositHydratedRef = useRef(false);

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
      toast.info('Balances Refreshed', 'Synced latest L1 & Fiber L2 balances.');
    } finally {
      setRefreshing(false);
    }
  };

  const handleOpenChannel = async () => {
    clearActionError();
    setLastFundingTx(null);
    try {
      const res = await openChannel(depositCkb);
      setLastFundingTx(res.fundingTxHash);
      toast.success(
        'Fiber Channel Opening',
        `Signed ${formatCkb(depositCkb)} funding tx (${shortenHash(res.fundingTxHash, 8, 6)}). Confirming on L1 (~20–40s).`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to open Fiber channel';
      toast.error('Channel Open Failed', msg);
    }
  };

  const estimatedSpendableCkb = Math.max(0, (Number.isFinite(depositCkb) ? depositCkb : 0) - 100);
  const isIsoError = isIsolationErrorMessage(nodeError);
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
            <span className="section-kicker">Connected Wallet</span>
            <h2 id="wallet-modal-title">{connectedAddress ? (connectedProvider ?? 'CKB Wallet') : 'Connect CKB Wallet'}</h2>
          </div>
          <button type="button" className="wallet-close-btn" onClick={onClose} aria-label="Close wallet dialog">
            <Icon name="close" size={18} />
          </button>
        </div>

        {connectedAddress ? (
          <>
            <div className={`wallet-connected-box${authenticated ? '' : ' is-pending'}`}>
              <div className="wallet-connected-main">
                <div className="wallet-connected-id">
                  <span className="wallet-provider-badge">
                    <Icon name="wallet" size={15} />
                    {authenticated
                      ? `${connectedProvider ?? 'CKB Wallet'} (Verified)`
                      : signingIn
                        ? 'Signing in...'
                        : 'Signature Required'}
                  </span>
                  <div className="wallet-addr-row">
                    <a
                      href={explorerAddressUrl(connectedAddress, networkInfo.explorerBaseUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="wallet-addr-link"
                      translate="no"
                    >
                      {shortenHash(connectedAddress, 10, 8)} ↗
                    </a>
                    <button type="button" className="wallet-copy-btn" onClick={() => void handleCopyAddress()}>
                      <Icon name={copiedAddr ? 'check' : 'copy'} size={13} />
                      {copiedAddr ? 'Copied' : 'Copy'}
                    </button>
                  </div>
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
                      <small>In-Browser Fiber Node</small>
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

                <div className="wallet-compact-balances">
                  <div>
                    <small>Layer 1</small>
                    <strong>{l1BalanceCkb === null ? '...' : formatCkb(l1BalanceCkb)}</strong>
                  </div>
                  <div className="is-l2-highlight">
                    <small>L2 Available</small>
                    <strong>{formatCkb(availableL2Ckb)}</strong>
                  </div>
                  <div>
                    <small>Locked</small>
                    <strong>{formatCkb(lockedTlcCkb)}</strong>
                  </div>
                </div>

                {(isIsoError || (nodeState === 'error' && nodeError)) && (
                  <AlertBanner
                    variant="error"
                    title={isIsoError ? 'Browser Isolation Required for Fiber WASM' : 'Fiber Node Error'}
                    message={
                      isIsoError
                        ? 'Cross-origin isolation (SharedArrayBuffer) is not active in this tab yet. Hard-reload over HTTPS.'
                        : nodeError ?? 'Failed to start In-Browser Fiber node.'
                    }
                    action={
                      isIsoError
                        ? { label: 'Reload Page', onClick: () => window.location.reload() }
                        : { label: 'Retry Node', onClick: retryNode }
                    }
                  />
                )}

                {focusDeposit && networkInfo.coordinator && nodeState === 'ready' && (
                  <div ref={depositSectionRef} className="wallet-deposit-card is-highlighted">
                    {promptMessage && <AlertBanner variant="info" compact message={promptMessage} />}
                    <div className="wallet-deposit-head">
                      <strong>Quick Deposit to Fiber L2</strong>
                      <small>1x L1 signature (~100 CKB reserve)</small>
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

                <button
                  type="button"
                  className="button button-primary wallet-connect-cta"
                  onClick={() => {
                    onClose();
                    router.push('/funds');
                  }}
                >
                  Open L1 &amp; L2 Funds Manager <Icon name="arrow-right" size={16} />
                </button>
              </div>
            )}
          </>
        ) : (
          <>
            <p className="wallet-modal-sub">
              Sign in with MetaMask, JoyID, or OKX. Your browser runs a non-custodial <code>fiber-wasm</code> light node with zero L1 gas per bid.
            </p>
            {authError && <AlertBanner variant="error" title="Sign-In Error" message={authError} />}
            <button type="button" className="button button-primary wallet-connect-cta" onClick={onOpenRealWallet}>
              {signingIn ? 'Waiting for wallet signature...' : 'Connect MetaMask / JoyID / OKX'}
              <Icon name="wallet" size={17} />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
