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
  enabled: boolean;
  pending: boolean;
  error: string;
  color: string;
  onColorChange(color: string): void;
  onToggleEnabled(): void;
  onDuplicate(): void;
  onDelete(): void;
  onClearLayer?(): void;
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
  enabled,
  pending,
  error,
  color,
  onColorChange,
  onToggleEnabled,
  onDuplicate,
  onDelete,
  onClearLayer,
  onOpenChange,
  onEditShader,
  onOpenTemplateLibrary,
}: LayerPopoverProps) {
  return (
    <PopoverPrimitive.Root open={open} triggerId={triggerId} onOpenChange={onOpenChange}>
      {children}
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Positioner className={styles.layerPopoverPositioner} side="left" align="center" sideOffset={12}>
          <PopoverPrimitive.Popup data-slot="layer-popover" className={styles.layerPopover} aria-label={`图层 ${layerName} 面板`}>
            <PopoverPrimitive.Title className={styles.layerPopoverTitle}>图层 {layerName}</PopoverPrimitive.Title>
            <label className={styles.brushControl}>
              <span>Color</span>
              <input aria-label="Layer Color" type="color" value={color} disabled={pending} onChange={(event) => onColorChange(event.currentTarget.value)} />
            </label>
            <div className={styles.shaderActions}>
              <button
                className={styles.shaderTemplateButton}
                type="button"
                disabled={pending}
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
                disabled={pending}
                onClick={() => {
                  onOpenChange(false);
                  onEditShader?.();
                }}
              >
                <SquarePenIcon size={16} aria-hidden="true" />
              </button>
            </div>
            <div className={styles.layerPopoverDivider} />
            <button className={styles.layerPopoverAction} type="button" aria-label={enabled ? 'Disable Layer' : 'Enable Layer'} disabled={pending} onClick={onToggleEnabled}>
              {enabled ? 'Disable Layer' : 'Enable Layer'}
            </button>
            <button className={styles.layerPopoverAction} type="button" aria-label="Duplicate Layer" disabled={pending} onClick={onDuplicate}>
              {pending ? 'Duplicating…' : 'Duplicate Layer'}
            </button>
            {error && <div className={styles.layerPopoverError} role="alert">{error}</div>}
            <div className={styles.layerPopoverDivider} />
            {onClearLayer && <button
              className={styles.layerPopoverDelete}
              type="button"
              disabled={pending}
              onClick={onClearLayer}
            >
              清空图层
            </button>}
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
