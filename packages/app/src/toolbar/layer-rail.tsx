// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import { hexToU32RGBA } from 'n1paper';
import { Link2, Unlink2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type * as React from 'react';
import { flushSync } from 'react-dom';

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

interface DragSession {
  pointerId?: number;
  touchId?: number;
  layerId: string;
  startX: number;
  startY: number;
  mode: 'pointer-pending' | 'pointer-dragging' | 'touch-pending' | 'touch-dragging';
}

interface DropSlot { layerId: string; after: boolean }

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
  const scrollerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragSession | null>(null);
  const cleanupTouchRef = useRef<(() => void) | null>(null);
  const suppressClickRef = useRef<number | null>(null);
  const duplicateRef = useRef(false);
  const [dropSlot, setDropSlot] = useState<DropSlot | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [duplicating, setDuplicating] = useState(false);
  const [error, setError] = useState('');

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
  }, [activeLayer]);

  useEffect(() => {
    dragRef.current = null;
    cleanupTouchRef.current?.();
    cleanupTouchRef.current = null;
    suppressClickRef.current = null;
    setDraggingId(null);
    setDropSlot(null);
    setError('');
    return () => {
      dragRef.current = null;
      cleanupTouchRef.current?.();
      cleanupTouchRef.current = null;
    };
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

  const deleteActiveLayer = () => {
    if (layers.length <= 1) return;
    if (!confirm('确定删除当前图层？此操作不可撤销！')) return;
    runMutation(() => {
      // Commit the closed state before forcing unmount; finish both before the next paint.
      flushSync(() => {
        paper.layers.remove(activeLayer);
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

  const findDropSlot = (clientX: number, clientY: number): DropSlot | null => {
    const scroller = scrollerRef.current;
    if (!scroller) return null;
    const bounds = scroller.getBoundingClientRect();
    if (clientY < bounds.top || clientY > bounds.bottom || clientX < bounds.left || clientX > bounds.right) return null;
    for (const item of scroller.querySelectorAll<HTMLElement>('[data-layer-id]')) {
      const rect = item.getBoundingClientRect();
      if (clientY <= rect.bottom) {
        return { layerId: item.dataset.layerId!, after: clientY >= rect.top + rect.height / 2 };
      }
    }
    const items = paper.layers.items;
    const bottom = items[items.length - 1];
    return bottom ? { layerId: bottom.id, after: true } : null;
  };

  const updateDropSlot = (clientX: number, clientY: number) => {
    const scroller = scrollerRef.current;
    if (scroller) {
      const bounds = scroller.getBoundingClientRect();
      if (clientY > bounds.bottom - 24) scroller.scrollTop += 12;
      else if (clientY < bounds.top + 24) scroller.scrollTop -= 12;
    }
    setDropSlot(findDropSlot(clientX, clientY));
  };

  const finishDrag = (drag: DragSession, clientX: number, clientY: number, cancelled: boolean) => {
    dragRef.current = null;
    cleanupTouchRef.current?.();
    cleanupTouchRef.current = null;
    setDraggingId(null);
    setDropSlot(null);
    if (drag.mode === 'pointer-dragging' || drag.mode === 'touch-dragging') suppressClickRef.current = Date.now() + 800;
    if (cancelled || (drag.mode !== 'pointer-dragging' && drag.mode !== 'touch-dragging')) return;
    const slot = findDropSlot(clientX, clientY);
    const current = paper.layers.items;
    const source = current.find((layer) => layer.id === drag.layerId);
    if (!slot || !source) return;
    const sourceIndex = current.indexOf(source);
    const targetIndex = current.findIndex((layer) => layer.id === slot.layerId);
    if (targetIndex < 0) return;
    const insertion = targetIndex + Number(slot.after);
    const index = insertion > sourceIndex ? insertion - 1 : insertion;
    if (index === sourceIndex) return;
    runMutation(() => paper.layers.move(source, index));
  };

  const startDrag = (event: React.PointerEvent<HTMLButtonElement>, layer: LayerStripLayer) => {
    if (event.pointerType === 'touch' || duplicateRef.current || dragRef.current) return;
    if (event.button !== 0) return;
    suppressClickRef.current = null;
    dragRef.current = { pointerId: event.pointerId, layerId: layer.id, startX: event.clientX, startY: event.clientY, mode: 'pointer-pending' };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const moveDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (drag.mode === 'pointer-pending') {
      if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 6) return;
      onPopoverOpenChange(false);
      drag.mode = 'pointer-dragging';
      suppressClickRef.current = Date.now() + 800;
      setDraggingId(drag.layerId);
    }
    updateDropSlot(event.clientX, event.clientY);
  };

  const endPointerDrag = (event: React.PointerEvent<HTMLButtonElement>, cancelled = false) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    finishDrag(drag, event.clientX, event.clientY, cancelled);
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const startTouch = (event: React.TouchEvent<HTMLButtonElement>, layer: LayerStripLayer) => {
    if (duplicateRef.current || dragRef.current || event.touches.length !== 1) return;
    const scroller = scrollerRef.current;
    if (!scroller) return;
    suppressClickRef.current = null;
    const touch = event.touches[0];
    const drag: DragSession = { touchId: touch.identifier, layerId: layer.id, startX: touch.clientX, startY: touch.clientY, mode: 'touch-pending' };
    dragRef.current = drag;
    const timer = window.setTimeout(() => {
      if (dragRef.current !== drag || drag.mode !== 'touch-pending') return;
      onPopoverOpenChange(false);
      drag.mode = 'touch-dragging';
      suppressClickRef.current = Date.now() + 800;
      setDraggingId(drag.layerId);
      setDropSlot(findDropSlot(drag.startX, drag.startY));
    }, 400);
    const findTouch = (touches: TouchList) => Array.from(touches).find((candidate) => candidate.identifier === drag.touchId);
    const onMove = (move: TouchEvent) => {
      const point = findTouch(move.touches);
      if (!point || dragRef.current !== drag) return;
      if (drag.mode === 'touch-pending') {
        if (Math.hypot(point.clientX - drag.startX, point.clientY - drag.startY) >= 8) {
          dragRef.current = null;
          cleanupTouchRef.current?.();
          cleanupTouchRef.current = null;
        }
        return;
      }
      if (!move.cancelable) {
        finishDrag(drag, point.clientX, point.clientY, true);
        return;
      }
      move.preventDefault();
      updateDropSlot(point.clientX, point.clientY);
    };
    const onEnd = (end: TouchEvent) => {
      const point = findTouch(end.changedTouches);
      if (!point || dragRef.current !== drag) return;
      finishDrag(drag, point.clientX, point.clientY, end.type === 'touchcancel');
    };
    scroller.addEventListener('touchmove', onMove, { passive: false });
    scroller.addEventListener('touchend', onEnd);
    scroller.addEventListener('touchcancel', onEnd);
    cleanupTouchRef.current = () => {
      window.clearTimeout(timer);
      scroller.removeEventListener('touchmove', onMove);
      scroller.removeEventListener('touchend', onEnd);
      scroller.removeEventListener('touchcancel', onEnd);
    };
  };

  const moveByKeyboard = (layer: LayerStripLayer, delta: number) => {
    const index = paper.layers.items.indexOf(layer);
    if (index < 0 || index + delta < 0 || index + delta >= paper.layers.items.length) return;
    runMutation(() => paper.layers.move(layer, index + delta));
  };

  return (
    <LayerPopover
      actionsRef={popoverActionsRef}
      layerName={activeLayerName}
      open={popoverOpen}
      triggerId={popoverOpen ? triggerId : null}
      canDelete={layers.length > 1 && !duplicating}
      enabled={activeLayer.enabled}
      pending={duplicating}
      error={error}
      color={layerColorToHex(activeLayer.getColor())}
      onColorChange={(color) => runMutation(() => activeLayer.setColor(hexToU32RGBA(color)))}
      onToggleEnabled={() => runMutation(() => activeLayer.setEnabled(!activeLayer.enabled))}
      onDuplicate={() => { void duplicateActiveLayer(); }}
      onDelete={deleteActiveLayer}
      onClearLayer={onClearLayer ? () => { runMutation(onClearLayer); } : undefined}
      onOpenChange={onPopoverOpenChange}
      onEditShader={onEditShader}
      onOpenTemplateLibrary={onOpenTemplateLibrary}
    >
      <div className={styles.layerRail} role="group" aria-label="图层列表"
        onClickCapture={(event) => {
          const row = (event.target as Element).closest<HTMLElement>('[data-layer-id]');
          if (!row || suppressClickRef.current === null) return;
          const suppress = Date.now() <= suppressClickRef.current;
          suppressClickRef.current = null;
          if (!suppress) return;
          event.preventDefault();
          event.stopPropagation();
        }}
        onContextMenuCapture={(event) => {
          if (dragRef.current?.mode === 'touch-dragging') event.preventDefault();
        }}
      >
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
        <div className={styles.layerScrollArea} ref={scrollerRef}>
          {layers.map((layer, index) => {
            const displayIndex = index + 1;
            const isActive = layer === activeLayer;
            const className = `${styles.layerButton} ${isActive ? styles.layerActive : ''} ${!layer.enabled ? styles.layerDisabled : ''} ${draggingId === layer.id ? styles.layerDragging : ''}`;
            const label = `图层 ${displayIndex}${layer.enabled ? '' : '（已禁用）'}`;
            const gestureProps = {
              onPointerDown: (event: React.PointerEvent<HTMLButtonElement>) => startDrag(event, layer),
              onPointerMove: moveDrag,
              onPointerUp: (event: React.PointerEvent<HTMLButtonElement>) => endPointerDrag(event),
              onPointerCancel: (event: React.PointerEvent<HTMLButtonElement>) => {
                if (event.pointerType === 'touch') {
                  const drag = dragRef.current;
                  if (drag?.touchId !== undefined) finishDrag(drag, event.clientX, event.clientY, true);
                } else endPointerDrag(event, true);
              },
              onLostPointerCapture: (event: React.PointerEvent<HTMLButtonElement>) => endPointerDrag(event, true),
              onTouchStart: (event: React.TouchEvent<HTMLButtonElement>) => startTouch(event, layer),
              onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => {
                if (event.key === 'Enter' || event.key === ' ') suppressClickRef.current = null;
                if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
                event.preventDefault();
                moveByKeyboard(layer, event.key === 'ArrowUp' ? -1 : 1);
              },
            };
            const button = <PopoverPrimitive.Trigger
              id={`layer-popover-trigger-${layer.id}`}
              ref={isActive ? activeButtonRef : undefined}
              className={className}
              type="button"
              aria-pressed={isActive}
              aria-label={label}
              {...gestureProps}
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
            return <div key={layer.id} className={styles.layerItem} data-layer-id={layer.id} data-drop={dropSlot?.layerId === layer.id ? (dropSlot.after ? 'after' : 'before') : undefined}>
              {button}
            </div>;
          })}
          <button className={styles.addLayerButton} type="button" aria-label="添加图层" disabled={duplicating} onClick={addLayer}>+</button>
        </div>
        {error && !popoverOpen && <span className={styles.layerActionError} role="alert">{error}</span>}
      </div>
    </LayerPopover>
  );
}
