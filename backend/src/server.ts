import { getConfig } from './config.js';
import { createPool } from './db/pool.js';
import { createApp } from './app.js';

const config = getConfig();
const pool = createPool(config.databaseUrl);
const app = await createApp(pool, config);

try {
  await app.listen({ host: config.host, port: config.port });
} catch (error) {
  app.log.error(error);
  await app.close();
  process.exitCode = 1;
}
