import React from 'react';

interface BidLockMarkProps {
  size?: number;
}

export function BidLockMark({ size = 34 }: BidLockMarkProps) {
  return (
    <svg
      className="bidlock-emblem"
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <g transform="translate(32 32) rotate(45) translate(-32 -32)">
        <rect x="8" y="8" width="48" height="48" rx="13" fill="currentColor" />
        <rect x="18" y="18" width="28" height="28" rx="7" stroke="#FFFDF8" strokeWidth="4" />
      </g>
      <rect x="30" y="25" width="4" height="14" rx="2" fill="#FFFDF8" />
    </svg>
  );
}
