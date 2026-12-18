'use client';

import React, { useEffect, useRef, useState } from 'react';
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
  shortenHash,
} from '@/utils/format';
import { Icon } from '../Icon';
import { AlertBanner } from '../AlertBanner';
import { useWallet } from '../AppShell';
import { useFiberBrowserNode } from '../FiberBrowserNodeContext';
import { useToast } from '../ToastContext';
import { api, ckbToShannons, type ApiAuction, type ApiInvoice } from '@/lib/backend';
import { clearDraft, readDraft, writeDraft } from '@/lib/storage';
import { PhotoGrid } from '../PhotoGrid';

const CREATE_DRAFT_KEY = 'bidlock:create-room-draft:v1';

type CreateRoomDraft = {
  step: number;
  title: string;
  category: RoomCategory;
  images: string[];
  assetId: string;
  description: string;
  sellerTelegram: string;
  sellerDiscord: string;
  sellerEmail: string;
  requireDeliveryConfirm: boolean;
  reserveInput: string;
  minIncrementInput: string;
  durationSeconds: number;
  hoursInput: string;
  minutesInput: string;
  communityHost: string;
  featuredBoost: boolean;
  bondDepositInput: string;
  createdAuctionId: string | null;
  bondInvoice: ApiInvoice | null;
};

const MAX_STORED_IMAGE_CHARS = 180_000;

async function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas unavailable'));
          return;
        }
        let best = '';
        for (const maxSide of [960, 720, 560, 420]) {
          const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          for (const quality of [0.72, 0.55, 0.4, 0.32]) {
            const dataUrl = canvas.toDataURL('image/jpeg', quality);
            best = dataUrl;
            if (dataUrl.length <= MAX_STORED_IMAGE_CHARS) {
              resolve(dataUrl);
              return;
            }
          }
        }
        if (best) resolve(best);
        else reject(new Error('Could not compress image small enough for the room card'));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

const HOST_PRESETS = [
  { label: 'Direct Seller (No Host)', value: '' },
  { label: 'CKB Collectors Guild (Discord)', value: 'CKB Collectors Guild (Discord)' },
  { label: 'Watch & Sneaker Club (Telegram)', value: 'Watch & Sneaker Club (Telegram)' },
  { label: 'Nervos Vietnam Community', value: 'Nervos Vietnam Community' },
] as const;

const MAX_DURATION_SECONDS = 86400; // 24 hours max

const DURATION_OPTIONS = [
  { seconds: 90, title: '90s', hint: 'Quick Test' },
  { seconds: 300, title: '5m', hint: 'Live Demo' },
  { seconds: 21600, title: '6h', hint: 'Flash Drop' },
  { seconds: 43200, title: '12h', hint: 'Half Day' },
  { seconds: 86400, title: '24h', hint: 'Max' },
] as const;

function formatDurationLabel(totalSeconds: number): string {
  if (totalSeconds < 60) return `${totalSeconds}s`;
  if (totalSeconds < 3600 && totalSeconds % 60 !== 0) return `${totalSeconds}s`;
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  if (hrs > 0 && mins > 0) return `${hrs}h ${mins}m`;
  if (hrs > 0) return `${hrs} ${hrs === 1 ? 'Hour' : 'Hours'}`;
  return `${mins} ${mins === 1 ? 'Minute' : 'Minutes'}`;
}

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
  const [images, setImages] = useState<string[]>([]);
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [dragOver, setDragOver] = useState(false);

  const handleSelectedFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    const slots = 10 - images.length;
    if (slots <= 0) {
      toast.warning('Limit Reached', 'Maximum 10 photos per auction room.');
      return;
    }
    const chosen = files.slice(0, slots);
    try {
      const compressed = await Promise.all(chosen.map((f) => compressImageToDataUrl(f)));
      setImages((prev) => [...prev, ...compressed].slice(0, 10));
      toast.success('Photos Added', `Added ${compressed.length} photo(s) (${Math.min(10, images.length + compressed.length)}/10).`);
    } catch (err) {
      toast.error('Image Error', err instanceof Error ? err.message : 'Could not load images');
    }
  };
  const [assetId, setAssetId] = useState('Serial #SPB143-8824');
  const [description, setDescription] = useState(
    'Full Box & Papers, authenticated piece ready for insured handoff after CKB L1 settlement.',
  );
  const [sellerTelegram, setSellerTelegram] = useState('');
  const [sellerDiscord, setSellerDiscord] = useState('');
  const [sellerEmail, setSellerEmail] = useState('');
  const [requireDeliveryConfirm, setRequireDeliveryConfirm] = useState(true);
  const [reserveInput, setReserveInput] = useState('1000');
  const [minIncrementInput, setMinIncrementInput] = useState('100');
  const [durationSeconds, setDurationSeconds] = useState(300);
  const [hoursInput, setHoursInput] = useState('0');
  const [minutesInput, setMinutesInput] = useState('5');
  const [communityHost, setCommunityHost] = useState('CKB Collectors Guild (Discord)');
  const [featuredBoost, setFeaturedBoost] = useState(true);
  const [launched, setLaunched] = useState(false);
  const [createdAuctionId, setCreatedAuctionId] = useState<string | null>(null);
  const [bondInvoice, setBondInvoice] = useState<ApiInvoice | null>(null);
  const [bondDepositInput, setBondDepositInput] = useState('450');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const draftHydratedRef = useRef(false);

  useEffect(() => {
    const saved = readDraft<Partial<CreateRoomDraft>>(CREATE_DRAFT_KEY);
    if (saved) {
      if (typeof saved.step === 'number' && saved.step >= 1 && saved.step <= 4) setStep(saved.step);
      if (typeof saved.title === 'string') setTitle(saved.title);
      if (typeof saved.category === 'string') setCategory(saved.category);
      if (Array.isArray(saved.images)) {
        setImages(saved.images.filter((x): x is string => typeof x === 'string').slice(0, 10));
      }
      if (typeof saved.assetId === 'string') setAssetId(saved.assetId);
      if (typeof saved.description === 'string') setDescription(saved.description);
      if (typeof saved.sellerTelegram === 'string') setSellerTelegram(saved.sellerTelegram);
      if (typeof saved.sellerDiscord === 'string') setSellerDiscord(saved.sellerDiscord);
      if (typeof saved.sellerEmail === 'string') setSellerEmail(saved.sellerEmail);
      if (typeof saved.requireDeliveryConfirm === 'boolean') setRequireDeliveryConfirm(saved.requireDeliveryConfirm);
      if (typeof saved.reserveInput === 'string') setReserveInput(saved.reserveInput);
      if (typeof saved.minIncrementInput === 'string') setMinIncrementInput(saved.minIncrementInput);
      if (typeof saved.durationSeconds === 'number' && saved.durationSeconds >= 60 && saved.durationSeconds <= MAX_DURATION_SECONDS) {
        setDurationSeconds(saved.durationSeconds);
      }
      if (typeof saved.hoursInput === 'string') setHoursInput(saved.hoursInput);
      if (typeof saved.minutesInput === 'string') setMinutesInput(saved.minutesInput);
      if (typeof saved.communityHost === 'string') setCommunityHost(saved.communityHost);
      if (typeof saved.featuredBoost === 'boolean') setFeaturedBoost(saved.featuredBoost);
      if (typeof saved.bondDepositInput === 'string') setBondDepositInput(saved.bondDepositInput);
      if (typeof saved.createdAuctionId === 'string') setCreatedAuctionId(saved.createdAuctionId);
      if (saved.bondInvoice && new Date(saved.bondInvoice.paymentDeadlineAt).getTime() > Date.now()) {
        setBondInvoice(saved.bondInvoice);
      }
    }
    draftHydratedRef.current = true;
  }, []);

  useEffect(() => {
    if (!draftHydratedRef.current) return;
    if (launched) {
      clearDraft(CREATE_DRAFT_KEY);
      return;
    }
    writeDraft<CreateRoomDraft>(CREATE_DRAFT_KEY, {
      step,
      title,
      category,
      images,
      assetId,
      description,
      sellerTelegram,
      sellerDiscord,
      sellerEmail,
      requireDeliveryConfirm,
      reserveInput,
      minIncrementInput,
      durationSeconds,
      hoursInput,
      minutesInput,
      communityHost,
      featuredBoost,
      bondDepositInput,
      createdAuctionId,
      bondInvoice,
    });
  }, [
    launched,
    step,
    title,
    category,
    images,
    assetId,
    description,
    sellerTelegram,
    sellerDiscord,
    sellerEmail,
    requireDeliveryConfirm,
    reserveInput,
    minIncrementInput,
    durationSeconds,
    hoursInput,
    minutesInput,
    communityHost,
    featuredBoost,
    bondDepositInput,
    createdAuctionId,
    bondInvoice,
  ]);

  const isPhysicalCategory = (REAL_WORLD_CATEGORIES as readonly string[]).includes(category);
  const effectiveRequireDeliveryConfirm = isPhysicalCategory ? true : requireDeliveryConfirm;

  const reserveCkb = parseNumericInput(reserveInput, 0);
  const minIncrementCkb = parseNumericInput(minIncrementInput, 0);
  const bondDepositCkb = parseNumericInput(bondDepositInput, 0);

  const applyDurationSeconds = (rawSeconds: number) => {
    const clamped = Math.max(60, Math.min(MAX_DURATION_SECONDS, Math.round(rawSeconds)));
    setDurationSeconds(clamped);
    setHoursInput(String(Math.floor(clamped / 3600)));
    setMinutesInput(String(Math.floor((clamped % 3600) / 60)));
  };

  const applyCustomHoursMinutes = (nextHStr: string, nextMStr: string) => {
    const hSanitized = sanitizeNumericInput(nextHStr);
    const mSanitized = sanitizeNumericInput(nextMStr);
    let h = parseNumericInput(hSanitized, 0);
    let m = parseNumericInput(mSanitized, 0);
    if (h >= 24) {
      h = 24;
      m = 0;
    } else if (m > 59) {
      m = 59;
    }
    setHoursInput(hSanitized === '' && h === 0 ? '' : String(h));
    setMinutesInput(mSanitized === '' && m === 0 ? '' : String(m));
    const total = Math.max(60, Math.min(MAX_DURATION_SECONDS, h * 3600 + m * 60));
    setDurationSeconds(total);
  };

  const sellerBondCkb = Math.max(300, Math.round(reserveCkb * 0.05));
  const estSplit = calculateFeeSplit(ckbToUsd(reserveCkb));
  const hasReadyLiquidity = readyChannels.length > 0 && availableL2Ckb >= sellerBondCkb;

  useEffect(() => {
    setBondDepositInput(String(Math.max(450, Math.ceil((sellerBondCkb + 150) / 50) * 50)));
  }, [sellerBondCkb]);

  const validateStep1 = (): boolean => {
    if (title.trim().length < 3) {
      const msg = 'Please enter an auction title (at least 3 characters).';
      setError(msg);
      toast.warning('Title Required', msg);
      return false;
    }
    if (sellerTelegram.trim().length < 2) {
      const msg = 'Please enter your Telegram handle so the winner can contact you.';
      setError(msg);
      toast.warning('Telegram Required', msg);
      return false;
    }
    if (sellerDiscord.trim().length < 2) {
      const msg = 'Please enter your Discord username so the winner can contact you.';
      setError(msg);
      toast.warning('Discord Required', msg);
      return false;
    }
    const emailTrimmed = sellerEmail.trim();
    if (!emailTrimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrimmed)) {
      const msg = 'Please enter a valid Email address for handoff & dispute contact.';
      setError(msg);
      toast.warning('Valid Email Required', msg);
      return false;
    }
    return true;
  };

  const handleCreateRoom = async () => {
    if (!connectedAddress) { openWalletModal(); return; }
    if (!validateStep1()) {
      setStep(1);
      return;
    }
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
      const cleanDesc = description.trim() || `${category} auction for ${assetId || title}`;
      const fittedImages = images.filter((src) => src.length <= 400_000);
      if (images.length && fittedImages.length !== images.length) {
        const msg = 'One or more photos were still too large after compress. Remove them and add again.';
        setError(msg);
        toast.error('Photos Too Large', msg);
        setBusy(false);
        return;
      }
      if (images.length === 0) {
        toast.warning('No Product Photo', 'This room will list without a photo on the directory card.');
      }
      const result = await api<{ auction: ApiAuction; invoice: ApiInvoice }>('/api/auctions', {
        method: 'POST', token: apiToken,
        body: { title: title.trim(), description: cleanDesc,
          ...(fittedImages.length ? { images: fittedImages, imageUrl: fittedImages[0] } : {}),
          category, assetReference: assetId.trim() || null, communityHost, featuredPinned: featuredBoost,
          sellerTelegram: sellerTelegram.trim(),
          sellerDiscord: sellerDiscord.trim(),
          sellerEmail: sellerEmail.trim(),
          sellerContact: `Telegram: ${sellerTelegram.trim()} · Discord: ${sellerDiscord.trim()} · Email: ${sellerEmail.trim()}`,
          requireDeliveryConfirm: effectiveRequireDeliveryConfirm,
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
      await payHoldInvoice(bondInvoice.paymentRequest, bondInvoice.paymentHash, apiToken, sellerBondCkb);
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
                onClick={() => {
                  if (item.id > 1 && !validateStep1()) return;
                  setError(null);
                  setStep(item.id);
                }}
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
                    clearDraft(CREATE_DRAFT_KEY);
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
                    <input
                      type="text"
                      placeholder="e.g. Nike Air Jordan 1 Chicago (US 10, Deadstock)"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                    />
                  </label>

                  <div className="wizard-field-block">
                    <div className="wizard-field-label">
                      <span>Asset Category</span>
                      <small>Selected: {category}</small>
                    </div>
                    <div className="wizard-category-groups">
                      <div className="wizard-category-section">
                        <span className="wizard-category-section-label">Physical &amp; Real-World Goods</span>
                        <div className="wizard-chip-grid" role="group" aria-label="Real-world asset categories">
                          {REAL_WORLD_CATEGORIES.map((c) => (
                            <button
                              key={c}
                              type="button"
                              className={`wizard-cat-chip${category === c ? ' is-selected' : ''}`}
                              onClick={() => setCategory(c)}
                            >
                              {c}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="wizard-category-section">
                        <span className="wizard-category-section-label">Digital &amp; Other</span>
                        <div className="wizard-chip-grid" role="group" aria-label="Digital and other asset categories">
                          {[...DIGITAL_CATEGORIES, 'Other' as const].map((c) => (
                            <button
                              key={c}
                              type="button"
                              className={`wizard-cat-chip${category === c ? ' is-selected' : ''}`}
                              onClick={() => setCategory(c)}
                            >
                              {c}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>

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
                          : 'e.g. Serial #SN-88241 (Receipt / StockX / Unboxing Proof)'
                      }
                      value={assetId}
                      onChange={(e) => setAssetId(e.target.value)}
                    />
                  </label>

                  <div className="wizard-field-block">
                    <div className="wizard-field-label">
                      <span>Product Photos ({images.length}/10)</span>
                    </div>
                    <div
                      className={`wizard-image-dropzone${dragOver ? ' is-drag-over' : ''}`}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragOver(true);
                      }}
                      onDragLeave={() => setDragOver(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragOver(false);
                        if (e.dataTransfer.files?.length) {
                          void handleSelectedFiles(e.dataTransfer.files);
                        }
                      }}
                    >
                      <div className="wizard-image-picker">
                        <label className="wizard-upload-btn">
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            multiple
                            disabled={images.length >= 10}
                            hidden
                            onChange={(e) => {
                              const files = e.target.files ? Array.from(e.target.files) : [];
                              e.target.value = '';
                              if (files.length) void handleSelectedFiles(files);
                            }}
                          />
                          {images.length >= 10 ? 'Max 10 Photos' : 'Select Multiple Photos'}
                        </label>
                        <input
                          type="text"
                          placeholder="Or paste https://... image URL"
                          value={imageUrlInput}
                          onChange={(e) => setImageUrlInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && imageUrlInput.trim()) {
                              e.preventDefault();
                              if (images.length >= 10) return;
                              setImages((prev) => [...prev, imageUrlInput.trim()].slice(0, 10));
                              setImageUrlInput('');
                            }
                          }}
                        />
                        {imageUrlInput.trim() && images.length < 10 && (
                          <button
                            type="button"
                            className="studio-action-btn is-primary"
                            onClick={() => {
                              setImages((prev) => [...prev, imageUrlInput.trim()].slice(0, 10));
                              setImageUrlInput('');
                            }}
                          >
                            Add URL
                          </button>
                        )}
                        {images.length > 0 && (
                          <button
                            type="button"
                            className="studio-action-btn is-danger"
                            onClick={() => setImages([])}
                          >
                            Clear All
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="wizard-field-block">
                    <div className="wizard-field-label">
                      <span>Seller Contact for Handoff <span className="required-star" aria-hidden="true">*</span></span>
                    </div>
                    <div className="wizard-contact-grid">
                      <label>
                        <span>Telegram <span className="required-star" aria-hidden="true">*</span></span>
                        <input
                          type="text"
                          required
                          placeholder="@tuan_collector"
                          value={sellerTelegram}
                          onChange={(e) => setSellerTelegram(e.target.value)}
                        />
                      </label>
                      <label>
                        <span>Discord <span className="required-star" aria-hidden="true">*</span></span>
                        <input
                          type="text"
                          required
                          placeholder="tuan_collector"
                          value={sellerDiscord}
                          onChange={(e) => setSellerDiscord(e.target.value)}
                        />
                      </label>
                      <label>
                        <span>Email <span className="required-star" aria-hidden="true">*</span></span>
                        <input
                          type="email"
                          required
                          placeholder="seller@example.com"
                          value={sellerEmail}
                          onChange={(e) => setSellerEmail(e.target.value)}
                        />
                      </label>
                    </div>
                  </div>

                  <label className="wizard-checkbox-row">
                    <input
                      type="checkbox"
                      checked={effectiveRequireDeliveryConfirm}
                      disabled={isPhysicalCategory}
                      onChange={(e) => setRequireDeliveryConfirm(e.target.checked)}
                    />
                    <div>
                      <strong>
                        Escrow Seller Bond until Buyer Confirms Delivery
                        {isPhysicalCategory ? ' (Required)' : ''}
                      </strong>
                      <small>
                        {isPhysicalCategory
                          ? 'Mandatory for physical goods. Funds & Seller Bond stay in 7-day CKB L1 Escrow until the winner confirms receipt.'
                          : 'Optional for digital goods. Unchecked uses 24h Fiber L2 Hold + on-chain transfer verify.'}
                      </small>
                    </div>
                  </label>

                  <label>
                    <span>Condition &amp; Handoff Notes</span>
                    <textarea
                      placeholder="Describe condition, included accessories, and shipping/escrow handoff terms..."
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                    />
                  </label>
                </div>
              )}

              {step === 2 && (
                <div className="wizard-fields">
                  <div className="wizard-field-block">
                    <label htmlFor="wizard-reserve-input">
                      <span>Reserve Floor Price (Minimum Winning Bid)</span>
                    </label>
                    <div className="bid-input-wrap">
                      <input
                        id="wizard-reserve-input"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        placeholder="1000"
                        value={reserveInput}
                        onChange={(e) => setReserveInput(sanitizeNumericInput(e.target.value))}
                      />
                      <span translate="no">
                        CKB {reserveCkb > 0 ? `(≈ ${formatUsd(ckbToUsd(reserveCkb))})` : ''}
                      </span>
                    </div>
                    <div className="calc-presets wizard-presets" role="group" aria-label="Reserve price presets" translate="no">
                      {[500, 1000, 2500, 5000].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          className={reserveCkb === preset ? 'is-active' : ''}
                          onClick={() => setReserveInput(String(preset))}
                        >
                          {preset.toLocaleString()} CKB
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="wizard-field-block">
                    <label htmlFor="wizard-increment-input">
                      <span>Minimum Bid Step (Increment)</span>
                    </label>
                    <div className="bid-input-wrap">
                      <input
                        id="wizard-increment-input"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        placeholder="100"
                        value={minIncrementInput}
                        onChange={(e) => setMinIncrementInput(sanitizeNumericInput(e.target.value))}
                      />
                      <span translate="no">
                        CKB {minIncrementCkb > 0 ? `(≈ ${formatUsd(ckbToUsd(minIncrementCkb))})` : ''}
                      </span>
                    </div>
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
                  </div>

                  <div className="wizard-rule-callout" translate="no">
                    <strong>Bidding Step Rule:</strong> Opening bid starts at{' '}
                    <strong>{formatCkb(reserveCkb + Math.max(1, minIncrementCkb))}</strong> ({formatCkb(reserveCkb)} reserve +{' '}
                    {formatCkb(Math.max(1, minIncrementCkb))} min step); each next bid adds at least +{formatCkb(Math.max(1, minIncrementCkb))}.
                  </div>

                  <div className="wizard-field-block">
                    <div className="wizard-field-label">
                      <span>Auction Duration</span>
                      <small>Presets or custom (1 min – 24h max)</small>
                    </div>
                    <div className="wizard-duration-grid" role="group" aria-label="Auction duration presets">
                      {DURATION_OPTIONS.map((opt) => (
                        <button
                          key={opt.seconds}
                          type="button"
                          className={`wizard-duration-card${durationSeconds === opt.seconds ? ' is-selected' : ''}`}
                          onClick={() => applyDurationSeconds(opt.seconds)}
                        >
                          <strong>{opt.title}</strong>
                          <small>{opt.hint}</small>
                        </button>
                      ))}
                    </div>
                    <div className="wizard-duration-custom">
                      <div className="wizard-duration-slider-row">
                        <input
                          type="range"
                          min={1}
                          max={1440}
                          step={1}
                          value={Math.max(1, Math.min(1440, Math.round(durationSeconds / 60)))}
                          onChange={(e) => applyDurationSeconds(Number(e.target.value) * 60)}
                          aria-label="Custom auction duration slider in minutes"
                        />
                        <span className="wizard-duration-badge" translate="no">
                          {formatDurationLabel(durationSeconds)}
                        </span>
                      </div>
                      <div className="wizard-duration-inputs">
                        <div className="wizard-duration-input-box">
                          <input
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            placeholder="0"
                            value={hoursInput}
                            onChange={(e) => applyCustomHoursMinutes(e.target.value, minutesInput)}
                            aria-label="Custom duration hours (0 to 24)"
                          />
                          <span>hours (max 24)</span>
                        </div>
                        <div className="wizard-duration-input-box">
                          <input
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            placeholder="0"
                            value={minutesInput}
                            onChange={(e) => applyCustomHoursMinutes(hoursInput, e.target.value)}
                            aria-label="Custom duration minutes (0 to 59)"
                          />
                          <span>minutes</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {step === 3 && (
                <div className="wizard-fields">
                  <div className="wizard-field-block">
                    <div className="wizard-field-label">
                      <span>Community Host / Referral Group</span>
                      <small>20% fee split on settlement</small>
                    </div>
                    <input
                      type="text"
                      placeholder="Leave blank for Direct Seller, or enter Discord / Telegram group..."
                      value={communityHost}
                      onChange={(e) => setCommunityHost(e.target.value)}
                    />
                    <div className="wizard-chip-grid" role="group" aria-label="Community host presets">
                      {HOST_PRESETS.map((preset) => {
                        const active = communityHost.trim() === preset.value;
                        return (
                          <button
                            key={preset.label}
                            type="button"
                            className={`wizard-cat-chip${active ? ' is-selected' : ''}`}
                            onClick={() => setCommunityHost(preset.value)}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="wizard-field-block">
                    <div className="wizard-field-label">
                      <span>Discovery Placement</span>
                      <small>Choose visibility tier</small>
                    </div>
                    <div className="wizard-boost-grid" role="radiogroup" aria-label="Discovery placement tier">
                      <button
                        type="button"
                        role="radio"
                        aria-checked={!featuredBoost}
                        className={`wizard-boost-card${!featuredBoost ? ' is-selected' : ''}`}
                        onClick={() => setFeaturedBoost(false)}
                      >
                        <div className="wizard-boost-card-head">
                          <strong>Standard Listing</strong>
                          <span className="wizard-boost-price">Free</span>
                        </div>
                        <p>Listed in the /rooms directory under {category} with full Fiber L2 bidding.</p>
                      </button>

                      <button
                        type="button"
                        role="radio"
                        aria-checked={featuredBoost}
                        className={`wizard-boost-card${featuredBoost ? ' is-selected' : ''}`}
                        onClick={() => setFeaturedBoost(true)}
                      >
                        <div className="wizard-boost-card-head">
                          <strong>Featured Pin</strong>
                          <span className="wizard-boost-price">$10 Add-on</span>
                        </div>
                        <p>Pinned at the top of /rooms and the homepage rail for maximum bidder liquidity.</p>
                      </button>
                    </div>
                  </div>

                  <div className="wizard-rule-callout" translate="no">
                    <strong>Projected Settlement Split (at Reserve):</strong> Gross fee{' '}
                    <strong>{formatUsd(estSplit.grossFeeUsd)}</strong>, Host share{' '}
                    <strong>{communityHost.trim() ? formatUsd(estSplit.adminShareUsd) : '$0.00'}</strong>, Boost{' '}
                    <strong>{featuredBoost ? '$10.00' : '$0.00'}</strong>
                  </div>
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
                  {bondInvoice ? (
                    <div className="sheet-hash-box" translate="no">
                      Seller Bond: <strong>{formatCkb(sellerBondCkb)}</strong> · Hold Hash: {shortenHash(bondInvoice.paymentHash)} · Expires{' '}
                      {new Date(bondInvoice.paymentDeadlineAt).toLocaleTimeString()}
                    </div>
                  ) : null}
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
                            Browser L2 Balance: <strong>{formatCkb(availableL2Ckb)}</strong> / Required Bond:{' '}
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
                            : 'Pay via In-Browser Fiber Node (Instant L2, 0 Gas)'}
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
                  <button
                    type="button"
                    className="button button-primary"
                    onClick={() => {
                      if (step === 1 && !validateStep1()) return;
                      setError(null);
                      setStep((s) => s + 1);
                    }}
                  >
                    Continue <Icon name="arrow-right" size={16} />
                  </button>
                ) : (
                  !bondInvoice && <button type="button" className="button button-primary" disabled={busy} onClick={handleCreateRoom}>
                    {busy ? 'Creating Room...' : 'Create Room & Generate Bond Invoice'} <Icon name="lock" size={16} />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        <aside className="wizard-preview-card" data-reveal>
          <span className="section-kicker">Live Room Card Preview</span>
          {images.length > 0 && (
            <PhotoGrid
              images={images}
              title={title || 'Auction Item'}
              variant="preview"
              onRemove={(idx) => setImages((prev) => prev.filter((_, i) => i !== idx))}
            />
          )}
          <div className="preview-badges">
            <span className="room-status-pill status-live">Draft Room</span>
            <span className="preview-category-pill">{category}</span>
            {featuredBoost && <span className="featured-pin-badge">Featured Pin ($10)</span>}
          </div>
          <h3>{title || 'Untitled Auction Room'}</h3>
          {description.trim() && <p className="preview-desc">{description.trim()}</p>}

          {assetId.trim() && (
            <div className="preview-proof-row" translate="no">
              <span className="preview-proof-label">
                <Icon name="shield" size={14} /> Proof Reference
              </span>
              <code>{assetId.trim()}</code>
            </div>
          )}

          <div className="preview-kv-grid" translate="no">
            <div>
              <small>Reserve Floor</small>
              <strong>{formatCkb(reserveCkb)}</strong>
              <span>{formatUsd(ckbToUsd(reserveCkb))}</span>
            </div>
            <div>
              <small>Min Bid Step</small>
              <strong>+{formatCkb(Math.max(1, minIncrementCkb))}</strong>
              <span>per outbid</span>
            </div>
            <div>
              <small>Seller Bond (5%)</small>
              <strong>{formatCkb(sellerBondCkb)}</strong>
              <span>refunded on close</span>
            </div>
            <div>
              <small>Duration</small>
              <strong>{formatDurationLabel(durationSeconds)}</strong>
              <span>{DURATION_OPTIONS.find((d) => d.seconds === durationSeconds)?.hint ?? 'Custom (max 24h)'}</span>
            </div>
          </div>

          <div className="preview-kv-list" translate="no">
            <div>
              <small>Host Attribution</small>
              <strong>{communityHost || 'Direct Seller'} (20% Split)</strong>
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
