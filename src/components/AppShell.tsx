'use client';

import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, isJwtExpired } from '@/lib/backend';
import { ccc } from '@ckb-ccc/connector-react';
import { DEFAULT_NETWORK } from '@/lib/network';
import { shortenHash } from '@/utils/format';
import type { CccWalletSignerLike } from '@/lib/fiberBrowserClient';
import { FiberBrowserNodeProvider } from './FiberBrowserNodeContext';
import { ToastProvider, useToast } from './ToastContext';
import { Header } from './Header';
import { NetworkBanner } from './NetworkBanner';
import { Footer } from './Footer';
import { WalletModal } from './WalletModal';
import { CkbPriceProvider } from './CkbPriceProvider';
import { GlobalEffects } from './GlobalEffects';

const SESSION_KEY = 'bidlock-session';

export interface WalletModalOpenOptions {
  focusDeposit?: boolean;
  suggestedDepositCkb?: number;
  promptMessage?: string;
}

interface WalletContextValue {
  connectedAddress: string | null;
  connectedProvider: string | null;
  apiToken: string | null;
  authError: string | null;
  openWalletModal: (options?: WalletModalOpenOptions | React.SyntheticEvent) => void;
}

const WalletContext = createContext<WalletContextValue>({
  connectedAddress: null,
  connectedProvider: null,
  apiToken: null,
  authError: null,
  openWalletModal: () => {},
});

export function useWallet() {
  return useContext(WalletContext);
}

async function readSignerAddress(signer: { getInternalAddress: () => Promise<string>; getRecommendedAddress?: () => Promise<string> }) {
  if (typeof signer.getRecommendedAddress === 'function') {
    const recommended = await signer.getRecommendedAddress();
    if (recommended) return recommended;
  }
  return signer.getInternalAddress();
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const mainnetClient = useMemo(
    () => (DEFAULT_NETWORK === 'mainnet' ? new ccc.ClientPublicMainnet() : undefined),
    [],
  );

  return (
    <ToastProvider>
      <CkbPriceProvider>
        <ccc.Provider
          name="BidLock"
          icon="/favicon.svg"
          {...(mainnetClient ? { defaultClient: mainnetClient } : {})}
        >
          <AppShellInner>{children}</AppShellInner>
        </ccc.Provider>
      </CkbPriceProvider>
    </ToastProvider>
  );
}

function AppShellInner({ children }: { children: React.ReactNode }) {
  const { isOpen: cccIsOpen, open: openCcc, close: closeCcc, disconnect: disconnectCcc, wallet } = ccc.useCcc();
  const signer = ccc.useSigner();
  const toast = useToast();
  const [walletOpen, setWalletOpen] = useState(false);
  const [walletModalOptions, setWalletModalOptions] = useState<WalletModalOpenOptions | null>(null);
  const [connectedAddress, setConnectedAddress] = useState<string | null>(null);
  const [connectedProvider, setConnectedProvider] = useState<string | null>(null);
  const [connectedWalletIcon, setConnectedWalletIcon] = useState<string | null>(null);
  const [apiToken, setApiToken] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [walletMode, setWalletMode] = useState<'real' | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [signAttempt, setSignAttempt] = useState(0);
  const attemptedAddress = useRef<string | null>(null);
  const restored = useRef(false);

  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as { address?: string; provider?: string; token?: string; icon?: string };
      if (!saved.address || !saved.token || isJwtExpired(saved.token)) {
        sessionStorage.removeItem(SESSION_KEY);
        return;
      }
      setConnectedAddress(saved.address);
      setConnectedProvider(saved.provider ?? 'CKB wallet');
      setConnectedWalletIcon(saved.icon ?? null);
      setApiToken(saved.token);
      attemptedAddress.current = saved.address;
    } catch {
      sessionStorage.removeItem(SESSION_KEY);
    }
  }, []);

  useEffect(() => {
    const onAuthExpired = () => {
      sessionStorage.removeItem(SESSION_KEY);
      attemptedAddress.current = null;
      setApiToken(null);
      setAuthError('Session expired — please sign in with your wallet again.');
      setWalletOpen(true);
    };
    window.addEventListener('bidlock:auth-expired', onAuthExpired);
    return () => window.removeEventListener('bidlock:auth-expired', onAuthExpired);
  }, []);

  useEffect(() => {
    if (!connectedAddress || !apiToken) return;
    sessionStorage.setItem(
      SESSION_KEY,
      JSON.stringify({
        address: connectedAddress,
        provider: connectedProvider,
        token: apiToken,
        icon: connectedWalletIcon,
      }),
    );
  }, [connectedAddress, connectedProvider, connectedWalletIcon, apiToken]);

  useEffect(() => {
    if (signer && cccIsOpen) {
      closeCcc();
    }
  }, [signer, cccIsOpen, closeCcc]);

  useEffect(() => {
    if (walletMode !== 'real' || !signer) return;
    let cancelled = false;
    (async () => {
      try {
        const address = await readSignerAddress(signer);
        if (cancelled) return;
        setConnectedAddress(address);
        setConnectedProvider(wallet?.name ?? 'CCC wallet');
        const walletIcon = (wallet as { icon?: unknown } | undefined)?.icon;
        setConnectedWalletIcon(typeof walletIcon === 'string' ? walletIcon : null);
        if (attemptedAddress.current === address && apiToken) return;
        attemptedAddress.current = address;
        setSigningIn(true);
        setAuthError(null);
        setApiToken(null);
        const challenge = await api<{ nonce: string; message: string }>('/api/auth/nonce', {
          method: 'POST',
          body: { walletAddress: address },
        });
        const signature = await signer.signMessage(challenge.message);
        const verified = await api<{ token: string }>('/api/auth/verify', {
          method: 'POST',
          body: { walletAddress: address, nonce: challenge.nonce, signature },
        });
        if (!cancelled) {
          setApiToken(verified.token);
          setAuthError(null);
          setWalletOpen(false);
          closeCcc();
          toast.success(
            'Wallet Connected',
            `${wallet?.name ?? 'CKB Wallet'} (${shortenHash(address, 6, 4)}) is ready.`,
            { id: 'wallet-connected' },
          );
        }
      } catch (error) {
        if (!cancelled) {
          const msg = error instanceof Error ? error.message : 'Wallet verification failed';
          setAuthError(msg);
          setWalletOpen(true);
          toast.error('Wallet Sign-In Failed', msg, { id: 'wallet-auth-error' });
        }
      } finally {
        if (!cancelled) setSigningIn(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [walletMode, signer, wallet?.name, apiToken, signAttempt]);

  const clearSession = () => {
    try {
      closeCcc();
      disconnectCcc();
    } catch {
      // Ignore disconnect errors when clearing stale sessions
    }
    setWalletMode(null);
    setConnectedAddress(null);
    setConnectedProvider(null);
    setConnectedWalletIcon(null);
    setApiToken(null);
    setAuthError(null);
    setSigningIn(false);
    attemptedAddress.current = null;
    sessionStorage.removeItem(SESSION_KEY);
    toast.info('Wallet Disconnected', 'Your local session has been cleared.');
  };

  const openWalletModal = (options?: unknown) => {
    if (
      options &&
      typeof options === 'object' &&
      ('focusDeposit' in options || 'suggestedDepositCkb' in options || 'promptMessage' in options)
    ) {
      setWalletModalOptions(options as WalletModalOpenOptions);
    } else {
      setWalletModalOptions(null);
    }
    setWalletOpen(true);
  };

  return (
    <WalletContext.Provider
      value={{
        connectedAddress,
        connectedProvider,
        apiToken,
        authError,
        openWalletModal,
      }}
    >
      <FiberBrowserNodeProvider
        walletAddress={apiToken ? connectedAddress : null}
        apiToken={apiToken}
        signer={signer as unknown as CccWalletSignerLike | undefined}
      >
        <a className="skip-link" href="#main-content">
          Skip to content
        </a>
        <div className="page-noise" aria-hidden="true" />
        <Header
          connectedAddress={apiToken ? connectedAddress : null}
          signingIn={signingIn}
          hasAuthError={Boolean(authError && connectedAddress && !apiToken)}
          onOpenWallet={() => openWalletModal()}
        />
        <NetworkBanner />
        <main id="main-content" tabIndex={-1}>
          {children}
        </main>
        <Footer />
        <div className="cursor-glow" aria-hidden="true" data-cursor-glow />
        <GlobalEffects />
        <WalletModal
          isOpen={walletOpen}
          connectedAddress={connectedAddress}
          connectedProvider={connectedProvider}
          connectedWalletIcon={connectedWalletIcon}
          authenticated={Boolean(apiToken)}
          authError={authError}
          signingIn={signingIn}
          focusDeposit={Boolean(walletModalOptions?.focusDeposit)}
          suggestedDepositCkb={walletModalOptions?.suggestedDepositCkb}
          promptMessage={walletModalOptions?.promptMessage}
          onClose={() => {
            setWalletOpen(false);
            setWalletModalOptions(null);
          }}
          onOpenRealWallet={() => {
            setWalletMode('real');
            setAuthError(null);
            setApiToken(null);
            attemptedAddress.current = null;
            setWalletOpen(false);
            openCcc();
          }}
          onRetrySignIn={() => {
            attemptedAddress.current = null;
            setAuthError(null);
            setWalletMode('real');
            setSignAttempt((count) => count + 1);
          }}
          onDisconnect={clearSession}
        />
      </FiberBrowserNodeProvider>
    </WalletContext.Provider>
  );
}
