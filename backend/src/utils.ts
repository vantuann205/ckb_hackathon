import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

export class ApiError extends Error {
  constructor(public statusCode: number, message: string) { super(message); }
}

export const amountSchema = z.string().regex(/^[1-9]\d{0,17}$/);
export function parseAmount(value: string): bigint {
  const amount = BigInt(value);
  if (amount > 9223372036854775807n) throw new ApiError(400, 'Amount exceeds PostgreSQL BIGINT');
  return amount;
}

export async function userId(request: FastifyRequest): Promise<string> {
  try {
    const payload = await request.jwtVerify<{ sub: string }>();
    return payload.sub;
  } catch {
    throw new ApiError(401, 'Authentication required');
  }
}

export function encryptPreimage(preimage: Buffer, encryptionKey: Buffer) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey, iv);
  const ciphertext = Buffer.concat([cipher.update(preimage), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]);
}

export function makeHoldSecret(encryptionKey: Buffer) {
  const preimage = randomBytes(32);
  const paymentHash = createHash('sha256').update(preimage).digest('hex');
  return { preimage, paymentHash, encrypted: encryptPreimage(preimage, encryptionKey) };
}

export function makeMockInvoice(amount: bigint, encryptionKey: Buffer) {
  const secret = makeHoldSecret(encryptionKey);
  return { paymentHash: secret.paymentHash, paymentRequest: `mockfiber:${amount}:${secret.paymentHash}`,
    encrypted: secret.encrypted };
}

export function decryptPreimage(encrypted: Buffer, key: Buffer): Buffer {
  const iv = encrypted.subarray(0, 12);
  const tag = encrypted.subarray(12, 28);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted.subarray(28)), decipher.final()]);
}
