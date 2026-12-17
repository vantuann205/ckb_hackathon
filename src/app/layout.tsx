import type { Metadata } from 'next';
import '@fontsource-variable/instrument-sans/wght.css';
import '@fontsource-variable/newsreader/wght.css';
import '@fontsource-variable/newsreader/wght-italic.css';
import '../styles/editorial.css';
import '../styles/bidlock.css';
import { ThemeScript } from '@/components/ThemeScript';
import { AppShell } from '@/components/AppShell';

export const metadata: Metadata = {
  metadataBase: new URL('https://bidlock.dpaii.id.vn'),
  title: 'BidLock — Real-Time Fiber Hold-Invoice Auctions on CKB',
  description:
    'Live Web3 auction rooms powered by Fiber Network Hold Invoices and settled cleanly on Nervos CKB L1. Zero L1 gas per bid and instant outbid refunds.',
  openGraph: {
    title: 'BidLock — Real-Time Fiber Hold-Invoice Auctions on CKB',
    description:
      'Live Web3 auction rooms powered by Fiber Network Hold Invoices and settled cleanly on Nervos CKB L1. Zero L1 gas per bid and instant outbid refunds.',
    url: 'https://bidlock.dpaii.id.vn',
    siteName: 'BidLock',
  },
  icons: {
    icon: '/favicon.svg',
  },
  manifest: '/site.webmanifest',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning>
      <head>
        <ThemeScript />
        <link rel="modulepreload" href="/vendor/fiber-js.mjs" />
        <link rel="dns-prefetch" href="https://testnet.ckbapp.dev" />
        <link rel="dns-prefetch" href="https://fiber-node-railway-production.up.railway.app" />
        <meta name="theme-color" content="#f5f0e8" media="(prefers-color-scheme: light)" />
        <meta name="theme-color" content="#111016" media="(prefers-color-scheme: dark)" />
      </head>
      <body id="top">
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
