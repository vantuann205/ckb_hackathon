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

export async function optionalUserId(request: FastifyRequest): Promise<string | null> {
  try {
    const payload = await request.jwtVerify<{ sub: string }>();
    return payload.sub;
  } catch {
    return null;
  }
}

export async function userId(request: FastifyRequest): Promise<string> {
  const id = await optionalUserId(request);
  if (!id) throw new ApiError(401, 'Authentication required');
  return id;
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

const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

export function base58btcEncode(bytes: Uint8Array): string {
  if (bytes.length === 0) return '';
  let num = 0n;
  for (const byte of bytes) num = (num << 8n) + BigInt(byte);
  let encoded = '';
  while (num > 0n) {
    encoded = BASE58_ALPHABET[Number(num % 58n)] + encoded;
    num /= 58n;
  }
  for (let i = 0; i < bytes.length && bytes[i] === 0; i++) {
    encoded = `1${encoded}`;
  }
  return encoded || '1';
}

export function pubkeyToPeerId(pubkeyHex: string): string {
  const clean = pubkeyHex.trim().replace(/^0x/i, '');
  if (!/^[0-9a-fA-F]{66}$/.test(clean)) {
    throw new Error('Invalid compressed Fiber pubkey hex');
  }
  const digest = createHash('sha256').update(Buffer.from(clean, 'hex')).digest();
  const multihash = Buffer.concat([Buffer.from([0x12, 0x20]), digest]);
  return base58btcEncode(multihash);
}

export function deriveWsMultiaddr(fiberRpcUrl: string, peerId: string, override?: string): string {
  if (override?.trim()) return override.trim();
  const url = new URL(fiberRpcUrl);
  if (url.protocol === 'https:') {
    return `/dns4/${url.hostname}/tcp/${url.port || '443'}/wss/p2p/${peerId}`;
  }
  const isIpv4 = /^\d{1,3}(\.\d{1,3}){3}$/.test(url.hostname);
  const proto = isIpv4 ? 'ip4' : 'dns4';
  return `/${proto}/${url.hostname}/tcp/${url.port || '80'}/ws/p2p/${peerId}`;
}
