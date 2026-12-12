import type { IncomingMessage, ServerResponse } from 'node:http';
import { getConfig } from '../src/config.js';
import { createPool } from '../src/db/pool.js';
import { createApp } from '../src/app.js';

type Coordinator = Awaited<ReturnType<typeof createApp>>;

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
  app.server.emit('request', req, res);
}
