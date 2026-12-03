'use client';

import React, { useEffect, useState } from 'react';
import { formatCountdown } from '@/utils/format';
import { Icon } from '../Icon';

interface RoomCountdownProps {
  initialSeconds: number;
  settled: boolean;
}

export function RoomCountdown({ initialSeconds, settled }: RoomCountdownProps) {
  const [secondsLeft, setSecondsLeft] = useState(initialSeconds);

  useEffect(() => {
    setSecondsLeft(initialSeconds);
  }, [initialSeconds]);

  useEffect(() => {
    if (settled || secondsLeft <= 0) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [settled, secondsLeft]);

  return (
    <div className={`room-countdown-pill${settled || secondsLeft === 0 ? ' is-settled' : ''}`}>
      <Icon name="clock" size={16} />
      <span>{settled || secondsLeft === 0 ? 'Auction Settled' : formatCountdown(secondsLeft)}</span>
    </div>
  );
}
