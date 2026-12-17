'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  DIGITAL_CATEGORIES,
  REAL_WORLD_CATEGORIES,
  type RoomCategory,
} from '@/types/auction';
import {
  calculateFeeSplit,
  ckbToUsd,
  formatCkb,
  formatUsd,
  parseNumericInput,
  sanitizeNumericInput,
} from '@/utils/format';
import { Icon } from '../Icon';
import { AlertBanner } from '../AlertBanner';
import { useWallet } from '../AppShell';
import { useFiberBrowserNode } from '../FiberBrowserNodeContext';
import { useToast } from '../ToastContext';
import { api, ckbToShannons, type ApiAuction, type ApiInvoice } from '@/lib/backend';

export function CreateRoomWizard() {
  const { connectedAddress, apiToken, authError, openWalletModal } = useWallet();
  const {
    nodeState,
    availableL2Ckb,
    readyChannels,
    pendingChannels,
    busyAction,
    openChannel,
    payHoldInvoice,
  } = useFiberBrowserNode();
  const toast = useToast();
  const [step, setStep] = useState(1);
  const [title, setTitle] = useState('Seiko Prospex Diver Automatic — Limited Box');
  const [category, setCategory] = useState<RoomCategory>('Watches & Jewelry');
  const [assetId, setAssetId] = useState('Serial #SPB143-8824 · Full Box & Invoice');
  const [reserveInput, setReserveInput] = useState('1000');
  const [minIncrementInput, setMinIncrementInput] = useState('100');
  const [durationSeconds, setDurationSeconds] = useState(300);
  const [communityHost, setCommunityHost] = useState('CKB Collectors Guild (Discord)');
  const [featuredBoost, setFeaturedBoost] = useState(true);
  const [launched, setLaunched] = useState(false);
  const [createdAuctionId, setCreatedAuctionId] = useState<string | null>(null);
  const [bondInvoice, setBondInvoice] = useState<ApiInvoice | null>(null);
  const [bondDepositInput, setBondDepositInput] = useState('450');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reserveCkb = parseNumericInput(reserveInput, 0);
  const minIncrementCkb = parseNumericInput(minIncrementInput, 0);
  const bondDepositCkb = parseNumericInput(bondDepositInput, 0);

  const sellerBondCkb = Math.max(300, Math.round(reserveCkb * 0.05));
  const estSplit = calculateFeeSplit(ckbToUsd(reserveCkb));
  const hasReadyLiquidity = readyChannels.length > 0 && availableL2Ckb >= sellerBondCkb;

  useEffect(() => {
    setBondDepositInput(String(Math.max(450, Math.ceil((sellerBondCkb + 150) / 50) * 50)));
  }, [sellerBondCkb]);

  const handleCreateRoom = async () => {
    if (!connectedAddress) { openWalletModal(); return; }
    if (!apiToken) {
      const msg = authError ?? 'Wallet login is still connecting to the backend.';
      setError(msg);
      toast.warning('Wallet Sign-In Pending', msg);
      return;
    }
    if (!Number.isFinite(reserveCkb) || reserveCkb < 10) {
      const msg = 'Reserve price must be at least 10 CKB.';
      setError(msg);
      toast.warning('Invalid Reserve Price', msg);
      return;
    }
    if (!Number.isFinite(minIncrementCkb) || minIncrementCkb < 1) {
      const msg = 'Minimum bid increment must be at least 1 CKB.';
      setError(msg);
      toast.warning('Invalid Increment', msg);
      return;
    }
    setBusy(true); setError(null);
    try {
      const result = await api<{ auction: ApiAuction; invoice: ApiInvoice }>('/api/auctions', {
        method: 'POST', token: apiToken,
        body: { title, description: `${category} auction for ${assetId}`,
          category, assetReference: assetId, communityHost, featuredPinned: featuredBoost,
          reserveAmountShannons: ckbToShannons(reserveCkb),
          minIncrementShannons: ckbToShannons(minIncrementCkb),
          durationSeconds },
      });
      setCreatedAuctionId(result.auction.id);
      setBondInvoice(result.invoice);
      toast.info('Bond Invoice Generated', `Lock ${formatCkb(sellerBondCkb)} via Fiber L2 to activate your room.`);
    } catch (cause) {
      const msg = cause instanceof Error ? cause.message : 'Could not create room';
      setError(msg);
      toast.error('Room Creation Failed', msg);
    }
    finally { setBusy(false); }
  };

  useEffect(() => {
    if (!bondInvoice || launched || !apiToken) return;
    const poll = window.setInterval(async () => {
      try {
        const res = await api<{ status: string }>(`/api/invoices/${bondInvoice.paymentHash}/status`, { token: apiToken });
        if (res.status === 'ACCEPTED') {
          setLaunched(true);
          toast.success('Auction Room Live!', 'Seller Bond Hold Invoice verified.');
        } else if (res.status === 'CANCELLED' || res.status === 'EXPIRED') {
          const msg = `Bond invoice ${res.status.toLowerCase()}.`;
          setError(msg);
          toast.warning('Bond Invoice Closed', msg);
        }
      } catch { /* manual verify and external fiber pay remain available */ }
    }, 3000);
    return () => window.clearInterval(poll);
  }, [bondInvoice, launched, apiToken, toast]);

  const handleOpenBondChannel = async () => {
    setBusy(true);
    setError(null);
    try {
      await openChannel(bondDepositCkb);
      toast.success('Fiber Channel Opening', `Signed ${formatCkb(bondDepositCkb)} channel tx. Confirming on L1 (~20–40s).`);
    } catch (cause) {
      const msg = cause instanceof Error ? cause.message : 'Could not open Fiber channel';
      setError(msg);
      toast.error('Channel Open Failed', msg);
    } finally {
      setBusy(false);
    }
  };

  const handlePayWithBrowserNode = async () => {
    if (!bondInvoice || !apiToken) return;
    setBusy(true);
    setError(null);
    try {
      await payHoldInvoice(bondInvoice.paymentRequest, bondInvoice.paymentHash, apiToken);
      setLaunched(true);
      toast.success('Auction Room Live!', `${formatCkb(sellerBondCkb)} Seller Bond locked via Fiber WASM.`);
    } catch (cause) {
      const msg = cause instanceof Error ? cause.message : 'Could not pay bond via In-Browser Fiber node';
      setError(msg);
      toast.error('Bond Payment Failed', msg);
    } finally {
      setBusy(false);
    }
  };

  const handleAcceptBond = async () => {
    if (!bondInvoice || !apiToken) return;
    setBusy(true); setError(null);
    try {
      await api(`/api/invoices/${bondInvoice.paymentHash}/accept`, { method: 'POST', token: apiToken });
      setLaunched(true);
      toast.success('Auction Room Live!', 'External Seller Bond payment verified.');
    } catch (cause) {
      const msg = cause instanceof Error ? cause.message : 'Could not confirm bond';
      setError(msg);
      toast.error('Bond Verification Failed', msg);
    }
    finally { setBusy(false); }
  };

  return (
    <section className="section shell studio-section">
      <div className="section-intro compact" data-reveal>
        <div>
          <span className="section-kicker">Seller Studio</span>
          <h1>
            Create a Fiber
            <br />
            <em>Auction Room.</em>
          </h1>
        </div>
        <p>
          Configure asset verification, reserve parameters, and optional featured discovery boost before locking a Seller Bond Hold Invoice.
        </p>
      </div>

      <div className="wizard-layout">
        <div className="wizard-card" data-reveal>
          <div className="wizard-steps" role="tablist" aria-label="Room creation steps">
            {[
              { id: 1, label: '01 Asset' },
              { id: 2, label: '02 Bidding' },
              { id: 3, label: '03 Boost' },
              { id: 4, label: '04 Bond' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                className={`wizard-step-tab${step === item.id ? ' is-active' : step > item.id ? ' is-done' : ''}`}
                onClick={() => setStep(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>

          {launched ? (
            <div className="wizard-launched-box">
              <span className="room-verify-pill">
                <Icon name="check" size={14} /> Seller Bond Hold Invoice Verified
              </span>
              <h2>Room Active on BidLock Coordinator</h2>
              <p>
                Your Seller Bond of <strong>{formatCkb(sellerBondCkb)}</strong> is accepted by the coordinator. The room is stored in Neon and ready for bids.
              </p>
              <div className="wizard-nav-actions">
                <Link className="button button-primary" href={createdAuctionId ? `/rooms/${createdAuctionId}` : '/rooms'}>
                  View Your Room <Icon name="arrow-right" size={16} />
                </Link>
                <button
                  type="button"
                  className="button button-ghost"
                  onClick={() => {
                    setLaunched(false);
                    setStep(1);
                    setCreatedAuctionId(null);
                    setBondInvoice(null);
                  }}
                >
                  Create Another Draft
                </button>
              </div>
            </div>
          ) : (
            <div className="wizard-form-body">
              {step === 1 && (
                <div className="wizard-fields">
                  <label>
                    <span>Auction Title</span>
                    <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} />
                  </label>
                  <label>
                    <span>Asset Category</span>
                    <select value={category} onChange={(e) => setCategory(e.target.value as RoomCategory)}>
                      <optgroup label="Real-World & Physical Goods">
                        {REAL_WORLD_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Digital & CKB Assets">
                        {DIGITAL_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="General">
                        <option value="Other">Other</option>
                      </optgroup>
                    </select>
                  </label>
                  <label>
                    <span>
                      {(DIGITAL_CATEGORIES as readonly string[]).includes(category)
                        ? 'CKB Spore ID or On-Chain Proof Reference'
                        : 'Serial / Authenticity Proof / Escrow Tag'}
                    </span>
                    <input
                      type="text"
                      placeholder={
                        (DIGITAL_CATEGORIES as readonly string[]).includes(category)
                          ? 'e.g. 0x7c9a...spore_dob_108'
                          : 'e.g. Serial #SN-88241 · Receipt / StockX / Unboxing Proof'
                      }
                      value={assetId}
                      onChange={(e) => setAssetId(e.target.value)}
                    />
                  </label>
                </div>
              )}

              {step === 2 && (
                <div className="wizard-fields">
                  <label>
                    <span>Reserve Price (CKB)</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      placeholder="1000"
                      value={reserveInput}
                      onChange={(e) => setReserveInput(sanitizeNumericInput(e.target.value))}
                    />
                  </label>
                  <label>
                    <span>Minimum Bid Increment (CKB)</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      placeholder="100"
                      value={minIncrementInput}
                      onChange={(e) => setMinIncrementInput(sanitizeNumericInput(e.target.value))}
                    />
                  </label>
                  <div className="calc-presets wizard-presets" role="group" aria-label="Minimum bid increment presets" translate="no">
                    {[10, 50, 100, 250, 500].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        className={minIncrementCkb === preset ? 'is-active' : ''}
                        onClick={() => setMinIncrementInput(String(preset))}
                      >
                        +{preset} CKB
                      </button>
                    ))}
                  </div>
                  <div className="wizard-rule-callout" translate="no">
                    <strong>Bidding Step Rule:</strong> If a bidder bids {formatCkb(reserveCkb)}, the next bidder must bid at least{' '}
                    <strong>{formatCkb(reserveCkb + Math.max(1, minIncrementCkb))}</strong> (+{formatCkb(Math.max(1, minIncrementCkb))} min step).
                  </div>
                  <label>
                    <span>Auction Duration</span>
                    <select value={durationSeconds} onChange={(e) => setDurationSeconds(Number(e.target.value))}>
                      <option value={90}>90 Seconds (Quick Test)</option>
                      <option value={300}>5 Minutes (Live Demo)</option>
                      <option value={21600}>6 Hours (Flash Drop)</option>
                      <option value={86400}>24 Hours (Standard)</option>
                      <option value={259200}>72 Hours (Featured Lot)</option>
                    </select>
                  </label>
                </div>
              )}

              {step === 3 && (
                <div className="wizard-fields">
                  <label>
                    <span>Community Host / Referral Group (20% Fee Split)</span>
                    <input type="text" value={communityHost} onChange={(e) => setCommunityHost(e.target.value)} />
                  </label>
                  <label className="wizard-checkbox-row">
                    <input
                      type="checkbox"
                      checked={featuredBoost}
                      onChange={(e) => setFeaturedBoost(e.target.checked)}
                    />
                    <div>
                      <strong>Pin in Featured Discovery Feed ($10 flat add-on)</strong>
                      <small>Pins this room at the top of the /rooms directory for maximum bidder liquidity.</small>
                    </div>
                  </label>
                </div>
              )}

              {step === 4 && (
                <div className="wizard-bond-confirm">
                  <strong>Lock Seller Bond via Fiber Hold Invoice</strong>
                  <p>
                    Required Bond: <strong>{formatCkb(sellerBondCkb)}</strong> (5% of reserve, min 300 CKB). Automatically released upon CKB L1 settlement.
                  </p>
                  {connectedAddress && apiToken && !hasReadyLiquidity && pendingChannels.length === 0 && (
                    <AlertBanner
                      variant="warning"
                      title="Fiber L2 Balance Required for Seller Bond"
                      message={`Your spendable Fiber L2 balance (${formatCkb(availableL2Ckb)}) is below the ${formatCkb(sellerBondCkb)} seller bond. Deposit at least ${formatCkb(bondDepositCkb)} once from your wallet.`}
                      action={{
                        label: 'Open Deposit Modal →',
                        onClick: () =>
                          openWalletModal({
                            focusDeposit: true,
                            suggestedDepositCkb: bondDepositCkb,
                            promptMessage: `Deposit to Fiber L2 to lock your ${formatCkb(sellerBondCkb)} Seller Bond.`,
                          }),
                      }}
                    />
                  )}
                  <div className="sheet-hash-box">
                    {bondInvoice?.paymentRequest ?? 'Create the room to generate a Fiber hold invoice.'}
                  </div>
                  {bondInvoice && (
                    <div className="fiber-payment-stack" translate="no">
                      {!hasReadyLiquidity && (
                        <div className="fiber-setup-box">
                          <strong>
                            {pendingChannels.length > 0
                              ? `Channel Confirming on CKB L1 (${pendingChannels[0].state?.state_name ?? 'PENDING'})...`
                              : 'Open Your In-Browser Fiber Channel (1x L1 Sign)'}
                          </strong>
                          <p>
                            Browser L2 Balance: <strong>{formatCkb(availableL2Ckb)}</strong> · Required Bond:{' '}
                            <strong>{formatCkb(sellerBondCkb)}</strong>
                          </p>
                          {pendingChannels.length === 0 && nodeState === 'ready' && (
                            <div className="bid-console-actions">
                              <input
                                type="text"
                                inputMode="numeric"
                                pattern="[0-9]*"
                                placeholder={String(Math.max(150, sellerBondCkb + 80))}
                                value={bondDepositInput}
                                onChange={(e) => setBondDepositInput(sanitizeNumericInput(e.target.value))}
                                aria-label="Channel deposit amount in CKB"
                              />
                              <button
                                type="button"
                                className="button button-primary"
                                disabled={busy || Boolean(busyAction)}
                                onClick={handleOpenBondChannel}
                              >
                                {busy || busyAction
                                  ? busyAction ?? 'Opening Channel...'
                                  : `Open ${formatCkb(bondDepositCkb)} Fiber Channel (1x Sign)`}
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                      <div className="bid-console-actions">
                        <button
                          type="button"
                          className="button button-primary"
                          disabled={busy || Boolean(busyAction) || !hasReadyLiquidity}
                          onClick={handlePayWithBrowserNode}
                        >
                          {busy || busyAction
                            ? busyAction ?? 'Paying via Fiber WASM...'
                            : 'Pay via In-Browser Fiber Node (Instant L2 · 0 Gas)'}
                        </button>
                        <button type="button" className="button button-ghost" disabled={busy} onClick={handleAcceptBond}>
                          Verify External Fiber Payment
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="wizard-nav-actions">
                {step > 1 && (
                  <button type="button" className="button button-ghost" onClick={() => setStep((s) => s - 1)}>
                    Previous
                  </button>
                )}
                {step < 4 ? (
                  <button type="button" className="button button-primary" onClick={() => setStep((s) => s + 1)}>
                    Continue <Icon name="arrow-right" size={16} />
                  </button>
                ) : (
                  !bondInvoice && <button type="button" className="button button-primary" disabled={busy} onClick={handleCreateRoom}>
                    {busy ? 'Creating Room...' : 'Create Room & Generate Bond Invoice'} <Icon name="lock" size={16} />
                  </button>
                )}
              </div>
              {error && (
                <AlertBanner
                  variant="error"
                  title="Could Not Continue"
                  message={error}
                  onDismiss={() => setError(null)}
                />
              )}
            </div>
          )}
        </div>

        <aside className="wizard-preview-card" data-reveal>
          <span className="section-kicker">Live Room Card Preview</span>
          <div className="preview-badges">
            <span className="room-status-pill status-live">Draft Room</span>
            {featuredBoost && <span className="featured-pin-badge">Featured Pin ($10)</span>}
          </div>
          <h3>{title || 'Untitled Auction Room'}</h3>
          <p className="preview-sub">
            {category} · Proof <code>{assetId}</code>
          </p>

          <div className="preview-kv-list" translate="no">
            <div>
              <small>Reserve Floor</small>
              <strong>
                {formatCkb(reserveCkb)} ({formatUsd(ckbToUsd(reserveCkb))})
              </strong>
            </div>
            <div>
              <small>Minimum Bid Step</small>
              <strong>+{formatCkb(Math.max(1, minIncrementCkb))}</strong>
            </div>
            <div>
              <small>Seller Bond (5%)</small>
              <strong>{formatCkb(sellerBondCkb)}</strong>
            </div>
            <div>
              <small>Host Attribution</small>
              <strong>{communityHost} (20% Split)</strong>
            </div>
            <div>
              <small>Projected Settlement Fee (at Reserve)</small>
              <strong>
                {formatUsd(estSplit.grossFeeUsd)} (Host: {formatUsd(estSplit.adminShareUsd)})
              </strong>
            </div>
          </div>
        </aside>
      </div>
    </section>
  );
}
