'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useWallet } from '../AppShell';
import { Icon } from '../Icon';
import { api, shannonsToCkb, type ApiAuction } from '@/lib/backend';
import { formatCkb } from '@/utils/format';

type Dashboard = { auctions: ApiAuction[]; activeCount: number; settledCount: number;
  settledVolumeShannons: string; feeShannons: string };

export function SellerDashboardClient() {
  const { connectedAddress, apiToken, authError, openWalletModal } = useWallet();
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!apiToken) { setData(null); return; }
    let active = true;
    const load = () => api<Dashboard>('/api/dashboard/me', { token: apiToken })
      .then((result) => { if (active) { setData(result); setError(null); } })
      .catch((cause: Error) => { if (active) setError(cause.message); });
    void load();
    const timer = window.setInterval(() => void load(), 5000);
    return () => { active = false; window.clearInterval(timer); };
  }, [apiToken]);

  return <section className="section shell studio-section">
    <div className="section-intro compact"><div><span className="section-kicker">Neon Database</span>
      <h1>Your Auction Rooms</h1></div>
      <p>Live seller inventory and settled volume from the BidLock coordinator.</p>
    </div>
    {!connectedAddress && <button type="button" className="button button-primary" onClick={openWalletModal}>Connect Wallet</button>}
    {connectedAddress && !apiToken && <p>{authError ?? 'Signing in...'}</p>}
    {error && <p role="alert">{error}</p>}
    {data && <>
      <div className="dashboard-kpi-grid">
        <div className="kpi-card"><small>Your Rooms</small><strong>{data.auctions.length}</strong></div>
        <div className="kpi-card"><small>Active Rooms</small><strong>{data.activeCount}</strong></div>
        <div className="kpi-card"><small>Settled Rooms</small><strong>{data.settledCount}</strong></div>
        <div className="kpi-card is-accent"><small>Mock Settled Volume</small>
          <strong>{formatCkb(shannonsToCkb(data.settledVolumeShannons))}</strong>
          <span>Calculated fee: {formatCkb(shannonsToCkb(data.feeShannons))}</span></div>
      </div>
      <div className="dashboard-table-card"><div className="panel-head-row"><h2>Room & Settlement Log</h2>
        <Link className="button button-primary" href="/create">New Room <Icon name="arrow-right" size={16} /></Link></div>
        <div className="table-scroll"><table className="studio-table"><thead><tr>
          <th>Auction Room</th><th>Community Host</th><th>Highest Bid</th><th>Status</th><th>Action</th>
        </tr></thead><tbody>
          {data.auctions.map((room) => <tr key={room.id}>
            <td><strong>{room.title}</strong><small>{room.assetReference ?? room.category ?? ''}</small></td>
            <td>{room.communityHost ?? '—'}</td>
            <td>{formatCkb(shannonsToCkb(room.highestAmountShannons))}</td>
            <td><span className={`room-status-pill status-${room.status.toLowerCase()}`}>{room.status}</span></td>
            <td><Link className="table-action-link" href={`/rooms/${room.id}`}>Inspect <Icon name="arrow-up-right" size={14} /></Link></td>
          </tr>)}
          {data.auctions.length === 0 && <tr><td colSpan={5}>No rooms yet. Create one to see it here.</td></tr>}
        </tbody></table></div>
      </div>
      <p>Referral payouts and Pro subscriptions are not connected to a payment system yet.</p>
    </>}
  </section>;
}
