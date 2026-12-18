'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { api } from '@/lib/backend';
import { CKB_USD_RATE, getCkbUsdRate, setCkbUsdRate } from '@/utils/format';

type MarketQuote = { usd: number; source: string; fetchedAt: string };

const CkbPriceContext = createContext({ rate: CKB_USD_RATE, source: 'fallback' });

export function useCkbPrice() {
  return useContext(CkbPriceContext);
}

export function CkbPriceProvider({ children }: { children: React.ReactNode }) {
  const [rate, setRate] = useState(getCkbUsdRate);
  const [source, setSource] = useState('fallback');

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const quote = await api<MarketQuote>('/api/market');
        if (!active || !(quote.usd > 0)) return;
        setCkbUsdRate(quote.usd);
        setRate(quote.usd);
        setSource(quote.source);
      } catch {
        /* keep last rate */
      }
    };
    void load();
    const timer = window.setInterval(load, 120_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  return (
    <CkbPriceContext.Provider value={{ rate, source }}>
      {children}
    </CkbPriceContext.Provider>
  );
}
