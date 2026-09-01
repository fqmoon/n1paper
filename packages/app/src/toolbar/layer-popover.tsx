// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import type { ReactNode } from 'react';

import styles from './toolbar.module.css';

interface LayerPopoverProps {
  children: ReactNode;
  layerName: string;
  open: boolean;
  triggerId: string | null;
  onOpenChange(open: boolean): void;
}

export function LayerPopover({ children, layerName, open, triggerId, onOpenChange }: LayerPopoverProps) {
  return (
    <PopoverPrimitive.Root open={open} triggerId={triggerId} onOpenChange={onOpenChange}>
      {children}
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Positioner className={styles.layerPopoverPositioner} side="top" align="center" sideOffset={12}>
          <PopoverPrimitive.Popup data-slot="layer-popover" className={styles.layerPopover} aria-label={`图层 ${layerName} 面板`}>
            <PopoverPrimitive.Title className={styles.layerPopoverTitle}>图层 {layerName}</PopoverPrimitive.Title>
            <p className={styles.layerPopoverPlaceholder}>Layer settings</p>
          </PopoverPrimitive.Popup>
        </PopoverPrimitive.Positioner>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
