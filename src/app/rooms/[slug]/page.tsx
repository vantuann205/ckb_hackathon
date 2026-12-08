import React from 'react';
import { notFound } from 'next/navigation';
import { AUCTION_ROOMS, getRoomBySlug } from '@/data/rooms';
import { RoomDetailClient } from '@/components/room/RoomDetailClient';
import { LiveRoomClient } from '@/components/room/LiveRoomClient';

export function generateStaticParams() {
  return AUCTION_ROOMS.map((room) => ({ slug: room.slug }));
}

export default async function RoomDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slug)) {
    return <LiveRoomClient auctionId={slug} />;
  }
  const room = getRoomBySlug(slug);
  if (!room) notFound();

  return <RoomDetailClient room={room} />;
}
