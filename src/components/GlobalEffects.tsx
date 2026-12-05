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
      reveals.forEach((item) => {
        const rect = item.getBoundingClientRect();
        if (rect.top < window.innerHeight * 0.95) {
          item.classList.add('is-visible');
        } else {
          observer?.observe(item);
        }
      });
    } else {
      reveals.forEach((item) => item.classList.add('is-visible'));
    }

    return () => {
      if (onMove) window.removeEventListener('pointermove', onMove);
      observer?.disconnect();
    };
  }, [pathname]);

  return null;
}
