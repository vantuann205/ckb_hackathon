'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ROOM_CATEGORIES, type RoomCategory, type RoomStatus } from '@/types/auction';
import { ckbToUsd, formatCkb, formatCountdown, formatUsd } from '@/utils/format';
import { Icon } from './Icon';
import { AlertBanner } from './AlertBanner';
import { useToast } from './ToastContext';
import { api, shannonsToCkb, type ApiAuction } from '@/lib/backend';
import { readDraft, writeDraft } from '@/lib/storage';
import { PhotoGrid, resolveAuctionImages } from './PhotoGrid';

const ROOM_FILTERS_KEY = 'bidlock:rooms-filters:v2';

type RoomFilterDraft = {
  statusFilter: 'ALL' | RoomStatus;
  categoryFilter: 'ALL' | RoomCategory;
  searchQuery: string;
  sortBy: 'newest' | 'highest' | 'ending';
};

const STATUS_FILTERS: Array<{ label: string; value: 'ALL' | RoomStatus }> = [
  { label: 'All Rooms', value: 'ALL' },
  { label: 'Live Now', value: 'LIVE' },
  { label: 'Ending Soon', value: 'ENDING_SOON' },
  { label: 'Settled on CKB', value: 'SETTLED' },
];

const CATEGORIES: Array<'ALL' | RoomCategory> = ['ALL', ...ROOM_CATEGORIES];

export function RoomDirectoryClient() {
  const toast = useToast();
  const [statusFilter, setStatusFilter] = useState<'ALL' | RoomStatus>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | RoomCategory>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'newest' | 'highest' | 'ending'>('newest');
  const [apiRooms, setApiRooms] = useState<ApiAuction[]>([]);
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [freshRoomIds, setFreshRoomIds] = useState<string[]>([]);
  const [bumpedRoomIds, setBumpedRoomIds] = useState<string[]>([]);
  const filtersHydratedRef = useRef(false);
  const initialLoadedRef = useRef(false);
  const knownIdsRef = useRef<Set<string>>(new Set());
  const prevHighestRef = useRef<Map<string, string>>(new Map());

  useEffect(() => {
    const saved = readDraft<Partial<RoomFilterDraft>>(ROOM_FILTERS_KEY);
    if (saved) {
      if (saved.statusFilter) setStatusFilter(saved.statusFilter);
      if (saved.categoryFilter) setCategoryFilter(saved.categoryFilter);
      if (typeof saved.searchQuery === 'string') setSearchQuery(saved.searchQuery);
      if (saved.sortBy === 'newest' || saved.sortBy === 'highest' || saved.sortBy === 'ending') {
        setSortBy(saved.sortBy);
      }
    }
    filtersHydratedRef.current = true;
  }, []);

  useEffect(() => {
    if (!filtersHydratedRef.current) return;
    writeDraft<RoomFilterDraft>(ROOM_FILTERS_KEY, {
      statusFilter,
      categoryFilter,
      searchQuery,
      sortBy,
    });
  }, [statusFilter, categoryFilter, searchQuery, sortBy]);

  useEffect(() => {
    const clock = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      setNow(Date.now());
    }, 1000);
    return () => window.clearInterval(clock);
  }, []);

  useEffect(() => {
    let active = true;
    const load = () =>
      api<{ auctions: ApiAuction[] }>('/api/auctions?limit=100')
        .then((result) => {
          if (!active) return;
          const incoming = result.auctions;
          if (initialLoadedRef.current) {
            const newlyLaunched: ApiAuction[] = [];
            const bidBumped: string[] = [];
            for (const room of incoming) {
              if (!knownIdsRef.current.has(room.id) && (room.status === 'ACTIVE' || room.status === 'SETTLING')) {
                newlyLaunched.push(room);
              } else {
                const prevHigh = prevHighestRef.current.get(room.id);
                if (prevHigh && BigInt(room.highestAmountShannons) > BigInt(prevHigh)) {
                  bidBumped.push(room.id);
                }
              }
            }
            if (newlyLaunched.length > 0) {
              const ids = newlyLaunched.map((r) => r.id);
              setFreshRoomIds((prev) => Array.from(new Set([...ids, ...prev])));
              toast.info('New Room Launched!', newlyLaunched[0].title, { id: `new-room-${newlyLaunched[0].id}` });
              window.setTimeout(() => {
                setFreshRoomIds((prev) => prev.filter((id) => !ids.includes(id)));
              }, 8000);
            }
            if (bidBumped.length > 0) {
              setBumpedRoomIds((prev) => Array.from(new Set([...bidBumped, ...prev])));
              window.setTimeout(() => {
                setBumpedRoomIds((prev) => prev.filter((id) => !bidBumped.includes(id)));
              }, 2600);
            }
          }
          knownIdsRef.current = new Set(incoming.map((r) => r.id));
          prevHighestRef.current = new Map(incoming.map((r) => [r.id, r.highestAmountShannons]));
          initialLoadedRef.current = true;

          setApiRooms(incoming);
          setApiError(null);
          setLoading(false);
        })
        .catch((error: Error) => {
          if (!active) return;
          const timedOut = error.name === 'TimeoutError' || error.name === 'AbortError';
          setApiError(timedOut ? 'Coordinator timed out. Retrying…' : error.message);
          setLoading(false);
        });
    let lastRev = '';
    const tick = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const stamp = await api<{ rev: string }>('/api/auctions/rev');
        if (!active) return;
        if (stamp.rev === lastRev && initialLoadedRef.current) return;
        lastRev = stamp.rev;
        await load();
      } catch {
        if (!active) return;
        await load();
      }
    };
    void load();
    void tick();
    const timer = window.setInterval(() => {
      void tick();
    }, 3000);
    const onVisible = () => {
      if (!document.hidden) {
        setNow(Date.now());
        lastRev = '';
        void tick();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [toast]);

  const visibleApiRooms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return apiRooms
      .filter((room) => {
        if (room.status !== 'ACTIVE' && room.status !== 'SETTLING' && room.status !== 'SETTLED') return false;
        const secsLeft = Math.max(0, Math.floor((new Date(room.endAt).getTime() - now) / 1000));
        if (statusFilter === 'SETTLED' && room.status !== 'SETTLED') return false;
        if (statusFilter === 'LIVE' && room.status !== 'ACTIVE') return false;
        if (statusFilter === 'ENDING_SOON' && !((room.status === 'ACTIVE' && secsLeft <= 1800) || room.status === 'SETTLING')) return false;
        if (categoryFilter !== 'ALL' && room.category !== categoryFilter) return false;
        return !q || room.title.toLowerCase().includes(q) || (room.communityHost ?? '').toLowerCase().includes(q);
      })
      .sort((a, b) => {
        const aFresh = freshRoomIds.includes(a.id);
        const bFresh = freshRoomIds.includes(b.id);
        if (aFresh !== bFresh) return aFresh ? -1 : 1;
        const aIsSettled = a.status === 'SETTLED';
        const bIsSettled = b.status === 'SETTLED';
        if (aIsSettled !== bIsSettled) return aIsSettled ? 1 : -1;
        if (sortBy === 'highest') {
          const diff = BigInt(b.highestAmountShannons) - BigInt(a.highestAmountShannons);
          if (diff !== 0n) return diff > 0n ? 1 : -1;
          const rDiff = BigInt(b.reserveAmountShannons) - BigInt(a.reserveAmountShannons);
          if (rDiff !== 0n) return rDiff > 0n ? 1 : -1;
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        }
        if (sortBy === 'ending') {
          const aTime = a.status === 'SETTLED' ? Number.MAX_SAFE_INTEGER : new Date(a.endAt).getTime();
          const bTime = b.status === 'SETTLED' ? Number.MAX_SAFE_INTEGER : new Date(b.endAt).getTime();
          return aTime - bTime;
        }
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
  }, [apiRooms, statusFilter, categoryFilter, searchQuery, sortBy, now, freshRoomIds]);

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
          <span className="live-stream-pill"><i aria-hidden="true" /> Live Feed</span>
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
            onChange={(e) => setSortBy(e.target.value as 'newest' | 'highest' | 'ending')}
            aria-label="Sort rooms"
          >
            <option value="newest">Newest Created</option>
            <option value="highest">Highest Bid</option>
            <option value="ending">Ending Soonest</option>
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

      {apiError && (
        <AlertBanner
          variant="error"
          title="Coordinator Unavailable"
          message={apiError}
        />
      )}

      {loading && !apiError && (
        <div className="empty-rooms-state">
          <p>Loading live auction rooms...</p>
        </div>
      )}

      {!loading && !apiError && visibleApiRooms.length === 0 && (
        <div className="empty-rooms-state">
          <p>
            {apiRooms.length === 0
              ? 'No auction rooms yet. Launch a room to list it here.'
              : 'No live auction rooms match your current filter. Clear filters or launch a new room.'}
          </p>
          <div className="hero-actions">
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
            <Link className="button button-primary" href="/create">
              Launch Room <Icon name="bolt" size={16} />
            </Link>
          </div>
        </div>
      )}

      <div className="directory-grid">
        {visibleApiRooms.map((room) => {
          const highestCkb = shannonsToCkb(room.highestAmountShannons);
          const reserveCkb = shannonsToCkb(room.reserveAmountShannons);
          const incrementCkb = shannonsToCkb(room.minIncrementShannons);
          const displayCkb = highestCkb > 0 ? highestCkb : reserveCkb;
          const bondCkb = shannonsToCkb(room.sellerBondAmountShannons);
          const secs = Math.max(0, Math.floor((new Date(room.endAt).getTime() - now) / 1000));
          const pillClass = room.status === 'ACTIVE' ? 'live' : room.status === 'SETTLED' ? 'settled' : 'ending_soon';
          const isPumpNew = freshRoomIds.includes(room.id);
          const isPumpBid = bumpedRoomIds.includes(room.id);

          const roomImages = resolveAuctionImages(room.imageUrl, room.images);

          return (
            <article
              key={room.id}
              className={`directory-card accent-teal${isPumpNew ? ' is-pump-new' : ''}${isPumpBid ? ' is-pump-bid' : ''}`}
            >
              {roomImages.length > 0 ? (
                <PhotoGrid images={roomImages} title={room.title} variant="card" />
              ) : (
                <div className="photo-grid variant-card count-1 directory-card-photo-empty" aria-hidden="true" />
              )}
              <div className="directory-card-top">
                <span className={`room-status-pill status-${pillClass}`}>
                  {room.status === 'ACTIVE' ? 'Live Bidding' : room.status === 'SETTLED' ? 'Settled L1' : room.status}
                </span>
                <span className="directory-card-pin-slot">
                  {isPumpNew ? (
                    <span className="pump-new-badge">Just Launched</span>
                  ) : room.featuredPinned ? (
                    <span className="featured-pin-badge">Featured Pin</span>
                  ) : null}
                </span>
              </div>

              <h2>{room.title}</h2>
              <p className="directory-sub">{room.description}</p>

              <div className="directory-metrics">
                <div>
                  <small>{highestCkb > 0 ? 'Current Highest Bid' : 'Reserve Price'}</small>
                  <strong translate="no">{formatCkb(displayCkb)}</strong>
                  <span translate="no">{formatUsd(ckbToUsd(displayCkb))}</span>
                </div>
                <div>
                  <small>Time Remaining</small>
                  <strong translate="no">
                    {room.status === 'SETTLED' ? 'Finalized' : secs === 0 && room.status === 'ACTIVE' ? 'Closing...' : formatCountdown(secs)}
                  </strong>
                  <span>{room.category ?? 'Auction'}</span>
                </div>
              </div>

              <div className="directory-meta-row">
                <span translate="no">Min step: +{formatCkb(incrementCkb)}</span>
                <span translate="no">Bond: {formatCkb(bondCkb)}</span>
              </div>

              <Link className="button button-primary directory-enter-btn" href={`/rooms/${room.id}`}>
                {room.status === 'SETTLED' ? 'Inspect Settlement' : 'Enter Live Room'} <Icon name="arrow-up-right" size={16} />
              </Link>
            </article>
          );
        })}
      </div>
    </section>
  );
}
