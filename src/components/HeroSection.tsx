import React from 'react';
import Link from 'next/link';
import { Icon } from './Icon';
import { HoldInvoiceSimulator } from './HoldInvoiceSimulator';

export function HeroSection() {
  return (
    <section className="hero shell" aria-labelledby="hero-title">
      <div className="hero-copy">
        <div className="eyebrow-row">
          <span className="eyebrow">
            <i /> Fiber Network · CKB Settlement
          </span>
          <span className="hero-location">Real-Time Hold-Invoice Auction Rooms</span>
        </div>

        <h1 id="hero-title">
          Instant auctions,
          <br />
          <span>zero locked gas,</span>
          <em>settled on CKB.</em>
        </h1>

        <div className="hero-bottom">
          <p>
            Sellers lock a bond via Fiber hold invoice, bidders compete off-chain with zero L1 gas, and outbid liquidity cancels back in real time.
          </p>
          <div className="hero-actions">
            <Link className="button button-primary" href="/rooms">
              Explore Live Rooms <Icon name="arrow-right" size={17} />
            </Link>
            <Link className="button button-ghost" href="/create">
              Launch Room <Icon name="bolt" size={17} />
            </Link>
          </div>
        </div>
      </div>

      <div className="hero-demo-wrap">
        <div className="hero-stamp" aria-hidden="true">
          <svg viewBox="0 0 100 100">
            <defs>
              <path id="stamp-path" d="M50,50 m-35,0 a35,35 0 1,1 70,0 a35,35 0 1,1 -70,0" />
            </defs>
            <text>
              <textPath href="#stamp-path">FIBER HOLD INVOICE · CKB L1 FINALITY · </textPath>
            </text>
          </svg>
          <span>BL</span>
        </div>
        <HoldInvoiceSimulator />
      </div>
    </section>
  );
}
