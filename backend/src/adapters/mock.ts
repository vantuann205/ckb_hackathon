import { createHash } from 'node:crypto';
import type pg from 'pg';
import { decryptPreimage, makeMockInvoice } from '../utils.js';
import type { IHoldInvoiceAdapter, ISettlementAdapter, InvoiceStatus } from './interfaces.js';

export class MockHoldInvoiceAdapter implements IHoldInvoiceAdapter {
  constructor(private pool: pg.Pool, private encryptionKey: Buffer) {}

  async createHoldInvoice(amount: bigint, _memo: string, _expiresAt: Date) {
    const invoice = makeMockInvoice(amount, this.encryptionKey);
    return { paymentHash: invoice.paymentHash, paymentRequest: invoice.paymentRequest,
      preimageCiphertext: invoice.encrypted };
  }

  async getInvoiceStatus(paymentHash: string): Promise<InvoiceStatus | null> {
    const result = await this.pool.query<{ status: InvoiceStatus }>(
      'SELECT status FROM hold_invoices WHERE payment_hash = $1', [paymentHash]);
    return result.rows[0]?.status ?? null;
  }

  async settleHoldInvoice(paymentHash: string, encryptedPreimage: Buffer): Promise<void> {
    const preimage = decryptPreimage(encryptedPreimage, this.encryptionKey);
    if (createHash('sha256').update(preimage).digest('hex') !== paymentHash) {
      throw new Error('Preimage hash mismatch');
    }
  }

  async cancelHoldInvoice(_paymentHash: string): Promise<void> {
    // The worker persists CANCELLED after this mock external action succeeds.
  }
}

export class MockSettlementAdapter implements ISettlementAdapter {
  async anchorAuctionResult(
    auctionId: string,
    _winnerBidId: string,
    sellerPayout: bigint,
    _fee: bigint,
    sellerWalletAddress?: string,
  ): Promise<{ txHash: string; status: 'MOCK'; paidOutShannons?: string; sellerAddress?: string }> {
    return {
      txHash: `mock_${createHash('sha256').update(auctionId).digest('hex')}`,
      status: 'MOCK',
      ...(sellerWalletAddress ? { paidOutShannons: sellerPayout.toString(), sellerAddress: sellerWalletAddress } : {}),
    };
  }
}
