import React from 'react';
import Link from 'next/link';
import { Icon } from '@/components/Icon';

export default function NotFoundPage() {
  return (
    <section className="section shell not-found-section">
      <div className="not-found-card" data-reveal>
        <span className="section-kicker">404 / Room Missing</span>
        <h1>
          That auction room <em>was not found.</em>
        </h1>
        <p>
          The room URL may have expired or settled on CKB L1. Browse active Fiber auction rooms or open a new room with a seller bond.
        </p>
        <div className="not-found-actions">
          <Link className="button button-primary" href="/rooms">
            Browse Live Rooms <Icon name="arrow-right" size={17} />
          </Link>
          <Link className="button button-ghost" href="/">
            Back Home
          </Link>
        </div>
      </div>
    </section>
  );
}
