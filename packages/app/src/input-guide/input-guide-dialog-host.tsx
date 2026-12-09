// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { forwardRef, memo, useState } from 'react';
import { useImperativeHandle } from 'react';

import type { PrimaryPanModifier } from '@/input/canvas-input';

import { InputGuidePanel } from './input-guide-panel';

export interface InputGuideDialogController {
  /** `origin` is the entry that opened the panel; it gets focus back on close. */
  open(origin?: HTMLElement | null): void;
}

export interface InputGuideDialogHostProps {
  /** Read from the same detection the Canvas uses, so the copy matches it. */
  primary: PrimaryPanModifier;
}

/** Opening the panel is local UI state and nothing about it is persisted. */
export const InputGuideDialogHost = memo(forwardRef<InputGuideDialogController, InputGuideDialogHostProps>(
  function InputGuideDialogHost({ primary }, ref) {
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
    return <InputGuidePanel primary={primary} finalFocus={finalFocus} open={open} onOpenChange={setOpen} />;
  },
));
