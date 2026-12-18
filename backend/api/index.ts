import type { IncomingMessage, ServerResponse } from 'node:http';
import { getConfig } from '../src/config.js';
import { createPool } from '../src/db/pool.js';
import { createApp, type CoordinatorApp } from '../src/app.js';

type Coordinator = CoordinatorApp;

let appPromise: Promise<Coordinator> | null = null;

function getApp() {
  if (!appPromise) {
    const config = getConfig();
    const pool = createPool(config.databaseUrl);
    appPromise = createApp(pool, config);
  }
  return appPromise;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const app = await getApp();
  await app.ready();
  // Do not block GET /api/auctions on the 1s settle worker — hung Neon ticks
  // kept the directory on "Loading..." instead of an empty list.
  void app.runWorkers();
  app.server.emit('request', req, res);
}
