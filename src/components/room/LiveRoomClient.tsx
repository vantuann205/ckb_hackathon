'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useWallet } from '../AppShell';
import { Icon } from '../Icon';
import { api, ckbToShannons, shannonsToCkb, wsUrl,
  type ApiAuction, type ApiBid, type ApiInvoice } from '@/lib/backend';
import { formatCkb, formatCountdown } from '@/utils/format';

type Detail = { auction: ApiAuction; bids: ApiBid[]; events: Array<{ id: number; event_type: string; created_at: string }> };

export function LiveRoomClient({ auctionId }: { auctionId: string }) {
  const { connectedAddress, apiToken, authError, openWalletModal } = useWallet();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [bidCkb, setBidCkb] = useState(0);
  const [invoice, setInvoice] = useState<ApiInvoice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());

  const load = useCallback(async () => {
    try {
      const result = await api<Detail>(`/api/auctions/${auctionId}`);
      setDetail(result); setError(null);
      const highest = shannonsToCkb(result.auction.highestAmountShannons);
      const reserve = shannonsToCkb(result.auction.reserveAmountShannons);
      const increment = shannonsToCkb(result.auction.minIncrementShannons);
      const minimum = highest ? Math.max(reserve, highest + increment) : reserve;
      setBidCkb((old) => old >= minimum ? old : minimum);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load room'); }
  }, [auctionId]);

  useEffect(() => {
    void load();
    const poll = window.setInterval(() => void load(), 5000);
    const clock = window.setInterval(() => setNow(Date.now()), 1000);
    let socket: WebSocket | null = null;
    try {
      socket = new WebSocket(wsUrl(auctionId));
      socket.onmessage = (event) => {
        try {
          const update = JSON.parse(event.data) as { type: string };
          if (update.type === 'TIMER_TICK') { setNow(Date.now()); return; }
        } catch { /* Reload on unrecognized messages. */ }
        void load();
      };
    } catch { /* polling remains available */ }
    return () => { window.clearInterval(poll); window.clearInterval(clock); socket?.close(); };
  }, [auctionId, load]);

  useEffect(() => {
    if (!invoice || !apiToken) return;
    const check = async () => {
      try {
        const result = await api<{ status: string }>(`/api/invoices/${invoice.paymentHash}/status`, { token: apiToken });
        if (result.status === 'ACCEPTED') { setInvoice(null); await load(); }
        if (result.status === 'CANCELLED' || result.status === 'EXPIRED') {
          setInvoice(null); setError(`Invoice ${result.status.toLowerCase()}.`);
        }
      } catch { /* Detail polling and manual retry remain available. */ }
    };
    const timer = window.setInterval(() => void check(), 3000);
    return () => window.clearInterval(timer);
  }, [invoice, apiToken, load]);

  const placeBid = async () => {
    if (!connectedAddress) { openWalletModal(); return; }
    if (!apiToken) { setError(authError ?? 'Wallet login is still connecting.'); return; }
    if (detail) {
      const h = shannonsToCkb(detail.auction.highestAmountShannons);
      const r = shannonsToCkb(detail.auction.reserveAmountShannons);
      const inc = shannonsToCkb(detail.auction.minIncrementShannons);
      const min = h ? Math.max(r, h + inc) : r;
      if (!Number.isFinite(bidCkb) || bidCkb < min) {
        setError(
          `Bid must be at least ${formatCkb(min)}${h ? ` (current ${formatCkb(h)} + min step ${formatCkb(inc)})` : ' (reserve price)'}.`,
        );
        return;
      }
    }
    setBusy(true); setError(null);
    try {
      const result = await api<{ invoice: ApiInvoice }>(`/api/auctions/${auctionId}/bids`, {
        method: 'POST', token: apiToken,
        body: { amountShannons: ckbToShannons(bidCkb), idempotencyKey: crypto.randomUUID() },
      });
      setInvoice(result.invoice);
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not create bid'); }
    finally { setBusy(false); }
  };

  const payWithBuyerNode = async () => {
    if (!invoice || !apiToken) return;
    setBusy(true); setError(null);
    try {
      await api(`/api/invoices/${invoice.paymentHash}/pay-testnet-buyer`, { method: 'POST', token: apiToken });
      setInvoice(null);
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not pay invoice via Fiber node'); }
    finally { setBusy(false); }
  };

  const acceptBid = async () => {
    if (!invoice || !apiToken) return;
    setBusy(true); setError(null);
    try {
      await api(`/api/invoices/${invoice.paymentHash}/accept`, { method: 'POST', token: apiToken });
      setInvoice(null);
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not accept invoice'); }
    finally { setBusy(false); }
  };

  if (!detail) return <section className="section shell"><h1>Live auction room</h1><p>{error ?? 'Loading from Neon...'}</p></section>;
  const room = detail.auction;
  const highest = shannonsToCkb(room.highestAmountShannons);
  const reserve = shannonsToCkb(room.reserveAmountShannons);
  const increment = shannonsToCkb(room.minIncrementShannons);
  const minimum = highest ? Math.max(reserve, highest + increment) : reserve;
  const secondsLeft = Math.max(0, Math.floor((new Date(room.endAt).getTime() - now) / 1000));
  const canBid = room.status === 'ACTIVE' && secondsLeft > 0;

  return <section className="section shell room-detail-section">
    <div className="section-intro compact">
      <div><span className="section-kicker">Live Coordinator</span><h1>{room.title}</h1></div>
      <p>{room.description}</p>
    </div>
    <div className="room-detail-grid">
      <div className="room-detail-left">
        <div className="bid-console-card">
          <div className="bid-console-top"><div><span className="section-kicker">Current Highest Bid</span>
            <div className="bid-price-readout"><strong>{formatCkb(highest)}</strong></div></div>
            <span className="room-status-pill status-live">{room.status}</span>
          </div>
          <p>Reserve: {formatCkb(reserve)} · Minimum increment: {formatCkb(increment)}</p>
          <p><Icon name="clock" size={16} /> {room.status === 'ACTIVE' ? formatCountdown(secondsLeft) : room.status}</p>
          {canBid && <div className="bid-input-group">
            <label htmlFor="live-bid-input">
              {highest
                ? `Your bid (minimum ${formatCkb(minimum)} = ${formatCkb(highest)} + ${formatCkb(increment)} min step)`
                : `Your bid (minimum ${formatCkb(minimum)})`}
            </label>
            <div className="bid-input-wrap"><input id="live-bid-input" type="number" min={minimum} step={1}
              value={bidCkb} onChange={(event) => setBidCkb(Number(event.target.value))} /><span>CKB</span></div>
            <div className="calc-presets" role="group" aria-label="Quick bid presets">
              {[
                { label: `Min ${formatCkb(minimum)}`, amount: minimum },
                { label: `+${formatCkb(increment)}`, amount: minimum + increment },
                { label: `+${formatCkb(increment * 2)}`, amount: minimum + increment * 2 },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  className={bidCkb === preset.amount ? 'is-active' : ''}
                  onClick={() => setBidCkb(preset.amount)}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <div className="bid-console-actions"><button type="button" className="button button-primary" disabled={busy} onClick={placeBid}>
              {busy ? 'Working...' : 'Lock Bid via Hold Invoice'}
            </button>{!connectedAddress && <button type="button" className="button button-ghost" onClick={openWalletModal}>Connect Wallet</button>}</div>
          </div>}
          {invoice && <div className="hold-invoice-sheet"><strong>Fiber Hold Invoice</strong>
            <p>Payment must be accepted before {new Date(invoice.paymentDeadlineAt).toLocaleTimeString()}.</p>
            <div className="sheet-hash-box">{invoice.paymentRequest}</div>
            <div className="bid-console-actions">
              <button type="button" className="button button-primary" disabled={busy} onClick={payWithBuyerNode}>
                {busy ? 'Paying via Fiber...' : 'Pay via Testnet Fiber Node (Instant L2)'}
              </button>
              <button type="button" className="button button-ghost" disabled={busy} onClick={acceptBid}>
                Verify External Fiber Payment
              </button>
            </div>
          </div>}
          {error && <p role="alert">{error}</p>}
        </div>
        {room.settlementTxHash && <div className="bid-console-card"><span className="section-kicker">Settlement Proof</span>
          <div className="sheet-hash-box">
            {room.settlementTxHash.startsWith('0x') ? (
              <a href={`https://pudge.explorer.nervos.org/transaction/${room.settlementTxHash}`} target="_blank" rel="noreferrer">
                {room.settlementTxHash}
              </a>
            ) : room.settlementTxHash}
          </div></div>}
      </div>
      <div className="room-detail-right"><div className="bid-console-card"><span className="section-kicker">Bid Stream</span>
        <h2>{detail.bids.length} bids</h2>
        {detail.bids.map((bid) => <div key={bid.id} className="bid-stream-item">
          <strong>{formatCkb(shannonsToCkb(bid.amountShannons))}</strong>
          <span>{bid.status.replaceAll('_', ' ')}</span>
        </div>)}
        {detail.bids.length === 0 && <p>No bids yet.</p>}
      </div></div>
    </div>
  </section>;
}
