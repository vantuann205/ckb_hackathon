'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { Channel, Fiber } from '@nervosnetwork/fiber-js';
import { api } from '@/lib/backend';
import {
  cccScriptToFiberScript,
  clearBrowserFiberStore,
  ensure0x,
  loadFiberModule,
  normalizePubkey,
  openChannelWithCccSigner,
  startBrowserFiberNode,
  type CccWalletSignerLike,
} from '@/lib/fiberBrowserClient';
import { DEFAULT_NETWORK_INFO, type NetworkInfo } from '@/lib/network';

export type BrowserNodeState = 'idle' | 'starting' | 'ready' | 'error';

function isChannelReadyState(stateName?: string): boolean {
  const normalized = (stateName ?? '').toUpperCase().replace(/[^A-Z]/g, '');
  return normalized === 'CHANNELREADY';
}

function isChannelClosedState(stateName?: string): boolean {
  const normalized = (stateName ?? '').toUpperCase().replace(/[^A-Z]/g, '');
  return normalized.startsWith('CLOSED');
}

const SHANNONS_PER_CKB = 100_000_000n;
const MIN_WITHDRAW_SHANNONS = 10_000_000_000n; // 100 CKB L1 cell floor

function channelOutboundShannons(ch: Channel): bigint {
  const local = parseShannons(ch.local_balance);
  const offered = parseShannons(ch.offered_tlc_balance);
  return local > offered ? local - offered : 0n;
}

function maxChannelOutboundShannons(channels: Channel[]): bigint {
  let max = 0n;
  for (const ch of channels) {
    if (!isChannelReadyState(ch.state?.state_name)) continue;
    const outbound = channelOutboundShannons(ch);
    if (outbound > max) max = outbound;
  }
  return max;
}

function nextWithdrawCapShannons(chunk: bigint, reportedLimit: bigint | null): bigint | null {
  const stepped = reportedLimit !== null && reportedLimit < chunk ? reportedLimit : (chunk * 8n) / 10n;
  if (stepped >= MIN_WITHDRAW_SHANNONS && stepped < chunk) return stepped;
  return null;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function shannonsToDisplayCkb(value: bigint): string {
  return `${Math.floor(Number(value) / 100_000_000).toLocaleString()} CKB`;
}

function parseShannons(value?: string | number | bigint | null): bigint {
  if (value === null || value === undefined || value === '') return 0n;
  if (typeof value === 'bigint') return value < 0n ? 0n : value;
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value > 0 ? BigInt(Math.floor(value)) : 0n;
  }
  const raw = String(value).trim();
  if (!raw) return 0n;
  try {
    const parsed = raw.startsWith('0x') || raw.startsWith('0X') ? BigInt(raw) : BigInt(raw);
    return parsed < 0n ? 0n : parsed;
  } catch {
    return 0n;
  }
}

function fiberErrorText(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object') {
    const rec = error as { message?: unknown; toString?: () => string };
    if (typeof rec.message === 'string' && rec.message.trim()) return rec.message;
    try {
      return JSON.stringify(error);
    } catch {
      return typeof rec.toString === 'function' ? rec.toString() : 'Fiber request failed';
    }
  }
  return 'Fiber request failed';
}

function parseOutboundLimitShannons(message: string): bigint | null {
  const match = message.match(/max outbound liquidity\s+(\d+)\s+is insufficient,\s+required amount:\s+(\d+)/i);
  if (!match) return null;
  return parseShannons(match[1]);
}

function explainFiberPaymentError(error: unknown): string {
  const text = fiberErrorText(error);
  const maxOut = parseOutboundLimitShannons(text);
  if (maxOut !== null) {
    const maxCkb = Number(maxOut) / 100_000_000;
    return `Fiber channel outbound liquidity is only ${maxCkb.toLocaleString()} CKB. Holds, seller bonds, and channel reserve cannot be withdrawn until they unlock. Use Max, or close the channel after the room ends.`;
  }
  if (/insufficient balance|failed to build route/i.test(text)) {
    return 'Fiber could not route this amount on the channel (max outbound is below the invoice). Try a smaller amount; leftover returns with Close Channel.';
  }
  if (/ACCEPTED|still settling/i.test(text)) {
    return 'Withdraw reached Fiber (ACCEPTED). The L1 credit lands when the invoice becomes Paid — tap Sync Balances. Do not send the same amount again.';
  }
  return text;
}

export type FiberBrowserContextValue = {
  networkInfo: NetworkInfo;
  nodeState: BrowserNodeState;
  nodeError: string | null;
  browserPubkey: string | null;
  peerConnected: boolean;
  l1BalanceCkb: number | null;
  availableL2Ckb: number;
  lockedTlcCkb: number;
  channels: Channel[];
  readyChannels: Channel[];
  pendingChannels: Channel[];
  busyAction: string | null;
  actionError: string | null;
  clearActionError: () => void;
  refresh: () => Promise<void>;
  openChannel: (depositCkb: number) => Promise<{ channelId: string; fundingTxHash: string }>;
  payHoldInvoice: (
    paymentRequest: string,
    paymentHash: string,
    authToken: string,
    amountCkb?: number,
  ) => Promise<void>;
  withdrawExcessToL1: (
    amountCkb: number,
    authToken: string,
  ) => Promise<{ txHash: string; paidCkb: number; leftoverCkb: number }>;
  closeChannel: (channelId: string) => Promise<void>;
  abandonChannel: (channelId: string) => Promise<void>;
  resetNodeStore: () => Promise<void>;
  retryNode: () => void;
};

const FiberBrowserContext = createContext<FiberBrowserContextValue>({
  networkInfo: DEFAULT_NETWORK_INFO,
  nodeState: 'idle',
  nodeError: null,
  browserPubkey: null,
  peerConnected: false,
  l1BalanceCkb: null,
  availableL2Ckb: 0,
  lockedTlcCkb: 0,
  channels: [],
  readyChannels: [],
  pendingChannels: [],
  busyAction: null,
  actionError: null,
  clearActionError: () => {},
  refresh: async () => {},
  openChannel: async () => {
    throw new Error('Fiber browser node is not ready');
  },
  payHoldInvoice: async () => {
    throw new Error('Fiber browser node is not ready');
  },
  withdrawExcessToL1: async () => {
    throw new Error('Fiber browser node is not ready');
  },
  closeChannel: async () => {
    throw new Error('Fiber browser node is not ready');
  },
  abandonChannel: async () => {
    throw new Error('Fiber browser node is not ready');
  },
  resetNodeStore: async () => {
    throw new Error('Fiber browser node is not ready');
  },
  retryNode: () => {},
});

export function useFiberBrowserNode() {
  return useContext(FiberBrowserContext);
}

export function FiberBrowserNodeProvider({
  walletAddress,
  apiToken,
  signer,
  children,
}: {
  walletAddress: string | null;
  apiToken: string | null;
  signer: CccWalletSignerLike | null | undefined;
  children: React.ReactNode;
}) {
  const [networkInfo, setNetworkInfo] = useState<NetworkInfo>(DEFAULT_NETWORK_INFO);
  const [nodeState, setNodeState] = useState<BrowserNodeState>('idle');
  const [nodeError, setNodeError] = useState<string | null>(null);
  const [browserPubkey, setBrowserPubkey] = useState<string | null>(null);
  const [peerConnected, setPeerConnected] = useState(false);
  const [l1BalanceCkb, setL1BalanceCkb] = useState<number | null>(null);
  const [availableL2Ckb, setAvailableL2Ckb] = useState(0);
  const [lockedTlcCkb, setLockedTlcCkb] = useState(0);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [restartTick, setRestartTick] = useState(0);

  const fiberRef = useRef<Fiber | null>(null);
  const networkInfoRef = useRef<NetworkInfo>(DEFAULT_NETWORK_INFO);
  const signerRef = useRef<CccWalletSignerLike | null | undefined>(signer);
  signerRef.current = signer;
  const hasSigner = Boolean(signer);

  const fetchNetworkInfo = useCallback(async () => {
    try {
      const info = await api<NetworkInfo>('/api/network-info');
      networkInfoRef.current = info;
      setNetworkInfo(info);
      return info;
    } catch {
      return networkInfoRef.current;
    }
  }, []);

  useEffect(() => {
    void fetchNetworkInfo();
    if (typeof window !== 'undefined' && window.crossOriginIsolated) {
      void loadFiberModule().catch(() => {});
    }
  }, [fetchNetworkInfo]);

  const syncStats = useCallback(async () => {
    const activeSigner = signerRef.current;
    const fiber = fiberRef.current;
    const coordinator = networkInfoRef.current.coordinator;
    const targetPubkey = coordinator ? normalizePubkey(coordinator.pubkey) : null;

    const [balRes, peersRes, channelsRes] = await Promise.allSettled([
      activeSigner && typeof activeSigner.getBalance === 'function'
        ? activeSigner.getBalance()
        : Promise.resolve(null),
      fiber && coordinator ? fiber.listPeers() : Promise.resolve(null),
      fiber && targetPubkey
        ? fiber.listChannels({ pubkey: targetPubkey, include_closed: false })
        : Promise.resolve(null),
    ]);

    if (balRes.status === 'fulfilled' && balRes.value !== null) {
      setL1BalanceCkb(Number(balRes.value) / 100_000_000);
    }

    if (peersRes.status === 'fulfilled' && peersRes.value && coordinator && targetPubkey) {
      const isConnected = peersRes.value.peers.some(
        (peer) => normalizePubkey(peer.pubkey) === targetPubkey,
      );
      setPeerConnected(isConnected);
      if (!isConnected && fiber) {
        fiber.connectPeer({ address: coordinator.wsMultiaddr, save: true }).catch(() => {});
      }
    }

    if (channelsRes.status === 'fulfilled' && channelsRes.value) {
      const list = channelsRes.value.channels ?? [];
      setChannels(list);
      let avail = 0;
      let locked = 0;
      for (const ch of list) {
        if (isChannelReadyState(ch.state?.state_name)) {
          const offered = parseShannons(ch.offered_tlc_balance);
          avail += Number(channelOutboundShannons(ch)) / 100_000_000;
          locked += Number(offered) / 100_000_000;
        }
      }
      setAvailableL2Ckb(avail);
      setLockedTlcCkb(locked);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    const resetNode = async () => {
      const previous = fiberRef.current;
      fiberRef.current = null;
      setBrowserPubkey(null);
      setPeerConnected(false);
      setChannels([]);
      setAvailableL2Ckb(0);
      setLockedTlcCkb(0);
      setActionError(null);
      if (previous) {
        try {
          await previous.stop();
        } catch {
          // Ignore stop timeout on stale session.
        }
      }
    };

    if (!walletAddress || !apiToken || !hasSigner) {
      setNodeState('idle');
      setNodeError(null);
      setL1BalanceCkb(null);
      void resetNode();
      return () => {
        cancelled = true;
      };
    }

    (async () => {
      await resetNode();
      if (cancelled) return;

      const info = networkInfo.coordinator ? networkInfo : await fetchNetworkInfo();
      if (cancelled) return;

      if (!info.coordinator) {
        setNodeState('idle');
        await syncStats();
        return;
      }

      setNodeState('starting');
      setNodeError(null);

      try {
        const fiber = await startBrowserFiberNode({
          network: info.network,
          walletAddress,
          ckbRpcUrl: info.ckbRpcUrl,
          wsMultiaddrs: [info.coordinator.wsMultiaddr],
        });
        if (cancelled) {
          await fiber.stop().catch(() => {});
          return;
        }
        fiberRef.current = fiber;
        const nodeInfo = await fiber.nodeInfo();
        if (cancelled) return;
        setBrowserPubkey(nodeInfo.pubkey);
        await fiber.connectPeer({ address: info.coordinator.wsMultiaddr, save: true }).catch(() => {});
        if (cancelled) return;
        setNodeState('ready');
        await syncStats();
      } catch (error) {
        if (!cancelled) {
          setNodeState('error');
          setNodeError(error instanceof Error ? error.message : 'Failed to start in-browser Fiber WASM node');
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [walletAddress, apiToken, hasSigner, networkInfo.coordinator?.wsMultiaddr, restartTick, fetchNetworkInfo, syncStats]);

  useEffect(() => {
    if (!walletAddress || !apiToken || !hasSigner) return;
    const interval = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void syncStats();
    }, 3000);
    const onVisible = () => {
      if (!document.hidden) void syncStats();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [walletAddress, apiToken, hasSigner, syncStats]);

  const openChannel = useCallback(
    async (depositCkb: number) => {
      const fiber = fiberRef.current;
      const activeSigner = signerRef.current;
      const coordinator = networkInfoRef.current.coordinator;
      if (!fiber || nodeState !== 'ready') {
        throw new Error('In-browser Fiber WASM node is still starting.');
      }
      if (!activeSigner) {
        throw new Error('Wallet signer is not connected.');
      }
      if (!coordinator) {
        throw new Error('Coordinator Fiber peer details are not loaded yet.');
      }
      setBusyAction('Opening Fiber channel (sign once in wallet)...');
      setActionError(null);
      try {
        await fiber.connectPeer({ address: coordinator.wsMultiaddr, save: true }).catch(() => {});
        const result = await openChannelWithCccSigner({
          fiber,
          signer: activeSigner,
          coordinatorPubkey: coordinator.pubkey,
          depositCkb,
        });
        if (apiToken) {
          const amountShannons = BigInt(Math.round(depositCkb * 100_000_000)).toString();
          const spendableShannons = BigInt(Math.round(Math.max(1, depositCkb - 100) * 100_000_000)).toString();
          await api('/api/wallet/deposits', {
            method: 'POST',
            token: apiToken,
            body: {
              amountShannons,
              l2CreditedShannons: spendableShannons,
              txHash: result.fundingTxHash,
              channelId: result.channelId,
            },
          }).catch(() => {});
        }
        await syncStats();
        return result;
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Could not open Fiber channel';
        setActionError(message);
        throw error;
      } finally {
        setBusyAction(null);
      }
    },
    [apiToken, nodeState, syncStats],
  );

  const waitForOutbound = useCallback(
    async (neededShannons: bigint) => {
      const fiber = fiberRef.current;
      const coordinator = networkInfoRef.current.coordinator;
      if (!fiber || neededShannons <= 0n) return;
      const coordinatorPubkey = coordinator ? normalizePubkey(coordinator.pubkey) : null;
      const deadline = Date.now() + 20_000;
      while (Date.now() < deadline) {
        const listed = coordinatorPubkey
          ? await fiber.listChannels({ pubkey: coordinatorPubkey, include_closed: false })
          : { channels: [] };
        const cap = maxChannelOutboundShannons(listed.channels ?? []);
        if (cap >= neededShannons) {
          await syncStats();
          return;
        }
        setBusyAction(
          `Waiting for Fiber to release the previous hold (${shannonsToDisplayCkb(cap)} free, need ${shannonsToDisplayCkb(neededShannons)})...`,
        );
        await sleep(500);
      }
      throw new Error(
        'Previous Fiber hold is still unlocking. Your deposit is intact — wait a few seconds and bid again. Do not deposit extra 100 CKB.',
      );
    },
    [syncStats],
  );

  const payHoldInvoice = useCallback(
    async (paymentRequest: string, paymentHash: string, authToken: string, amountCkb?: number) => {
      const fiber = fiberRef.current;
      const coordinator = networkInfoRef.current.coordinator;
      if (!fiber || nodeState !== 'ready') {
        throw new Error('In-browser Fiber WASM node is still starting.');
      }
      const needed =
        Number.isFinite(amountCkb) && amountCkb && amountCkb > 0
          ? BigInt(Math.round(amountCkb * 100_000_000))
          : 0n;
      setBusyAction('Sending instant Fiber L2 Hold payment...');
      setActionError(null);
      try {
        if (coordinator && !peerConnected) {
          await fiber.connectPeer({ address: coordinator.wsMultiaddr, save: true }).catch(() => {});
        }
        if (needed > 0n) {
          await waitForOutbound(needed);
        }
        let lastPayError: unknown = null;
        for (let attempt = 0; attempt < 5; attempt += 1) {
          try {
            setBusyAction(
              attempt === 0
                ? 'Sending instant Fiber L2 Hold payment...'
                : `Previous hold still releasing — retrying Fiber payment (${attempt + 1}/5)...`,
            );
            await fiber.sendPayment({ invoice: paymentRequest });
            lastPayError = null;
            break;
          } catch (error) {
            lastPayError = error;
            const text = fiberErrorText(error);
            const routeFail = /insufficient balance|failed to build route|max outbound liquidity/i.test(text);
            if (!routeFail || attempt === 4) throw error;
            await sleep(1000);
            if (needed > 0n) await waitForOutbound(needed);
          }
        }
        if (lastPayError) throw lastPayError;

        let accepted = false;
        for (let i = 0; i < 24; i += 1) {
          const check = await api<{ status: string }>(`/api/invoices/${paymentHash}/status`, {
            token: authToken,
          });
          if (check.status === 'ACCEPTED' || check.status === 'SETTLED') {
            accepted = true;
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 400));
        }
        if (!accepted) {
          await api(`/api/invoices/${paymentHash}/accept`, { method: 'POST', token: authToken });
        }
        await syncStats();
      } catch (error) {
        const message = explainFiberPaymentError(error);
        setActionError(message);
        throw new Error(message);
      } finally {
        setBusyAction(null);
      }
    },
    [nodeState, peerConnected, syncStats, waitForOutbound],
  );

  const withdrawExcessToL1 = useCallback(
    async (amountCkb: number, authToken: string) => {
      const fiber = fiberRef.current;
      const coordinator = networkInfoRef.current.coordinator;
      if (!fiber || nodeState !== 'ready') {
        throw new Error('In-browser Fiber WASM node is still starting.');
      }
      if (!Number.isFinite(amountCkb) || amountCkb < 100) {
        throw new Error('Minimum withdraw is 100 CKB (CKB L1 cell capacity floor).');
      }
      setBusyAction(`Withdrawing ${Math.round(amountCkb).toLocaleString()} CKB from L2 to L1...`);
      setActionError(null);
      try {
        if (coordinator && !peerConnected) {
          await fiber.connectPeer({ address: coordinator.wsMultiaddr, save: true }).catch(() => {});
        }

        let remaining = BigInt(Math.round(amountCkb * 100_000_000));
        let paid = 0n;
        let lastTx = '';
        let hops = 0;
        let forcedCap: bigint | null = null;

        while (remaining >= MIN_WITHDRAW_SHANNONS && hops < 6) {
          hops += 1;
          await waitForOutbound(remaining);
          const coordinatorPubkey = coordinator ? normalizePubkey(coordinator.pubkey) : null;
          const listed = coordinatorPubkey
            ? await fiber.listChannels({ pubkey: coordinatorPubkey, include_closed: false })
            : { channels: [] };
          let cap = maxChannelOutboundShannons(listed.channels ?? []);
          if (forcedCap !== null && forcedCap < cap) cap = forcedCap;
          if (cap < MIN_WITHDRAW_SHANNONS) {
            break;
          }

          const chunk = remaining < cap ? remaining : cap;
          if (chunk < MIN_WITHDRAW_SHANNONS) break;

          setBusyAction(
            `Withdrawing ${shannonsToDisplayCkb(chunk)} on Fiber (payment ${hops})...`,
          );

          try {
            const req = await api<{ paymentHash: string; paymentRequest: string }>('/api/wallet/withdraw/request', {
              method: 'POST',
              token: authToken,
              body: { amountShannons: chunk.toString() },
            });
            let sent = false;
            for (let attempt = 0; attempt < 5; attempt += 1) {
              try {
                setBusyAction(
                  attempt === 0
                    ? `Withdrawing ${shannonsToDisplayCkb(chunk)} on Fiber...`
                    : `Fiber still releasing liquidity — retrying exact ${shannonsToDisplayCkb(chunk)} (${attempt + 1}/5)...`,
                );
                await fiber.sendPayment({ invoice: req.paymentRequest });
                sent = true;
                break;
              } catch (error) {
                const text = fiberErrorText(error);
                const routeFail = /insufficient balance|failed to build route|max outbound liquidity/i.test(text);
                const limit = parseOutboundLimitShannons(text);
                if (limit !== null && limit < chunk) {
                  const nextCap = nextWithdrawCapShannons(chunk, limit);
                  if (nextCap !== null) {
                    forcedCap = nextCap;
                    break;
                  }
                }
                if (!routeFail || attempt === 4) throw error;
                await sleep(1000);
                await waitForOutbound(chunk);
              }
            }
            if (!sent) {
              if (forcedCap !== null) continue;
              throw new Error(`Could not route ${shannonsToDisplayCkb(chunk)} on Fiber.`);
            }
            setBusyAction('Fiber received withdraw — waiting for Paid then L1 payout...');
            let done: { status: string; txHash: string } | null = null;
            let lastCompleteError: unknown = null;
            for (let i = 0; i < 4; i += 1) {
              try {
                done = await api<{ status: string; txHash: string }>('/api/wallet/withdraw/complete', {
                  method: 'POST',
                  token: authToken,
                  body: { paymentHash: req.paymentHash },
                });
                lastCompleteError = null;
                break;
              } catch (error) {
                lastCompleteError = error;
                const msg = fiberErrorText(error);
                if (!/ACCEPTED|not paid yet|still settling/i.test(msg) || i === 3) {
                  throw error;
                }
                await sleep(1000);
              }
            }
            if (!done) {
              throw lastCompleteError instanceof Error
                ? lastCompleteError
                : new Error(explainFiberPaymentError(lastCompleteError));
            }
            lastTx = done.txHash;
            paid += chunk;
            remaining -= chunk;
            forcedCap = null;
            await syncStats();
          } catch (error) {
            const text = fiberErrorText(error);
            const limit = parseOutboundLimitShannons(text);
            if (limit !== null && limit < chunk) {
              const nextCap = nextWithdrawCapShannons(chunk, limit);
              if (nextCap !== null) {
                forcedCap = nextCap;
                continue;
              }
            }
            throw error;
          }
        }

        if (!lastTx || paid === 0n) {
          throw new Error(
            'No Fiber outbound liquidity to withdraw. Locked bids/bonds stay in the channel until they unlock, or close the channel after the room ends.',
          );
        }

        await syncStats();
        return {
          txHash: lastTx,
          paidCkb: Number(paid) / Number(SHANNONS_PER_CKB),
          leftoverCkb: Number(remaining) / Number(SHANNONS_PER_CKB),
        };
      } catch (error) {
        const message = explainFiberPaymentError(error);
        setActionError(message);
        throw new Error(message);
      } finally {
        setBusyAction(null);
      }
    },
    [nodeState, peerConnected, syncStats, waitForOutbound],
  );

  const closeChannel = useCallback(
    async (channelId: string) => {
      const fiber = fiberRef.current;
      const activeSigner = signerRef.current;
      if (!fiber || nodeState !== 'ready') {
        throw new Error('In-browser Fiber WASM node is still starting.');
      }
      if (!activeSigner) {
        throw new Error('Wallet signer is not connected.');
      }
      setBusyAction('Closing Fiber channel & returning L2 funds to L1...');
      setActionError(null);
      try {
        const addressObj = await activeSigner.getRecommendedAddressObj();
        const closeScript = cccScriptToFiberScript(addressObj.script);
        await fiber.shutdownChannel({
          channel_id: ensure0x(channelId),
          close_script: closeScript,
          fee_rate: '0x7d0',
        });
        await syncStats();
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Could not close Fiber channel';
        setActionError(message);
        throw error;
      } finally {
        setBusyAction(null);
      }
    },
    [nodeState, syncStats],
  );

  const abandonChannel = useCallback(
    async (channelId: string) => {
      const fiber = fiberRef.current;
      if (!fiber || nodeState !== 'ready') {
        throw new Error('In-browser Fiber WASM node is still starting.');
      }
      setBusyAction('Abandoning unconfirmed pending channel...');
      setActionError(null);
      try {
        await fiber.abandonChannel({ channel_id: ensure0x(channelId) });
        await syncStats();
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Could not abandon pending Fiber channel';
        setActionError(message);
        throw error;
      } finally {
        setBusyAction(null);
      }
    },
    [nodeState, syncStats],
  );

  const resetNodeStore = useCallback(async () => {
    if (!walletAddress) return;
    setBusyAction('Resetting local WASM channel store...');
    setActionError(null);
    const active = fiberRef.current;
    fiberRef.current = null;
    try {
      if (active) {
        await active.stop().catch(() => {});
      }
      await clearBrowserFiberStore(networkInfoRef.current.network, walletAddress);
      setChannels([]);
      setAvailableL2Ckb(0);
      setLockedTlcCkb(0);
      setRestartTick((prev) => prev + 1);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to reset local WASM store';
      setActionError(message);
      throw error;
    } finally {
      setBusyAction(null);
    }
  }, [walletAddress]);

  const retryNode = useCallback(() => {
    setNodeError(null);
    setActionError(null);
    setRestartTick((prev) => prev + 1);
  }, []);

  const readyChannels = channels.filter((ch) => isChannelReadyState(ch.state?.state_name));
  const pendingChannels = channels.filter(
    (ch) => !isChannelReadyState(ch.state?.state_name) && !isChannelClosedState(ch.state?.state_name),
  );

  return (
    <FiberBrowserContext.Provider
      value={{
        networkInfo,
        nodeState,
        nodeError,
        browserPubkey,
        peerConnected,
        l1BalanceCkb,
        availableL2Ckb,
        lockedTlcCkb,
        channels,
        readyChannels,
        pendingChannels,
        busyAction,
        actionError,
        clearActionError: () => setActionError(null),
        refresh: syncStats,
        openChannel,
        payHoldInvoice,
        withdrawExcessToL1,
        closeChannel,
        abandonChannel,
        resetNodeStore,
        retryNode,
      }}
    >
      {children}
    </FiberBrowserContext.Provider>
  );
}
