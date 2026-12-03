import React from 'react';
import Link from 'next/link';
import { AUCTION_ROOMS } from '@/data/rooms';
import { Icon } from './Icon';
import { AuctionCardVisual } from './AuctionCardVisual';

export function FeaturedRoomsSection() {
  const featured = AUCTION_ROOMS.slice(0, 3);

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
          Every bid locks a conditional Fiber hold invoice instead of trapping funds on Layer 1. Browse active rooms or enter a live console to inspect hold-invoice transitions.
        </p>
      </div>

      <div className="work-list">
        {featured.map((room) => (
          <article key={room.slug} className={`work-card accent-${room.accent}`} data-reveal>
            <Link className="work-card-link" href={`/rooms/${room.slug}`} aria-label={`Open room ${room.title}`} />
            <div className="work-copy">
              <div className="work-meta">
                <span>{room.index}</span>
                <span>{room.assetTypeTag}</span>
              </div>
              <h3>{room.title}</h3>
              <p>{room.subtitle}</p>
              <div className="work-tags">
                {room.stack.slice(0, 4).map((tag) => (
                  <span key={tag}>{tag}</span>
                ))}
              </div>
              <div className="work-outcome">
                <small>Room Snapshot</small>
                <strong>{room.outcomeSummary}</strong>
              </div>
              <span className="work-link">
                Enter Auction Room <Icon name="arrow-up-right" size={18} />
              </span>
            </div>
            <div className="work-visual-wrap">
              <AuctionCardVisual room={room} />
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
