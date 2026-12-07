import React from 'react';
import type { Metadata } from 'next';
import { CreateRoomWizard } from '@/components/create/CreateRoomWizard';

export const metadata: Metadata = {
  title: 'Launch Auction Room — BidLock',
  description: 'Configure a real-time Fiber Hold-Invoice auction room and lock your Seller Bond.',
};

export default function CreatePage() {
  return <CreateRoomWizard />;
}
