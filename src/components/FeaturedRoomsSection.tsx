'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { api, shannonsToCkb, type ApiAuction } from '@/lib/backend';
import { ckbToUsd, formatCkb, formatCountdown, formatUsd, shortenHash } from '@/utils/format';
import { Icon } from './Icon';

function remainingSeconds(endAt: string): number {
  return Math.max(0, Math.floor((new Date(endAt).getTime() - Date.now()) / 1000));
}

export function FeaturedRoomsSection() {
  const [rooms, setRooms] = useState<ApiAuction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = () =>
      api<{ auctions: ApiAuction[] }>('/api/auctions?limit=24')
        .then((result) => {
          if (!active) return;
          const live = result.auctions
            .filter((room) => room.status === 'ACTIVE' || room.status === 'SETTLING' || room.status === 'SETTLED')
            .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
            .slice(0, 3);
          setRooms(live);
          setError(null);
          setLoading(false);
        })
        .catch((cause: Error) => {
          if (!active) return;
          setError(cause.message);
          setLoading(false);
        });

    let lastRev = '';
    const tick = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const stamp = await api<{ rev: string }>('/api/auctions/rev');
        if (!active) return;
        if (stamp.rev === lastRev && lastRev !== '') return;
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
    }, 8000);
    const onVisible = () => {
      if (!document.hidden) {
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
  }, []);

  return (
    <section className="section work-section shell" id="rooms" aria-labelledby="work-title">
      <div className="section-intro" data-reveal>
        <div>
          <span className="section-kicker">01 / Live Auction Rooms</span>
          <h2 id="work-title">
            Auctions with
            <br />
            <em>instant liquidity.</em>
          </h2>
        </div>
        <p>
          Every bid locks a conditional Fiber hold invoice instead of trapping funds on Layer 1. Browse active rooms backed by Neon PostgreSQL or launch a live room directly.
        </p>
      </div>

      {loading && (
        <div className="empty-rooms-state">
          <p>Loading live auction rooms from coordinator...</p>
        </div>
      )}

      {!loading && error && (
        <div className="empty-rooms-state" role="alert">
          <p>Coordinator unavailable: {error}</p>
          <Link className="button button-primary" href="/create">
            Launch First Live Room <Icon name="bolt" size={16} />
          </Link>
        </div>
      )}

      {!loading && !error && rooms.length === 0 && (
        <div className="empty-rooms-state">
          <p>No live auction rooms yet. Connect a CKB wallet and launch the first room on Fiber Testnet.</p>
          <Link className="button button-primary" href="/create">
            Launch First Live Room <Icon name="bolt" size={16} />
          </Link>
        </div>
      )}

      {rooms.length > 0 && (
        <div className="work-list">
          {rooms.map((room, idx) => {
            const highestCkb = shannonsToCkb(room.highestAmountShannons);
            const reserveCkb = shannonsToCkb(room.reserveAmountShannons);
            const displayCkb = highestCkb > 0 ? highestCkb : reserveCkb;
            const bondCkb = shannonsToCkb(room.sellerBondAmountShannons);
            const secs = remainingSeconds(room.endAt);
            const indexLabel = String(idx + 1).padStart(2, '0');

            return (
              <article key={room.id} className="work-card accent-teal">
                <Link className="work-card-link" href={`/rooms/${room.id}`} aria-label={`Open room ${room.title}`} />
                <div className="work-copy">
                  <div className="work-meta">
                    <span>{indexLabel}</span>
                    <span>{room.category ?? 'Auction'}</span>
                  </div>
                  <h3>{room.title}</h3>
                  <p>{room.description}</p>
                  <div className="work-tags">
                    <span>{room.status}</span>
                    <span>{room.communityHost ?? 'Independent seller'}</span>
                    <span translate="no">Bond {formatCkb(bondCkb)}</span>
                    {room.featuredPinned && <span>Featured</span>}
                  </div>
                  <div className="work-outcome">
                    <small>{highestCkb > 0 ? 'Current Highest Bid' : 'Reserve Price'}</small>
                    <strong translate="no">
                      {formatCkb(displayCkb)} ({formatUsd(ckbToUsd(displayCkb))})
                    </strong>
                  </div>
                  <span className="work-link">
                    Enter Auction Room <Icon name="arrow-up-right" size={18} />
                  </span>
                </div>
                <div className="work-visual-wrap">
                  <div className="project-visual visual-rag" aria-hidden="true">
                    <div className="visual-head">
                      <span translate="no">room/{shortenHash(room.id, 8, 4)}</span>
                      <i translate="no">{room.status === 'SETTLED' ? 'SETTLED' : formatCountdown(secs)}</i>
                    </div>
                    <div className="rag-query">
                      <span translate="no">
                        {formatCkb(displayCkb)} ({formatUsd(ckbToUsd(displayCkb))})
                      </span>
                      <b translate="no">{formatCkb(bondCkb)} Bond</b>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
