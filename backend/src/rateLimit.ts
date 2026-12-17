import type { FastifyReply, FastifyRequest } from 'fastify';
import { ApiError } from './utils.js';

type Bucket = {
  count: number;
  resetAt: number;
};

export type RateLimitOptions = {
  keyPrefix: string;
  windowMs: number;
  max: number;
};

const MAX_TRACKED_KEYS = 20_000;

export function createRateLimiter(options: RateLimitOptions) {
  const buckets = new Map<string, Bucket>();

  const sweepExpired = (now: number) => {
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) {
        buckets.delete(key);
      }
    }
    if (buckets.size > MAX_TRACKED_KEYS) {
      const overflow = buckets.size - MAX_TRACKED_KEYS;
      let removed = 0;
      for (const key of buckets.keys()) {
        buckets.delete(key);
        removed += 1;
        if (removed >= overflow) break;
      }
    }
  };

  return async (request: FastifyRequest, reply: FastifyReply) => {
    const now = Date.now();
    if (buckets.size > 5_000) {
      sweepExpired(now);
    }

    const clientIp = request.ip || 'unknown';
    const key = `${options.keyPrefix}:${clientIp}`;
    const existing = buckets.get(key);

    if (!existing || existing.resetAt <= now) {
      const resetAt = now + options.windowMs;
      buckets.set(key, { count: 1, resetAt });
      reply.header('X-RateLimit-Limit', String(options.max));
      reply.header('X-RateLimit-Remaining', String(Math.max(0, options.max - 1)));
      return;
    }

    existing.count += 1;
    const remaining = Math.max(0, options.max - existing.count);
    reply.header('X-RateLimit-Limit', String(options.max));
    reply.header('X-RateLimit-Remaining', String(remaining));

    if (existing.count > options.max) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      reply.header('Retry-After', String(retryAfterSec));
      throw new ApiError(429, `Too many requests. Try again in ${retryAfterSec}s.`);
    }
  };
}
