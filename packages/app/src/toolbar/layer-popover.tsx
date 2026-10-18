// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { ReactNode, RefObject } from 'react';

import { Button } from '@/components/button/Button';
import { InlineFeedback } from '@/components/feedback/Feedback';
import { PopoverContent, PopoverDivider, PopoverHeader, PopoverRoot, PopoverTitle, type PopoverRootActions } from '@/components/popover/Popover';

import styles from './toolbar.module.css';

interface LayerPopoverProps {
  actionsRef: RefObject<PopoverRootActions | null>;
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
  onOpenChange,
}: LayerPopoverProps) {
  return (
    <PopoverRoot actionsRef={actionsRef} open={open} triggerId={triggerId} onOpenChange={onOpenChange}>
      {children}
      <PopoverContent
        layer="tool"
        data-slot="layer-popover"
        className={styles.layerPopover}
        aria-label={`图层 ${layerName} 面板`}
        side="left"
        align="center"
        sideOffset={12}
      >
        <PopoverHeader>
          <PopoverTitle>图层 {layerName}</PopoverTitle>
        </PopoverHeader>
        <PopoverDivider />
        <Button className={styles.layerPopoverAction} variant="action" type="button" aria-label={enabled ? 'Disable Layer' : 'Enable Layer'} disabled={pending} onClick={onToggleEnabled}>
          {enabled ? 'Disable Layer' : 'Enable Layer'}
        </Button>
        <Button className={styles.layerPopoverAction} variant="action" type="button" aria-label="Duplicate Layer" disabled={pending} onClick={onDuplicate}>
          {pending ? 'Duplicating…' : 'Duplicate Layer'}
        </Button>
        <Button className={styles.layerPopoverAction} variant="action" type="button" disabled={pending || !canMoveUp} onClick={onMoveUp}>
          上移一层
        </Button>
        <Button className={styles.layerPopoverAction} variant="action" type="button" disabled={pending || !canMoveDown} onClick={onMoveDown}>
          下移一层
        </Button>
        {error && <InlineFeedback className={styles.layerPopoverError}>{error}</InlineFeedback>}
        <PopoverDivider />
        <Button
          className={styles.layerPopoverAction}
          variant="action"
          data-tone="danger"
          type="button"
          disabled={!canDelete}
          aria-label={`Delete Layer ${layerName}`}
          onClick={onDelete}
        >
          Delete Layer
        </Button>
      </PopoverContent>
    </PopoverRoot>
  );
}
