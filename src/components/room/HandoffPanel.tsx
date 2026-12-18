'use client';

import React from 'react';
import { DIGITAL_CATEGORIES } from '@/types/auction';
import { formatCkb, shortenHash } from '@/utils/format';
import type { ApiAuction } from '@/lib/backend';
import { Icon } from '../Icon';

interface HandoffPanelProps {
  room: ApiAuction;
  bondCkb: number;
  isSeller: boolean;
  isWinner: boolean;
  explorerUrl: string | null;
  networkLabel: string;
  shippingInput: string;
  sellerChatInput: string;
  trackingInput: string;
  onChainTxInput: string;
  handoffBusy: boolean;
  onShippingInput: (value: string) => void;
  onSellerChatInput: (value: string) => void;
  onTrackingInput: (value: string) => void;
  onChainTxInputChange: (value: string) => void;
  onHandoff: (
    action:
      | 'UPDATE_SHIPPING'
      | 'UPDATE_SELLER_NOTE'
      | 'MARK_SHIPPED'
      | 'CONFIRM_RECEIVED'
      | 'REPORT_DISPUTE'
      | 'VERIFY_ONCHAIN_TRANSFER',
  ) => void;
}

function isDigitalAsset(category: string | null | undefined) {
  return (DIGITAL_CATEGORIES as readonly string[]).includes(category ?? '');
}

export function HandoffPanel({
  room,
  bondCkb,
  isSeller,
  isWinner,
  explorerUrl,
  networkLabel,
  shippingInput,
  sellerChatInput,
  trackingInput,
  onChainTxInput,
  handoffBusy,
  onShippingInput,
  onSellerChatInput,
  onTrackingInput,
  onChainTxInputChange,
  onHandoff,
}: HandoffPanelProps) {
  const party = isSeller || isWinner;
  const digital = isDigitalAsset(room.category);
  const status = room.handoffStatus ?? 'PENDING_DELIVERY';
  const done = ['CONFIRMED', 'VERIFIED_ONCHAIN', 'AUTO_RELEASED'].includes(status);
  const disputed = status === 'DISPUTED';
  const orderCode = shortenHash(room.id, 8, 6);
  const onchainProof = room.trackingInfo && /^0x[0-9a-fA-F]{64}$/.test(room.trackingInfo.trim())
    ? room.trackingInfo.trim()
    : room.settlementTxHash?.startsWith('0x')
      ? room.settlementTxHash
      : null;

  if (!party) {
    return (
      <div className="handoff-escrow-box is-certificate">
        <div className="handoff-head">
          <strong>{digital ? 'On-chain Transfer Certificate' : 'Order Certificate'}</strong>
          <span className={`room-status-pill ${done ? 'status-live' : disputed ? 'status-disputed' : 'status-awaiting_bond'}`}>
            {status.replaceAll('_', ' ')}
          </span>
        </div>
        <div className="handoff-meta-grid">
          <div>
            <small>Order ID</small>
            <strong translate="no">{orderCode}</strong>
          </div>
          <div>
            <small>{digital ? 'Asset type' : 'Fulfillment'}</small>
            <strong>{digital ? (room.category ?? 'Digital asset') : 'Physical delivery (private to parties)'}</strong>
          </div>
          {digital && onchainProof && (
            <div>
              <small>{networkLabel} Tx</small>
              <strong translate="no">{shortenHash(onchainProof, 10, 8)}</strong>
            </div>
          )}
          {room.settlementTxHash && (
            <div>
              <small>Settlement memo</small>
              <strong translate="no">{shortenHash(room.settlementTxHash, 10, 8)}</strong>
            </div>
          )}
        </div>
        {explorerUrl && (
          <a className="button button-ghost" href={explorerUrl} target="_blank" rel="noopener noreferrer">
            View {digital ? 'on-chain proof' : 'settlement tx'} <Icon name="arrow-up-right" size={15} />
          </a>
        )}
        <p className="handoff-public-note">
          {digital
            ? 'Contact details stay private. Public room view only shows the on-chain certificate.'
            : 'Delivery chat and seller contact are visible only to the seller and winning bidder.'}
        </p>
      </div>
    );
  }

  return (
    <div className="handoff-escrow-box is-thread">
      <div className="handoff-head">
        <strong>{digital ? 'Transfer Thread' : 'Physical Handoff'}</strong>
        <span className={`room-status-pill ${done ? 'status-live' : disputed ? 'status-disputed' : 'status-awaiting_bond'}`}>
          {status.replaceAll('_', ' ')}
        </span>
      </div>

      <div className="handoff-thread" aria-label="Private buyer and seller thread">
        <div className="handoff-bubble is-system">
          <small>Order {orderCode}</small>
          <p>
            Seller bond {formatCkb(bondCkb)}{' '}
            {room.bondReleased || !room.requireDeliveryConfirm
              ? 'released to seller.'
              : disputed
                ? 'locked while disputed.'
                : 'held until the winner confirms receipt.'}
          </p>
        </div>
        {room.sellerContact && (
          <div className="handoff-bubble is-seller">
            <small>Seller contact</small>
            <p>{room.sellerContact}</p>
          </div>
        )}
        {room.shippingNote && (
          <div className="handoff-bubble is-buyer">
            <small>Winner</small>
            <p>{room.shippingNote}</p>
          </div>
        )}
        {room.sellerNote && (
          <div className="handoff-bubble is-seller">
            <small>Seller</small>
            <p>{room.sellerNote}</p>
          </div>
        )}
        {room.trackingInfo && (
          <div className="handoff-bubble is-seller">
            <small>{digital ? 'On-chain proof' : 'Seller shipped'}</small>
            <p translate="no">{room.trackingInfo}</p>
          </div>
        )}
        {!room.shippingNote && !room.sellerNote && !room.trackingInfo && (
          <div className="handoff-bubble is-system">
            <p>No messages yet. Seller and winner can both send here.</p>
          </div>
        )}
      </div>

      {isWinner && !done && !disputed && (
        <div className="handoff-controls">
          <div className="handoff-input-row">
            <input
              type="text"
              placeholder="Send delivery address / Telegram / Discord to seller..."
              value={shippingInput}
              onChange={(e) => onShippingInput(e.target.value)}
            />
            <button
              type="button"
              className="studio-action-btn is-primary"
              disabled={handoffBusy || !shippingInput.trim()}
              onClick={() => onHandoff('UPDATE_SHIPPING')}
            >
              Send
            </button>
          </div>
          <div className="settled-explorer-row">
            <button
              type="button"
              className="button button-primary"
              disabled={handoffBusy}
              onClick={() => onHandoff('CONFIRM_RECEIVED')}
            >
              {handoffBusy
                ? 'Releasing...'
                : room.requireDeliveryConfirm && room.status === 'SETTLING'
                  ? 'Confirm received'
                  : 'Confirm received'}
            </button>
            <button
              type="button"
              className="button button-danger-ghost"
              disabled={handoffBusy}
              onClick={() => onHandoff('REPORT_DISPUTE')}
            >
              Dispute
            </button>
          </div>
        </div>
      )}

      {isSeller && !done && !disputed && (
        <div className="handoff-controls">
          <div className="handoff-input-row">
            <input
              type="text"
              placeholder="Message the winner (pickup, packing, next step)..."
              value={sellerChatInput}
              onChange={(e) => onSellerChatInput(e.target.value)}
            />
            <button
              type="button"
              className="studio-action-btn is-primary"
              disabled={handoffBusy || !sellerChatInput.trim()}
              onClick={() => onHandoff('UPDATE_SELLER_NOTE')}
            >
              Send
            </button>
          </div>
          {!digital && (
            <div className="handoff-input-row">
              <input
                type="text"
                placeholder="Tracking number or delivery link..."
                value={trackingInput}
                onChange={(e) => onTrackingInput(e.target.value)}
              />
              <button
                type="button"
                className="studio-action-btn is-primary"
                disabled={handoffBusy || !trackingInput.trim()}
                onClick={() => onHandoff('MARK_SHIPPED')}
              >
                Mark shipped
              </button>
            </div>
          )}
          {digital && (
            <div className="handoff-input-row">
              <input
                type="text"
                placeholder="CKB L1 transfer TxHash (0x…) to verify on-chain"
                value={onChainTxInput}
                onChange={(e) => onChainTxInputChange(e.target.value)}
              />
              <button
                type="button"
                className="studio-action-btn is-primary"
                disabled={handoffBusy || !/^0x[0-9a-fA-F]{64}$/.test(onChainTxInput.trim())}
                onClick={() => onHandoff('VERIFY_ONCHAIN_TRANSFER')}
              >
                Verify L1 tx
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
