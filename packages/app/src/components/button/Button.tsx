// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Button as ButtonPrimitive } from '@base-ui/react/button';
import clsx from 'clsx';
import { useEffect, useState } from 'react';

import styles from './Button.module.css';

type ButtonVariant = 'default' | 'ghost' | 'outline' | 'destructive' | 'action' | 'neutral' | 'card' | 'indicator' | 'disclosure';
type ButtonSize = 'default' | 'icon' | 'stretch';

interface ButtonProps extends ButtonPrimitive.Props {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /**
   * Controlled temporary press feedback for a composite control that owns the
   * gesture itself. Omit it to keep Button's own pointer and keyboard feedback.
   */
  pressing?: boolean;
}

function Button({
  className, variant = 'default', size = 'default', disabled = false, pressing: controlledPressing,
  onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onPointerLeave,
  onLostPointerCapture, onKeyDown, onKeyUp, onBlur, ...props
}: ButtonProps) {
  // Visual feedback only: native click, focus and scrolling remain with Base UI.
  const [pressing, setPressing] = useState(false);
  useEffect(() => { if (disabled) setPressing(false); }, [disabled]);

  return (
    <ButtonPrimitive
      data-slot="button"
      data-pressing={(controlledPressing ?? pressing) && !disabled ? '' : undefined}
      className={clsx(styles.root, styles[variant], styles[`size-${size}`], className)}
      {...props}
      disabled={disabled}
      onPointerDown={(event) => {
        if (!disabled && event.isPrimary && event.button === 0) setPressing(true);
        onPointerDown?.(event);
      }}
      onPointerMove={(event) => {
        if (pressing && event.isPrimary) {
          // Hit testing includes any transparent extension of the button surface.
          const hit = event.currentTarget.ownerDocument.elementFromPoint(event.clientX, event.clientY);
          if (!hit || !event.currentTarget.contains(hit)) setPressing(false);
        }
        onPointerMove?.(event);
      }}
      onPointerUp={(event) => {
        if (event.isPrimary) setPressing(false);
        onPointerUp?.(event);
      }}
      onPointerCancel={(event) => {
        if (event.isPrimary) setPressing(false);
        onPointerCancel?.(event);
      }}
      onPointerLeave={(event) => {
        if (event.isPrimary) setPressing(false);
        onPointerLeave?.(event);
      }}
      onLostPointerCapture={(event) => {
        setPressing(false);
        onLostPointerCapture?.(event);
      }}
      onKeyDown={(event) => {
        if (!disabled && (event.key === ' ' || event.key === 'Enter')) setPressing(true);
        onKeyDown?.(event);
      }}
      onKeyUp={(event) => {
        if (event.key === ' ' || event.key === 'Enter') setPressing(false);
        onKeyUp?.(event);
      }}
      onBlur={(event) => {
        setPressing(false);
        onBlur?.(event);
      }}
    />
  );
}

export { Button };
export type { ButtonProps, ButtonSize, ButtonVariant };
