'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';

const SIMULATOR_SCENARIOS = [
  {
    query: 'Bidder B locks 20,800 CKB Hold Invoice -> Cancel H_A.',
    refundLatency: '38ms',
    bidGas: '0 CKB',
    settlementRate: '99.4%',
  },
  {
    query: 'Timer expires on Room #042 -> Settle H_B & release Seller Bond.',
    refundLatency: '41ms',
    bidGas: '0 CKB',
    settlementRate: '99.6%',
  },
  {
    query: 'Bidder A reuses refunded liquidity in Node Pass room (<24h).',
    refundLatency: '34ms',
    bidGas: '0 CKB',
    settlementRate: '99.2%',
  },
];

const PIPELINE_STEPS = [
  { index: '01', title: 'Lock Bond', sub: 'seller hold invoice' },
  { index: '02', title: 'Hold Bid', sub: '0 CKB off-chain' },
  { index: '03', title: 'Cancel Old', sub: 'instant outbid refund' },
  { index: '04', title: 'Anchor L1', sub: 'CKB settlement proof' },
];

export function HoldInvoiceSimulator() {
  const [scenarioIdx, setScenarioIdx] = useState(0);
  const [activeStep, setActiveStep] = useState(0);
  const [doneCount, setDoneCount] = useState(0);
  const [running, setRunning] = useState(false);
  const [isComplete, setIsComplete] = useState(true);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      timersRef.current.forEach((id) => window.clearTimeout(id));
    };
  }, []);

  const current = SIMULATOR_SCENARIOS[scenarioIdx];

  const handleSimulate = () => {
    if (running) return;
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
    const nextIdx = (scenarioIdx + 1) % SIMULATOR_SCENARIOS.length;
    setRunning(true);
    setIsComplete(false);
    setActiveStep(0);
    setDoneCount(0);

    PIPELINE_STEPS.forEach((_, idx) => {
      const t = window.setTimeout(() => {
        setActiveStep(idx);
        setDoneCount(idx);
      }, idx * 320);
      timersRef.current.push(t);
    });

    const finishTimer = window.setTimeout(() => {
      setDoneCount(PIPELINE_STEPS.length);
      setActiveStep(-1);
      setScenarioIdx(nextIdx);
      setIsComplete(true);
      setRunning(false);
    }, PIPELINE_STEPS.length * 320);
    timersRef.current.push(finishTimer);
  };

  return (
    <div className={`inference-demo${isComplete ? ' is-complete' : ''}`} aria-busy={running}>
      <div className="demo-chrome">
        <div className="chrome-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
        <span>hold_coordinator.ts</span>
        <span className="live-pill">
          <i /> live
        </span>
      </div>

      <div className="demo-body">
        <div className="demo-prompt">
          <span className="prompt-mark">
            <Icon name="bolt" size={15} />
          </span>
          <p>{current.query}</p>
          <button type="button" onClick={handleSimulate} disabled={running} aria-label="Simulate Fiber hold-invoice lifecycle">
            Simulate <Icon name="arrow-right" size={14} />
          </button>
        </div>

        <div className="pipeline" role="group" aria-label="Fiber hold-invoice settlement pipeline">
          <div className="pipeline-line">
            <span />
          </div>
          {PIPELINE_STEPS.map((step, index) => {
            const cls = [
              'pipeline-step',
              activeStep === index ? 'is-active' : '',
              index < doneCount ? 'is-done' : '',
            ]
              .filter(Boolean)
              .join(' ');
            return (
              <div key={step.index} className={cls}>
                <span className="step-index">{step.index}</span>
                <strong>{step.title}</strong>
                <small>{step.sub}</small>
              </div>
            );
          })}
        </div>

        <div className="demo-output">
          <div className="output-head">
            <span>Settlement trace</span>
            <span className="output-ready">
              <Icon name="check" size={14} /> verified on CKB
            </span>
          </div>
          <div className="trace-lines" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <div className="demo-stats">
            <span>
              <small>outbid refund</small>
              <strong>{current.refundLatency}</strong>
            </span>
            <span>
              <small>L1 bid gas</small>
              <strong>{current.bidGas}</strong>
            </span>
            <span>
              <small>settlement SLA</small>
              <strong>{current.settlementRate}</strong>
            </span>
          </div>
        </div>
      </div>

      <span className="demo-orbit orbit-one" aria-hidden="true">
        Fiber
      </span>
      <span className="demo-orbit orbit-two" aria-hidden="true">
        CKB L1
      </span>
    </div>
  );
}
