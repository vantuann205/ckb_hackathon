'use client';

import React from 'react';
import Link from 'next/link';
import { Icon } from './Icon';
import { useFiberBrowserNode } from './FiberBrowserNodeContext';
import { formatCkb } from '@/utils/format';

export function NetworkBanner() {
  const { networkInfo, nodeState, availableL2Ckb } = useFiberBrowserNode();
  const isMainnet = networkInfo.network === 'mainnet';

  return (
    <aside className="template-notice shell" aria-label="Fiber Network protocol status">
      <strong>
        {isMainnet ? 'Fiber Mainnet v0.10.1' : 'Fiber Testnet v0.10.1'} · WASM Light Node
      </strong>
      <span>
        {isMainnet ? 'CKB L1 Mainnet Settlement' : 'CKB Pudge Testnet L1 Settlement'}
        {nodeState === 'ready' && (
          <>
            {' '}· <span translate="no">Browser L2: {formatCkb(availableL2Ckb)}</span>
          </>
        )}
        {' · '}
        <Link className="banner-inline-link" href="/rooms">
          Explore live rooms <Icon name="arrow-right" size={13} />
        </Link>
      </span>
    </aside>
  );
}
