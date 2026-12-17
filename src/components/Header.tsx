'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { BidLockMark } from './BidLockMark';
import { Icon } from './Icon';
import { useFiberBrowserNode } from './FiberBrowserNodeContext';
import { formatCkb, shortenHash } from '@/utils/format';

interface HeaderProps {
  connectedAddress: string | null;
  signingIn?: boolean;
  hasAuthError?: boolean;
  onOpenWallet: () => void;
}

export function Header({ connectedAddress, signingIn, hasAuthError, onOpenWallet }: HeaderProps) {
  const pathname = usePathname();
  const { nodeState, availableL2Ckb } = useFiberBrowserNode();
  const [menuOpen, setMenuOpen] = useState(false);
  const [isDark, setIsDark] = useState(false);

  const isLanding = pathname === '/';

  const navItems = isLanding
    ? [
        { label: 'Overview', href: '#top' },
        { label: 'Architecture', href: '#architecture' },
        { label: 'Roadmap', href: '#roadmap' },
        { label: 'Economics', href: '#economics' },
      ]
    : [
        { label: 'Rooms', href: '/rooms' },
        { label: 'Create Room', href: '/create' },
        { label: 'Host Studio', href: '/dashboard' },
        { label: 'Funds', href: '/funds' },
        { label: 'Overview', href: '/' },
      ];

  useEffect(() => {
    const syncThemeState = () => {
      const dark = document.documentElement.dataset.theme === 'dark';
      setIsDark(dark);
    };
    syncThemeState();
  }, []);

  useEffect(() => {
    setMenuOpen(false);
    document.body.classList.remove('nav-locked');
  }, [pathname]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && menuOpen) {
        setMenuOpen(false);
        document.body.classList.remove('nav-locked');
      }
    };
    const onResize = () => {
      if (window.innerWidth > 820 && menuOpen) {
        setMenuOpen(false);
        document.body.classList.remove('nav-locked');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize, { passive: true });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
    };
  }, [menuOpen]);

  const toggleTheme = () => {
    const nextDark = document.documentElement.dataset.theme !== 'dark';
    const nextTheme = nextDark ? 'dark' : 'light';
    document.documentElement.dataset.theme = nextTheme;
    setIsDark(nextDark);
    try {
      localStorage.setItem('bidlock-theme', nextTheme);
    } catch {}
    document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
      meta.setAttribute('content', nextDark ? '#111016' : '#f5f0e8');
    });
  };

  const toggleMenu = () => {
    const next = !menuOpen;
    setMenuOpen(next);
    if (next) {
      document.body.classList.add('nav-locked');
    } else {
      document.body.classList.remove('nav-locked');
    }
  };

  const isRouteActive = (href: string) =>
    href === '/rooms'
      ? pathname.startsWith('/rooms')
      : href === '/create' || href === '/dashboard' || href === '/funds'
        ? pathname === href
        : false;

  return (
    <header className={`site-header${menuOpen ? ' menu-open' : ''}`} data-header>
      <div className="header-inner shell">
        <Link className="brand" href="/">
          <span className="brand-mark-wrap" aria-hidden="true">
            <BidLockMark size={38} />
          </span>
          <span className="brand-copy">
            <strong>BidLock</strong>
            <small>Fiber Auction Protocol</small>
          </span>
        </Link>

        <nav className="desktop-nav" aria-label="Primary navigation">
          {navItems.map((item) => {
            const active = isRouteActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={active ? 'is-active' : undefined}
                aria-current={active ? 'page' : undefined}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="header-actions">
          <button
            className="theme-toggle"
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            aria-pressed={isDark}
            title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
          >
            <span className="theme-icon">
              <Icon name={isDark ? 'sun' : 'moon'} size={17} />
            </span>
          </button>

          {isLanding ? (
            <Link className="header-cta" href="/rooms">
              Launch App
              <Icon name="arrow-right" size={16} />
            </Link>
          ) : (
            <button className="header-cta" type="button" onClick={onOpenWallet}>
              {signingIn ? (
                <>
                  Signing...
                  <Icon name="wallet" size={16} />
                </>
              ) : hasAuthError ? (
                <>
                  Retry Sign-In
                  <Icon name="wallet" size={16} />
                </>
              ) : connectedAddress ? (
                <>
                  <span
                    className={`wallet-dot${
                      nodeState === 'error'
                        ? ' is-error'
                        : nodeState === 'ready' && availableL2Ckb === 0
                          ? ' is-warn'
                          : ''
                    }`}
                    aria-hidden="true"
                  />
                  <span>{shortenHash(connectedAddress, 6, 4)}</span>
                  {nodeState === 'error' ? (
                    <span className="l2-balance-pill is-error" translate="no">
                      Node Error
                    </span>
                  ) : nodeState === 'ready' ? (
                    <span
                      className={`l2-balance-pill${availableL2Ckb === 0 ? ' is-warn' : ''}`}
                      translate="no"
                    >
                      L2: {formatCkb(availableL2Ckb)}
                    </span>
                  ) : null}
                </>
              ) : (
                <>
                  Connect Wallet
                  <Icon name="wallet" size={16} />
                </>
              )}
            </button>
          )}
        </div>

        <button
          className="nav-toggle"
          type="button"
          onClick={toggleMenu}
          aria-label={menuOpen ? 'Close navigation' : 'Open navigation'}
          aria-expanded={menuOpen}
          aria-controls="mobile-nav"
        >
          <span className={menuOpen ? 'nav-close-active' : 'nav-open-active'}>
            <Icon name={menuOpen ? 'close' : 'menu'} />
          </span>
        </button>
      </div>

      <nav className="mobile-nav" id="mobile-nav" aria-label="Mobile navigation" hidden={!menuOpen}>
        <div className="shell">
          {navItems.map((item, index) => {
            const active = isRouteActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={active ? 'is-active' : undefined}
                aria-current={active ? 'page' : undefined}
                onClick={() => setMenuOpen(false)}
              >
                <span>0{index + 1}</span>
                {item.label}
              </Link>
            );
          })}
          {isLanding ? (
            <Link href="/rooms" className="mobile-contact" onClick={() => setMenuOpen(false)}>
              Launch BidLock App
              <Icon name="arrow-right" size={18} />
            </Link>
          ) : (
            <button
              type="button"
              className="mobile-contact"
              onClick={() => {
                setMenuOpen(false);
                onOpenWallet();
              }}
            >
              {signingIn
                ? 'Signing...'
                : hasAuthError
                  ? 'Retry Sign-In'
                  : connectedAddress
                    ? `Connected: ${shortenHash(connectedAddress, 6, 4)}`
                    : 'Connect CKB / Fiber Wallet'}
              <Icon name="wallet" size={18} />
            </button>
          )}
        </div>
      </nav>
    </header>
  );
}
