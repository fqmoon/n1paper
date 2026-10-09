// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import type { ReactNode, RefObject } from 'react';

import styles from './toolbar.module.css';

interface LayerPopoverProps {
  actionsRef: RefObject<PopoverPrimitive.Root.Actions | null>;
  children: ReactNode;
  layerName: string;
  open: boolean;
  triggerId: string | null;
  canDelete: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMoveUp(): void;
  onMoveDown(): void;
  enabled: boolean;
  pending: boolean;
  error: string;
  onToggleEnabled(): void;
  onDuplicate(): void;
  onDelete(): void;
  onClearLayer?(): void;
  onOpenChange(open: boolean): void;
}

export function LayerPopover({
  actionsRef,
  children,
  layerName,
  open,
  triggerId,
  canDelete,
  canMoveUp,
  canMoveDown,
  onMoveUp,
  onMoveDown,
  enabled,
  pending,
  error,
  onToggleEnabled,
  onDuplicate,
  onDelete,
  onClearLayer,
  onOpenChange,
}: LayerPopoverProps) {
  return (
    <PopoverPrimitive.Root actionsRef={actionsRef} open={open} triggerId={triggerId} onOpenChange={onOpenChange}>
      {children}
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Positioner className={styles.layerPopoverPositioner} side="left" align="center" sideOffset={12}>
          <PopoverPrimitive.Popup data-slot="layer-popover" className={styles.layerPopover} aria-label={`图层 ${layerName} 面板`}>
            <PopoverPrimitive.Title className={styles.layerPopoverTitle}>图层 {layerName}</PopoverPrimitive.Title>
            <div className={styles.layerPopoverDivider} />
            <button className={styles.layerPopoverAction} type="button" aria-label={enabled ? 'Disable Layer' : 'Enable Layer'} disabled={pending} onClick={onToggleEnabled}>
              {enabled ? 'Disable Layer' : 'Enable Layer'}
            </button>
            <button className={styles.layerPopoverAction} type="button" aria-label="Duplicate Layer" disabled={pending} onClick={onDuplicate}>
              {pending ? 'Duplicating…' : 'Duplicate Layer'}
            </button>
            <button className={styles.layerPopoverAction} type="button" disabled={pending || !canMoveUp} onClick={onMoveUp}>
              上移一层
            </button>
            <button className={styles.layerPopoverAction} type="button" disabled={pending || !canMoveDown} onClick={onMoveDown}>
              下移一层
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
