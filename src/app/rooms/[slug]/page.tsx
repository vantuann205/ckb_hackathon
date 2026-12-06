import React from 'react';
import { notFound } from 'next/navigation';
import { AUCTION_ROOMS, getRoomBySlug } from '@/data/rooms';
import { RoomDetailClient } from '@/components/room/RoomDetailClient';

export function generateStaticParams() {
  return AUCTION_ROOMS.map((room) => ({ slug: room.slug }));
}

export default async function RoomDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const room = getRoomBySlug(slug);
  if (!room) notFound();

  return <RoomDetailClient room={room} />;
}
