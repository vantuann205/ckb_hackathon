import type { FeeBreakdown } from '@/types/auction';

export const CKB_USD_RATE = 0.012;

let liveCkbUsdRate = CKB_USD_RATE;

export function getCkbUsdRate(): number {
  return liveCkbUsdRate;
}

export function setCkbUsdRate(rate: number) {
  if (Number.isFinite(rate) && rate > 0) liveCkbUsdRate = rate;
}

export function formatCkb(amount: number): string {
  return `${new Intl.NumberFormat('en-US').format(Math.round(amount))} CKB`;
}

export function formatUsd(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function ckbToUsd(ckb: number): number {
  return ckb * liveCkbUsdRate;
}

export function sanitizeNumericInput(raw: string): string {
  const digits = raw.replace(/\D+/g, '');
  if (!digits) return '';
  return digits.replace(/^0+(?=\d)/, '');
}

export function parseNumericInput(raw: string, fallback = 0): number {
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

export function shortenHash(value: string, head = 8, tail = 6): string {
  if (value.length <= head + tail + 3) return value;
  return `${value.slice(0, head)}...${value.slice(-tail)}`;
}

export function formatCountdown(totalSeconds: number): string {
  if (totalSeconds <= 0) return '00:00:00';
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  return [hrs, mins, secs].map((unit) => String(unit).padStart(2, '0')).join(':');
}

export function calculateFeeSplit(winningBidUsd: number): FeeBreakdown {
  const percentageFee = winningBidUsd * 0.02;
  const appliedFloor = winningBidUsd > 0 && percentageFee < 0.5;
  const grossFeeUsd = winningBidUsd > 0 ? Math.max(0.5, percentageFee) : 0;
  const adminShareUsd = grossFeeUsd * 0.2;
  const protocolNetUsd = grossFeeUsd - adminShareUsd;
  const infraCostUsd = 0.02;

  return {
    winningBidUsd,
    grossFeeUsd,
    appliedFloor,
    adminShareUsd,
    protocolNetUsd,
    infraCostUsd,
  };
}
