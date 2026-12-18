'use client';

import React, { useEffect, useState } from 'react';
import { Icon } from './Icon';

interface PhotoGridProps {
  images: string[];
  title: string;
  variant?: 'preview' | 'card' | 'detail';
  onRemove?: (index: number) => void;
}

export function resolveAuctionImages(imageUrl: string | null | undefined, images?: string[]): string[] {
  if (Array.isArray(images) && images.length > 0) return images.slice(0, 10);
  if (!imageUrl || !imageUrl.trim()) return [];
  const trimmed = imageUrl.trim();
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) {
        return parsed.filter((x): x is string => typeof x === 'string' && x.length > 0).slice(0, 10);
      }
    } catch {
      /* Fallback to single URL. */
    }
  }
  return [trimmed];
}

export function PhotoGrid({ images, title, variant = 'detail', onRemove }: PhotoGridProps) {
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);

  useEffect(() => {
    if (lightboxIdx === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxIdx(null);
      if (e.key === 'ArrowRight') setLightboxIdx((i) => (i === null ? null : (i + 1) % images.length));
      if (e.key === 'ArrowLeft') setLightboxIdx((i) => (i === null ? null : (i - 1 + images.length) % images.length));
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxIdx, images.length]);

  if (!images.length) return null;

  const maxVisible = variant === 'detail' ? 5 : 4;
  const visible = images.slice(0, maxVisible);
  const extraCount = Math.max(0, images.length - maxVisible);
  const countClass = `count-${Math.min(visible.length, 5)}`;

  return (
    <>
      <div className={`photo-grid variant-${variant} ${countClass}`}>
        {visible.map((src, idx) => {
          const isLastWithExtra = idx === visible.length - 1 && extraCount > 0;
          return (
            <div key={`${idx}-${src.slice(0, 24)}`} className="photo-grid-tile">
              <button
                type="button"
                className="photo-grid-btn"
                onClick={() => setLightboxIdx(idx)}
                aria-label={`View photo ${idx + 1} of ${images.length}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={src} alt={`${title} photo ${idx + 1}`} />
                {isLastWithExtra && (
                  <span className="photo-grid-more" translate="no">
                    +{extraCount}
                  </span>
                )}
              </button>
              {onRemove && (
                <button
                  type="button"
                  className="photo-grid-remove"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemove(idx);
                  }}
                  aria-label={`Remove photo ${idx + 1}`}
                >
                  <Icon name="close" size={12} />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {lightboxIdx !== null && images[lightboxIdx] && (
        <div
          className="wallet-modal-backdrop photo-lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Product photo gallery"
          onClick={(e) => {
            if (e.target === e.currentTarget) setLightboxIdx(null);
          }}
        >
          <div className="photo-lightbox-card">
            <div className="photo-lightbox-head">
              <strong>
                {title} ({lightboxIdx + 1} / {images.length})
              </strong>
              <button
                type="button"
                className="wallet-close-btn"
                onClick={() => setLightboxIdx(null)}
                aria-label="Close photo gallery"
              >
                <Icon name="close" size={18} />
              </button>
            </div>
            <div className="photo-lightbox-stage">
              {images.length > 1 && (
                <button
                  type="button"
                  className="photo-lightbox-nav is-prev"
                  onClick={() => setLightboxIdx((lightboxIdx - 1 + images.length) % images.length)}
                  aria-label="Previous photo"
                >
                  ‹
                </button>
              )}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={images[lightboxIdx]} alt={`${title} ${lightboxIdx + 1}`} />
              {images.length > 1 && (
                <button
                  type="button"
                  className="photo-lightbox-nav is-next"
                  onClick={() => setLightboxIdx((lightboxIdx + 1) % images.length)}
                  aria-label="Next photo"
                >
                  ›
                </button>
              )}
            </div>
            {images.length > 1 && (
              <div className="photo-lightbox-thumbs">
                {images.map((src, idx) => (
                  <button
                    key={idx}
                    type="button"
                    className={`photo-lightbox-thumb${idx === lightboxIdx ? ' is-active' : ''}`}
                    onClick={() => setLightboxIdx(idx)}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={src} alt={`Thumbnail ${idx + 1}`} />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
