import React from 'react';
import { ARCHITECTURE_PILLARS } from '@/data/protocol';

export function ArchitectureSection() {
  return (
    <section className="section expertise-section shell" id="architecture" aria-labelledby="expertise-title">
      <div className="section-intro compact" data-reveal>
        <div>
          <span className="section-kicker">02 / Fiber + CKB System Design</span>
          <h2 id="expertise-title">
            Off-chain speed,
            <br />
            <em>on-chain finality.</em>
          </h2>
        </div>
        <p>
          BidLock separates high-frequency bidding (Fiber Hold Invoices) from verifiable final settlement (CKB L1), solving locked liquidity and unpaid winners at the same time.
        </p>
      </div>

      <div className="expertise-grid">
        {ARCHITECTURE_PILLARS.map((item) => (
          <article key={item.number} className="expertise-card" data-reveal>
            <span className="expertise-number">{item.number}</span>
            <div className="expertise-icon" aria-hidden="true">
              <i />
              <i />
              <i />
            </div>
            <h3>{item.title}</h3>
            <p>{item.description}</p>
            <div className="tool-cloud">
              {item.tools.map((tool) => (
                <span key={tool}>{tool}</span>
              ))}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
