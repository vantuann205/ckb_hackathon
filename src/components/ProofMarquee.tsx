import React from 'react';
import { PROOF_POINTS } from '@/data/protocol';

export function ProofMarquee() {
  return (
    <section className="proof-bar" aria-label="BidLock protocol benchmarks">
      <div className="proof-track">
        {[false, true].map((isClone) => (
          <div key={String(isClone)} className="proof-group" aria-hidden={isClone ? 'true' : undefined}>
            {PROOF_POINTS.map((proof) => (
              <div key={`${String(isClone)}-${proof.label}`} className="proof-item">
                <strong>{proof.value}</strong>
                <span>{proof.label}</span>
                <i aria-hidden="true" />
              </div>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
