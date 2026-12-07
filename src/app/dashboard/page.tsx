import React from 'react';
import type { Metadata } from 'next';
import { HostDashboardClient } from '@/components/dashboard/HostDashboardClient';

export const metadata: Metadata = {
  title: 'Host & Moderator Studio — BidLock',
  description: 'Manage Fiber auction rooms, track 20% admin referral payouts, and preview Pro Seller plans.',
};

export default function DashboardPage() {
  return <HostDashboardClient />;
}
