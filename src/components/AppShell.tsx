'use client';

import React, { createContext, useContext, useState } from 'react';
import { Header } from './Header';
import { NetworkBanner } from './NetworkBanner';
import { Footer } from './Footer';
import { WalletModal } from './WalletModal';
import { GlobalEffects } from './GlobalEffects';

interface WalletContextValue {
  connectedAddress: string | null;
  connectedProvider: string | null;
  openWalletModal: () => void;
}

const WalletContext = createContext<WalletContextValue>({
  connectedAddress: null,
  connectedProvider: null,
  openWalletModal: () => {},
});

export function useWallet() {
  return useContext(WalletContext);
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const [walletOpen, setWalletOpen] = useState(false);
  const [connectedAddress, setConnectedAddress] = useState<string | null>(null);
  const [connectedProvider, setConnectedProvider] = useState<string | null>(null);

  return (
    <WalletContext.Provider
      value={{
        connectedAddress,
        connectedProvider,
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
          setConnectedAddress(address);
          setConnectedProvider(provider);
        }}
        onDisconnect={() => {
          setConnectedAddress(null);
          setConnectedProvider(null);
        }}
      />
    </WalletContext.Provider>
  );
}
