'use client';

import { parseDocument } from 'yaml';
import { ccc } from '@ckb-ccc/connector-react';
import type { Fiber, Script } from '@nervosnetwork/fiber-js';
import { DEFAULT_WSS_BOOTNODES, type NetworkMode } from './network';

type FiberModule = typeof import('@nervosnetwork/fiber-js');
export type Hex0x = `0x${string}`;

export function ensure0x(value: string): Hex0x {
  const trimmed = value.trim();
  return (trimmed.startsWith('0x') ? trimmed : `0x${trimmed}`) as Hex0x;
}

export type CccWalletSignerLike = {
  client: {
    getKnownScript?: (script: unknown) => Promise<{
      codeHash: string;
      hashType: 'data' | 'type' | 'data1' | 'data2';
      cellDeps: Array<{
        cellDep: {
          outPoint: { txHash: string; index: string | number | bigint };
          depType: string;
        };
      }>;
    }>;
  };
  getRecommendedAddressObj: () => Promise<{
    script: {
      codeHash: string;
      hashType: 'data' | 'type' | 'data1' | 'data2';
      args: string;
    };
  }>;
  getBalance?: () => Promise<bigint>;
  prepareTransaction: (tx: unknown) => Promise<ccc.Transaction>;
  signOnlyTransaction: (tx: unknown) => Promise<ccc.Transaction>;
};

let cachedFiberModule: Promise<FiberModule> | null = null;

export function loadFiberModule(): Promise<FiberModule> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Fiber WASM runs only in the browser'));
  }
  if (!cachedFiberModule) {
    cachedFiberModule = (
      new Function('u', 'return import(u)') as (url: string) => Promise<FiberModule>
    )('/vendor/fiber-js.mjs');
  }
  return cachedFiberModule;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/^0x/i, '');
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function loadOrCreateKeys(
  network: NetworkMode,
  walletAddress: string,
  randomSecretKey: () => Uint8Array,
): { fiberKey: Uint8Array; ckbKey: Uint8Array } {
  const storageKey = `bidlock-fiber-keys:v1:${network}:${walletAddress.toLowerCase()}`;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw) {
      const parsed = JSON.parse(raw) as { fiberKeyHex?: string; ckbKeyHex?: string };
      if (parsed.fiberKeyHex?.length === 64 && parsed.ckbKeyHex?.length === 64) {
        return {
          fiberKey: hexToBytes(parsed.fiberKeyHex),
          ckbKey: hexToBytes(parsed.ckbKeyHex),
        };
      }
    }
  } catch {
    // Ignore malformed localStorage cache.
  }

  const fiberKey = randomSecretKey();
  const ckbKey = randomSecretKey();
  try {
    window.localStorage.setItem(
      storageKey,
      JSON.stringify({
        fiberKeyHex: bytesToHex(fiberKey),
        ckbKeyHex: bytesToHex(ckbKey),
      }),
    );
  } catch {
    // Private browsing or quota full; keep keys in memory for this session.
  }
  return { fiberKey, ckbKey };
}

export function normalizePubkey(pubkey: string): Hex0x {
  const trimmed = pubkey.trim();
  return ensure0x(trimmed.toLowerCase());
}

export function cccScriptToFiberScript(script: {
  codeHash: string;
  hashType: 'data' | 'type' | 'data1' | 'data2';
  args: string;
}): Script {
  return {
    code_hash: ensure0x(script.codeHash),
    hash_type: script.hashType,
    args: ensure0x(script.args),
  };
}

const CKB_TX_KEY_TO_CAMEL: Record<string, string> = {
  cell_deps: 'cellDeps',
  header_deps: 'headerDeps',
  outputs_data: 'outputsData',
  out_point: 'outPoint',
  dep_type: 'depType',
  previous_output: 'previousOutput',
  tx_hash: 'txHash',
  code_hash: 'codeHash',
  hash_type: 'hashType',
};

function toCamelCaseTx(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => toCamelCaseTx(item));
  }
  if (!value || typeof value !== 'object') {
    return value;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    const mapped = CKB_TX_KEY_TO_CAMEL[k] ?? k;
    let nextVal = toCamelCaseTx(v);
    if (mapped === 'depType' && nextVal === 'dep_group') {
      nextVal = 'depGroup';
    }
    out[mapped] = nextVal;
  }
  return out;
}

const cachedCellDepsByLock = new Map<
  string,
  Array<{ out_point: { tx_hash: Hex0x; index: Hex0x }; dep_type: string }>
>();

async function resolveFundingLockCellDeps(
  signer: CccWalletSignerLike,
  walletScript: Script,
): Promise<Array<{ out_point: { tx_hash: Hex0x; index: Hex0x }; dep_type: string }> | undefined> {
  if (typeof signer.client?.getKnownScript !== 'function') {
    return undefined;
  }
  const targetCodeHash = walletScript.code_hash.toLowerCase();
  const targetHashType = walletScript.hash_type;
  const cacheKey = `${targetCodeHash}:${targetHashType}`;
  const cached = cachedCellDepsByLock.get(cacheKey);
  if (cached) return cached;

  const candidates = [
    ccc.KnownScript.OmniLock,
    ccc.KnownScript.Secp256k1Blake160,
    ccc.KnownScript.JoyId,
    ccc.KnownScript.PWLock,
    ccc.KnownScript.NostrLock,
  ];

  const results = await Promise.allSettled(
    candidates.map((known) => signer.client.getKnownScript!(known)),
  );
  for (const res of results) {
    if (res.status !== 'fulfilled') continue;
    const info = res.value;
    if (info.codeHash.toLowerCase() !== targetCodeHash || info.hashType !== targetHashType) {
      continue;
    }
    const mapped = info.cellDeps.map((entry) => ({
      out_point: {
        tx_hash: ensure0x(entry.cellDep.outPoint.txHash),
        index: `0x${BigInt(entry.cellDep.outPoint.index).toString(16)}` as Hex0x,
      },
      dep_type: entry.cellDep.depType === 'depGroup' ? 'dep_group' : 'code',
    }));
    cachedCellDepsByLock.set(cacheKey, mapped);
    return mapped;
  }
  return undefined;
}

export function getBrowserDbPrefix(network: NetworkMode, walletAddress: string): string {
  const safeSuffix = walletAddress
    .slice(-14)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  return `/bidlock-${network}-${safeSuffix || 'wallet'}`;
}

export async function clearBrowserFiberStore(network: NetworkMode, walletAddress: string): Promise<void> {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') return;
  try {
    window.localStorage.removeItem(`bidlock-fiber-keys:v1:${network}:${walletAddress.toLowerCase()}`);
  } catch {
    // Ignore storage removal errors.
  }
  const prefix = getBrowserDbPrefix(network, walletAddress);
  const candidates = new Set<string>([prefix, prefix.slice(1), `${prefix}/store`]);
  if (typeof indexedDB.databases === 'function') {
    const existing = await indexedDB.databases().catch(() => []);
    for (const db of existing) {
      if (db.name && db.name.includes(prefix.slice(1))) {
        candidates.add(db.name);
      }
    }
  }
  await Promise.all(
    Array.from(candidates).map(
      (name) =>
        new Promise<void>((resolve) => {
          const req = indexedDB.deleteDatabase(name);
          const done = () => resolve();
          req.onsuccess = done;
          req.onerror = done;
          req.onblocked = done;
          window.setTimeout(done, 1500);
        }),
    ),
  );
}

export async function startBrowserFiberNode(options: {
  network: NetworkMode;
  walletAddress: string;
  ckbRpcUrl: string;
  wsMultiaddrs: string[];
}): Promise<Fiber> {
  if (typeof window === 'undefined' || typeof SharedArrayBuffer === 'undefined' || !window.crossOriginIsolated) {
    throw new Error(
      'CROSS_ORIGIN_ISOLATION: Cross-origin isolation (SharedArrayBuffer) is required to run Fiber WASM in this browser. Reload the page or open over HTTPS.',
    );
  }
  const { Fiber: FiberCtor, randomSecretKey } = await loadFiberModule();
  const fiber = new FiberCtor();
  const config = parseDocument(fiber.getDefaultConfig(options.network, options.ckbRpcUrl), {
    schema: 'failsafe',
  });
  const bootnodes = Array.from(
    new Set([...options.wsMultiaddrs, ...DEFAULT_WSS_BOOTNODES[options.network]].filter(Boolean)),
  );
  config.setIn(['fiber', 'listening_addr'], '/ip4/127.0.0.1/tcp/8228');
  config.setIn(['fiber', 'announce_listening_addr'], 'false');
  config.setIn(['fiber', 'bootnode_addrs'], bootnodes);

  const { fiberKey, ckbKey } = loadOrCreateKeys(options.network, options.walletAddress, randomSecretKey);
  const dbPrefix = getBrowserDbPrefix(options.network, options.walletAddress);

  await fiber.start(config.toString({ lineWidth: 0 }), fiberKey, ckbKey, undefined, 'info', dbPrefix);
  return fiber;
}

export async function openChannelWithCccSigner(options: {
  fiber: Fiber;
  signer: CccWalletSignerLike;
  coordinatorPubkey: string;
  depositCkb: number;
}): Promise<{ channelId: string; fundingTxHash: string }> {
  const { fiber, signer, coordinatorPubkey, depositCkb } = options;
  if (!Number.isFinite(depositCkb) || depositCkb < 100) {
    throw new Error('Channel deposit must be at least 100 CKB (including ~62 CKB channel reserve).');
  }
  const addressObj = await signer.getRecommendedAddressObj();
  const walletScript = cccScriptToFiberScript(addressObj.script);
  const fundingCellDeps = await resolveFundingLockCellDeps(signer, walletScript);
  const amountShannons = BigInt(Math.round(depositCkb * 100_000_000));

  const openRes = await fiber.openChannelWithExternalFunding({
    pubkey: normalizePubkey(coordinatorPubkey),
    funding_amount: `0x${amountShannons.toString(16)}`,
    public: false,
    funding_fee_rate: '0x7d0',
    shutdown_script: walletScript,
    funding_lock_script: walletScript,
    ...(fundingCellDeps ? { funding_lock_script_cell_deps: fundingCellDeps } : {}),
  });

  const camelTx = toCamelCaseTx(openRes.unsigned_funding_tx) as ccc.TransactionLike;
  const tx = ccc.Transaction.from(camelTx);
  const originalHash = tx.hash();
  const frozenCellDeps = tx.cellDeps.map((dep) => dep.clone());

  const prepared = await signer.prepareTransaction(tx);
  prepared.cellDeps = frozenCellDeps;
  const signed = await signer.signOnlyTransaction(prepared);

  if (signed.hash() !== originalHash) {
    throw new Error('Wallet modified transaction structure during external funding signature.');
  }

  const parsedSigned = JSON.parse(signed.stringify()) as { witnesses?: string[] };
  const witnesses = (parsedSigned.witnesses ?? []).map(ensure0x);

  const submitted = await fiber.submitSignedFundingTx({
    channel_id: openRes.channel_id,
    signed_funding_tx: {
      ...openRes.unsigned_funding_tx,
      witnesses,
    },
  });

  return {
    channelId: submitted.channel_id,
    fundingTxHash: submitted.funding_tx_hash,
  };
}
