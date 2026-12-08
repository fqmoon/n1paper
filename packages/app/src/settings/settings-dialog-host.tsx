// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { forwardRef, memo, useImperativeHandle, useState } from 'react';
import { SettingsDialog, type SettingsDialogProps } from './settings-dialog';

export interface SettingsDialogController {
  /** `origin` is the entry that opened the dialog; it gets focus back on close. */
  open(origin?: HTMLElement | null): void;
}

/** Opening settings is local UI state; accepted preferences are App inputs. */
export const SettingsDialogHost = memo(forwardRef<SettingsDialogController, Omit<SettingsDialogProps, 'open' | 'onOpenChange' | 'finalFocus'>>(
  function SettingsDialogHost(props, ref) {
    const [open, setOpen] = useState(false);
    const [origin, setOrigin] = useState<HTMLElement | null>(null);
    useImperativeHandle(ref, () => ({
      open: (nextOrigin) => {
        setOrigin(nextOrigin ?? null);
        setOpen(true);
      },
    }), []);
    // A removed entry falls back to the primitive's own resolution rather than
    // focusing a detached node.
    const finalFocus = origin ? () => (origin.isConnected ? origin : null) : undefined;
    return <SettingsDialog {...props} finalFocus={finalFocus} open={open} onOpenChange={setOpen} />;
  },
));
