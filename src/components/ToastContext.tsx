'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Icon, type IconName } from './Icon';

export type ToastVariant = 'success' | 'error' | 'warning' | 'info';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  id?: string;
  variant: ToastVariant;
  title: string;
  message?: string;
  action?: ToastAction;
  durationMs?: number;
}

interface ToastItem extends ToastOptions {
  id: string;
  durationMs: number;
}

interface ToastContextValue {
  pushToast: (options: ToastOptions) => string;
  dismissToast: (id: string) => void;
  success: (title: string, message?: string, options?: Partial<ToastOptions>) => string;
  error: (title: string, message?: string, options?: Partial<ToastOptions>) => string;
  warning: (title: string, message?: string, options?: Partial<ToastOptions>) => string;
  info: (title: string, message?: string, options?: Partial<ToastOptions>) => string;
}

const DEFAULT_DURATION: Record<ToastVariant, number> = {
  success: 5000,
  info: 5000,
  warning: 7000,
  error: 9000,
};

const VARIANT_ICON: Record<ToastVariant, IconName> = {
  success: 'check-circle',
  error: 'alert-circle',
  warning: 'alert-triangle',
  info: 'info',
};

const MAX_TOASTS = 4;

const ToastContext = createContext<ToastContextValue>({
  pushToast: () => '',
  dismissToast: () => {},
  success: () => '',
  error: () => '',
  warning: () => '',
  info: () => '',
});

/** Access the global BidLock toast notification center. */
export function useToast(): ToastContextValue {
  return useContext(ToastContext);
}

/** Provides stacked, auto-dismissing semantic toast notifications across all views. */
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());
  const pausedRef = useRef<Set<string>>(new Set());

  const clearTimer = useCallback((id: string) => {
    const existing = timersRef.current.get(id);
    if (existing !== undefined) {
      window.clearTimeout(existing);
      timersRef.current.delete(id);
    }
  }, []);

  const dismissToast = useCallback(
    (id: string) => {
      clearTimer(id);
      pausedRef.current.delete(id);
      setToasts((prev) => prev.filter((item) => item.id !== id));
    },
    [clearTimer],
  );

  const scheduleDismiss = useCallback(
    (id: string, durationMs: number) => {
      clearTimer(id);
      if (durationMs <= 0 || typeof window === 'undefined') return;
      const handle = window.setTimeout(() => {
        if (!pausedRef.current.has(id)) {
          dismissToast(id);
        }
      }, durationMs);
      timersRef.current.set(id, handle);
    },
    [clearTimer, dismissToast],
  );

  useEffect(() => {
    const map = timersRef.current;
    return () => {
      map.forEach((handle) => window.clearTimeout(handle));
      map.clear();
    };
  }, []);

  const pushToast = useCallback(
    (options: ToastOptions) => {
      const id = options.id ?? `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const durationMs = options.durationMs ?? DEFAULT_DURATION[options.variant];
      const next: ToastItem = { ...options, id, durationMs };

      setToasts((prev) => {
        const filtered = prev.filter((item) => item.id !== id);
        const sliced = filtered.slice(-(MAX_TOASTS - 1));
        return [...sliced, next];
      });

      scheduleDismiss(id, durationMs);
      return id;
    },
    [scheduleDismiss],
  );

  const helpers = useMemo<ToastContextValue>(
    () => ({
      pushToast,
      dismissToast,
      success: (title, message, extra) => pushToast({ ...extra, variant: 'success', title, message }),
      error: (title, message, extra) => pushToast({ ...extra, variant: 'error', title, message }),
      warning: (title, message, extra) => pushToast({ ...extra, variant: 'warning', title, message }),
      info: (title, message, extra) => pushToast({ ...extra, variant: 'info', title, message }),
    }),
    [pushToast, dismissToast],
  );

  return (
    <ToastContext.Provider value={helpers}>
      {children}
      <div className="toast-viewport" role="region" aria-label="Notifications" aria-live="polite" translate="no">
        {toasts.map((item) => (
          <div
            key={item.id}
            className={`toast-item toast-${item.variant}`}
            role={item.variant === 'error' || item.variant === 'warning' ? 'alert' : 'status'}
            onMouseEnter={() => {
              pausedRef.current.add(item.id);
              clearTimer(item.id);
            }}
            onMouseLeave={() => {
              pausedRef.current.delete(item.id);
              scheduleDismiss(item.id, Math.min(item.durationMs, 3500));
            }}
          >
            <span className="toast-icon" aria-hidden="true">
              <Icon name={VARIANT_ICON[item.variant]} size={18} />
            </span>
            <div className="toast-copy">
              <strong>{item.title}</strong>
              {item.message && <p>{item.message}</p>}
              {item.action && (
                <button
                  type="button"
                  className="toast-action-btn"
                  onClick={() => {
                    item.action?.onClick();
                    dismissToast(item.id);
                  }}
                >
                  {item.action.label}
                </button>
              )}
            </div>
            <button
              type="button"
              className="toast-close-btn"
              aria-label="Dismiss notification"
              onClick={() => dismissToast(item.id)}
            >
              <Icon name="close" size={15} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
