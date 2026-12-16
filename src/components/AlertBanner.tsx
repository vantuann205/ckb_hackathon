'use client';

import React from 'react';
import { Icon, type IconName } from './Icon';

export type AlertVariant = 'error' | 'warning' | 'success' | 'info';

export interface AlertBannerAction {
  label: string;
  onClick: () => void;
}

interface AlertBannerProps {
  variant: AlertVariant;
  title?: string;
  message: string;
  action?: AlertBannerAction;
  secondaryAction?: AlertBannerAction;
  onDismiss?: () => void;
  compact?: boolean;
  className?: string;
}

const ALERT_ICONS: Record<AlertVariant, IconName> = {
  error: 'alert-circle',
  warning: 'alert-triangle',
  success: 'check-circle',
  info: 'info',
};

/** High-contrast semantic notification banner for inline errors, warnings, and confirmations. */
export function AlertBanner({
  variant,
  title,
  message,
  action,
  secondaryAction,
  onDismiss,
  compact = false,
  className,
}: AlertBannerProps) {
  const classes = [
    'alert-banner',
    `alert-${variant}`,
    compact ? 'is-compact' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={classes}
      role={variant === 'error' || variant === 'warning' ? 'alert' : 'status'}
    >
      <span className="alert-banner-icon" aria-hidden="true">
        <Icon name={ALERT_ICONS[variant]} size={compact ? 16 : 18} />
      </span>
      <div className="alert-banner-body">
        {title && <strong>{title}</strong>}
        <p>{message}</p>
        {(action || secondaryAction) && (
          <div className="alert-banner-actions">
            {action && (
              <button type="button" className="alert-action-btn is-primary" onClick={action.onClick}>
                {action.label}
              </button>
            )}
            {secondaryAction && (
              <button type="button" className="alert-action-btn" onClick={secondaryAction.onClick}>
                {secondaryAction.label}
              </button>
            )}
          </div>
        )}
      </div>
      {onDismiss && (
        <button
          type="button"
          className="alert-dismiss-btn"
          onClick={onDismiss}
          aria-label="Dismiss message"
        >
          <Icon name="close" size={14} />
        </button>
      )}
    </div>
  );
}
