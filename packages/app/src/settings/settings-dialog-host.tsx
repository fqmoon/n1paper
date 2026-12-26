// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { forwardRef, memo, useImperativeHandle, useRef, useState } from 'react';
import { readStorageStatus, requestPersistentStorage, type PersistentStorageStatus, type StorageStatus } from '../storage/persistent-storage';
import { SettingsDialog, type SettingsDialogProps } from './settings-dialog';

export interface SettingsDialogController {
  /** `origin` is the entry that opened the dialog; it gets focus back on close. */
  open(origin?: HTMLElement | null): void;
}

/** Opening settings is local UI state; accepted preferences are App inputs. */
export const SettingsDialogHost = memo(forwardRef<SettingsDialogController, Omit<SettingsDialogProps, 'open' | 'onOpenChange' | 'finalFocus' | 'storageStatus' | 'onGrantStorage'>>(
  function SettingsDialogHost(props, ref) {
    const [open, setOpen] = useState(false);
    const [origin, setOrigin] = useState<HTMLElement | null>(null);
    // The storage readout describes the browser as it is now: a grant can be
    // revoked outside the App, so each open re-reads instead of caching.
    const [storageStatus, setStorageStatus] = useState<StorageStatus | null>(null);
    // Overlapping reads are possible (reopen while a grant is running); only the
    // latest one may write, or an older answer would overwrite a newer state.
    const storageReadRef = useRef(0);
    const refreshStorageStatus = async () => {
      const read = storageReadRef.current += 1;
      const status = await readStorageStatus();
      if (storageReadRef.current === read) setStorageStatus(status);
    };
    useImperativeHandle(ref, () => ({
      open: (nextOrigin) => {
        setOrigin(nextOrigin ?? null);
        setStorageStatus(null);
        setOpen(true);
        void refreshStorageStatus();
      },
    }), []);
    // The button asks once and then re-reads: the browser decides either way,
    // and the readout must show what it decided rather than what was requested.
    const onGrantStorage = async (): Promise<PersistentStorageStatus> => {
      const result = await requestPersistentStorage();
      await refreshStorageStatus();
      return result;
    };
    // A removed entry falls back to the primitive's own resolution rather than
    // focusing a detached node.
    const finalFocus = origin ? () => (origin.isConnected ? origin : null) : undefined;
    return <SettingsDialog {...props} storageStatus={storageStatus} onGrantStorage={onGrantStorage} finalFocus={finalFocus} open={open} onOpenChange={setOpen} />;
  },
));
