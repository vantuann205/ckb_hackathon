import { decryptPreimage, makeHoldSecret } from '../utils.js';
import type { IHoldInvoiceAdapter, InvoiceStatus } from './interfaces.js';

type FiberStatus = 'Open' | 'Received' | 'Paid' | 'Cancelled' | 'Expired' | string;

function toHex(value: bigint | number) {
  return `0x${value.toString(16)}`;
}

function with0x(hash: string) {
  return hash.startsWith('0x') ? hash : `0x${hash}`;
}

function strip0x(hash: string) {
  return hash.startsWith('0x') ? hash.slice(2) : hash;
}

function mapStatus(status: FiberStatus | undefined): InvoiceStatus | null {
  if (!status) return null;
  if (status === 'Open') return 'OPEN';
  if (status === 'Received') return 'ACCEPTED';
  if (status === 'Paid') return 'SETTLED';
  if (status === 'Cancelled') return 'CANCELLED';
  if (status === 'Expired') return 'EXPIRED';
  return null;
}

export class FiberRpcError extends Error {
  constructor(message: string, readonly code?: number) {
    super(message);
  }
}

export class FiberHoldInvoiceAdapter implements IHoldInvoiceAdapter {
  constructor(
    private rpcUrl: string,
    private encryptionKey: Buffer,
    private options: { token?: string; currency: 'Fibt' | 'Fibb' | 'Fibd' },
  ) {}

  private async call<T>(method: string, params: unknown[]): Promise<T> {
    const response = await fetch(this.rpcUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(this.options.token ? { authorization: `Bearer ${this.options.token}` } : {}),
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: AbortSignal.timeout(12_000),
    });
    const payload = await response.json() as { result?: T; error?: { code: number; message: string } };
    if (!response.ok) throw new FiberRpcError(`Fiber RPC HTTP ${response.status}`);
    if (payload.error) throw new FiberRpcError(payload.error.message, payload.error.code);
    return payload.result as T;
  }

  async createHoldInvoice(amount: bigint, memo: string, expiresAt: Date) {
    const secret = makeHoldSecret(this.encryptionKey);
    const expirySeconds = Math.max(60, Math.ceil((expiresAt.getTime() - Date.now()) / 1000));
    const created = await this.call<{ invoice_address: string }>('new_invoice', [{
      amount: toHex(amount),
      currency: this.options.currency,
      payment_hash: with0x(secret.paymentHash),
      hash_algorithm: 'sha256',
      expiry: toHex(expirySeconds),
      description: memo.slice(0, 639),
    }]);
    return {
      paymentHash: secret.paymentHash,
      paymentRequest: created.invoice_address,
      preimageCiphertext: secret.encrypted,
    };
  }

  async createRegularInvoice(amount: bigint, memo: string, expiresAt: Date) {
    const secret = makeHoldSecret(this.encryptionKey);
    const expirySeconds = Math.max(60, Math.ceil((expiresAt.getTime() - Date.now()) / 1000));
    const created = await this.call<{ invoice_address: string }>('new_invoice', [{
      amount: toHex(amount),
      currency: this.options.currency,
      payment_preimage: with0x(secret.preimage.toString('hex')),
      hash_algorithm: 'sha256',
      expiry: toHex(expirySeconds),
      description: memo.slice(0, 639),
    }]);
    return {
      paymentHash: secret.paymentHash,
      paymentRequest: created.invoice_address,
    };
  }

  async getInvoiceStatus(paymentHash: string): Promise<InvoiceStatus | null> {
    try {
      const invoice = await this.call<{ status?: FiberStatus }>('get_invoice', [{ payment_hash: with0x(paymentHash) }]);
      return mapStatus(invoice.status);
    } catch (error) {
      if (error instanceof FiberRpcError && /not found|unknown invoice/i.test(error.message)) return null;
      throw error;
    }
  }

  async settleHoldInvoice(paymentHash: string, encryptedPreimage: Buffer): Promise<void> {
    const status = await this.getInvoiceStatus(paymentHash);
    if (status === 'SETTLED') return;
    const preimage = decryptPreimage(encryptedPreimage, this.encryptionKey);
    await this.call('settle_invoice', [{
      payment_hash: with0x(paymentHash),
      payment_preimage: with0x(preimage.toString('hex')),
    }]);
  }

  async cancelHoldInvoice(paymentHash: string): Promise<void> {
    const status = await this.getInvoiceStatus(paymentHash);
    if (status === 'CANCELLED' || status === null) return;
    if (status === 'SETTLED') throw new Error('Cannot cancel a settled Fiber invoice');
    await this.call('cancel_invoice', [{ payment_hash: with0x(paymentHash) }]);
  }
}

export { strip0x };
