// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import { SquarePenIcon } from 'lucide-react';
import type { ReactElement } from 'react';

import styles from './toolbar.module.css';

interface BrushPopoverProps {
  children: ReactElement;
  width: number;
  color: string;
  open: boolean;
  onOpenChange(open: boolean): void;
  onWidthChange(width: number): void;
  onColorChange(color: string): void;
  onEditShader(): void;
  onOpenTemplateLibrary?(): void;
}

export function BrushPopover({
  children,
  width,
  color,
  open,
  onOpenChange,
  onWidthChange,
  onColorChange,
  onEditShader,
  onOpenTemplateLibrary,
}: BrushPopoverProps) {
  return (
    <PopoverPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <PopoverPrimitive.Trigger render={children} />
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Positioner className={styles.brushPopoverPositioner} side="top" align="center" sideOffset={12}>
          <PopoverPrimitive.Popup data-slot="brush-popover" className={styles.brushPopover} aria-label="Brush Popover">
            <PopoverPrimitive.Title className={styles.brushPopoverTitle}>画笔设置</PopoverPrimitive.Title>
            <label className={styles.brushControl}>
              <span>Width</span>
              <input
                aria-label="Width"
                type="number"
                min="1"
                max="100"
                step="1"
                value={width}
                onChange={(event) => {
                  const nextWidth = event.currentTarget.valueAsNumber;
                  if (Number.isFinite(nextWidth)) onWidthChange(nextWidth);
                }}
              />
            </label>
            <label className={styles.brushControl}>
              <span>Color</span>
              <input aria-label="Color" type="color" value={color} onChange={(event) => onColorChange(event.currentTarget.value)} />
            </label>
            <div className={styles.shaderActions}>
              <button
                className={styles.shaderTemplateButton}
                type="button"
                onClick={() => {
                  onOpenChange(false);
                  onOpenTemplateLibrary?.();
                }}
              >
                模板库
              </button>
              <button className={styles.shaderEditButton} type="button" aria-label="Edit WGSL" title="Edit WGSL" onClick={onEditShader}>
                <SquarePenIcon size={16} aria-hidden="true" />
              </button>
            </div>
          </PopoverPrimitive.Popup>
        </PopoverPrimitive.Positioner>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
