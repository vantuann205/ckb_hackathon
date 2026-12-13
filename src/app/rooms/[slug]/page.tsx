import React from 'react';
import { notFound } from 'next/navigation';
import { LiveRoomClient } from '@/components/room/LiveRoomClient';

export default async function RoomDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slug)) {
    return <LiveRoomClient auctionId={slug} />;
  }
  notFound();
}
