'use client';

import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/backend';
import { ccc } from '@ckb-ccc/connector-react';
import { Header } from './Header';
import { NetworkBanner } from './NetworkBanner';
import { Footer } from './Footer';
import { WalletModal } from './WalletModal';
import { GlobalEffects } from './GlobalEffects';

interface WalletContextValue {
  connectedAddress: string | null;
  connectedProvider: string | null;
  apiToken: string | null;
  authError: string | null;
  openWalletModal: () => void;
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

export function AppShell({ children }: { children: React.ReactNode }) {
  return <ccc.Provider name="BidLock" icon="/favicon.svg"><AppShellInner>{children}</AppShellInner></ccc.Provider>;
}

function AppShellInner({ children }: { children: React.ReactNode }) {
  const { open: openCcc, disconnect: disconnectCcc, wallet } = ccc.useCcc();
  const signer = ccc.useSigner();
  const [walletOpen, setWalletOpen] = useState(false);
  const [connectedAddress, setConnectedAddress] = useState<string | null>(null);
  const [connectedProvider, setConnectedProvider] = useState<string | null>(null);
  const [apiToken, setApiToken] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [walletMode, setWalletMode] = useState<'demo' | 'real' | null>(null);
  const attemptedAddress = useRef<string | null>(null);

  useEffect(() => {
    if (walletMode !== 'demo' || !connectedAddress) return;
    let cancelled = false;
    api<{ token: string }>('/api/auth/dev-login', {
      method: 'POST', body: { walletAddress: connectedAddress },
    }).then((result) => {
      if (!cancelled) { setApiToken(result.token); setAuthError(null); }
    }).catch((error: Error) => {
      if (!cancelled) { setApiToken(null); setAuthError(error.message); }
    });
    return () => { cancelled = true; };
  }, [connectedAddress, walletMode]);

  useEffect(() => {
    if (walletMode !== 'real' || !signer) return;
    let cancelled = false;
    (async () => {
      try {
        const address = await signer.getInternalAddress();
        if (cancelled || attemptedAddress.current === address) return;
        attemptedAddress.current = address;
        setConnectedAddress(address);
        setConnectedProvider(wallet?.name ?? 'CCC wallet');
        setApiToken(null);
        const challenge = await api<{ nonce: string; message: string }>('/api/auth/nonce', {
          method: 'POST', body: { walletAddress: address },
        });
        const signature = await signer.signMessage(challenge.message);
        const verified = await api<{ token: string }>('/api/auth/verify', {
          method: 'POST', body: { walletAddress: address, nonce: challenge.nonce, signature },
        });
        if (!cancelled) { setApiToken(verified.token); setAuthError(null); }
      } catch (error) {
        if (!cancelled) setAuthError(error instanceof Error ? error.message : 'Wallet verification failed');
      }
    })();
    return () => { cancelled = true; };
  }, [walletMode, signer, wallet?.name]);

  return (
    <WalletContext.Provider
      value={{
        connectedAddress,
        connectedProvider,
        apiToken,
        authError,
        openWalletModal: () => setWalletOpen(true),
      }}
    >
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <div className="page-noise" aria-hidden="true" />
      <Header connectedAddress={connectedAddress} onOpenWallet={() => setWalletOpen(true)} />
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
        onClose={() => setWalletOpen(false)}
        onConnect={(address, provider) => {
          setWalletMode('demo');
          setConnectedAddress(address);
          setConnectedProvider(provider);
          setApiToken(null);
        }}
        onOpenRealWallet={() => {
          setWalletMode('real');
          setConnectedAddress(null);
          setApiToken(null);
          attemptedAddress.current = null;
          setWalletOpen(false);
          openCcc();
        }}
        onDisconnect={() => {
          if (walletMode === 'real') disconnectCcc();
          setWalletMode(null);
          setConnectedAddress(null);
          setConnectedProvider(null);
          setApiToken(null);
          attemptedAddress.current = null;
        }}
      />
    </WalletContext.Provider>
  );
}
