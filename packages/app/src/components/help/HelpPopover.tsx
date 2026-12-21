// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { CircleHelp } from 'lucide-react';
import type { ReactNode, Ref } from 'react';

import { Button } from '../button/Button';
import { PopoverContent, PopoverDescription, PopoverRoot, PopoverTrigger, type PopoverContentProps } from '../popover/Popover';
import styles from './HelpPopover.module.css';

export interface HelpPopoverProps {
  /** Accessible name of the chip and its popup; business owns the wording. */
  label: string;
  children: ReactNode;
  /**
   * Portal parent. Omit it to join the app-wide overlay stack; pass the owning
   * surface (a Dialog popup, for example) to keep the help inside it and use
   * that surface's local layer instead.
   */
  container?: PopoverContentProps['container'];
  /** Disables the chip and closes help that is already showing. */
  disabled?: boolean;
  /** Optional trigger reference so adjacent text can forward its click to the chip. */
  triggerRef?: Ref<HTMLButtonElement>;
  /** Keeps an outside press from closing help when it targets associated label text. */
  ignoreOutsidePress?: (event: Event) => boolean;
}

/**
 * Help chip for an adjacent control. The trigger and popup stay on the shared
 * Button and Popover, so press, hover, focus, dismissal and stacking keep their
 * public behaviour; this component only owns the chip geometry, the fixed help
 * width and the disabled rule.
 */
export function HelpPopover({ label, children, container, disabled = false, triggerRef, ignoreOutsidePress }: HelpPopoverProps) {
  return (
    <PopoverRoot
      key={String(disabled)}
      onOpenChange={(open, details) => {
        if (open && disabled) details.cancel();
        if (!open && details.reason === 'outside-press' && ignoreOutsidePress?.(details.event)) details.cancel();
      }}
    >
      <PopoverTrigger
        ref={triggerRef}
        render={<Button variant="ghost" size="icon" className={styles.trigger} />}
        aria-label={label}
        disabled={disabled}
        openOnHover
        closeDelay={150}
      >
        <CircleHelp size={16} aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent
        data-slot="help-popover"
        layer={container ? 'local' : 'stack'}
        container={container}
        // The wrapper must not become an extra grid/flex row in its owner.
        portalClassName={container ? styles.portal : undefined}
        positionerClassName={container ? styles.positioner : undefined}
        side="top"
        sideOffset={8}
        className={styles.popup}
        aria-label={label}
      >
        <PopoverDescription>{children}</PopoverDescription>
      </PopoverContent>
    </PopoverRoot>
  );
}
