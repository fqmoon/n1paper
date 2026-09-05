// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import type { ReactElement } from 'react';

import styles from './toolbar.module.css';

interface BrushPopoverProps {
  children: ReactElement;
  layerId: string | null;
  open: boolean;
  onOpenChange(open: boolean): void;
  onEditShader(): void;
}

export function BrushPopover({ children, layerId, open, onOpenChange, onEditShader }: BrushPopoverProps) {
  return (
    <PopoverPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <PopoverPrimitive.Trigger render={children} />
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Positioner className={styles.brushPopoverPositioner} side="top" align="center" sideOffset={12}>
          <PopoverPrimitive.Popup data-slot="brush-popover" className={styles.brushPopover} aria-label="Brush Popover">
            <PopoverPrimitive.Title className={styles.brushPopoverTitle}>画笔设置 · 图层 {layerId ?? '—'}</PopoverPrimitive.Title>
            <label className={styles.brushControl}>
              <span>Mock Width</span>
              <input
                aria-label="Mock Width"
                type="number"
                min="1"
                max="100"
                step="1"
                defaultValue={5}
              />
            </label>
            <label className={styles.brushControl}>
              <span>Color</span>
              <input aria-label="Color" type="color" defaultValue="#000000" />
            </label>
            <button className={styles.shaderEditButton} type="button" onClick={onEditShader} disabled={!layerId}>
              Edit WGSL
            </button>
          </PopoverPrimitive.Popup>
        </PopoverPrimitive.Positioner>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
