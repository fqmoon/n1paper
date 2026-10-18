// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { flushSync } from 'react-dom';

import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/dialog/AlertDialog';
import type { PopoverRootActions } from '@/components/popover/Popover';

import type { LayerStripLayer, LayerStripPaper } from './contracts';
import { LayerPopover } from './layer-popover';
import type { LayerActions } from './use-layer-actions';

interface LayerMenuProps {
  actions: LayerActions;
  target: LayerStripLayer;
  open: boolean;
  triggerId: string;
  triggerRef: RefObject<HTMLButtonElement | null>;
  onOpenChange(open: boolean): void;
  children: ReactNode;
}

/** The same menu and delete confirmation for an explicit Layer in either container. */
export function LayerMenu({ actions, target, open, triggerId, triggerRef, onOpenChange, children }: LayerMenuProps) {
  const { paper, duplicating, error } = actions;
  const popoverActionsRef = useRef<PopoverRootActions | null>(null);
  const [confirmation, setConfirmation] = useState<{ paper: LayerStripPaper; layer: LayerStripLayer } | null>(null);
  const currentRef = useRef({ paper, target, open });
  useLayoutEffect(() => {
    currentRef.current = { paper, target, open };
    return () => { currentRef.current.open = false; };
  }, [paper, target, open]);
  const layers = paper.layers.items;
  const index = layers.indexOf(target);
  const valid = index >= 0;
  const confirmationValid = confirmation !== null && confirmation.paper === paper
    && confirmation.layer === target && valid && open;

  useEffect(() => {
    if (confirmation && !confirmationValid) setConfirmation(null);
    if (open && !valid) onOpenChange(false);
  }, [confirmation, confirmationValid, open, valid, onOpenChange]);

  const duplicate = async () => {
    const origin = currentRef.current;
    const copy = await actions.duplicate(target);
    if (!copy) return;
    const current = currentRef.current;
    if (current.paper === paper && current.open
      && (current === origin || current.target === copy)) onOpenChange(false);
  };
  const confirmDelete = () => {
    setConfirmation(null);
    if (!confirmationValid || !actions.isCurrent(target)) return;
    let removed = false;
    // Close before removing the anchor, then finish the exit before the next paint.
    flushSync(() => {
      removed = actions.remove(target);
      if (removed) onOpenChange(false);
    });
    if (removed) flushSync(() => popoverActionsRef.current?.unmount());
  };

  return <LayerPopover
    actionsRef={popoverActionsRef}
    layerName={String(index + 1)}
    open={open && valid}
    triggerId={open && valid ? triggerId : null}
    enabled={valid && target.enabled}
    pending={duplicating || !actions.isCurrent(target)}
    error={error}
    canDelete={valid && layers.length > 1 && !duplicating && actions.isCurrent(target)}
    canMoveUp={index > 0}
    canMoveDown={valid && index < layers.length - 1}
    onMoveUp={() => actions.move(target, -1)}
    onMoveDown={() => actions.move(target, 1)}
    onToggleEnabled={() => actions.toggleEnabled(target)}
    onDuplicate={() => { void duplicate(); }}
    onDelete={() => {
      if (layers.length > 1 && !duplicating && actions.isCurrent(target)) setConfirmation({ paper, layer: target });
    }}
    onOpenChange={(next) => {
      if (!next && confirmationValid) return;
      onOpenChange(next);
    }}
  >
    {children}
    <AlertDialog open={confirmationValid} onOpenChange={(next) => { if (!next) setConfirmation(null); }}>
      <AlertDialogContent finalFocus={() => triggerRef.current}>
        <AlertDialogHeader>
          <AlertDialogTitle>{target === paper.layers.active ? '删除当前图层？' : `删除图层 ${index + 1}？`}</AlertDialogTitle>
          <AlertDialogDescription>此操作不可撤销！</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel />
          <AlertDialogAction variant="destructive" onClick={confirmDelete} />
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </LayerPopover>;
}
