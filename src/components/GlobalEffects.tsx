'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

export function GlobalEffects() {
  const pathname = usePathname();

  useEffect(() => {
    const glow = document.querySelector<HTMLElement>('[data-cursor-glow]');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const finePointer = window.matchMedia('(pointer: fine)').matches;

    let onMove: ((event: PointerEvent) => void) | null = null;
    if (glow && finePointer && !reduced) {
      onMove = (event: PointerEvent) => {
        glow.style.setProperty('--pointer-x', `${event.clientX}px`);
        glow.style.setProperty('--pointer-y', `${event.clientY}px`);
      };
      window.addEventListener('pointermove', onMove, { passive: true });
    }

    const reveals = Array.from(document.querySelectorAll<HTMLElement>('[data-reveal]'));
    let observer: IntersectionObserver | null = null;
    let mutationObserver: MutationObserver | null = null;

    const revealElement = (item: HTMLElement) => {
      if (item.classList.contains('is-visible')) return;
      if (reduced || !observer) {
        item.classList.add('is-visible');
        return;
      }
      const rect = item.getBoundingClientRect();
      if (rect.top < window.innerHeight * 0.95) {
        item.classList.add('is-visible');
      } else {
        observer.observe(item);
      }
    };

    if ('IntersectionObserver' in window && !reduced) {
      observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            (entry.target as HTMLElement).classList.add('is-visible');
            observer?.unobserve(entry.target);
          });
        },
        { threshold: 0.08, rootMargin: '0px 0px -32px' }
      );
    }

    reveals.forEach(revealElement);

    if ('MutationObserver' in window) {
      mutationObserver = new MutationObserver(() => {
        document.querySelectorAll<HTMLElement>('[data-reveal]:not(.is-visible)').forEach(revealElement);
      });
      mutationObserver.observe(document.body, { childList: true, subtree: true });
    }

    return () => {
      if (onMove) window.removeEventListener('pointermove', onMove);
      observer?.disconnect();
      mutationObserver?.disconnect();
    };
  }, [pathname]);

  return null;
}
