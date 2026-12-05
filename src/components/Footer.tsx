import React from 'react';
import Link from 'next/link';
import { Icon } from './Icon';
import { VALIDATION_SHEET_URL } from '@/data/protocol';

export function Footer() {
  const year = new Date().getFullYear();

  return (
    <footer className="site-footer">
      <div className="shell footer-main">
        <div>
          <Link className="footer-brand" href="/">
            BidLock <span>×</span> Fiber
          </Link>
          <p>
            Instant hold-invoice auctions.
            <br />
            Finalized on CKB Layer 1.
          </p>
        </div>

        <div className="footer-links">
          <span className="footer-label">Explore Protocol</span>
          <Link href="/rooms">
            Live Auction Rooms
            <Icon name="arrow-up-right" size={15} />
          </Link>
          <Link href="/create">
            Launch Seller Room
            <Icon name="arrow-up-right" size={15} />
          </Link>
          <Link href="/dashboard">
            Host Referral Studio
            <Icon name="arrow-up-right" size={15} />
          </Link>
          <a href={VALIDATION_SHEET_URL} target="_blank" rel="noreferrer">
            PMF & Unit Economics Sheet
            <Icon name="arrow-up-right" size={15} />
          </a>
        </div>
      </div>

      <div className="shell footer-bottom">
        <span>© {year} BidLock Protocol · Nervos Fiber Hackathon</span>
        <span>Non-custodial Hold Invoices · Zero L1 bid gas</span>
        <a href="#top">Back to top ↑</a>
      </div>
    </footer>
  );
}
