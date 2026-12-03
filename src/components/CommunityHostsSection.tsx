import React from 'react';
import Link from 'next/link';
import { PMF_TARGETS } from '@/data/protocol';
import { Icon } from './Icon';

export function CommunityHostsSection() {
  return (
    <section className="section builder-section shell" id="pmf" aria-labelledby="builder-title">
      <div className="builder-grid">
        <div className="builder-story" data-reveal>
          <span className="section-kicker">05 / Community Distribution & PMF</span>
          <h2 id="builder-title">
            Built for Discord.
            <br />
            Built for Telegram.
            <br />
            <em>Non-custodial.</em>
          </h2>
          <p className="builder-lead">
            Community hosts already run manual auctions inside group chats but lose trust to unpaid winners and slow L1 escrow.
          </p>
          <p>
            BidLock turns any Discord or Telegram drop into a verifiable room link with automatic hold-invoice cancellation and a 20% moderator revenue share, keeping funds strictly non-custodial.
          </p>
        </div>

        <div className="builder-cards">
          <Link className="builder-card founder-card" href="/dashboard" data-reveal>
            <span className="builder-card-label">Host Referral Engine</span>
            <div className="builder-card-art" aria-hidden="true">
              <i />
              <i />
              <b />
            </div>
            <strong>Discord & TG Moderator Studio</strong>
            <small>
              Open Host Studio <Icon name="arrow-up-right" size={15} />
            </small>
          </Link>

          <div className="builder-card education-card" data-reveal>
            <span className="builder-card-label">Beta PMF Targets</span>
            <strong>Habit-forming weekly auctions</strong>
            <p>
              Tracked weekly in our public validation sheet without artificial token farming or subsidy loops.
            </p>
            <div className="cert-list">
              {PMF_TARGETS.map((item) => (
                <span key={item.metric}>
                  <Icon name="check" size={14} /> {item.metric}: {item.target}
                </span>
              ))}
            </div>
          </div>

          <div className="portrait-card pmf-highlight-card" data-reveal>
            <div className="portrait-copy">
              <span>Safety & Custody Guardrail</span>
              <strong>
                Zero pooled funds.
                <br />
                Instant refunds.
              </strong>
              <small>Hold Invoices remain conditional until CKB L1 finality</small>
            </div>
            <div className="pmf-badge-panel">
              <div className="pmf-stat-row">
                <small>Seller Bond SLA</small>
                <strong>Required before room activation</strong>
              </div>
              <div className="pmf-stat-row">
                <small>Outbid Handling</small>
                <strong>cancel_invoice in &lt;50ms</strong>
              </div>
              <div className="pmf-stat-row">
                <small>Final Proof</small>
                <strong>CKB L1 Cell Anchor</strong>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
