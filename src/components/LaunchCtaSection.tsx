'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { COORDINATOR_PEER_URI, VALIDATION_SHEET_URL } from '@/data/protocol';
import { Icon } from './Icon';

export function LaunchCtaSection() {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(COORDINATOR_PEER_URI);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section className="contact-section shell" id="launch" aria-labelledby="contact-title" data-reveal>
      <div className="contact-orb" aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
      <div className="contact-copy">
        <span className="section-kicker">Ready on Fiber Testnet</span>
        <h2 id="contact-title">
          Launch an auction
          <br />
          <em>in 60 seconds.</em>
        </h2>
        <p>
          Preview the complete seller room setup wizard, lock a mock Fiber bond, and test instant outbid cancellation across active auction rooms.
        </p>
        <div className="contact-actions">
          <Link className="button button-light" href="/create">
            Open Create Wizard <Icon name="arrow-up-right" size={17} />
          </Link>
          <button className="copy-email" type="button" onClick={handleCopy}>
            <span>{copied ? 'Peer URI copied to clipboard' : COORDINATOR_PEER_URI}</span>
            <small>{copied ? 'copied' : 'copy'}</small>
          </button>
        </div>
      </div>
      <div className="contact-socials">
        <Link href="/rooms" aria-label="Browse live auction rooms">
          <Icon name="bolt" size={19} />
        </Link>
        <Link href="/dashboard" aria-label="Open host dashboard">
          <Icon name="shield" size={19} />
        </Link>
        <a href={VALIDATION_SHEET_URL} target="_blank" rel="noreferrer" aria-label="Open Google validation sheet">
          <Icon name="network" size={19} />
        </a>
      </div>
    </section>
  );
}
