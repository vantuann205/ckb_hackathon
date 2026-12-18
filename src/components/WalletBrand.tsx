'use client';

import React, { useState } from 'react';

function brandKey(name: string | null | undefined): string {
  return (name ?? '').trim().toLowerCase();
}

function MarkFrame({
  size,
  title,
  children,
  fill = '#F5F0E8',
}: {
  size: number;
  title: string;
  children: React.ReactNode;
  fill?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      aria-hidden="true"
      className="wallet-brand-mark"
    >
      <rect width="40" height="40" rx="12" fill={fill} />
      {children}
      <title>{title}</title>
    </svg>
  );
}

function MetaMaskFox({ size, title }: { size: number; title: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 318.6 318.6"
      aria-hidden="true"
      className="wallet-brand-mark"
    >
      <rect width="318.6" height="318.6" rx="72" fill="#F5F0E8" />
      <g transform="translate(8 12) scale(0.95)">
        <path fill="#E2761B" stroke="#E2761B" strokeLinecap="round" strokeLinejoin="round" d="M274.1 35.5 174.6 109.4 193 65.8z" />
        <path fill="#E4761B" stroke="#E4761B" strokeLinecap="round" strokeLinejoin="round" d="m44.4 35.5 98.7 74.6-17.5-44.3zm193.9 171.3-26.5 40.6 56.7 15.6 16.3-55.3zm-204.4.9L50.1 263l56.7-15.6-26.5-40.6z" />
        <path fill="#E4761B" stroke="#E4761B" strokeLinecap="round" strokeLinejoin="round" d="m103.6 138.2-15.8 23.9 56.3 2.5-2-60.5zm111.3 0-39-34.8-1.3 61.2 56.2-2.5zM106.8 247.4l33.7-16.5-29.2-22.8zm71.1-16.5 33.8 16.5-4.7-39.3z" />
        <path fill="#D7C1B3" stroke="#D7C1B3" strokeLinecap="round" strokeLinejoin="round" d="m211.7 247.4-33.8-16.5 2.7 22.1-.3 15.7zm-104.9 0 31.4 21.3-.4-15.7 2.6-22.1z" />
        <path fill="#233447" stroke="#233447" strokeLinecap="round" strokeLinejoin="round" d="m138.8 193.5-28.2-8.3 19.9-9.1zm40.9 0 8.3-17.4 20 9.1z" />
        <path fill="#CD6116" stroke="#CD6116" strokeLinecap="round" strokeLinejoin="round" d="m106.8 247.4 4.8-40.6-31.3.9zm71.2-40.6 4.8 40.6 26.5-39.7zm30.6-45.7-56.2 2.5 5.2 28.9 8.3-17.4 20 9.1zm-120.9 23.1 20-9.1 8.2 17.4 5.3-28.9-56.3-2.5z" />
        <path fill="#E4751F" stroke="#E4751F" strokeLinecap="round" strokeLinejoin="round" d="m87.8 162.1 23.6 46 1.2-23.9zm120.9 0-24.8 22.2 1.2 23.9zm-64 16.4-5.3 28.9 6.7 34.6 1.5-45.4zm30.5 0-2.8 18-1 45.5 6.7-34.6z" />
        <path fill="#F6851B" stroke="#F6851B" strokeLinecap="round" strokeLinejoin="round" d="m179.8 193.5 6.7 34.6 2.7-22.1 8.3-17.4zM138.8 193.5l-17.7-4.9 19.9-9.1 8.2 17.4zm-11.3 54-2.6 22.1 31.4 21.3.4-15.4 23.2.2.3 15.2 31.4-21.3-2.6-22.1-29.2 22.8-2.2-11.9-23.2.2-2.3 12.1z" />
        <path fill="#C0AD9E" stroke="#C0AD9E" strokeLinecap="round" strokeLinejoin="round" d="m181.7 262.5.3-15.2-23.2-.2.9 8.7-1.1 6.7zm-45.2-15.2-23.2.2.3 15 23.1.2-1.1-6.7z" />
        <path fill="#161616" stroke="#161616" strokeLinecap="round" strokeLinejoin="round" d="m143.6 213.4-2.3 12.1 2.5 1.8 23.2-.2 2.5-1.8-2.2-11.9z" />
        <path fill="#763D16" stroke="#763D16" strokeLinecap="round" strokeLinejoin="round" d="m250.4 80.1 8.5-41.4-24.8-3.2-30.3 23.3-24.8 73.9 39 34.8 16.3-13.5 12.7 9.3 13.7-10.1-9.5-6.9 13.3-10.1zm-182.2-44.6-8.5 41.4 13.3 9.6-9.5 6.9 13.7 10.1 12.7-9.3 16.3 13.5 39-34.8-24.8-73.9z" />
        <path fill="#F6851B" stroke="#F6851B" strokeLinecap="round" strokeLinejoin="round" d="m169.2 129.5 24.8-73.9 8.9 65.2zm-47.6-8.7 8.9-65.2 24.8 73.9zm27.4 48.1 2.8-18 3.4-36.9-1.3-31.2h-14.4l-1.2 31.2 3.3 36.9z" />
      </g>
    </svg>
  );
}

function OkxMark({ size, title }: { size: number; title: string }) {
  return (
    <MarkFrame size={size} title={title} fill="#000">
      <g fill="#fff">
        <rect x="8" y="8" width="7.2" height="7.2" rx="0.6" />
        <rect x="16.4" y="8" width="7.2" height="7.2" rx="0.6" />
        <rect x="24.8" y="8" width="7.2" height="7.2" rx="0.6" />
        <rect x="8" y="16.4" width="7.2" height="7.2" rx="0.6" />
        <rect x="16.4" y="16.4" width="3.2" height="3.2" rx="0.4" />
        <rect x="20.4" y="16.4" width="3.2" height="3.2" rx="0.4" />
        <rect x="16.4" y="20.4" width="3.2" height="3.2" rx="0.4" />
        <rect x="20.4" y="20.4" width="3.2" height="3.2" rx="0.4" />
        <rect x="24.8" y="16.4" width="7.2" height="7.2" rx="0.6" />
        <rect x="8" y="24.8" width="7.2" height="7.2" rx="0.6" />
        <rect x="16.4" y="24.8" width="7.2" height="7.2" rx="0.6" />
        <rect x="24.8" y="24.8" width="7.2" height="7.2" rx="0.6" />
      </g>
    </MarkFrame>
  );
}

function JoyIdMark({ size, title }: { size: number; title: string }) {
  return (
    <MarkFrame size={size} title={title} fill="#57E389">
      <path
        fill="#111016"
        d="M20 9.2c3.7 0 6.7 2.9 6.7 6.5 0 5.2-3.5 8.4-6.7 11.1-3.2-2.7-6.7-5.9-6.7-11.1 0-3.6 3-6.5 6.7-6.5zm0 3.2c-1.9 0-3.4 1.5-3.4 3.3s1.5 3.3 3.4 3.3 3.4-1.5 3.4-3.3-1.5-3.3-3.4-3.3z"
      />
    </MarkFrame>
  );
}

function UniSatMark({ size, title }: { size: number; title: string }) {
  return (
    <MarkFrame size={size} title={title} fill="#111">
      <circle cx="20" cy="20" r="11" fill="#F7931A" />
      <path
        fill="#fff"
        d="M20.9 12.4h-2.3L14.8 24h2.4l.7-2h4.2l.7 2h2.4L20.9 12.4zm-.2 3 1.3 3.4h-2.6l1.3-3.4z"
      />
    </MarkFrame>
  );
}

export function WalletBrandMark({
  name,
  iconUrl,
  size = 40,
}: {
  name: string | null | undefined;
  iconUrl?: string | null;
  size?: number;
}) {
  const [iconFailed, setIconFailed] = useState(false);
  const key = brandKey(name);
  const title = name?.trim() || 'Wallet';

  if (iconUrl && !iconFailed) {
    return (
      <img
        src={iconUrl}
        alt=""
        width={size}
        height={size}
        className="wallet-brand-mark"
        onError={() => setIconFailed(true)}
      />
    );
  }

  if (key.includes('metamask')) return <MetaMaskFox size={size} title={title} />;
  if (key.includes('okx') || key.includes('okex')) return <OkxMark size={size} title={title} />;
  if (key.includes('joyid') || key.includes('joy id')) return <JoyIdMark size={size} title={title} />;
  if (key.includes('unisat')) return <UniSatMark size={size} title={title} />;

  return (
    <MarkFrame size={size} title={title} fill="#5B4DCF">
      <path
        fill="#fff"
        d="M12 14h16v2.2H12zm0 4.4h16V26c0 .9-.7 1.6-1.6 1.6H13.6c-.9 0-1.6-.7-1.6-1.6v-7.6zm3.4 3.2V24h9.2v-2.4H15.4z"
      />
    </MarkFrame>
  );
}
