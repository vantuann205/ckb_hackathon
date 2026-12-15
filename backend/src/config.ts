import 'dotenv/config';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required in backend/.env`);
  return value;
}

export function getConfig() {
  const key = required('INVOICE_ENCRYPTION_KEY');
  if (!/^[0-9a-fA-F]{64}$/.test(key)) throw new Error('INVOICE_ENCRYPTION_KEY must be 64 hex characters');
  const jwtSecret = required('JWT_SECRET');
  if (jwtSecret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters');
  return {
    databaseUrl: required('DATABASE_URL'),
    jwtSecret,
    encryptionKey: Buffer.from(key, 'hex'),
    port: Number(process.env.PORT ?? 4000),
    host: process.env.HOST ?? (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1'),
    corsOrigin: process.env.CORS_ORIGIN
      ?? 'http://localhost:3000,https://bidlock.dpaii.id.vn,https://bidlock-ckb.vercel.app,https://bidlock-three.vercel.app',
    webhookSecret: process.env.FIBER_WEBHOOK_SECRET,
    fiberRpcUrl: process.env.FIBER_RPC_URL,
    fiberRpcToken: process.env.FIBER_RPC_TOKEN,
    fiberP2pWsMultiaddr: process.env.FIBER_P2P_WS_MULTIADDR?.trim() || undefined,
    ckbNetwork: (process.env.CKB_NETWORK === 'mainnet' ? 'mainnet' : 'testnet') as 'testnet' | 'mainnet',
    fiberCurrency: (['Fibb', 'Fibt', 'Fibd'].includes(process.env.FIBER_CURRENCY ?? '')
      ? process.env.FIBER_CURRENCY
      : (process.env.CKB_NETWORK === 'mainnet' ? 'Fibb' : 'Fibt')) as 'Fibt' | 'Fibb' | 'Fibd',
    ckbPrivateKey: process.env.CKB_PRIVATE_KEY,
    cronSecret: process.env.CRON_SECRET,
    devMode: process.env.NODE_ENV !== 'production',
  };
}
