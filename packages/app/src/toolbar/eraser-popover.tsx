// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';

import { Button } from '@/components/button/Button';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/dialog/AlertDialog';
import { InlineFeedback } from '@/components/feedback/Feedback';
import { PopoverContent, PopoverDivider, PopoverHeader, PopoverRoot, PopoverTitle } from '@/components/popover/Popover';

import type { LayerStripLayer, LayerStripPaper } from './contracts';
import styles from './toolbar.module.css';

interface EraserPopoverProps {
  paper: LayerStripPaper;
  children: ReactNode;
  open: boolean;
  onOpenChange(open: boolean): void;
  canInteract(): boolean;
  triggerRef: RefObject<HTMLButtonElement | null>;
  onBeforeLayerMutation?(): void;
  onClearLayer?(): void;
}

export function EraserPopover({ paper, children, open, onOpenChange, canInteract, triggerRef, onBeforeLayerMutation, onClearLayer }: EraserPopoverProps) {
  const subscribe = useCallback((notify: () => void) => {
    paper.addEventListener('contentchange', notify);
    paper.addEventListener('viewchange', notify);
    return () => {
      paper.removeEventListener('contentchange', notify);
      paper.removeEventListener('viewchange', notify);
    };
  }, [paper]);
  const getSnapshot = useCallback(() => paper.layers.active, [paper]);
  const activeLayer = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const [confirmation, setConfirmation] = useState<{ paper: LayerStripPaper; layer: LayerStripLayer } | null>(null);
  const [error, setError] = useState('');
  const pending = !canInteract();

  useEffect(() => { setError(''); }, [paper, activeLayer]);
  useEffect(() => {
    if (confirmation && (!open || pending || confirmation.paper !== paper || confirmation.layer !== activeLayer
      || !paper.layers.items.includes(confirmation.layer))) setConfirmation(null);
  }, [confirmation, open, pending, paper, activeLayer]);

  const confirmClear = () => {
    if (!confirmation) return;
    setConfirmation(null);
    if (!open || !canInteract() || confirmation.paper !== paper || confirmation.layer !== paper.layers.active
      || !paper.layers.items.includes(confirmation.layer) || !onClearLayer) return;
    setError('');
    try {
      onBeforeLayerMutation?.();
      onClearLayer();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  };

  return <PopoverRoot open={open} onOpenChange={(nextOpen) => {
    // Keep the originating panel while focus moves into its confirmation.
    if (!nextOpen && confirmation) return;
    onOpenChange(nextOpen);
  }}>
    {children}
    <PopoverContent layer="tool" data-slot="eraser-popover" className={styles.layerPopover} aria-label="橡皮擦面板" side="top" align="center" sideOffset={12}>
      <PopoverHeader>
        <PopoverTitle>橡皮擦</PopoverTitle>
      </PopoverHeader>
      <PopoverDivider />
      {onClearLayer && <Button className={styles.layerPopoverAction} variant="action" data-tone="danger" type="button" disabled={pending} onClick={() => {
        if (open && canInteract()) setConfirmation({ paper, layer: paper.layers.active });
      }}>清空图层</Button>}
      {error && <InlineFeedback className={styles.layerPopoverError}>{error}</InlineFeedback>}
    </PopoverContent>
    <AlertDialog open={confirmation !== null} onOpenChange={(nextOpen) => { if (!nextOpen) setConfirmation(null); }}>
      <AlertDialogContent finalFocus={() => triggerRef.current}>
        <AlertDialogHeader>
          <AlertDialogTitle>清空当前图层？</AlertDialogTitle>
          <AlertDialogDescription>将清空当前图层的全部笔画，此操作不可撤销！</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>取消</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={confirmClear}>清空</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </PopoverRoot>;
}
