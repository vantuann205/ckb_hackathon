'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useWallet } from './AppShell';
import { useFiberBrowserNode } from './FiberBrowserNodeContext';
import { useToast } from './ToastContext';
import { AlertBanner } from './AlertBanner';
import { Icon } from './Icon';
import { api, shannonsToCkb } from '@/lib/backend';
import { explorerTxUrl } from '@/lib/network';
import { formatCkb, parseNumericInput, sanitizeNumericInput, shortenHash } from '@/utils/format';

type ActiveBidLock = {
  bidId: string;
  auctionId: string;
  auctionTitle: string;
  amountShannons: string;
  status: string;
};

type ActiveBondLock = {
  auctionId: string;
  auctionTitle: string;
  amountShannons: string;
  status: string;
};

type WalletHistoryItem = {
  id: string;
  kind: 'DEPOSIT' | 'WITHDRAW' | 'BID_LOCK' | 'BID_REFUND' | 'BID_SETTLE' | 'BOND_LOCK' | 'BOND_RELEASE';
  title: string;
  subtitle: string;
  l1DeltaShannons: string;
  l2DeltaShannons: string;
  status: 'PENDING' | 'CONFIRMED' | 'FAILED';
  txHash: string | null;
  channelId: string | null;
  auctionId: string | null;
  createdAt: string;
};

type WalletOverviewResponse = {
  lockedInBidsShannons: string;
  lockedInBondsShannons: string;
  activeBidLocks: ActiveBidLock[];
  activeBondLocks: ActiveBondLock[];
  history: WalletHistoryItem[];
};

function formatSignedCkbAmount(shannonsStr: string): string | null {
  const val = BigInt(shannonsStr || '0');
  if (val === 0n) return null;
  const absCkb = Number(val < 0n ? -val : val) / 100_000_000;
  const formatted = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(absCkb);
  return `${val > 0n ? '+' : '-'}${formatted} CKB`;
}

export function FundsClient() {
  const { connectedAddress, apiToken, authError, openWalletModal } = useWallet();
  const {
    networkInfo,
    nodeState,
    l1BalanceCkb,
    availableL2Ckb,
    lockedTlcCkb,
    readyChannels,
    pendingChannels,
    busyAction,
    refresh,
    openChannel,
    withdrawExcessToL1,
    closeChannel,
    abandonChannel,
  } = useFiberBrowserNode();
  const toast = useToast();

  const [overview, setOverview] = useState<WalletOverviewResponse | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [depositInput, setDepositInput] = useState('700');
  const [withdrawInput, setWithdrawInput] = useState('');
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [historyFilter, setHistoryFilter] = useState<'ALL' | 'TRANSFERS' | 'LOCKS'>('ALL');
  const [refreshing, setRefreshing] = useState(false);

  const depositCkb = parseNumericInput(depositInput, 0);
  const withdrawCkb = parseNumericInput(withdrawInput, 0);
  const maxWithdrawableCkb = Math.floor(availableL2Ckb);

  const loadOverview = useCallback(async () => {
    if (!apiToken) return;
    try {
      const data = await api<WalletOverviewResponse>('/api/wallet/overview', { token: apiToken });
      setOverview(data);
    } catch {
      /* Keep last overview if network momentarily stalls. */
    } finally {
      setLoadingOverview(false);
    }
  }, [apiToken]);

  useEffect(() => {
    if (!apiToken) {
      setOverview(null);
      return;
    }
    setLoadingOverview(true);
    void loadOverview();
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void loadOverview();
    }, 3500);
    const onVisible = () => {
      if (!document.hidden) {
        void loadOverview();
        void refresh();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [apiToken, loadOverview, refresh]);

  const lockedInBidsCkb = overview ? shannonsToCkb(overview.lockedInBidsShannons) : 0;
  const lockedInBondsCkb = overview ? shannonsToCkb(overview.lockedInBondsShannons) : 0;

  const handleDeposit = async () => {
    try {
      const res = await openChannel(depositCkb);
      toast.success(
        'Deposit Broadcast',
        `Signed ${formatCkb(depositCkb)} L1 -> L2 tx (${shortenHash(res.fundingTxHash, 8, 6)}). Confirming automatically.`,
      );
      await loadOverview();
    } catch (err) {
      toast.error('Deposit Failed', err instanceof Error ? err.message : 'Could not open Fiber channel');
    }
  };

  const handleWithdraw = async () => {
    if (!apiToken) return;
    if (withdrawCkb < 100) {
      toast.warning('Minimum 100 CKB', 'CKB L1 cell capacity requires at least 100 CKB per withdrawal.');
      return;
    }
    if (withdrawCkb > maxWithdrawableCkb) {
      toast.warning('Exceeds Available L2', `You can withdraw up to ${formatCkb(maxWithdrawableCkb)} (locked funds excluded).`);
      return;
    }
    try {
      const res = await withdrawExcessToL1(withdrawCkb, apiToken);
      setWithdrawInput('');
      const leftoverNote =
        res.leftoverCkb >= 1
          ? ` ${formatCkb(res.leftoverCkb)} stayed in Fiber (holds, bonds, or channel reserve).`
          : '';
      toast.success(
        'Withdrawn to Layer 1',
        `Sent ${formatCkb(res.paidCkb)} to your L1 wallet (${shortenHash(res.txHash, 8, 6)}).${leftoverNote}`,
      );
      await loadOverview();
    } catch (err) {
      toast.error('Withdraw Failed', err instanceof Error ? err.message : String(err));
    }
  };

  const handleCloseChannel = async (channelId: string) => {
    try {
      await closeChannel(channelId);
      toast.success('Channel Closing', 'Cooperative shutdown sent. Remaining CKB will return to Layer 1.');
      await loadOverview();
    } catch (err) {
      toast.error('Close Failed', err instanceof Error ? err.message : 'Could not close channel');
    }
  };

  const handleAbandonChannel = async (channelId: string) => {
    try {
      await abandonChannel(channelId);
      toast.info('Pending Channel Cancelled', 'Removed unconfirmed pending channel.');
    } catch (err) {
      toast.error('Cancel Failed', err instanceof Error ? err.message : 'Could not cancel pending channel');
    }
  };

  const filteredHistory = useMemo(() => {
    const list = overview?.history ?? [];
    if (historyFilter === 'TRANSFERS') {
      return list.filter((i) => i.kind === 'DEPOSIT' || i.kind === 'WITHDRAW');
    }
    if (historyFilter === 'LOCKS') {
      return list.filter((i) => i.kind !== 'DEPOSIT' && i.kind !== 'WITHDRAW');
    }
    return list;
  }, [overview?.history, historyFilter]);

  const recentHistory = (overview?.history ?? []).slice(0, 6);

  return (
    <section className="section shell studio-section">
      <div className="section-intro compact">
        <div>
          <span className="section-kicker">L1 &amp; Fiber L2 Treasury</span>
          <h1>Funds &amp; Liquidity</h1>
        </div>
        <div className="funds-head-actions">
          <p>Deposit from Layer 1, withdraw available excess L2 anytime, and track every lock and transfer live.</p>
          {connectedAddress && (
            <button
              type="button"
              className="button button-ghost"
              disabled={refreshing}
              onClick={async () => {
                setRefreshing(true);
                await Promise.all([refresh(), loadOverview()]);
                setRefreshing(false);
                toast.info('Synced', 'Updated L1, Fiber L2, and lock balances.');
              }}
            >
              <Icon name="refresh" size={16} />
              {refreshing ? 'Syncing...' : 'Sync Balances'}
            </button>
          )}
        </div>
      </div>

      {!connectedAddress && (
        <div className="empty-rooms-state">
          <h2>Connect Your CKB Wallet</h2>
          <p>Sign in with MetaMask, JoyID, or OKX to view your Layer 1 / Layer 2 balances, locks, and history.</p>
          <button type="button" className="button button-primary" onClick={() => openWalletModal()}>
            Connect Wallet <Icon name="wallet" size={16} />
          </button>
        </div>
      )}

      {connectedAddress && !apiToken && (
        <AlertBanner
          variant={authError ? 'error' : 'info'}
          title={authError ? 'Sign-In Error' : 'Verifying Wallet Signature'}
          message={authError ?? 'Signing in to the BidLock coordinator...'}
          action={{ label: 'Open Wallet Modal', onClick: () => openWalletModal() }}
        />
      )}

      {connectedAddress && apiToken && (
        <>
          <div className="dashboard-kpi-grid" translate="no">
            <div className="kpi-card">
              <small>Layer 1 Wallet</small>
              <strong>{l1BalanceCkb === null ? 'Loading...' : formatCkb(l1BalanceCkb)}</strong>
              <span>Available on {networkInfo.network === 'mainnet' ? 'CKB Mainnet' : 'Pudge Testnet'}</span>
            </div>
            <div className="kpi-card is-accent">
              <small>L2 Available (Withdrawable)</small>
              <strong>{formatCkb(availableL2Ckb)}</strong>
              <span>Free to bid or withdraw to L1</span>
            </div>
            <div className="kpi-card">
              <small>Locked in Bids (Bidder)</small>
              <strong>{formatCkb(lockedInBidsCkb)}</strong>
              <span>{overview?.activeBidLocks.length ?? 0} active bid hold(s)</span>
            </div>
            <div className="kpi-card">
              <small>Locked in Seller Bonds</small>
              <strong>{formatCkb(lockedInBondsCkb)}</strong>
              <span>{overview?.activeBondLocks.length ?? 0} active room bond(s)</span>
            </div>
          </div>

          {(overview?.activeBidLocks.length || overview?.activeBondLocks.length || lockedTlcCkb > 0) ? (
            <div className="funds-locks-grid">
              <div className="dashboard-table-card">
                <div className="panel-head-row">
                  <h2>Active Bid Locks (Bidder)</h2>
                  <span className="room-status-pill status-active" translate="no">
                    {formatCkb(lockedInBidsCkb)}
                  </span>
                </div>
                {overview && overview.activeBidLocks.length > 0 ? (
                  <div className="funds-lock-list">
                    {overview.activeBidLocks.map((lock) => (
                      <div key={lock.bidId} className="funds-lock-row">
                        <div>
                          <strong>{lock.auctionTitle}</strong>
                          <small>{lock.status.replaceAll('_', ' ')}</small>
                        </div>
                        <div className="funds-lock-right">
                          <strong translate="no">{formatCkb(shannonsToCkb(lock.amountShannons))}</strong>
                          <Link className="table-action-link" href={`/rooms/${lock.auctionId}`}>
                            Room <Icon name="arrow-up-right" size={14} />
                          </Link>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="funds-empty-note">No active bid holds.</p>
                )}
              </div>

              <div className="dashboard-table-card">
                <div className="panel-head-row">
                  <h2>Active Seller Bonds (Host)</h2>
                  <span className="room-status-pill status-settled" translate="no">
                    {formatCkb(lockedInBondsCkb)}
                  </span>
                </div>
                {overview && overview.activeBondLocks.length > 0 ? (
                  <div className="funds-lock-list">
                    {overview.activeBondLocks.map((lock) => (
                      <div key={lock.auctionId} className="funds-lock-row">
                        <div>
                          <strong>{lock.auctionTitle}</strong>
                          <small>Status: {lock.status}</small>
                        </div>
                        <div className="funds-lock-right">
                          <strong translate="no">{formatCkb(shannonsToCkb(lock.amountShannons))}</strong>
                          <Link className="table-action-link" href={`/rooms/${lock.auctionId}`}>
                            Room <Icon name="arrow-up-right" size={14} />
                          </Link>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="funds-empty-note">No active Seller Bonds locked.</p>
                )}
              </div>
            </div>
          ) : null}

          <div className="funds-action-grid">
            <div className="dashboard-table-card funds-action-card">
              <div className="panel-head-row">
                <div>
                  <h2>Deposit L1 to Fiber L2</h2>
                  <small className="funds-sub-hint">1x L1 signature (~100 CKB channel reserve)</small>
                </div>
              </div>
              <div className="bid-input-wrap">
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  placeholder="700"
                  value={depositInput}
                  onChange={(e) => setDepositInput(sanitizeNumericInput(e.target.value))}
                  aria-label="Deposit amount in CKB"
                />
                <span translate="no">≈ {formatCkb(Math.max(0, depositCkb - 100))} spendable</span>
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
                disabled={nodeState !== 'ready' || Boolean(busyAction) || depositCkb < 150}
                onClick={() => void handleDeposit()}
              >
                {nodeState !== 'ready'
                  ? 'Starting Fiber Node...'
                  : busyAction ?? `Deposit ${depositCkb.toLocaleString()} CKB to L2`}
              </button>
            </div>

            <div className="dashboard-table-card funds-action-card">
              <div className="panel-head-row">
                <div>
                  <h2>Withdraw L2 to Layer 1</h2>
                  <small className="funds-sub-hint">
                    Max withdrawable: {formatCkb(maxWithdrawableCkb)} (holds/bonds excluded; multi-channel splits automatically)
                  </small>
                </div>
              </div>
              <div className="bid-input-wrap">
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  placeholder={maxWithdrawableCkb >= 100 ? String(maxWithdrawableCkb) : '100'}
                  value={withdrawInput}
                  onChange={(e) => {
                    const next = sanitizeNumericInput(e.target.value);
                    const n = parseNumericInput(next, 0);
                    if (maxWithdrawableCkb > 0 && n > maxWithdrawableCkb) {
                      setWithdrawInput(String(maxWithdrawableCkb));
                    } else {
                      setWithdrawInput(next);
                    }
                  }}
                  aria-label="Withdraw amount in CKB"
                />
                <button
                  type="button"
                  className="funds-max-btn"
                  disabled={maxWithdrawableCkb < 100}
                  onClick={() => setWithdrawInput(String(maxWithdrawableCkb))}
                >
                  Max ({formatCkb(maxWithdrawableCkb)})
                </button>
              </div>
              <p className="funds-empty-note">
                {maxWithdrawableCkb < 100
                  ? `Only ${formatCkb(maxWithdrawableCkb)} is free on Fiber. CKB L1 needs 100 CKB per cell, so instant withdraw is disabled. The ${formatCkb(lockedInBondsCkb + lockedInBidsCkb)} lock stays until the room ends — then Close Channel to return leftover + bond + reserve to L1.`
                  : 'Pays Fiber L2 to your L1 wallet. Holds and bonds stay locked. Minimum 100 CKB.'}
              </p>
              <button
                type="button"
                className="button button-primary wallet-connect-cta"
                disabled={
                  nodeState !== 'ready' ||
                  Boolean(busyAction) ||
                  maxWithdrawableCkb < 100 ||
                  withdrawCkb < 100 ||
                  withdrawCkb > maxWithdrawableCkb
                }
                onClick={() => void handleWithdraw()}
              >
                {busyAction ??
                  (maxWithdrawableCkb < 100
                    ? `Need 100 CKB free (only ${formatCkb(maxWithdrawableCkb)})`
                    : withdrawCkb >= 100
                      ? `Withdraw ${formatCkb(withdrawCkb)} to L1`
                      : 'Enter amount (min 100 CKB)')}
              </button>
            </div>
          </div>

          {(readyChannels.length > 0 || pendingChannels.length > 0) && (
            <div className="dashboard-table-card">
              <div className="panel-head-row">
                <h2>Fiber L2 Channels</h2>
                <small className="funds-sub-hint">
                  Total L2 Channel Locked: {formatCkb(lockedTlcCkb)}
                </small>
              </div>
              <div className="channel-list-box">
                {pendingChannels.map((ch) => (
                  <div key={ch.channel_id} className="channel-row is-pending">
                    <div>
                      <small>Pending Channel ({shortenHash(ch.channel_id, 8, 6)})</small>
                      <strong>Confirming on CKB L1 (~20–40s): {ch.state?.state_name ?? 'PENDING'}</strong>
                    </div>
                    <button
                      type="button"
                      className="wallet-disconnect-btn"
                      disabled={Boolean(busyAction)}
                      onClick={() => void handleAbandonChannel(ch.channel_id)}
                    >
                      Cancel Pending
                    </button>
                  </div>
                ))}
                {readyChannels.map((ch) => {
                  const localCkb = Number(BigInt(ch.local_balance || '0x0')) / 100_000_000;
                  const pendingOutCkb = Number(BigInt(ch.offered_tlc_balance || '0x0')) / 100_000_000;
                  const spendableCkb = Math.max(0, localCkb - pendingOutCkb);
                  return (
                    <div key={ch.channel_id} className="channel-row">
                      <div>
                        <small>Ready Channel ({shortenHash(ch.channel_id, 8, 6)})</small>
                        <strong>
                          {formatCkb(spendableCkb)} withdrawable
                          {pendingOutCkb > 0 ? ` / ${formatCkb(pendingOutCkb)} locked` : ''}
                        </strong>
                      </div>
                      <button
                        type="button"
                        className="wallet-disconnect-btn"
                        disabled={Boolean(busyAction) || pendingOutCkb > 0}
                        title={
                          pendingOutCkb > 0
                            ? 'Close is disabled while a bid or seller bond is locked. After the room ends, Close Channel returns leftover + lock + reserve to L1.'
                            : 'Close entire channel and return all capacity + reserve to L1'
                        }
                        onClick={() => void handleCloseChannel(ch.channel_id)}
                      >
                        {pendingOutCkb > 0 ? `Bond locked (${formatCkb(pendingOutCkb)})` : 'Close Channel to L1'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="dashboard-table-card">
            <div className="panel-head-row">
              <h2>L1 &amp; L2 Activity History</h2>
              {overview && overview.history.length > 0 && (
                <button
                  type="button"
                  className="button button-ghost"
                  onClick={() => setHistoryModalOpen(true)}
                >
                  View All ({overview.history.length}) <Icon name="arrow-up-right" size={15} />
                </button>
              )}
            </div>

            <div className="table-scroll">
              <table className="studio-table">
                <thead>
                  <tr>
                    <th>Activity</th>
                    <th>Date &amp; Time</th>
                    <th>L1 Change</th>
                    <th>L2 Change</th>
                    <th>Status</th>
                    <th>Reference</th>
                  </tr>
                </thead>
                <tbody>
                  {recentHistory.map((item) => {
                    const l1Change = formatSignedCkbAmount(item.l1DeltaShannons);
                    const l2Change = formatSignedCkbAmount(item.l2DeltaShannons);
                    return (
                      <tr key={item.id}>
                        <td>
                          <strong>{item.title}</strong>
                          <small>{item.subtitle}</small>
                        </td>
                        <td translate="no">{new Date(item.createdAt).toLocaleString()}</td>
                        <td translate="no">
                          {l1Change ? (
                            <span className={`delta-pill ${item.l1DeltaShannons.startsWith('-') ? 'delta-neg' : 'delta-pos'}`}>
                              {l1Change}
                            </span>
                          ) : (
                            <span className="delta-muted">—</span>
                          )}
                        </td>
                        <td translate="no">
                          {l2Change ? (
                            <span className={`delta-pill ${item.l2DeltaShannons.startsWith('-') ? 'delta-neg' : 'delta-pos'}`}>
                              {l2Change}
                            </span>
                          ) : (
                            <span className="delta-muted">—</span>
                          )}
                        </td>
                        <td>
                          <span
                            className={`room-status-pill ${
                              item.status === 'CONFIRMED' ? 'status-live' : 'status-awaiting_bond'
                            }`}
                          >
                            {item.status}
                          </span>
                        </td>
                        <td>
                          {item.txHash ? (
                            <a
                              href={explorerTxUrl(item.txHash, networkInfo.explorerBaseUrl)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="studio-action-btn is-primary"
                            >
                              Tx <Icon name="arrow-up-right" size={14} />
                            </a>
                          ) : item.auctionId ? (
                            <Link className="studio-action-btn is-primary" href={`/rooms/${item.auctionId}`}>
                              Room <Icon name="arrow-up-right" size={14} />
                            </Link>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {!loadingOverview && recentHistory.length === 0 && (
                    <tr>
                      <td colSpan={6}>No deposits, withdrawals, or hold locks yet.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {historyModalOpen && (
        <div
          className="wallet-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="history-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setHistoryModalOpen(false);
          }}
        >
          <div className="wallet-modal-card funds-history-modal">
            <div className="wallet-modal-head">
              <div>
                <span className="section-kicker">Full Ledger</span>
                <h2 id="history-modal-title">All L1 &amp; L2 Transactions</h2>
              </div>
              <button
                type="button"
                className="wallet-close-btn"
                onClick={() => setHistoryModalOpen(false)}
                aria-label="Close history modal"
              >
                <Icon name="close" size={18} />
              </button>
            </div>

            <div className="filter-pills" role="tablist" aria-label="Filter transaction history">
              {[
                { id: 'ALL' as const, label: 'All Activity' },
                { id: 'TRANSFERS' as const, label: 'Deposits & Withdrawals' },
                { id: 'LOCKS' as const, label: 'Bids & Seller Bonds' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={historyFilter === tab.id}
                  className={historyFilter === tab.id ? 'is-active' : ''}
                  onClick={() => setHistoryFilter(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="funds-modal-table-wrap">
              <table className="studio-table">
                <thead>
                  <tr>
                    <th>Activity</th>
                    <th>Date &amp; Time</th>
                    <th>L1 Change</th>
                    <th>L2 Change</th>
                    <th>Status</th>
                    <th>Reference</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredHistory.map((item) => {
                    const l1Change = formatSignedCkbAmount(item.l1DeltaShannons);
                    const l2Change = formatSignedCkbAmount(item.l2DeltaShannons);
                    return (
                      <tr key={item.id}>
                        <td>
                          <strong>{item.title}</strong>
                          <small>{item.subtitle}</small>
                        </td>
                        <td translate="no">{new Date(item.createdAt).toLocaleString()}</td>
                        <td translate="no">
                          {l1Change ? (
                            <span className={`delta-pill ${item.l1DeltaShannons.startsWith('-') ? 'delta-neg' : 'delta-pos'}`}>
                              {l1Change}
                            </span>
                          ) : (
                            <span className="delta-muted">—</span>
                          )}
                        </td>
                        <td translate="no">
                          {l2Change ? (
                            <span className={`delta-pill ${item.l2DeltaShannons.startsWith('-') ? 'delta-neg' : 'delta-pos'}`}>
                              {l2Change}
                            </span>
                          ) : (
                            <span className="delta-muted">—</span>
                          )}
                        </td>
                        <td>
                          <span
                            className={`room-status-pill ${
                              item.status === 'CONFIRMED' ? 'status-live' : 'status-awaiting_bond'
                            }`}
                          >
                            {item.status}
                          </span>
                        </td>
                        <td>
                          {item.txHash ? (
                            <a
                              href={explorerTxUrl(item.txHash, networkInfo.explorerBaseUrl)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="studio-action-btn is-primary"
                            >
                              Tx <Icon name="arrow-up-right" size={14} />
                            </a>
                          ) : item.auctionId ? (
                            <Link
                              className="studio-action-btn is-primary"
                              href={`/rooms/${item.auctionId}`}
                              onClick={() => setHistoryModalOpen(false)}
                            >
                              Room <Icon name="arrow-up-right" size={14} />
                            </Link>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
