import React from 'react';
import Link from 'next/link';
import { ROADMAP_PHASES } from '@/data/protocol';
import { Icon } from './Icon';

export function RoadmapSection() {
  return (
    <section className="section journey-section" id="roadmap" aria-labelledby="journey-title">
      <div className="shell journey-grid">
        <div className="journey-heading" data-reveal>
          <span className="section-kicker">03 / Execution Roadmap</span>
          <h2 id="journey-title">
            From Hackathon MVP
            <br />
            to <em>community scale.</em>
          </h2>
          <p>
            Shipping working hold-invoice bidding first, then validating live PMF with 20+ Discord and Telegram pilot rooms before full multi-asset launch.
          </p>
          <Link className="text-link" href="/dashboard">
            Inspect Host Metrics <Icon name="arrow-up-right" size={16} />
          </Link>
        </div>

        <div className="timeline">
          {ROADMAP_PHASES.map((phase, idx) => (
            <article key={phase.marker} className="timeline-item" data-reveal>
              <div className="timeline-marker" aria-hidden="true">
                <strong>{phase.marker}</strong>
                <span>0{idx + 1}</span>
              </div>
              <div className="timeline-copy">
                <div className="timeline-company">
                  <h3>{phase.phase}</h3>
                  <span>{phase.timeline}</span>
                </div>
                <div className="timeline-role">
                  <strong>{phase.deliverables.join(' · ')}</strong>
                  <span>Milestone</span>
                </div>
                <p>{phase.note}</p>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
