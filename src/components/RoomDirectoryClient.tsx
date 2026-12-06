'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { AUCTION_ROOMS } from '@/data/rooms';
import type { RoomCategory, RoomStatus } from '@/types/auction';
import { formatCkb, formatCountdown, formatUsd, ckbToUsd } from '@/utils/format';
import { Icon } from './Icon';

const STATUS_FILTERS: Array<{ label: string; value: 'ALL' | RoomStatus }> = [
  { label: 'All Rooms', value: 'ALL' },
  { label: 'Live Now', value: 'LIVE' },
  { label: 'Ending Soon', value: 'ENDING_SOON' },
  { label: 'Settled on CKB', value: 'SETTLED' },
];

const CATEGORIES: Array<'ALL' | RoomCategory> = ['ALL', 'Spore NFT', 'Node Pass', 'Collectibles', 'OTC Bundle'];

export function RoomDirectoryClient() {
  const [statusFilter, setStatusFilter] = useState<'ALL' | RoomStatus>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | RoomCategory>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'highest' | 'ending' | 'bids'>('highest');

  const filteredRooms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return AUCTION_ROOMS.filter((room) => {
      if (statusFilter !== 'ALL' && room.status !== statusFilter) return false;
      if (categoryFilter !== 'ALL' && room.category !== categoryFilter) return false;
      if (q && !room.title.toLowerCase().includes(q) && !room.communityHost.toLowerCase().includes(q)) return false;
      return true;
    }).sort((a, b) => {
      if (a.featuredPinned !== b.featuredPinned) return a.featuredPinned ? -1 : 1;
      if (sortBy === 'highest') return b.currentBidCkb - a.currentBidCkb;
      if (sortBy === 'bids') return b.bidCount - a.bidCount;
      const aTime = a.status === 'SETTLED' ? Number.MAX_SAFE_INTEGER : a.remainingSeconds;
      const bTime = b.status === 'SETTLED' ? Number.MAX_SAFE_INTEGER : b.remainingSeconds;
      return aTime - bTime;
    });
  }, [statusFilter, categoryFilter, searchQuery, sortBy]);

  return (
    <section className="section shell directory-section">
      <div className="section-intro compact" data-reveal>
        <div>
          <span className="section-kicker">Auction Directory</span>
          <h1>
            Fiber Hold-Invoice
            <br />
            <em>Live Rooms.</em>
          </h1>
        </div>
        <p>
          Filter active auctions by settlement stage, community host, or asset type. Featured rooms appear pinned at the top of discovery.
        </p>
      </div>

      <div className="directory-toolbar" data-reveal>
        <div className="filter-pills" role="tablist" aria-label="Filter rooms by status">
          {STATUS_FILTERS.map((item) => (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={statusFilter === item.value}
              className={statusFilter === item.value ? 'is-active' : ''}
              onClick={() => setStatusFilter(item.value)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="directory-controls">
          <div className="search-input-wrap">
            <Icon name="search" size={16} />
            <input
              type="search"
              placeholder="Search item or community host..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Search auction rooms"
            />
          </div>

          <select
            className="sort-select"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'highest' | 'ending' | 'bids')}
            aria-label="Sort rooms"
          >
            <option value="highest">Highest Bid</option>
            <option value="ending">Ending Soonest</option>
            <option value="bids">Most Active</option>
          </select>
        </div>
      </div>

      <div className="category-chip-row" data-reveal>
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            className={`category-chip${categoryFilter === cat ? ' is-active' : ''}`}
            onClick={() => setCategoryFilter(cat)}
          >
            {cat === 'ALL' ? 'All Categories' : cat}
          </button>
        ))}
      </div>

      <div className="directory-grid">
        {filteredRooms.map((room) => (
          <article key={room.slug} className={`directory-card accent-${room.accent}`} data-reveal>
            <div className="directory-card-top">
              <span className={`room-status-pill status-${room.status.toLowerCase()}`}>
                {room.status === 'LIVE' ? 'Live Bidding' : room.status === 'ENDING_SOON' ? 'Ending Soon' : 'Settled L1'}
              </span>
              {room.featuredPinned && <span className="featured-pin-badge">Featured Pin</span>}
            </div>

            <h2>{room.title}</h2>
            <p className="directory-sub">{room.subtitle}</p>

            <div className="directory-metrics">
              <div>
                <small>Current Highest Bid</small>
                <strong>{formatCkb(room.currentBidCkb)}</strong>
                <span>{formatUsd(ckbToUsd(room.currentBidCkb))}</span>
              </div>
              <div>
                <small>Time Remaining</small>
                <strong>{room.status === 'SETTLED' ? 'Finalized' : formatCountdown(room.remainingSeconds)}</strong>
                <span>{room.bidCount} invoices</span>
              </div>
            </div>

            <div className="directory-meta-row">
              <span>Host: {room.communityHost}</span>
              <span>Bond: {room.sellerBondCkb} CKB</span>
            </div>

            <Link className="button button-primary directory-enter-btn" href={`/rooms/${room.slug}`}>
              {room.status === 'SETTLED' ? 'Inspect Settlement' : 'Enter Live Room'} <Icon name="arrow-up-right" size={16} />
            </Link>
          </article>
        ))}
      </div>

      {filteredRooms.length === 0 && (
        <div className="empty-rooms-state">
          <p>No auction rooms match your current filter. Clear filters or launch a new room.</p>
          <button
            type="button"
            className="button button-ghost"
            onClick={() => {
              setStatusFilter('ALL');
              setCategoryFilter('ALL');
              setSearchQuery('');
            }}
          >
            Reset Filters
          </button>
        </div>
      )}
    </section>
  );
}
