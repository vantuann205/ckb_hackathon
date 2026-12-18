'use client';

import React from 'react';

function brandKey(name: string | null | undefined): string {
  return (name ?? '').trim().toLowerCase();
}

export function WalletBrandMark({
  name,
  size = 36,
}: {
  name: string | null | undefined;
  size?: number;
}) {
  const key = brandKey(name);
  const title = name?.trim() || 'Wallet';

  if (key.includes('metamask')) {
    return (
      <svg width={size} height={size} viewBox="0 0 36 36" aria-hidden="true" className="wallet-brand-mark">
        <rect width="36" height="36" rx="10" fill="#1a1523" />
        <path fill="#E2761B" d="M8.2 9.4 17.7 6.8l8.9 2.7-1.9 8.1.7 7.2-6.4 3.2-6.6-3.2.6-7.2z" />
        <path fill="#E4761B" d="M8.2 9.4 16 15.6l-1.4 5.1-6.4-11.3zm19.6 0L14.8 20.7l1.2 5.1 11.8-16.4z" />
        <path fill="#D7C1B3" d="m12.7 24.1 2.3 1.8-6.2.2 3.9-2zm10.6 0 3.9 2-6.2-.2 2.3-1.8z" />
        <path fill="#233447" d="m15.1 20.6 1.2 5.1-2.4-1.8.1-2.1 1.1-1.2zm5.8 0 1.1 1.2.1 2.1-2.4 1.8 1.2-5.1z" />
        <title>{title}</title>
      </svg>
    );
  }

  if (key.includes('okx') || key.includes('okex')) {
    return (
      <svg width={size} height={size} viewBox="0 0 36 36" aria-hidden="true" className="wallet-brand-mark">
        <rect width="36" height="36" rx="10" fill="#111" />
        <path fill="#fff" d="M10 10h6.4v6.4H10zm9.6 0H26v6.4h-6.4zM10 19.6h6.4V26H10zm9.6 0H26V26h-6.4zM17.4 17.4h1.2v1.2h-1.2z" />
        <title>{title}</title>
      </svg>
    );
  }

  if (key.includes('joyid') || key.includes('joy id')) {
    return (
      <svg width={size} height={size} viewBox="0 0 36 36" aria-hidden="true" className="wallet-brand-mark">
        <rect width="36" height="36" rx="10" fill="#57E389" />
        <circle cx="18" cy="15" r="5.2" fill="#111016" />
        <path fill="#111016" d="M9.5 26.2c1.6-4.2 4.7-6.3 8.5-6.3s6.9 2.1 8.5 6.3H9.5z" />
        <title>{title}</title>
      </svg>
    );
  }

  if (key.includes('unisat')) {
    return (
      <svg width={size} height={size} viewBox="0 0 36 36" aria-hidden="true" className="wallet-brand-mark">
        <rect width="36" height="36" rx="10" fill="#F7931A" />
        <path fill="#fff" d="M18 8.5c5.2 0 9.5 4.3 9.5 9.5S23.2 27.5 18 27.5 8.5 23.2 8.5 18 12.8 8.5 18 8.5zm.9 4.2h-2.4l-4.2 10.6h2.5l.8-2.2h4.2l.8 2.2h2.5L18.9 12.7zm-.2 3.1 1.3 3.5h-2.6l1.3-3.5z" />
        <title>{title}</title>
      </svg>
    );
  }

  return (
    <svg width={size} height={size} viewBox="0 0 36 36" aria-hidden="true" className="wallet-brand-mark">
      <rect width="36" height="36" rx="10" fill="#5B4DCF" />
      <path fill="#fff" d="M11 13.2h14v2.1H11zm0 4.3h14v7.4c0 .8-.6 1.4-1.4 1.4H12.4c-.8 0-1.4-.6-1.4-1.4v-7.4zm3.2 3.2v2.4h7.6v-2.4H14.2z" />
      <title>{title}</title>
    </svg>
  );
}
