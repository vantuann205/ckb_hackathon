'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useWallet } from '../AppShell';
import { Icon } from '../Icon';
import { AlertBanner } from '../AlertBanner';
import { useToast } from '../ToastContext';
import { api, shannonsToCkb, type ApiAuction } from '@/lib/backend';
import { formatCkb } from '@/utils/format';

type Dashboard = { auctions: ApiAuction[]; activeCount: number; settledCount: number;
  settledVolumeShannons: string; feeShannons: string };

export function SellerDashboardClient() {
  const { connectedAddress, apiToken, authError, openWalletModal } = useWallet();
  const toast = useToast();
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const loadDashboard = useCallback(() => {
    if (!apiToken) return Promise.resolve();
    return api<Dashboard>('/api/dashboard/me', { token: apiToken })
      .then((result) => {
        setData(result);
        setError(null);
      })
      .catch((cause: Error) => setError(cause.message));
  }, [apiToken]);

  useEffect(() => {
    if (!apiToken) { setData(null); return; }
    void loadDashboard();
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void loadDashboard();
    }, 8000);
    const onVisible = () => {
      if (!document.hidden) void loadDashboard();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [apiToken, loadDashboard]);

  const handleCancelRoom = async (roomId: string) => {
    if (!apiToken) return;
    setCancellingId(roomId);
    try {
      await api(`/api/auctions/${roomId}/cancel`, { method: 'POST', token: apiToken });
      setConfirmId(null);
      toast.success('Room Cancelled', 'Seller Bond is being released back to your Fiber L2 channel.');
      await loadDashboard();
    } catch (cause) {
      toast.error('Cancel Failed', cause instanceof Error ? cause.message : 'Could not cancel room');
    } finally {
      setCancellingId(null);
    }
  };

  return <section className="section shell studio-section">
    <div className="section-intro compact"><div><span className="section-kicker">Seller &amp; Host Studio</span>
      <h1>Your Auction Rooms</h1></div>
      <p>Live seller inventory and settled volume from the BidLock coordinator.</p>
    </div>
    {!connectedAddress && (
      <div className="empty-rooms-state">
        <h2>Connect Your CKB Wallet</h2>
        <p>Sign in with MetaMask, JoyID, or OKX to inspect your auction rooms, bonds, and settled L1 payouts.</p>
        <button type="button" className="button button-primary" onClick={openWalletModal}>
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
    {error && <AlertBanner variant="error" title="Could Not Load Studio" message={error} />}
    {data && <>
      <div className="dashboard-kpi-grid">
        <div className="kpi-card"><small>Your Rooms</small><strong>{data.auctions.length}</strong></div>
        <div className="kpi-card"><small>Active Rooms</small><strong>{data.activeCount}</strong></div>
        <div className="kpi-card"><small>Settled Rooms</small><strong>{data.settledCount}</strong></div>
        <div className="kpi-card is-accent"><small>Settled Volume</small>
          <strong>{formatCkb(shannonsToCkb(data.settledVolumeShannons))}</strong>
          <span>Calculated fee: {formatCkb(shannonsToCkb(data.feeShannons))}</span></div>
      </div>
      <div className="dashboard-table-card"><div className="panel-head-row"><h2>Room & Settlement Log</h2>
        <Link className="button button-primary" href="/create">New Room <Icon name="arrow-right" size={16} /></Link></div>
        <div className="table-scroll"><table className="studio-table"><thead><tr>
          <th>Auction Room</th><th>Community Host</th><th>Highest Bid</th><th>Status</th><th>Action</th>
        </tr></thead><tbody>
          {data.auctions.map((room) => {
            const canCancel = ['AWAITING_BOND', 'ACTIVE'].includes(room.status) && !room.highestBidId;
            const highestCkb = shannonsToCkb(room.highestAmountShannons);
            const reserveCkb = shannonsToCkb(room.reserveAmountShannons);
            return (
              <tr key={room.id}>
                <td><strong>{room.title}</strong><small>{room.assetReference ?? room.category ?? ''}</small></td>
                <td>{room.communityHost || 'Direct Seller'}</td>
                <td translate="no">
                  <strong>{highestCkb > 0 ? formatCkb(highestCkb) : 'No bids yet'}</strong>
                  <small>Reserve: {formatCkb(reserveCkb)}</small>
                </td>
                <td>
                  <span className={`room-status-pill status-${room.status.toLowerCase()}`}>
                    {room.status === 'SETTLING' && room.highestBidId ? 'ESCROW / SETTLING' : room.status}
                  </span>
                </td>
                <td>
                  <div className="studio-action-group">
                    {canCancel && confirmId !== room.id && (
                      <button
                        type="button"
                        className="studio-action-btn is-danger"
                        disabled={cancellingId === room.id}
                        onClick={() => setConfirmId(room.id)}
                      >
                        Cancel
                      </button>
                    )}
                    {canCancel && confirmId === room.id && (
                      <>
                        <button
                          type="button"
                          className="studio-action-btn is-danger-solid"
                          disabled={cancellingId === room.id}
                          onClick={() => void handleCancelRoom(room.id)}
                        >
                          {cancellingId === room.id ? 'Cancelling...' : 'Confirm'}
                        </button>
                        <button
                          type="button"
                          className="studio-action-btn"
                          disabled={cancellingId === room.id}
                          onClick={() => setConfirmId(null)}
                        >
                          Keep
                        </button>
                      </>
                    )}
                    <Link className="studio-action-btn is-primary" href={`/rooms/${room.id}`}>
                      Inspect <Icon name="arrow-up-right" size={14} />
                    </Link>
                  </div>
                </td>
              </tr>
            );
          })}
          {data.auctions.length === 0 && <tr><td colSpan={5}>No rooms yet. Create one to see it here.</td></tr>}
        </tbody></table></div>
      </div>
      <AlertBanner
        variant="info"
        compact
        title="Host & Cancellation Rules"
        message="Rooms with no bids can be cancelled anytime to release 100% of your Seller Bond back to Fiber L2. Once a bid is locked, the room runs until the countdown ends."
      />
    </>}
  </section>;
}
