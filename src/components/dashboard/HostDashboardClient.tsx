'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { AUCTION_ROOMS } from '@/data/rooms';
import { ckbToUsd, formatCkb, formatUsd } from '@/utils/format';
import { Icon } from '../Icon';

export function HostDashboardClient() {
  const [proEnabled, setProEnabled] = useState(false);
  const [copiedRef, setCopiedRef] = useState(false);

  const referralUrl = 'https://bidlock.testnet.ckb.dev/rooms?ref=ckb-collectors-guild';

  const handleCopyReferral = async () => {
    try {
      await navigator.clipboard.writeText(referralUrl);
      setCopiedRef(true);
      window.setTimeout(() => setCopiedRef(false), 1800);
    } catch {
      setCopiedRef(false);
    }
  };

  return (
    <section className="section shell studio-section">
      <div className="section-intro compact" data-reveal>
        <div>
          <span className="section-kicker">Host & Moderator Studio</span>
          <h1>
            Referral Splits &
            <br />
            <em>Room Analytics.</em>
          </h1>
        </div>
        <p>
          Track settlement volume, monitor your 20% Discord and Telegram referral payouts, and manage Pro Seller host perks ($19/mo).
        </p>
      </div>

      <div className="dashboard-kpi-grid" data-reveal>
        <div className="kpi-card">
          <small>Active & Settled Rooms</small>
          <strong>{AUCTION_ROOMS.length}</strong>
          <span>4 live · 1 ending soon · 1 settled</span>
        </div>
        <div className="kpi-card">
          <small>Tracked Auction GMV</small>
          <strong>$1,293.00</strong>
          <span>107,750 CKB cumulative bids</span>
        </div>
        <div className="kpi-card is-accent">
          <small>20% Admin Referral Earnings</small>
          <strong>$5.17</strong>
          <span>Zero token subsidies</span>
        </div>
        <div className="kpi-card">
          <small>Target Outbid Reuse</small>
          <strong>&gt; 35%</strong>
          <span>Re-bid within 24h via Fiber refund</span>
        </div>
      </div>

      <div className="dashboard-panels">
        <div className="dashboard-table-card" data-reveal>
          <div className="panel-head-row">
            <div>
              <span className="section-kicker">Hosted Inventory</span>
              <h2>Room & Settlement Log</h2>
            </div>
            <Link className="button button-primary" href="/create">
              New Room <Icon name="bolt" size={15} />
            </Link>
          </div>

          <div className="table-scroll">
            <table className="studio-table">
              <thead>
                <tr>
                  <th>Auction Room</th>
                  <th>Community Host</th>
                  <th>Highest Bid</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {AUCTION_ROOMS.map((room) => (
                  <tr key={room.slug}>
                    <td>
                      <strong>{room.title}</strong>
                      <small>{room.assetTypeTag}</small>
                    </td>
                    <td>{room.communityHost}</td>
                    <td>
                      <strong>{formatCkb(room.currentBidCkb)}</strong>
                      <small>{formatUsd(ckbToUsd(room.currentBidCkb))}</small>
                    </td>
                    <td>
                      <span className={`room-status-pill status-${room.status.toLowerCase()}`}>{room.status}</span>
                    </td>
                    <td>
                      <Link className="table-action-link" href={`/rooms/${room.slug}`}>
                        Inspect <Icon name="arrow-up-right" size={14} />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <aside className="dashboard-sidebar" data-reveal>
          <div className="sidebar-box">
            <span className="section-kicker">Discord / TG Referral Link</span>
            <h3>Earn 20% on every settled room</h3>
            <p>
              Paste this attribution link in your community announcements so BidLock credits your moderator address automatically at CKB settlement.
            </p>
            <div className="sheet-hash-box">{referralUrl}</div>
            <button type="button" className="button button-ghost sidebar-full-btn" onClick={handleCopyReferral}>
              <Icon name="copy" size={15} /> {copiedRef ? 'Copied Referral URL' : 'Copy Referral Link'}
            </button>
          </div>

          <div className={`sidebar-box pro-tier-box${proEnabled ? ' is-subscribed' : ''}`}>
            <span className="section-kicker">Pro Seller & Host Plan</span>
            <h3>$19 / month</h3>
            <p>
              Unlock custom room branding, exportable CSV bid logs, webhook alerts, and priority Discord/Telegram drop notifications.
            </p>
            <button type="button" className="button button-primary sidebar-full-btn" onClick={() => setProEnabled((v) => !v)}>
              {proEnabled ? 'Pro Plan Preview Active ✓' : 'Preview Pro Seller Plan'}
            </button>
          </div>
        </aside>
      </div>
    </section>
  );
}
