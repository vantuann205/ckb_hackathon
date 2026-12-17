'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Icon } from './Icon';
import { useWallet } from './AppShell';
import { useFiberBrowserNode } from './FiberBrowserNodeContext';
import { formatCkb } from '@/utils/format';

export function NetworkBanner() {
  const pathname = usePathname();
  const { openWalletModal } = useWallet();
  const { networkInfo, nodeState, availableL2Ckb } = useFiberBrowserNode();
  const isMainnet = networkInfo.network === 'mainnet';

  if (pathname === '/') return null;

  return (
    <aside className="template-notice shell" aria-label="Fiber Network protocol status">
      <strong>
        {isMainnet ? 'Fiber Mainnet v0.10.1' : 'Fiber Testnet v0.10.1'} (WASM Light Node)
      </strong>
      <span>
        {isMainnet ? 'CKB L1 Mainnet Settlement' : 'CKB Pudge Testnet L1 Settlement'}
        {nodeState === 'ready' && (
          <>
            {' '}— <span translate="no">Browser L2: {formatCkb(availableL2Ckb)}</span>
            {availableL2Ckb === 0 && (
              <>
                {' '}—{' '}
                <button
                  type="button"
                  className="banner-inline-btn"
                  onClick={() =>
                    openWalletModal({
                      focusDeposit: true,
                      suggestedDepositCkb: 700,
                      promptMessage: 'Deposit to your In-Browser Fiber L2 channel to unlock instant zero-gas bidding.',
                    })
                  }
                >
                  Deposit L2 <Icon name="arrow-right" size={13} />
                </button>
              </>
            )}
          </>
        )}
        {nodeState === 'error' && (
          <>
            {' '}—{' '}
            <button type="button" className="banner-inline-btn is-error" onClick={() => openWalletModal()}>
              Fix Node <Icon name="alert-circle" size={13} />
            </button>
          </>
        )}
        {' — '}
        <Link className="banner-inline-link" href="/rooms">
          Explore live rooms <Icon name="arrow-right" size={13} />
        </Link>
      </span>
    </aside>
  );
}
