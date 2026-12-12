// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { HTMLAttributes, ReactNode } from 'react';
import clsx from 'clsx';

import { Button } from '../button/Button';
import './Feedback.css';
import { STATUS_CLASS, STATUS_FADING_CLASS, STATUS_VISIBLE_CLASS } from './feedback-classes';

/** Presentation level of a feedback surface. It never decides business lifetime. */
export type FeedbackTone = 'error' | 'warning' | 'info' | 'success';

function isAlertTone(tone: FeedbackTone): boolean {
  return tone === 'error' || tone === 'warning';
}

export interface InlineFeedbackProps extends HTMLAttributes<HTMLDivElement> {
  /** Defaults to `error`: local validation and operation failures. */
  tone?: FeedbackTone;
}

/** Local feedback next to the control or operation that produced it. */
export function InlineFeedback({ tone = 'error', className, role, ...rest }: InlineFeedbackProps) {
  return (
    <div
      data-slot="inline-feedback"
      data-tone={tone}
      role={role ?? (isAlertTone(tone) ? 'alert' : 'status')}
      className={clsx('ui-inline-feedback', `ui-inline-feedback--${tone}`, className)}
      {...rest}
    />
  );
}

export interface NoticeBaseProps extends HTMLAttributes<HTMLDivElement> {
  /** Defaults to `warning`: area-level warnings, runtime errors and fallbacks. */
  tone?: FeedbackTone;
  /** `floating` keeps the popover shadow over the drawing area; `inline` embeds the message in an existing surface. */
  appearance?: 'floating' | 'inline';
}

/**
 * A notice either dismisses itself with words the owner supplies, or it does not
 * dismiss at all. The public layer has no language, so the words are required as
 * soon as there is a button to put them on.
 */
export type NoticeProps = NoticeBaseProps & (
  | { onDismiss?: undefined; dismissLabel?: undefined; dismissAriaLabel?: undefined }
  | {
    onDismiss(): void;
    /** Visible dismiss text. */
    dismissLabel: string;
    /** Accessible name of the dismiss control. Defaults to `dismissLabel`. */
    dismissAriaLabel?: string;
  }
);

/** One area-level message. The owner decides when it is shown or cleared. */
export function Notice({
  tone = 'warning',
  appearance = 'floating',
  onDismiss,
  dismissLabel,
  dismissAriaLabel,
  className,
  role,
  children,
  ...rest
}: NoticeProps) {
  return (
    <div
      data-slot="notice"
      data-tone={tone}
      role={role ?? (isAlertTone(tone) ? 'alert' : 'status')}
      className={clsx('ui-notice', `ui-notice--${tone}`, appearance === 'inline' && 'ui-notice--inline', className)}
      {...rest}
    >
      <div className="ui-notice-message">{children}</div>
      {onDismiss && (
        <Button variant="ghost" size="stretch"
          type="button"
          className="ui-notice-dismiss"
          aria-label={dismissAriaLabel ?? dismissLabel}
          onClick={onDismiss}
        >
          {dismissLabel}
        </Button>
      )}
    </div>
  );
}

export interface NoticeRegionProps extends HTMLAttributes<HTMLDivElement> {
  /** Accessible name of the region. */
  label?: string;
}

/**
 * Normal-flow stack for area-level messages. Only this container is positioned
 * over the drawing area, so notices never overlap each other.
 */
export function NoticeRegion({ label, className, role, children, ...rest }: NoticeRegionProps) {
  return (
    <div
      data-slot="notice-region"
      role={role ?? (label ? 'region' : undefined)}
      aria-label={label}
      className={clsx('ui-notice-region', className)}
      {...rest}
    >
      {children}
    </div>
  );
}

export interface StatusProps extends HTMLAttributes<HTMLDivElement> {
  /** Defaults to no tone: neutral persistence feedback. */
  tone?: FeedbackTone;
  /** Inline text for a surrounding surface; defaults to a standalone card. */
  appearance?: 'card' | 'inline';
  visible?: boolean;
  fading?: boolean;
}

/** Short-lived operation status (save, load, apply). */
export function Status({ tone, appearance = 'card', visible = false, fading = false, className, role = 'status', children, ...rest }: StatusProps) {
  return (
    <div
      data-tone={tone}
      role={role}
      aria-live="polite"
      className={clsx(
        STATUS_CLASS,
        appearance === 'inline' && `${STATUS_CLASS}--inline`,
        visible && STATUS_VISIBLE_CLASS,
        fading && STATUS_FADING_CLASS,
        tone && `${STATUS_CLASS}--${tone}`,
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
}

export interface BlockingFeedbackProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  /** Defaults to `error`: terminal failures that block the whole surface. */
  tone?: FeedbackTone;
  title?: ReactNode;
}

/** Terminal feedback that covers the application instead of the drawing area. */
export function BlockingFeedback({ tone = 'error', title, className, role = 'alert', children, ...rest }: BlockingFeedbackProps) {
  return (
    <div
      data-slot="blocking-feedback"
      data-tone={tone}
      role={role}
      className={clsx('ui-blocking-feedback', className)}
      {...rest}
    >
      {title != null && <strong className="ui-blocking-feedback-title">{title}</strong>}
      <div className="ui-blocking-feedback-body">{children}</div>
    </div>
  );
}
