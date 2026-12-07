'use client';

import React, { useState } from 'react';
import { REVENUE_STREAMS, VALIDATION_SHEET_URL } from '@/data/protocol';
import { calculateFeeSplit, formatUsd } from '@/utils/format';
import { Icon } from './Icon';

const PRESET_BIDS = [50, 250, 1000];

export function EconomicsSection() {
  const [winningBidUsd, setWinningBidUsd] = useState(250);
  const split = calculateFeeSplit(winningBidUsd);

  return (
    <section className="section writing-section shell" id="economics" aria-labelledby="writing-title">
      <div className="section-intro writing-intro" data-reveal>
        <div>
          <span className="section-kicker">04 / Revenue & Unit Economics</span>
          <h2 id="writing-title">
            Sustainable fees,
            <br />
            <em>no token crutches.</em>
          </h2>
        </div>
        <div className="writing-note">
          <span className="partner-badge">
            <Icon name="sparkles" size={17} /> Transaction-led sustainability
          </span>
          <p>
            Revenue scales directly with settled volume: a 2.0% settlement fee ($0.50 floor), 20% admin referral split, $19/mo Pro hosts, and $5-$15 featured pins.
          </p>
        </div>
      </div>

      <div className="economics-calculator" data-reveal>
        <div className="calc-controls">
          <div className="calc-head">
            <span className="section-kicker">Interactive Unit Economics Preview</span>
            <div className="calc-presets" role="group" aria-label="Auction room size presets">
              {PRESET_BIDS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={winningBidUsd === preset ? 'is-active' : ''}
                  onClick={() => setWinningBidUsd(preset)}
                >
                  {formatUsd(preset)} Room
                </button>
              ))}
            </div>
          </div>

          <label className="calc-slider-label" htmlFor="bid-gmv-slider">
            <span>Winning Bid GMV</span>
            <strong>{formatUsd(winningBidUsd)}</strong>
          </label>
          <input
            id="bid-gmv-slider"
            type="range"
            min={15}
            max={2000}
            step={5}
            value={winningBidUsd}
            onChange={(e) => setWinningBidUsd(Number(e.target.value))}
          />
          <div className="calc-range-scale">
            <span>$15 micro-lot</span>
            <span>$250 mid NFT room</span>
            <span>$2,000 high-value room</span>
          </div>
        </div>

        <div className="calc-breakdown">
          <div className="calc-metric">
            <small>Gross Fee (2.0%{split.appliedFloor ? ' · $0.50 Floor' : ''})</small>
            <strong>{formatUsd(split.grossFeeUsd)}</strong>
          </div>
          <div className="calc-metric">
            <small>Admin Referral Split (20%)</small>
            <strong>{formatUsd(split.adminShareUsd)}</strong>
          </div>
          <div className="calc-metric is-highlighted">
            <small>BidLock Net Revenue</small>
            <strong>{formatUsd(split.protocolNetUsd)}</strong>
          </div>
          <div className="calc-metric">
            <small>Est. CKB + Infra Cost</small>
            <strong>{formatUsd(split.infraCostUsd)}</strong>
          </div>
        </div>
      </div>

      <div className="article-grid">
        {REVENUE_STREAMS.map((stream, index) => (
          <article key={stream.title} className={`article-card article-${index + 1}`} data-reveal>
            <div className="article-art" aria-hidden="true">
              {index % 2 === 0 ? (
                <>
                  <span className="market-line line-one" />
                  <span className="market-line line-two" />
                </>
              ) : (
                <>
                  <span className="inquiry-ring" />
                  <span className="inquiry-ring ring-two" />
                </>
              )}
              <i>{index === 0 ? '2%' : index === 1 ? '20%' : index === 2 ? '$19' : '$10'}</i>
              <b>CKB</b>
            </div>
            <div className="article-copy">
              <div className="article-meta">
                <span>{stream.category}</span>
                <span>{stream.source}</span>
              </div>
              <h3>{stream.title}</h3>
              <p>{stream.description}</p>
              <div className="article-bottom">
                <span>{stream.badge}</span>
                <span>Active Model</span>
              </div>
            </div>
          </article>
        ))}

        <a className="all-writing-card" href={VALIDATION_SHEET_URL} target="_blank" rel="noreferrer" data-reveal>
          <span>
            Full breakdown,
            <br />
            PMF funnel targets,
            <br />
            and unit economics.
          </span>
          <strong>
            Open Live Sheet <Icon name="arrow-up-right" size={18} />
          </strong>
        </a>
      </div>
    </section>
  );
}
