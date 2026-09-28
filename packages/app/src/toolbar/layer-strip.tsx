// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import { hexToU32RGBA } from 'n1paper';
import { ChevronDown, GripVertical, Link2, Unlink2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type * as React from 'react';

import { LayerPopover } from './layer-popover';
import styles from './toolbar.module.css';

type PaperEventType = 'contentchange' | 'viewchange';

/** The part of the SDK Paper contract needed by the LayerStrip. */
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
  return `#${((color >>> 24) & 0xff).toString(16).padStart(2, '0')}${((color >>> 16) & 0xff).toString(16).padStart(2, '0')}${((color >>> 8) & 0xff).toString(16).padStart(2, '0')}`;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

interface DragSession {
  pointerId: number;
  layerId: string;
  startX: number;
  startY: number;
  moving: boolean;
}

interface DropSlot { layerId: string; after: boolean }

export interface LayerStripProps {
  paper: LayerStripPaper;
  popoverOpen: boolean;
  onPopoverOpenChange(open: boolean): void;
  onBeforeLayerMutation?(): void;
  onEditShader?(): void;
  onOpenTemplateLibrary?(): void;
}

export function LayerStrip({ paper, popoverOpen, onPopoverOpenChange, onBeforeLayerMutation, onEditShader, onOpenTemplateLibrary }: LayerStripProps) {
  const activeButtonRef = useRef<HTMLButtonElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragSession | null>(null);
  const duplicateRef = useRef(false);
  const [dropSlot, setDropSlot] = useState<DropSlot | null>(null);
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
    setDropSlot(null);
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

  const deleteActiveLayer = () => {
    if (layers.length <= 1) return;
    runMutation(() => {
      paper.layers.remove(activeLayer);
      onPopoverOpenChange(false);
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
      if (clientX <= rect.right) {
        return { layerId: item.dataset.layerId!, after: clientX >= rect.left + rect.width / 2 };
      }
    }
    const items = paper.layers.items;
    const last = items[items.length - 1];
    return last ? { layerId: last.id, after: true } : null;
  };

  const startDrag = (event: React.PointerEvent<HTMLButtonElement>, layer: LayerStripLayer) => {
    if (duplicateRef.current || dragRef.current) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    dragRef.current = { pointerId: event.pointerId, layerId: layer.id, startX: event.clientX, startY: event.clientY, moving: false };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const moveDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!drag.moving && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 6) return;
    drag.moving = true;
    const scroller = scrollerRef.current;
    if (scroller) {
      const bounds = scroller.getBoundingClientRect();
      if (event.clientX > bounds.right - 24) scroller.scrollLeft += 12;
      else if (event.clientX < bounds.left + 24) scroller.scrollLeft -= 12;
    }
    setDropSlot(findDropSlot(event.clientX, event.clientY));
  };

  const finishDrag = (event: React.PointerEvent<HTMLButtonElement>, cancelled = false) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDropSlot(null);
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (cancelled || !drag.moving) return;
    const slot = findDropSlot(event.clientX, event.clientY);
    const current = paper.layers.items;
    const source = current.find((layer) => layer.id === drag.layerId);
    const sourceIndex = current.indexOf(source!);
    const targetIndex = current.findIndex((layer) => layer.id === slot?.layerId);
    if (!slot || !source || targetIndex < 0) return;
    const insertion = targetIndex + Number(slot.after);
    const index = insertion > sourceIndex ? insertion - 1 : insertion;
    if (index === sourceIndex) return;
    runMutation(() => paper.layers.move(source, index));
  };

  const moveByKeyboard = (layer: LayerStripLayer, delta: number) => {
    const index = paper.layers.items.indexOf(layer);
    if (index < 0 || index + delta < 0 || index + delta >= paper.layers.items.length) return;
    runMutation(() => paper.layers.move(layer, index + delta));
  };

  return (
    <LayerPopover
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
      onOpenChange={onPopoverOpenChange}
      onEditShader={onEditShader}
      onOpenTemplateLibrary={onOpenTemplateLibrary}
    >
      <div className={styles.layerStrip} role="group" aria-label="图层列表">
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
        <div className={styles.layerStripScroller} ref={scrollerRef}>
          {layers.map((layer, index) => {
            const displayIndex = index + 1;
            const isActive = layer === activeLayer;
            const className = `${styles.layerButton} ${isActive ? styles.layerActive : ''} ${!layer.enabled ? styles.layerDisabled : ''}`;
            const label = `图层 ${displayIndex}${layer.enabled ? '' : '（已禁用）'}`;
            const button = isActive
              ? <PopoverPrimitive.Trigger
                  id={triggerId}
                  ref={activeButtonRef}
                  className={className}
                  type="button"
                  aria-pressed="true"
                  aria-label={label}
                >
                  {displayIndex}
                  <ChevronDown className={`${styles.layerChevron} ${popoverOpen ? styles.layerChevronOpen : ''}`} size={16} strokeWidth={2.25} aria-hidden="true" />
                </PopoverPrimitive.Trigger>
              : <button
                  className={className}
                  type="button"
                  aria-pressed="false"
                  aria-label={label}
                  onClick={() => runMutation(() => { onPopoverOpenChange(false); paper.layers.activate(layer); })}
                >{displayIndex}</button>;
            return <div key={layer.id} className={styles.layerItem} data-layer-id={layer.id} data-drop={dropSlot?.layerId === layer.id ? (dropSlot.after ? 'after' : 'before') : undefined}>
              {button}
              <button
                className={styles.layerDragHandle}
                type="button"
                aria-label={`移动图层 ${displayIndex}，使用左右方向键或拖拽`}
                disabled={duplicating}
                onPointerDown={(event) => startDrag(event, layer)}
                onPointerMove={moveDrag}
                onPointerUp={(event) => finishDrag(event)}
                onPointerCancel={(event) => finishDrag(event, true)}
                onLostPointerCapture={(event) => finishDrag(event, true)}
                onKeyDown={(event) => {
                  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                  event.preventDefault();
                  moveByKeyboard(layer, event.key === 'ArrowLeft' ? -1 : 1);
                }}
              ><GripVertical size={14} aria-hidden="true" /></button>
            </div>;
          })}
          <button className={styles.addLayerButton} type="button" aria-label="添加图层" disabled={duplicating} onClick={addLayer}>+</button>
        </div>
        {error && !popoverOpen && <span className={styles.layerActionError} role="alert">{error}</span>}
      </div>
    </LayerPopover>
  );
}
