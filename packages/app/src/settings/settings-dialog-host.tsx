// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { forwardRef, memo, useImperativeHandle, useState } from 'react';
import { SettingsDialog, type SettingsDialogProps } from './settings-dialog';

export interface SettingsDialogController {
  open(): void;
}

/** Opening settings is local UI state; accepted preferences are App inputs. */
export const SettingsDialogHost = memo(forwardRef<SettingsDialogController, Omit<SettingsDialogProps, 'open' | 'onOpenChange'>>(
  function SettingsDialogHost(props, ref) {
    const [open, setOpen] = useState(false);
    useImperativeHandle(ref, () => ({ open: () => setOpen(true) }), []);
    return <SettingsDialog {...props} open={open} onOpenChange={setOpen} />;
  },
));
