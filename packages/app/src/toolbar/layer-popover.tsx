// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import { SquarePenIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import styles from './toolbar.module.css';

interface LayerPopoverProps {
  children: ReactNode;
  layerName: string;
  open: boolean;
  triggerId: string | null;
  canDelete: boolean;
  color: string;
  onColorChange(color: string): void;
  onDelete(): void;
  onOpenChange(open: boolean): void;
  onEditShader?(): void;
  onOpenTemplateLibrary?(): void;
}

export function LayerPopover({
  children,
  layerName,
  open,
  triggerId,
  canDelete,
  color,
  onColorChange,
  onDelete,
  onOpenChange,
  onEditShader,
  onOpenTemplateLibrary,
}: LayerPopoverProps) {
  return (
    <PopoverPrimitive.Root open={open} triggerId={triggerId} onOpenChange={onOpenChange}>
      {children}
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Positioner className={styles.layerPopoverPositioner} side="top" align="center" sideOffset={12}>
          <PopoverPrimitive.Popup data-slot="layer-popover" className={styles.layerPopover} aria-label={`图层 ${layerName} 面板`}>
            <PopoverPrimitive.Title className={styles.layerPopoverTitle}>图层 {layerName}</PopoverPrimitive.Title>
            <label className={styles.brushControl}>
              <span>Color</span>
              <input aria-label="Layer Color" type="color" value={color} onChange={(event) => onColorChange(event.currentTarget.value)} />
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
              <button
                className={styles.shaderEditButton}
                type="button"
                aria-label="Edit WGSL"
                title="Edit WGSL"
                onClick={() => {
                  onOpenChange(false);
                  onEditShader?.();
                }}
              >
                <SquarePenIcon size={16} aria-hidden="true" />
              </button>
            </div>
            <div className={styles.layerPopoverDivider} />
            <button
              className={styles.layerPopoverDelete}
              type="button"
              disabled={!canDelete}
              aria-label={`Delete Layer ${layerName}`}
              onClick={onDelete}
            >
              Delete Layer
            </button>
          </PopoverPrimitive.Popup>
        </PopoverPrimitive.Positioner>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
