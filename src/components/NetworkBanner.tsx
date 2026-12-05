import React from 'react';
import Link from 'next/link';
import { Icon } from './Icon';

export function NetworkBanner() {
  return (
    <aside className="template-notice shell" aria-label="Fiber Network protocol status">
      <strong>Fiber Testnet v0.10.1</strong>
      <span>
        CKB Meepo L1 Anchor · Zero-gas conditional hold invoices active.{' '}
        <Link className="banner-inline-link" href="/rooms">
          Explore live rooms <Icon name="arrow-right" size={13} />
        </Link>
      </span>
    </aside>
  );
}
