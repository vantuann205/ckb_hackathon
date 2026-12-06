import React from 'react';
import Link from 'next/link';
import type { AuctionRoom } from '@/types/auction';
import { Icon } from '../Icon';
import { shortenHash } from '@/utils/format';
import { RoomCountdown } from './RoomCountdown';

interface RoomHeaderProps {
  room: AuctionRoom;
}

export function RoomHeader({ room }: RoomHeaderProps) {
  return (
    <div className="room-header-block" data-reveal>
      <div className="room-breadcrumbs">
        <Link href="/rooms">
          ← All Live Rooms
        </Link>
        <span>/</span>
        <span>{room.category}</span>
      </div>

      <div className="room-header-main">
        <div>
          <div className="room-pill-row">
            <span className="room-verify-pill">
              <Icon name="shield" size={14} /> Seller Bond Verified ({room.sellerBondCkb} CKB Locked)
            </span>
            <span className="room-host-pill">
              {room.communityHost} · {room.referralSplitPct}% Referral Active
            </span>
          </div>
          <h1>{room.title}</h1>
          <p className="room-header-sub">
            {room.subtitle} · Seller <code>{shortenHash(room.sellerAddress, 9, 6)}</code>
          </p>
        </div>

        <RoomCountdown initialSeconds={room.remainingSeconds} settled={room.status === 'SETTLED'} />
      </div>
    </div>
  );
}
