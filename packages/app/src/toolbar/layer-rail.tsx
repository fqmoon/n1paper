// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import { hexToU32RGBA } from 'n1paper';
import { Link2, Unlink2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';

import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/dialog/AlertDialog';

import { LayerPopover } from './layer-popover';
import styles from './toolbar.module.css';

type PaperEventType = 'contentchange' | 'viewchange';

/** The part of the SDK Paper contract needed by the LayerRail. */
export interface LayerStripLayer {
  readonly id: string;
  readonly enabled: boolean;
  setEnabled(enabled: boolean): void;
  getColor(): number;
  setColor(color: number): void;
}

export interface LayerStripPaper {
  readonly viewLinked: boolean;
  setViewLinked(linked: boolean): void;
  readonly layers: {
    readonly items: readonly LayerStripLayer[];
    readonly active: LayerStripLayer;
    add(index?: number): LayerStripLayer;
    duplicate(layer: LayerStripLayer, index?: number): Promise<LayerStripLayer>;
    remove(layer: LayerStripLayer): void;
    move(layer: LayerStripLayer, index: number): boolean;
    activate(layer: LayerStripLayer): void;
  };
  addEventListener(type: PaperEventType, listener: () => void): void;
  removeEventListener(type: PaperEventType, listener: () => void): void;
}

function layerColorToHex(color: number): string {
  return `#${color.toString(16).padStart(8, '0')}`;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface LayerStripProps {
  paper: LayerStripPaper;
  popoverOpen: boolean;
  onPopoverOpenChange(open: boolean): void;
  onBeforeLayerMutation?(): void;
  onClearLayer?(): void;
  onEditShader?(): void;
  onOpenTemplateLibrary?(): void;
}

export function LayerRail({ paper, popoverOpen, onPopoverOpenChange, onBeforeLayerMutation, onClearLayer, onEditShader, onOpenTemplateLibrary }: LayerStripProps) {
  const popoverActionsRef = useRef<PopoverPrimitive.Root.Actions | null>(null);
  const activeButtonRef = useRef<HTMLButtonElement>(null);
  const duplicateRef = useRef(false);
  const [duplicating, setDuplicating] = useState(false);
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState<{ action: 'delete' | 'clear'; paper: LayerStripPaper; layer: LayerStripLayer } | null>(null);

  const subscribe = useCallback((onStoreChange: () => void) => {
    paper.addEventListener('contentchange', onStoreChange);
    paper.addEventListener('viewchange', onStoreChange);
    return () => {
      paper.removeEventListener('contentchange', onStoreChange);
      paper.removeEventListener('viewchange', onStoreChange);
    };
  }, [paper]);
  const getSnapshot = useCallback(() => JSON.stringify({
    viewLinked: paper.viewLinked,
    layers: paper.layers.items.map((layer) => [layer.id, layer.enabled]),
    activeId: paper.layers.active.id,
    activeColor: paper.layers.active.getColor(),
  }), [paper]);
  useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const layers = paper.layers.items;
  const activeLayer = paper.layers.active;
  const activeLayerIndex = layers.indexOf(activeLayer);
  const activeLayerName = String(activeLayerIndex + 1);
  const triggerId = `layer-popover-trigger-${activeLayer.id}`;
  const linkLabel = paper.viewLinked ? 'Link' : 'Unlink';

  useEffect(() => {
    activeButtonRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeLayer, activeLayerIndex]);

  useEffect(() => {
    setError('');
  }, [paper]);

  const runMutation = (operation: () => void): boolean => {
    if (duplicateRef.current) return false;
    setError('');
    try {
      onBeforeLayerMutation?.();
      operation();
      return true;
    } catch (caught) {
      setError(describeError(caught));
      return false;
    }
  };

  const addLayer = () => {
    runMutation(() => {
      const layer = paper.layers.add();
      onPopoverOpenChange(false);
      paper.layers.activate(layer);
    });
  };

  useEffect(() => {
    if (confirmation && (confirmation.paper !== paper || confirmation.layer !== activeLayer || !layers.includes(confirmation.layer))) {
      setConfirmation(null);
    }
  }, [confirmation, paper, activeLayer, layers]);

  const confirmLayerAction = () => {
    if (!confirmation) return;
    setConfirmation(null);
    if (confirmation.paper !== paper || paper.layers.active !== confirmation.layer
      || !paper.layers.items.includes(confirmation.layer) || duplicateRef.current) return;
    if (confirmation.action === 'clear') {
      if (onClearLayer) runMutation(onClearLayer);
      return;
    }
    if (paper.layers.items.length <= 1) return;
    runMutation(() => {
      // Commit the closed state before forcing unmount; finish both before the next paint.
      flushSync(() => {
        paper.layers.remove(confirmation.layer);
        onPopoverOpenChange(false);
      });
      flushSync(() => popoverActionsRef.current?.unmount());
    });
  };

  const duplicateActiveLayer = async () => {
    if (duplicateRef.current) return;
    duplicateRef.current = true;
    setDuplicating(true);
    setError('');
    try {
      onBeforeLayerMutation?.();
      await paper.layers.duplicate(activeLayer);
      onPopoverOpenChange(false);
    } catch (caught) {
      setError(describeError(caught));
    } finally {
      duplicateRef.current = false;
      setDuplicating(false);
    }
  };

  const moveActiveLayer = (delta: number) => {
    const index = paper.layers.items.indexOf(activeLayer);
    const targetIndex = index + delta;
    if (index < 0 || targetIndex < 0 || targetIndex >= paper.layers.items.length) return;
    runMutation(() => paper.layers.move(activeLayer, targetIndex));
  };

  return (
    <LayerPopover
      actionsRef={popoverActionsRef}
      layerName={activeLayerName}
      open={popoverOpen}
      triggerId={popoverOpen ? triggerId : null}
      canDelete={layers.length > 1 && !duplicating}
      canMoveUp={activeLayerIndex > 0}
      canMoveDown={activeLayerIndex < layers.length - 1}
      onMoveUp={() => moveActiveLayer(-1)}
      onMoveDown={() => moveActiveLayer(1)}
      enabled={activeLayer.enabled}
      pending={duplicating}
      error={error}
      color={layerColorToHex(activeLayer.getColor())}
      onColorChange={(color) => runMutation(() => activeLayer.setColor(hexToU32RGBA(color)))}
      onToggleEnabled={() => runMutation(() => activeLayer.setEnabled(!activeLayer.enabled))}
      onDuplicate={() => { void duplicateActiveLayer(); }}
      onDelete={() => { if (layers.length > 1 && !duplicateRef.current) setConfirmation({ action: 'delete', paper, layer: activeLayer }); }}
      onClearLayer={onClearLayer ? () => { if (!duplicateRef.current) setConfirmation({ action: 'clear', paper, layer: activeLayer }); } : undefined}
      onOpenChange={(open) => {
        // Focus moves into the confirmation without dismissing its originating panel.
        if (!open && confirmation) return;
        onPopoverOpenChange(open);
      }}
      onEditShader={onEditShader}
      onOpenTemplateLibrary={onOpenTemplateLibrary}
    >
      <div className={styles.layerRail} role="group" aria-label="图层列表">
        <button
          className={styles.layerLinkButton}
          type="button"
          aria-label={linkLabel}
          aria-pressed={paper.viewLinked}
          title={linkLabel}
          onClick={() => runMutation(() => paper.setViewLinked(!paper.viewLinked))}
        >
          {paper.viewLinked
            ? <Link2 size={20} strokeWidth={2.25} aria-hidden="true" />
            : <Unlink2 size={20} strokeWidth={2.25} aria-hidden="true" />}
        </button>
        <div className={styles.layerLinkDivider} aria-hidden="true" />
        <div className={styles.layerScrollArea}>
          {layers.map((layer, index) => {
            const displayIndex = index + 1;
            const isActive = layer === activeLayer;
            const className = `${styles.layerButton} ${isActive ? styles.layerActive : ''} ${!layer.enabled ? styles.layerDisabled : ''}`;
            const label = `图层 ${displayIndex}${layer.enabled ? '' : '（已禁用）'}`;
            const button = <PopoverPrimitive.Trigger
              id={`layer-popover-trigger-${layer.id}`}
              ref={isActive ? activeButtonRef : undefined}
              className={className}
              type="button"
              aria-pressed={isActive}
              aria-label={label}
              onClick={(event) => {
                if (isActive) return;
                event.preventBaseUIHandler();
                runMutation(() => {
                  onPopoverOpenChange(false);
                  paper.layers.activate(layer);
                });
              }}
            >
              <span className={styles.layerIndex}>{displayIndex}</span>
            </PopoverPrimitive.Trigger>;
            return <div key={layer.id} className={styles.layerItem} data-layer-id={layer.id}>
              {button}
            </div>;
          })}
          <button className={styles.addLayerButton} type="button" aria-label="添加图层" disabled={duplicating} onClick={addLayer}>+</button>
        </div>
        {error && !popoverOpen && <span className={styles.layerActionError} role="alert">{error}</span>}
      </div>
      <AlertDialog open={confirmation !== null} onOpenChange={(open) => { if (!open) setConfirmation(null); }}>
        <AlertDialogContent finalFocus={() => activeButtonRef.current}>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmation?.action === 'delete' ? '删除当前图层？' : '清空当前图层？'}</AlertDialogTitle>
            <AlertDialogDescription>{confirmation?.action === 'delete' ? '此操作不可撤销！' : '将清空当前图层的全部笔画，此操作不可撤销！'}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={confirmLayerAction}>{confirmation?.action === 'delete' ? '删除' : '清空'}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </LayerPopover>
  );
}
