import React from 'react';
import type { Metadata } from 'next';
import { SellerDashboardClient } from '@/components/dashboard/SellerDashboardClient';

export const metadata: Metadata = {
  title: 'Seller Dashboard — BidLock',
  description: 'Manage your BidLock rooms and inspect coordinator settlement results.',
};

export default function DashboardPage() {
  return <SellerDashboardClient />;
}
