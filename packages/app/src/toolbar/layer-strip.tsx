// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import { hexToU32RGBA } from 'n1paper';
import { ChevronDown, Link2, Unlink2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';

import { LayerPopover } from './layer-popover';
import styles from './toolbar.module.css';

type PaperEventType = 'contentchange' | 'viewchange';

/** The part of the SDK Paper contract needed by the LayerStrip. */
export interface LayerStripLayer {
  readonly id: string;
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
    remove(layer: LayerStripLayer): void;
    activate(layer: LayerStripLayer): void;
  };
  addEventListener(type: PaperEventType, listener: () => void): void;
  removeEventListener(type: PaperEventType, listener: () => void): void;
}

function layerColorToHex(color: number): string {
  return `#${((color >>> 24) & 0xff).toString(16).padStart(2, '0')}${((color >>> 16) & 0xff).toString(16).padStart(2, '0')}${((color >>> 8) & 0xff).toString(16).padStart(2, '0')}`;
}

export interface LayerStripProps {
  paper: LayerStripPaper;
  popoverOpen: boolean;
  onPopoverOpenChange(open: boolean): void;
  onEditShader?(): void;
  onOpenTemplateLibrary?(): void;
}

export function LayerStrip({ paper, popoverOpen, onPopoverOpenChange, onEditShader, onOpenTemplateLibrary }: LayerStripProps) {
  const activeButtonRef = useRef<HTMLButtonElement>(null);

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
    ids: paper.layers.items.map((layer) => layer.id),
    activeId: paper.layers.active.id,
    activeColor: paper.layers.active.getColor(),
  }), [paper]);
  useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const layers = paper.layers.items;
  const activeLayer = paper.layers.active;
  const activeLayerIndex = layers.indexOf(activeLayer);
  const activeLayerName = String(activeLayerIndex + 1);
  const triggerId = `layer-popover-trigger-${activeLayer.id}`;
  const isPopoverOpen = popoverOpen;
  const linkLabel = paper.viewLinked ? 'Link' : 'Unlink';

  useEffect(() => {
    activeButtonRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeLayer]);

  const addLayer = () => {
    const layer = paper.layers.add();
    onPopoverOpenChange(false);
    paper.layers.activate(layer);
  };

  const deleteActiveLayer = () => {
    if (layers.length <= 1) return;
    onPopoverOpenChange(false);
    paper.layers.remove(activeLayer);
  };

  return (
    <LayerPopover
      layerName={activeLayerName}
      open={isPopoverOpen}
      triggerId={isPopoverOpen ? triggerId : null}
      canDelete={layers.length > 1}
      color={layerColorToHex(activeLayer.getColor())}
      onColorChange={(color) => activeLayer.setColor(hexToU32RGBA(color))}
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
          onClick={() => paper.setViewLinked(!paper.viewLinked)}
        >
          {paper.viewLinked
            ? <Link2 size={20} strokeWidth={2.25} aria-hidden="true" />
            : <Unlink2 size={20} strokeWidth={2.25} aria-hidden="true" />}
        </button>
        <div className={styles.layerLinkDivider} aria-hidden="true" />
        <div className={styles.layerStripScroller}>
          {layers.map((layer, index) => {
            const displayIndex = index + 1;
            const isActive = layer === activeLayer;
            const className = `${styles.layerButton} ${isActive ? styles.layerActive : ''}`;
            if (!isActive) {
              return (
                <button
                  key={layer.id}
                  className={className}
                  type="button"
                  aria-pressed="false"
                  aria-label={`图层 ${displayIndex}`}
                  onClick={() => {
                    onPopoverOpenChange(false);
                    paper.layers.activate(layer);
                  }}
                >
                  {displayIndex}
                </button>
              );
            }

            return (
              <PopoverPrimitive.Trigger
                key={layer.id}
                id={triggerId ?? undefined}
                ref={activeButtonRef}
                className={className}
                type="button"
                aria-pressed="true"
                aria-label={`图层 ${displayIndex}`}
              >
                {displayIndex}
                <ChevronDown
                  className={`${styles.layerChevron} ${isPopoverOpen ? styles.layerChevronOpen : ''}`}
                  size={16}
                  strokeWidth={2.25}
                  aria-hidden="true"
                />
              </PopoverPrimitive.Trigger>
            );
          })}
          <button className={styles.addLayerButton} type="button" aria-label="添加图层" onClick={addLayer}>+</button>
        </div>
      </div>
    </LayerPopover>
  );
}
