import Fastify from 'fastify';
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

export type AppConfig = {
  jwtSecret: string; encryptionKey: Buffer; corsOrigin: string;
  devMode: boolean; host: string;
  webhookSecret?: string;
};

export async function createApp(pool: pg.Pool, config: AppConfig) {
  const events = new RoomEvents();
  const holdAdapter = new MockHoldInvoiceAdapter(pool, config.encryptionKey);
  const settlementAdapter = new MockSettlementAdapter();
  const app = Fastify({ logger: true, trustProxy: true });
  const corsOrigins = config.corsOrigin.split(',').map((origin) => origin.trim()).filter(Boolean);
  await app.register(cors, { origin: corsOrigins.length === 1 ? corsOrigins[0] : corsOrigins });
  await app.register(jwt, { secret: config.jwtSecret });
  await app.register(websocket);
  await app.register(rawBody, { global: false, encoding: false, runFirst: true });

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ZodError) return reply.code(400).send({ error: 'Invalid request', details: error.issues });
    if (error instanceof ApiError) return reply.code(error.statusCode).send({ error: error.message });
    app.log.error(error);
    return reply.code(500).send({ error: 'Internal server error' });
  });

  registerRoutes(app, pool, events, config, holdAdapter);
  const stopWorkers = startWorkers(pool, events, holdAdapter, settlementAdapter);
  app.addHook('onClose', async () => { await stopWorkers(); await pool.end(); });
  return app;
}
