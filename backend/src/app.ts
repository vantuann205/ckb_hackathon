import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import websocket from '@fastify/websocket';
import rawBody from 'fastify-raw-body';
import { ZodError } from 'zod';
import type pg from 'pg';
import { RoomEvents } from './events.js';
import { registerRoutes } from './routes.js';
import { ApiError } from './utils.js';
import { startWorkers } from './workers.js';
import { MockHoldInvoiceAdapter, MockSettlementAdapter } from './adapters/mock.js';
import { FiberHoldInvoiceAdapter } from './adapters/fiber.js';
import { CkbSettlementAdapter } from './adapters/ckb.js';

export type AppConfig = {
  jwtSecret: string; encryptionKey: Buffer; corsOrigin: string;
  devMode: boolean; host: string;
  webhookSecret?: string;
  fiberRpcUrl?: string;
  fiberRpcToken?: string;
  fiberP2pWsMultiaddr?: string;
  fiberCurrency?: 'Fibt' | 'Fibb' | 'Fibd';
  ckbPrivateKey?: string;
  ckbNetwork?: 'testnet' | 'mainnet';
  cronSecret?: string;
};

export type CoordinatorApp = FastifyInstance & {
  runWorkers: () => Promise<void>;
  fiberMode: 'rpc' | 'mock';
  settlementMode: 'ckb' | 'mock';
};

export async function createApp(pool: pg.Pool, config: AppConfig): Promise<CoordinatorApp> {
  const events = new RoomEvents();
  const fiberMode = config.fiberRpcUrl ? 'rpc' : 'mock';
  const settlementMode = config.ckbPrivateKey ? 'ckb' : 'mock';
  const holdAdapter = config.fiberRpcUrl
    ? new FiberHoldInvoiceAdapter(config.fiberRpcUrl, config.encryptionKey, {
      token: config.fiberRpcToken, currency: config.fiberCurrency ?? 'Fibt',
    })
    : new MockHoldInvoiceAdapter(pool, config.encryptionKey);
  const settlementAdapter = config.ckbPrivateKey
    ? new CkbSettlementAdapter(config.ckbPrivateKey, config.ckbNetwork ?? 'testnet')
    : new MockSettlementAdapter();
  const app = Fastify({
    logger: true,
    trustProxy: true,
    bodyLimit: 4.5 * 1024 * 1024,
    requestTimeout: 20_000,
  });
  const corsOrigins = config.corsOrigin.split(',').map((origin) => origin.trim()).filter(Boolean);
  await app.register(cors, {
    origin: corsOrigins.length === 1 ? corsOrigins[0] : corsOrigins,
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Fiber-Signature'],
  });
  await app.register(jwt, { secret: config.jwtSecret });
  await app.register(websocket);
  await app.register(rawBody, { global: false, encoding: false, runFirst: true });

  app.addHook('onSend', async (_request, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'no-referrer');
    if (!reply.hasHeader('Cache-Control')) {
      reply.header('Cache-Control', 'no-store');
    }
    return payload;
  });

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ZodError) return reply.code(400).send({ error: 'Invalid request', details: error.issues });
    if (error instanceof ApiError) return reply.code(error.statusCode).send({ error: error.message });
    const pgErr = error as { code?: string; constraint?: string; detail?: string };
    if (
      pgErr?.code === '23503' &&
      (pgErr.constraint?.includes('seller_id') ||
        pgErr.constraint?.includes('bidder_id') ||
        pgErr.detail?.includes('users'))
    ) {
      return reply.code(401).send({ error: 'Session expired — please reconnect your wallet' });
    }
    app.log.error(error);
    return reply.code(500).send({ error: 'Internal server error' });
  });

  const workers = startWorkers(pool, events, holdAdapter, settlementAdapter);
  registerRoutes(app, pool, events, {
    ...config,
    fiberMode,
    settlementMode,
  }, holdAdapter, workers.tick, settlementAdapter);
  app.addHook('onClose', async () => { await workers.stop(); await pool.end(); });
  return Object.assign(app, { runWorkers: workers.tick, fiberMode, settlementMode }) as CoordinatorApp;
}
