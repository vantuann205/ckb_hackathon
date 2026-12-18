'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useWallet } from '../AppShell';
import { useFiberBrowserNode } from '../FiberBrowserNodeContext';
import { useToast } from '../ToastContext';
import { AlertBanner } from '../AlertBanner';
import { L2FundingPromptModal } from '../L2FundingPromptModal';
import { PhotoGrid, resolveAuctionImages } from '../PhotoGrid';
import { explorerAddressUrl, explorerTxUrl } from '@/lib/network';
import { Icon } from '../Icon';
import {
  api,
  ckbToShannons,
  readJwtSubject,
  shannonsToCkb,
  wsUrl,
  type ApiAuction,
  type ApiBid,
  type ApiInvoice,
} from '@/lib/backend';
import { readDraft, writeDraft } from '@/lib/storage';

type RoomDraft = {
  bidInput: string;
  channelDepositInput: string;
  inspectorTab: 'rules' | 'ckb' | 'fees';
  invoice: ApiInvoice | null;
};
import {
  calculateFeeSplit,
  ckbToUsd,
  formatCkb,
  formatCountdown,
  formatUsd,
  parseNumericInput,
  sanitizeNumericInput,
  shortenHash,
} from '@/utils/format';

type RoomEvent = {
  id: number | string;
  event_type: string;
  actor_id?: string | null;
  payload?: Record<string, string>;
  created_at: string;
};

type Detail = {
  auction: ApiAuction;
  bids: ApiBid[];
  events: RoomEvent[];
};

const BID_STATUS_META: Record<string, { label: string; badgeClass: string }> = {
  LOCKED_HIGHEST: { label: 'LEADING (HOLD LOCKED)', badgeClass: 'state-hold_locked' },
  SETTLED_WINNER: { label: 'WINNER (SETTLED L1)', badgeClass: 'state-settled_l1' },
  OUTBID_REFUNDED: { label: 'OUTBID (REFUNDED)', badgeClass: 'state-outbid_cancelled' },
  PENDING_PAYMENT: { label: 'AWAITING HOLD', badgeClass: 'state-bond_locked' },
  CANCEL_PENDING: { label: 'REFUNDING...', badgeClass: 'state-outbid_cancelled' },
  EXPIRED: { label: 'EXPIRED', badgeClass: 'state-outbid_cancelled' },
};

const EVENT_LABELS: Record<string, string> = {
  AUCTION_CREATED: 'Room draft created',
  BOND_LOCKED: 'Seller bond locked via Fiber Hold Invoice',
  BID_LOCKED: 'Bid locked via Fiber Hold Invoice',
  OUTBID_REFUNDED: 'Previous highest bidder refunded (<1s)',
  AUCTION_SETTLING: 'Timer ended — settling room',
  BOND_RELEASED: 'Seller bond released',
  WINNER_INVOICE_SETTLED: 'Winning Fiber Hold Invoice settled',
  RESULT_ANCHORED: 'Result anchored on CKB Testnet L1',
  AUCTION_SETTLED: 'Auction finalized on CKB L1',
  AUCTION_CANCELLED: 'Auction closed with no bids',
};

export function LiveRoomClient({ auctionId }: { auctionId: string }) {
  const { connectedAddress, apiToken, authError, openWalletModal } = useWallet();
  const {
    networkInfo,
    nodeState,
    nodeError,
    l1BalanceCkb,
    availableL2Ckb,
    readyChannels,
    pendingChannels,
    busyAction,
    openChannel,
    payHoldInvoice,
  } = useFiberBrowserNode();
  const toast = useToast();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [bidInput, setBidInput] = useState('');
  const [channelDepositInput, setChannelDepositInput] = useState('700');
  const [invoice, setInvoice] = useState<ApiInvoice | null>(null);
  const [inspectorTab, setInspectorTab] = useState<'rules' | 'ckb' | 'fees'>('rules');
  const [copiedInvoice, setCopiedInvoice] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [showL2Prompt, setShowL2Prompt] = useState(false);
  const dismissedAutoPromptRef = useRef<string | null>(null);
  const lastMinRef = useRef<number>(0);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [shippingInput, setShippingInput] = useState('');
  const [trackingInput, setTrackingInput] = useState('');
  const [onChainTxInput, setOnChainTxInput] = useState('');
  const [handoffBusy, setHandoffBusy] = useState(false);
  const roomDraftKey = `bidlock:room-draft:${auctionId}`;
  const roomHydratedRef = useRef(false);
  const initialRoomLoadRef = useRef(false);
  const knownBidIdsRef = useRef<Set<string>>(new Set());
  const prevHighestShannonsRef = useRef<string>('0');
  const [freshBidIds, setFreshBidIds] = useState<string[]>([]);
  const [priceBump, setPriceBump] = useState(false);

  useEffect(() => {
    const saved = readDraft<Partial<RoomDraft>>(roomDraftKey);
    if (saved) {
      if (typeof saved.bidInput === 'string' && saved.bidInput !== '') setBidInput(saved.bidInput);
      if (typeof saved.channelDepositInput === 'string' && saved.channelDepositInput !== '') {
        setChannelDepositInput(saved.channelDepositInput);
      }
      if (saved.inspectorTab === 'rules' || saved.inspectorTab === 'ckb' || saved.inspectorTab === 'fees') {
        setInspectorTab(saved.inspectorTab);
      }
      if (saved.invoice && new Date(saved.invoice.paymentDeadlineAt).getTime() > Date.now()) {
        setInvoice(saved.invoice);
      }
    }
    roomHydratedRef.current = true;
  }, [roomDraftKey]);

  useEffect(() => {
    if (!roomHydratedRef.current) return;
    writeDraft<RoomDraft>(roomDraftKey, {
      bidInput,
      channelDepositInput,
      inspectorTab,
      invoice,
    });
  }, [roomDraftKey, bidInput, channelDepositInput, inspectorTab, invoice]);

  const bidCkb = parseNumericInput(bidInput, 0);
  const channelDepositCkb = parseNumericInput(channelDepositInput, 0);
  const currentUserId = readJwtSubject(apiToken);

  const load = useCallback(async () => {
    try {
      const result = await api<Detail>(`/api/auctions/${auctionId}`);
      if (initialRoomLoadRef.current) {
        const incomingVisible = result.bids.filter((b) => b.status !== 'EXPIRED');
        const added = incomingVisible
          .filter((b) => !knownBidIdsRef.current.has(b.id))
          .map((b) => b.id);
        if (added.length > 0) {
          setFreshBidIds((prev) => Array.from(new Set([...added, ...prev])));
          window.setTimeout(() => {
            setFreshBidIds((prev) => prev.filter((id) => !added.includes(id)));
          }, 4000);
        }
        if (BigInt(result.auction.highestAmountShannons) > BigInt(prevHighestShannonsRef.current)) {
          setPriceBump(true);
          window.setTimeout(() => setPriceBump(false), 1400);
        }
      }
      knownBidIdsRef.current = new Set(
        result.bids.filter((b) => b.status !== 'EXPIRED').map((b) => b.id),
      );
      prevHighestShannonsRef.current = result.auction.highestAmountShannons;
      initialRoomLoadRef.current = true;

      setDetail(result);
      setError(null);
      const highest = shannonsToCkb(result.auction.highestAmountShannons);
      const reserve = shannonsToCkb(result.auction.reserveAmountShannons);
      const increment = shannonsToCkb(result.auction.minIncrementShannons);
      const minimum = (highest > 0 ? highest : reserve) + increment;
      const prevMin = lastMinRef.current;
      lastMinRef.current = minimum;
      const isEditingBid =
        typeof document !== 'undefined' && document.activeElement?.id === 'live-bid-input';
      if (prevMin === 0) {
        setBidInput((old) => (old === '' ? String(minimum) : old));
      } else if (minimum > prevMin && !isEditingBid) {
        setBidInput((old) => {
          const parsed = parseNumericInput(old, 0);
          return parsed < minimum ? String(minimum) : old;
        });
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load room');
    }
  }, [auctionId]);

  useEffect(() => {
    void load();
    const poll = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void load();
    }, 1500);
    const clock = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      setNow(Date.now());
    }, 1000);
    const onVisible = () => {
      if (!document.hidden) {
        setNow(Date.now());
        void load();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    let socket: WebSocket | null = null;
    try {
      const targetWs = wsUrl(auctionId);
      if (targetWs.includes('localhost') || targetWs.includes('127.0.0.1')) {
        socket = new WebSocket(targetWs);
        socket.onmessage = (event) => {
          try {
            const update = JSON.parse(event.data) as { type: string };
            if (update.type === 'TIMER_TICK') {
              setNow(Date.now());
              return;
            }
          } catch {
            /* Reload on unrecognized messages. */
          }
          void load();
        };
      }
    } catch {
      /* HTTP polling handles updates cleanly. */
    }
    return () => {
      window.clearInterval(poll);
      window.clearInterval(clock);
      document.removeEventListener('visibilitychange', onVisible);
      socket?.close();
    };
  }, [auctionId, load]);

  useEffect(() => {
    if (!invoice || !apiToken) return;
    const check = async () => {
      try {
        const result = await api<{ status: string }>(`/api/invoices/${invoice.paymentHash}/status`, { token: apiToken });
        if (result.status === 'ACCEPTED') {
          setInvoice(null);
          await load();
        }
        if (result.status === 'CANCELLED' || result.status === 'EXPIRED') {
          setInvoice(null);
          const msg = `Invoice ${result.status.toLowerCase()}.`;
          setError(msg);
          toast.warning('Hold Invoice Closed', msg, { id: `inv-${invoice.paymentHash}` });
        }
      } catch {
        /* Detail polling and manual verify remain available. */
      }
    };
    const timer = window.setInterval(() => void check(), 3000);
    return () => window.clearInterval(timer);
  }, [invoice, apiToken, load]);

  const placeBid = async () => {
    if (!connectedAddress) {
      openWalletModal();
      return;
    }
    if (!apiToken) {
      setError(authError ?? 'Wallet login is still connecting.');
      return;
    }
    if (detail && currentUserId && detail.auction.sellerId === currentUserId) {
      toast.info('Host Cannot Bid', 'You created this room. Sellers cannot place bids on their own auction.');
      return;
    }
    if (detail) {
      const h = shannonsToCkb(detail.auction.highestAmountShannons);
      const r = shannonsToCkb(detail.auction.reserveAmountShannons);
      const inc = shannonsToCkb(detail.auction.minIncrementShannons);
      const min = (h > 0 ? h : r) + inc;
      if (!Number.isFinite(bidCkb) || bidCkb < min) {
        const msg = `Bid must be at least ${formatCkb(min)} (${formatCkb(h > 0 ? h : r)} ${h > 0 ? 'current' : 'reserve'} + ${formatCkb(inc)} step).`;
        setError(msg);
        toast.warning('Bid Below Minimum', msg);
        return;
      }
    }
    if (pendingChannels.length > 0 && availableL2Ckb < bidCkb) {
      toast.warning(
        'Channel Confirming on L1',
        'Your Fiber channel is confirming (~20–40s). You can bid as soon as it becomes ready.',
        { id: 'pending-channel-wait' },
      );
      return;
    }
    if (nodeState === 'error' || availableL2Ckb < bidCkb) {
      setShowL2Prompt(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await api<{ invoice: ApiInvoice }>(`/api/auctions/${auctionId}/bids`, {
        method: 'POST',
        token: apiToken,
        body: { amountShannons: ckbToShannons(bidCkb), idempotencyKey: crypto.randomUUID() },
      });
      setInvoice(result.invoice);
      setCopiedInvoice(false);
      try {
        await payHoldInvoice(result.invoice.paymentRequest, result.invoice.paymentHash, apiToken);
        setInvoice(null);
        toast.success('Bid Locked on Fiber L2', `${formatCkb(bidCkb)} Hold Invoice locked with 0 L1 gas.`);
        await load();
      } catch (payCause) {
        const payMsg =
          payCause instanceof Error ? payCause.message : 'Created Hold Invoice, but Fiber L2 payment failed. Retry below.';
        setError(payMsg);
        toast.error('Fiber Payment Failed', payMsg);
        await load();
      }
    } catch (cause) {
      const msg = cause instanceof Error ? cause.message : 'Could not create bid';
      setError(msg);
      toast.error('Could Not Create Bid', msg);
    } finally {
      setBusy(false);
    }
  };

  const openBidChannel = async (requiredCkb: number) => {
    setBusy(true);
    setError(null);
    try {
      const amount = Math.max(channelDepositCkb, Math.ceil((requiredCkb + 80) / 50) * 50);
      await openChannel(amount);
      toast.success('Fiber Channel Opening', `Signed ${formatCkb(amount)} channel tx. Confirming on L1 (~20–40s).`);
    } catch (cause) {
      const msg = cause instanceof Error ? cause.message : 'Could not open Fiber channel';
      setError(msg);
      toast.error('Channel Open Failed', msg);
    } finally {
      setBusy(false);
    }
  };

  const handleHandoff = async (
    action: 'UPDATE_SHIPPING' | 'MARK_SHIPPED' | 'CONFIRM_RECEIVED' | 'VERIFY_ONCHAIN_TRANSFER' | 'REPORT_DISPUTE',
  ) => {
    if (!apiToken) {
      openWalletModal();
      return;
    }
    setHandoffBusy(true);
    try {
      await api(`/api/auctions/${auctionId}/handoff`, {
        method: 'POST',
        token: apiToken,
        body: {
          action,
          ...(action === 'UPDATE_SHIPPING' ? { shippingNote: shippingInput.trim() } : {}),
          ...(action === 'MARK_SHIPPED' ? { trackingInfo: trackingInput.trim() } : {}),
          ...(action === 'VERIFY_ONCHAIN_TRANSFER' ? { txHash: onChainTxInput.trim() } : {}),
        },
      });
      if (action === 'UPDATE_SHIPPING') toast.success('Shipping Note Saved', 'Shared with the seller.');
      if (action === 'MARK_SHIPPED') toast.success('Marked as Shipped', 'Delivery proof sent to the winning bidder.');
      if (action === 'CONFIRM_RECEIVED') toast.success('Delivery Confirmed', 'Payout & Seller Bond released.');
      if (action === 'VERIFY_ONCHAIN_TRANSFER') toast.success('On-Chain Transfer Verified', 'CKB L1 transfer confirmed — payout & bond released!');
      if (action === 'REPORT_DISPUTE') toast.warning('Dispute Opened', 'Funds and Seller Bond remain locked for review.');
      await load();
    } catch (err) {
      toast.error('Handoff Error', err instanceof Error ? err.message : 'Could not update delivery handoff');
    } finally {
      setHandoffBusy(false);
    }
  };

  const handleCancelRoom = async () => {
    if (!apiToken || !detail) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/api/auctions/${auctionId}/cancel`, { method: 'POST', token: apiToken });
      setConfirmCancel(false);
      toast.success('Room Cancelled', 'Your Seller Bond is being released back to Fiber L2.');
      await load();
    } catch (cause) {
      const msg = cause instanceof Error ? cause.message : 'Could not cancel room';
      setError(msg);
      toast.error('Cancel Failed', msg);
    } finally {
      setBusy(false);
    }
  };

  const payWithBrowserNode = async () => {
    if (!invoice || !apiToken) return;
    setBusy(true);
    setError(null);
    try {
      await payHoldInvoice(invoice.paymentRequest, invoice.paymentHash, apiToken);
      setInvoice(null);
      toast.success('Bid Locked on Fiber L2', `${formatCkb(bidCkb)} Hold Invoice locked with 0 L1 gas.`);
      await load();
    } catch (cause) {
      const msg = cause instanceof Error ? cause.message : 'Could not pay invoice via In-Browser Fiber node';
      setError(msg);
      toast.error('Fiber Payment Failed', msg);
    } finally {
      setBusy(false);
    }
  };

  const acceptBid = async () => {
    if (!invoice || !apiToken) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/api/invoices/${invoice.paymentHash}/accept`, { method: 'POST', token: apiToken });
      setInvoice(null);
      toast.success('Payment Verified', 'Bid hold confirmed on Coordinator.');
      await load();
    } catch (cause) {
      const msg = cause instanceof Error ? cause.message : 'Could not accept invoice';
      setError(msg);
      toast.error('Verification Failed', msg);
    } finally {
      setBusy(false);
    }
  };

  const copyInvoiceRequest = async () => {
    if (!invoice) return;
    try {
      await navigator.clipboard.writeText(invoice.paymentRequest);
      setCopiedInvoice(true);
      toast.success('Invoice Copied', 'Copied Fiber Hold Invoice string.');
      window.setTimeout(() => setCopiedInvoice(false), 2000);
    } catch {
      toast.warning('Clipboard Blocked', 'Select and copy the invoice string manually.');
    }
  };

  useEffect(() => {
    if (!detail || !connectedAddress || !apiToken) return;
    const auction = detail.auction;
    if (currentUserId && auction.sellerId === currentUserId) return;
    const secs = Math.max(0, Math.floor((new Date(auction.endAt).getTime() - Date.now()) / 1000));
    if (auction.status !== 'ACTIVE' || secs <= 0) return;
    if (nodeState !== 'ready' && nodeState !== 'error') return;
    if (pendingChannels.length > 0) return;
    const h = shannonsToCkb(auction.highestAmountShannons);
    const r = shannonsToCkb(auction.reserveAmountShannons);
    const inc = shannonsToCkb(auction.minIncrementShannons);
    const min = (h > 0 ? h : r) + inc;
    if (availableL2Ckb >= min) return;
    const promptKey = `${auctionId}:${connectedAddress}`;
    if (dismissedAutoPromptRef.current === promptKey) return;
    dismissedAutoPromptRef.current = promptKey;
    setShowL2Prompt(true);
  }, [detail, connectedAddress, apiToken, currentUserId, nodeState, pendingChannels.length, availableL2Ckb, auctionId]);

  if (!detail) {
    return (
      <section className="section shell room-detail-section">
        <div className="empty-rooms-state">
          <h1>Live Auction Room</h1>
          {error ? (
            <AlertBanner variant="error" title="Could Not Load Room" message={error} />
          ) : (
            <p>Loading auction room...</p>
          )}
          <Link className="button button-ghost" href="/rooms">
            Back to All Rooms
          </Link>
        </div>
      </section>
    );
  }

  const room = detail.auction;
  const highest = shannonsToCkb(room.highestAmountShannons);
  const reserve = shannonsToCkb(room.reserveAmountShannons);
  const increment = shannonsToCkb(room.minIncrementShannons);
  const bondCkb = shannonsToCkb(room.sellerBondAmountShannons);
  const minimum = (highest > 0 ? highest : reserve) + increment;
  const secondsLeft = Math.max(0, Math.floor((new Date(room.endAt).getTime() - now) / 1000));
  const isSeller = Boolean(currentUserId && room.sellerId === currentUserId);
  const isWinner = Boolean(currentUserId && room.winnerId === currentUserId);
  const canBid = room.status === 'ACTIVE' && secondsLeft > 0;
  const displayMainCkb = highest > 0 ? highest : reserve;
  const split = calculateFeeSplit(ckbToUsd(displayMainCkb));
  const explorerUrl = room.settlementTxHash?.startsWith('0x')
    ? explorerTxUrl(room.settlementTxHash, networkInfo.explorerBaseUrl)
    : null;
  const requiredBidOrPendingCkb = Math.max(minimum, bidCkb || 0);
  const hasBidLiquidity = readyChannels.length > 0 && availableL2Ckb >= requiredBidOrPendingCkb;

  const networkLabel = networkInfo.network === 'mainnet' ? 'CKB Mainnet' : 'CKB Pudge Testnet';
  const suggestedTopUpCkb = Math.max(450, Math.ceil((requiredBidOrPendingCkb + 120) / 50) * 50);
  const statusPillClass =
    room.status === 'ACTIVE' ? 'status-live' : room.status === 'SETTLED' ? 'status-settled' : 'status-ending_soon';

  return (
    <section className="section shell room-detail-section">
      <div className="room-header-block">
        <div className="room-breadcrumbs">
          <Link href="/rooms">← All Live Rooms</Link>
          <span>/</span>
          <span>{room.category ?? 'Auction'}</span>
          <span>/</span>
          <span translate="no">{shortenHash(room.id, 8, 6)}</span>
        </div>

        <div className="room-header-main">
          <div>
            <div className="room-pill-row">
              <span className="room-verify-pill" translate="no">
                <Icon name="shield" size={14} /> Seller Bond Locked ({formatCkb(bondCkb)})
              </span>
              {room.communityHost && (
                <span className="room-host-pill">{room.communityHost}</span>
              )}
              <span className={`room-status-pill ${statusPillClass}`}>
                {room.status === 'ACTIVE' ? 'Live Bidding' : room.status === 'SETTLED' ? 'Settled L1' : room.status}
              </span>
            </div>
            <h1>{room.title}</h1>
            <p className="room-header-sub">
              {room.description}
              {room.assetReference && (
                <>
                  {' '}— Asset proof <code translate="no">{room.assetReference}</code>
                </>
              )}
            </p>
            {(room.sellerWalletAddress || room.sellerContact) && (
              <div className="room-seller-bar" translate="no">
                {room.sellerWalletAddress && (
                  <span>
                    Seller:{' '}
                    <a
                      href={explorerAddressUrl(room.sellerWalletAddress, networkInfo.explorerBaseUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="table-action-link"
                    >
                      {shortenHash(room.sellerWalletAddress, 8, 6)} ↗
                    </a>
                  </span>
                )}
                {room.sellerContact && (
                  <span>
                    Contact: <strong>{room.sellerContact}</strong>
                  </span>
                )}
                {room.requireDeliveryConfirm && (
                  <span className="room-verify-pill">
                    <Icon name="shield" size={13} /> Escrow Delivery Protection
                  </span>
                )}
              </div>
            )}
          </div>

          <div
            className={`room-countdown-pill${room.status === 'SETTLED' ? ' is-settled' : ''}`}
            translate="no"
          >
            <Icon name={room.status === 'SETTLED' ? 'check' : 'clock'} size={17} />
            <span>
              {room.status === 'SETTLED'
                ? 'SETTLED ON CKB L1'
                : room.status === 'SETTLING' && room.highestBidId
                  ? room.requireDeliveryConfirm
                    ? 'L1 ESCROW HOLDING'
                    : 'L2 HOLD (24H)'
                  : room.status === 'ACTIVE' && secondsLeft === 0
                    ? 'CLOSING...'
                    : room.status === 'ACTIVE'
                      ? formatCountdown(secondsLeft)
                      : room.status}
            </span>
          </div>
        </div>
      </div>

      <div className="live-flow-steps" aria-label="How live Fiber auction bidding works">
        <div className="live-flow-step">
          <small>01 — Choose Bid</small>
          <span translate="no">
            Enter at least {formatCkb(minimum)} (+{formatCkb(increment)} min step)
          </span>
        </div>
        <div className="live-flow-step">
          <small>02 — Lock Hold Invoice</small>
          <span>Pay conditional Fiber invoice off-chain (0 L1 gas)</span>
        </div>
        <div className="live-flow-step">
          <small>03 — Instant Outbid / L1 Finality</small>
          <span>Auto-refunded if outbid, or settled on {networkLabel}</span>
        </div>
      </div>

      <div className="room-detail-grid">
        <div className="room-detail-left">
          {(() => {
            const roomImages = resolveAuctionImages(room.imageUrl, room.images);
            return roomImages.length > 0 ? (
              <div className="room-media-wrap">
                <PhotoGrid images={roomImages} title={room.title} variant="detail" />
              </div>
            ) : null;
          })()}
          <div className="bid-console-card">
            <div className="bid-console-top">
              <div>
                <span className="section-kicker">
                  {room.status === 'SETTLED'
                    ? 'Final Winning Bid'
                    : highest > 0
                      ? 'Current Highest Bid'
                      : 'Starting Reserve Price'}
                </span>
                <div className={`bid-price-readout${priceBump ? ' is-pump-bid' : ''}`} translate="no">
                  <strong>{formatCkb(displayMainCkb)}</strong>
                  <span>{formatUsd(ckbToUsd(displayMainCkb))}</span>
                </div>
              </div>
              <div className="bid-gas-badge">
                <Icon name="bolt" size={15} />
                <span>0 CKB L1 Gas (Instant L2)</span>
              </div>
            </div>

            <div className="live-rules-grid" translate="no">
              <div className="live-rule-cell">
                <small>Reserve Floor</small>
                <strong>{formatCkb(reserve)}</strong>
              </div>
              <div className="live-rule-cell">
                <small>Min Bid Step</small>
                <strong>+{formatCkb(increment)}</strong>
              </div>
              <div className="live-rule-cell is-accent">
                <small>Required Next Bid</small>
                <strong>{formatCkb(minimum)}</strong>
              </div>
            </div>

            {isSeller && ['AWAITING_BOND', 'ACTIVE'].includes(room.status) ? (
              <div className="settled-notice-box">
                <strong>You Are Hosting This Auction Room</strong>
                <p>
                  {!room.highestBidId
                    ? 'No bids placed yet. Sellers cannot bid on their own room, and you can cancel anytime to release 100% of your Seller Bond back to Fiber L2.'
                    : 'A bid is already locked in this room. By protocol rules, the room cannot be cancelled until the countdown ends.'}
                </p>
                <div className="settled-explorer-row">
                  <Link className="button button-ghost" href="/dashboard">
                    Open Host Studio <Icon name="arrow-right" size={16} />
                  </Link>
                  {!room.highestBidId && !confirmCancel && (
                    <button
                      type="button"
                      className="button button-danger-ghost"
                      disabled={busy}
                      onClick={() => setConfirmCancel(true)}
                    >
                      Cancel Room &amp; Release Bond
                    </button>
                  )}
                  {!room.highestBidId && confirmCancel && (
                    <>
                      <button
                        type="button"
                        className="button button-danger"
                        disabled={busy}
                        onClick={() => void handleCancelRoom()}
                      >
                        {busy ? 'Cancelling...' : 'Confirm Cancel'}
                      </button>
                      <button
                        type="button"
                        className="button button-ghost"
                        disabled={busy}
                        onClick={() => setConfirmCancel(false)}
                      >
                        Keep Room
                      </button>
                    </>
                  )}
                </div>
              </div>
            ) : canBid ? (
              <div className="bid-input-group">
                <label htmlFor="live-bid-input" translate="no">
                  {highest > 0
                    ? `Your bid — minimum ${formatCkb(minimum)}`
                    : `Your opening bid — minimum ${formatCkb(minimum)}`}
                </label>
                <div className="bid-input-wrap">
                  <input
                    id="live-bid-input"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    placeholder={String(minimum)}
                    value={bidInput}
                    onChange={(event) => setBidInput(sanitizeNumericInput(event.target.value))}
                  />
                  <span translate="no">
                    CKB {Number.isFinite(bidCkb) && bidCkb > 0 ? `(≈ ${formatUsd(ckbToUsd(bidCkb))})` : ''}
                  </span>
                </div>

                {connectedAddress && apiToken && (
                  <div className="l2-balance-bar" translate="no">
                    <div>
                      <small>Your Spendable Fiber L2</small>
                      <strong>{formatCkb(availableL2Ckb)}</strong>
                    </div>
                    {hasBidLiquidity ? (
                      <span className="room-status-pill status-live">Ready to Bid</span>
                    ) : pendingChannels.length > 0 ? (
                      <button
                        type="button"
                        className="l2-topup-chip"
                        onClick={() => openWalletModal({ focusDeposit: true })}
                      >
                        Confirming Channel...
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="l2-topup-chip is-shortfall"
                        onClick={() =>
                          openWalletModal({
                            focusDeposit: true,
                            suggestedDepositCkb: suggestedTopUpCkb,
                            promptMessage: `Deposit to Fiber L2 to bid in "${room.title}" (minimum ${formatCkb(requiredBidOrPendingCkb)}).`,
                          })
                        }
                      >
                        Deposit {formatCkb(suggestedTopUpCkb)} L2 →
                      </button>
                    )}
                  </div>
                )}

                <div className="bid-console-actions">
                  <button
                    type="button"
                    className="button button-primary bid-submit-btn"
                    disabled={busy || Boolean(busyAction)}
                    onClick={placeBid}
                    translate="no"
                  >
                    {busy || busyAction ? 'Locking & Paying via Fiber...' : 'Lock Bid & Pay via Fiber'}
                  </button>
                  {!connectedAddress && (
                    <button type="button" className="button button-ghost" onClick={openWalletModal}>
                      Connect Wallet
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="settled-notice-box">
                <strong>
                  {room.status === 'SETTLED'
                    ? 'Auction Completed & Anchored on CKB L1'
                    : room.status === 'CANCELLED'
                      ? 'Auction Closed Without Bids'
                      : room.status === 'SETTLING' && room.highestBidId
                        ? room.requireDeliveryConfirm
                          ? 'Funds Held in CKB L1 Escrow (7-Day Protection)'
                          : 'Funds Held on Fiber L2 (24-Hour Protection)'
                        : 'Settlement In Progress'}
                </strong>
                <p>
                  {room.status === 'SETTLED'
                    ? `The winning Fiber Hold Invoice was settled, outbid holds were cancelled, and the settlement memo is anchored on ${networkLabel}.`
                    : room.status === 'SETTLING' && room.highestBidId
                      ? room.requireDeliveryConfirm
                        ? `Winning bid is secured in CKB L1 Escrow and Seller Bond remains locked. Payout releases immediately when the buyer confirms delivery or on-chain proof is verified${room.escrowReleaseAt ? ` (auto-releases ${new Date(room.escrowReleaseAt).toLocaleString()})` : ''}.`
                        : `Winning Hold Invoice remains locked on Fiber L2. Payout settles immediately when the buyer confirms receipt or an on-chain CKB L1 transfer to the winner is verified${room.escrowReleaseAt ? ` (auto-releases ${new Date(room.escrowReleaseAt).toLocaleString()})` : ''}.`
                      : 'Bidding window has ended. The coordinator worker is finalizing invoices and CKB L1 proof.'}
                </p>
                {explorerUrl && (
                  <div className="settled-explorer-row">
                    <a className="button button-primary" href={explorerUrl} target="_blank" rel="noopener noreferrer">
                      Inspect {networkInfo.network === 'mainnet' ? 'CKB Mainnet' : 'CKB Testnet'} Tx{' '}
                      <Icon name="arrow-up-right" size={16} />
                    </a>
                  </div>
                )}
              </div>
            )}

            {(room.status === 'SETTLING' || room.status === 'SETTLED' || room.status === 'DISPUTED') && room.highestBidId && (
              <div className="handoff-escrow-box">
                <div className="handoff-head">
                  <strong>Physical Handoff &amp; Delivery Confirmation</strong>
                  <span
                    className={`room-status-pill ${
                      room.handoffStatus === 'CONFIRMED' ||
                      room.handoffStatus === 'VERIFIED_ONCHAIN' ||
                      room.handoffStatus === 'AUTO_RELEASED'
                        ? 'status-live'
                        : room.handoffStatus === 'DISPUTED'
                          ? 'status-disputed'
                          : 'status-awaiting_bond'
                    }`}
                  >
                    {(room.handoffStatus ?? 'PENDING_DELIVERY').replaceAll('_', ' ')}
                  </span>
                </div>

                <div className="handoff-meta-grid">
                  <div>
                    <small>Seller Contact</small>
                    <strong>{room.sellerContact || 'Use Seller Wallet / Community Host'}</strong>
                  </div>
                  <div>
                    <small>Seller Bond ({formatCkb(bondCkb)})</small>
                    <strong>
                      {room.bondReleased || !room.requireDeliveryConfirm
                        ? 'Released to Seller'
                        : room.handoffStatus === 'DISPUTED'
                          ? 'Locked (Disputed)'
                          : 'Held until Buyer Confirms Receipt'}
                    </strong>
                  </div>
                  {room.trackingInfo && (
                    <div>
                      <small>Tracking / Handoff Proof</small>
                      <strong>{room.trackingInfo}</strong>
                    </div>
                  )}
                  {room.shippingNote && (isSeller || isWinner) && (
                    <div>
                      <small>Buyer Delivery Contact</small>
                      <strong>{room.shippingNote}</strong>
                    </div>
                  )}
                </div>

                {isWinner &&
                  room.handoffStatus !== 'CONFIRMED' &&
                  room.handoffStatus !== 'VERIFIED_ONCHAIN' &&
                  room.handoffStatus !== 'AUTO_RELEASED' &&
                  room.handoffStatus !== 'DISPUTED' && (
                  <div className="handoff-controls">
                    <div className="handoff-input-row">
                      <input
                        type="text"
                        placeholder="Send delivery address / Telegram / Discord to seller..."
                        value={shippingInput}
                        onChange={(e) => setShippingInput(e.target.value)}
                      />
                      <button
                        type="button"
                        className="studio-action-btn is-primary"
                        disabled={handoffBusy || !shippingInput.trim()}
                        onClick={() => void handleHandoff('UPDATE_SHIPPING')}
                      >
                        Send Contact
                      </button>
                    </div>
                    <div className="settled-explorer-row">
                      <button
                        type="button"
                        className="button button-primary"
                        disabled={handoffBusy}
                        onClick={() => void handleHandoff('CONFIRM_RECEIVED')}
                      >
                        {handoffBusy
                          ? 'Releasing...'
                          : room.requireDeliveryConfirm && room.status === 'SETTLING'
                            ? 'Confirm Received & Release L1 Payout'
                            : 'Confirm Received & Release Bond'}
                      </button>
                      <button
                        type="button"
                        className="button button-danger-ghost"
                        disabled={handoffBusy}
                        onClick={() => void handleHandoff('REPORT_DISPUTE')}
                      >
                        Report Dispute
                      </button>
                    </div>
                  </div>
                )}

                {isSeller && room.handoffStatus !== 'CONFIRMED' && room.handoffStatus !== 'VERIFIED_ONCHAIN' && room.handoffStatus !== 'AUTO_RELEASED' && room.handoffStatus !== 'DISPUTED' && (
                  <div className="handoff-controls">
                    <div className="handoff-input-row">
                      <input
                        type="text"
                        placeholder="Enter tracking number or delivery link..."
                        value={trackingInput}
                        onChange={(e) => setTrackingInput(e.target.value)}
                      />
                      <button
                        type="button"
                        className="studio-action-btn is-primary"
                        disabled={handoffBusy || !trackingInput.trim()}
                        onClick={() => void handleHandoff('MARK_SHIPPED')}
                      >
                        Mark Shipped
                      </button>
                    </div>
                    <div className="handoff-input-row">
                      <input
                        type="text"
                        placeholder="On-chain CKB L1 transfer TxHash (0x...) for Spore NFT / asset..."
                        value={onChainTxInput}
                        onChange={(e) => setOnChainTxInput(e.target.value)}
                      />
                      <button
                        type="button"
                        className="studio-action-btn is-primary"
                        disabled={handoffBusy || !/^0x[0-9a-fA-F]{64}$/.test(onChainTxInput.trim())}
                        onClick={() => void handleHandoff('VERIFY_ONCHAIN_TRANSFER')}
                      >
                        Verify CKB L1 Tx
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {invoice && (
              <div className="hold-invoice-sheet">
                <div className="sheet-head">
                  <strong>Fiber Hold Invoice Ready</strong>
                  <button type="button" className="copy-chip-btn" onClick={copyInvoiceRequest}>
                    {copiedInvoice ? `Copied ${networkInfo.fiberCurrency.toLowerCase()}...` : 'Copy Invoice'}
                  </button>
                </div>
                <p className="sheet-desc">
                  Lock <strong>{formatCkb(requiredBidOrPendingCkb)}</strong> via Fiber L2 Hold Invoice before{' '}
                  {new Date(invoice.paymentDeadlineAt).toLocaleTimeString()} (0 L1 gas).
                </p>
                <div className="sheet-hash-box" translate="no">
                  Hold Hash: {shortenHash(invoice.paymentHash)} · Invoice: {shortenHash(invoice.paymentRequest)}
                </div>
                {!hasBidLiquidity && (
                  <div className="fiber-setup-box dark-surface" translate="no">
                    <strong>
                      {pendingChannels.length > 0
                        ? `Opening Channel Confirming (${pendingChannels[0].state?.state_name ?? 'PENDING'})...`
                        : 'Insufficient L2 Channel Liquidity'}
                    </strong>
                    <p>
                      Browser L2 Available: <strong>{formatCkb(availableL2Ckb)}</strong> / Bid Requires:{' '}
                      <strong>{formatCkb(requiredBidOrPendingCkb)}</strong>
                    </p>
                    {pendingChannels.length === 0 && nodeState === 'ready' && (
                      <div className="sheet-actions">
                        <input
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          placeholder={String(Math.max(150, Math.ceil((requiredBidOrPendingCkb + 80) / 50) * 50))}
                          value={channelDepositInput}
                          onChange={(e) => setChannelDepositInput(sanitizeNumericInput(e.target.value))}
                          aria-label="Channel funding amount in CKB"
                        />
                        <button
                          type="button"
                          className="button button-primary"
                          disabled={busy || Boolean(busyAction)}
                          onClick={() => void openBidChannel(requiredBidOrPendingCkb)}
                        >
                          {busy || busyAction
                            ? busyAction ?? 'Opening Channel...'
                            : `Open ${formatCkb(channelDepositCkb)} Channel (1x Sign)`}
                        </button>
                      </div>
                    )}
                  </div>
                )}
                <div className="sheet-actions">
                  <button
                    type="button"
                    className="button button-primary"
                    disabled={busy || Boolean(busyAction) || !hasBidLiquidity}
                    onClick={payWithBrowserNode}
                  >
                    {busy || busyAction
                      ? busyAction ?? 'Paying via Fiber WASM...'
                      : 'Pay via In-Browser Fiber Node (Instant L2, 0 Gas)'}
                  </button>
                  <button type="button" className="button button-ghost" disabled={busy} onClick={acceptBid}>
                    Verify External Fiber Payment
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="settlement-inspector-card">
            <div className="inspector-tabs" role="tablist" aria-label="Room technical details">
              <button
                type="button"
                role="tab"
                aria-selected={inspectorTab === 'rules'}
                className={inspectorTab === 'rules' ? 'is-active' : ''}
                onClick={() => setInspectorTab('rules')}
              >
                Hold Invoice Rules
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={inspectorTab === 'ckb'}
                className={inspectorTab === 'ckb' ? 'is-active' : ''}
                onClick={() => setInspectorTab('ckb')}
              >
                CKB L1 Settlement
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={inspectorTab === 'fees'}
                className={inspectorTab === 'fees' ? 'is-active' : ''}
                onClick={() => setInspectorTab('fees')}
              >
                Payout &amp; 2% Fee
              </button>
            </div>

            <div className="inspector-body" translate="no">
              {inspectorTab === 'rules' && (
                <div className="inspector-kv-grid">
                  <div>
                    <small>Seller Bond Locked</small>
                    <strong>{formatCkb(bondCkb)}</strong>
                  </div>
                  <div>
                    <small>Min Bid Step</small>
                    <strong>+{formatCkb(increment)}</strong>
                  </div>
                  <div>
                    <small>Outbid Handling</small>
                    <strong>cancel_invoice (&lt;1s)</strong>
                  </div>
                  <div>
                    <small>Settlement Mode</small>
                    <strong>Fiber L2 + CKB L1</strong>
                  </div>
                </div>
              )}

              {inspectorTab === 'ckb' && (
                <div className="inspector-kv-grid">
                  <div>
                    <small>Room Status</small>
                    <strong>{room.status}</strong>
                  </div>
                  <div>
                    <small>Asset Verification Tag</small>
                    <strong>{room.assetReference ?? 'N/A'}</strong>
                  </div>
                  <div>
                    <small>Payout &amp; Anchor Tx</small>
                    <strong>
                      {explorerUrl ? (
                        <a href={explorerUrl} target="_blank" rel="noreferrer" className="inspector-tx-link">
                          {shortenHash(room.settlementTxHash ?? '', 10, 8)} ↗
                        </a>
                      ) : (
                        'Pending room close'
                      )}
                    </strong>
                  </div>
                  <div>
                    <small>Network</small>
                    <strong>{networkLabel}</strong>
                  </div>
                </div>
              )}

              {inspectorTab === 'fees' && (
                <div className="inspector-kv-grid">
                  <div>
                    <small>{highest > 0 ? 'Current Volume' : 'Reserve Target'}</small>
                    <strong>{formatCkb(displayMainCkb)} ({formatUsd(split.winningBidUsd)})</strong>
                  </div>
                  <div>
                    <small>Protocol Fee ({(room.feeBps / 100).toFixed(1)}%)</small>
                    <strong>{formatCkb(displayMainCkb * (room.feeBps / 10000))}</strong>
                  </div>
                  <div>
                    <small>Seller Net Payout</small>
                    <strong>{formatCkb(displayMainCkb * (1 - room.feeBps / 10000))}</strong>
                  </div>
                  <div>
                    <small>Community Host</small>
                    <strong>{room.communityHost ?? 'Direct Seller'}</strong>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="room-detail-right">
          {(() => {
            const visibleBids = detail.bids.filter((b) => b.status !== 'EXPIRED');
            const expiredCount = detail.bids.length - visibleBids.length;
            return (
              <div className="bid-stream-card">
                <div className="bid-stream-head">
                  <div>
                    <span className="section-kicker">Hold Invoice Stream</span>
                    <h2>Live Bids &amp; Refunds</h2>
                  </div>
                  <span className="stream-count-badge" translate="no">
                    {visibleBids.length} {visibleBids.length === 1 ? 'bid' : 'bids'}
                  </span>
                </div>

                {visibleBids.length === 0 ? (
                  <div className="empty-bids-box">
                    <strong>No locked bids yet</strong>
                    <p translate="no">
                      Place the opening bid of at least {formatCkb(reserve)} to lock the first Fiber Hold Invoice in this room.
                      {expiredCount > 0 ? ` (${expiredCount} unpaid draft${expiredCount > 1 ? 's' : ''} expired)` : ''}
                    </p>
                  </div>
                ) : (
                  <div className="bid-stream-list" translate="no">
                    {visibleBids.map((bid, idx) => {
                      const amountCkb = shannonsToCkb(bid.amountShannons);
                      const meta = BID_STATUS_META[bid.status] ?? {
                        label: bid.status.replaceAll('_', ' '),
                        badgeClass: 'state-bond_locked',
                      };
                      return (
                        <div key={bid.id} className={`bid-stream-row${freshBidIds.includes(bid.id) ? ' is-fresh-bid' : ''}`}>
                          <div className="bid-row-left">
                            <strong>
                              #{visibleBids.length - idx} — {formatCkb(amountCkb)}
                            </strong>
                            <small>
                              {formatUsd(ckbToUsd(amountCkb))} at {new Date(bid.createdAt).toLocaleTimeString()}
                            </small>
                          </div>
                          <div className="bid-row-right">
                            <span className={`invoice-badge ${meta.badgeClass}`}>{meta.label}</span>
                            <small>{shortenHash(bid.id, 6, 4)}</small>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

            {detail.events.length > 0 && (
              <div className="activity-log-section">
                <span className="section-kicker">Coordinator Activity Log</span>
                <div className="activity-log-list">
                  {detail.events.slice(0, 8).map((ev) => (
                    <div key={String(ev.id)} className="activity-log-row">
                      <span>{EVENT_LABELS[ev.event_type] ?? ev.event_type.replaceAll('_', ' ')}</span>
                      <small translate="no">{new Date(ev.created_at).toLocaleTimeString()}</small>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
            );
          })()}
        </div>
      </div>

      <L2FundingPromptModal
        isOpen={showL2Prompt && !isSeller}
        roomTitle={room.title}
        requiredCkb={requiredBidOrPendingCkb}
        availableL2Ckb={availableL2Ckb}
        l1BalanceCkb={l1BalanceCkb}
        nodeState={nodeState}
        nodeError={nodeError}
        pendingChannelCount={pendingChannels.length}
        onClose={() => setShowL2Prompt(false)}
        onNavigateToDeposit={(suggestedDepositCkb) => {
          setShowL2Prompt(false);
          openWalletModal({
            focusDeposit: true,
            suggestedDepositCkb,
            promptMessage: `Deposit to Fiber L2 to bid in "${room.title}" (minimum ${formatCkb(requiredBidOrPendingCkb)}).`,
          });
        }}
      />
    </section>
  );
}
