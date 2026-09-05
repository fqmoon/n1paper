// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import { ChevronDown } from 'lucide-react';
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';

import { LayerPopover } from './layer-popover';
import styles from './toolbar.module.css';

type PaperEventType = 'contentchange' | 'viewchange';

/** The part of the SDK Paper contract needed by the LayerStrip. */
export interface LayerStripPaper {
  readonly layers: {
    readonly ids: readonly string[];
    readonly count: number;
    readonly activeId: string | null;
    add(index?: number): string;
    remove(id: string): void;
    setActive(id: string): void;
  };
  addEventListener(type: PaperEventType, listener: () => void): void;
  removeEventListener(type: PaperEventType, listener: () => void): void;
}

export interface LayerStripProps {
  paper: LayerStripPaper;
  popoverOpen: boolean;
  onPopoverOpenChange(open: boolean): void;
}

export function LayerStrip({ paper, popoverOpen, onPopoverOpenChange }: LayerStripProps) {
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
    ids: paper.layers.ids,
    activeId: paper.layers.activeId,
  }), [paper]);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const layerIds = paper.layers.ids;
  const activeLayerId = paper.layers.activeId;
  const activeLayerIndex = activeLayerId === null ? -1 : layerIds.indexOf(activeLayerId);
  const activeLayerName = activeLayerIndex < 0 ? '' : String(activeLayerIndex + 1);
  const triggerId = activeLayerId === null ? null : `layer-popover-trigger-${activeLayerId}`;
  const isPopoverOpen = activeLayerId !== null && popoverOpen;

  useEffect(() => {
    activeButtonRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [snapshot, activeLayerId]);

  const addLayer = () => {
    const id = paper.layers.add();
    onPopoverOpenChange(false);
    paper.layers.setActive(id);
  };

  const deleteActiveLayer = () => {
    if (paper.layers.count <= 1 || activeLayerId === null) return;
    onPopoverOpenChange(false);
    paper.layers.remove(activeLayerId);
  };

  return (
    <LayerPopover
      layerName={activeLayerName}
      open={isPopoverOpen}
      triggerId={isPopoverOpen ? triggerId : null}
      canDelete={paper.layers.count > 1}
      onDelete={deleteActiveLayer}
      onOpenChange={onPopoverOpenChange}
    >
      <div className={styles.layerStrip} role="group" aria-label="图层列表">
        <div className={styles.layerStripScroller}>
          {layerIds.map((id, index) => {
            const displayIndex = index + 1;
            const isActive = id === activeLayerId;
            const className = `${styles.layerButton} ${isActive ? styles.layerActive : ''}`;
            if (!isActive) {
              return (
                <button
                  key={id}
                  className={className}
                  type="button"
                  aria-pressed="false"
                  aria-label={`图层 ${displayIndex}`}
                  onClick={() => {
                    onPopoverOpenChange(false);
                    paper.layers.setActive(id);
                  }}
                >
                  {displayIndex}
                </button>
              );
            }

            return (
              <PopoverPrimitive.Trigger
                key={id}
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
