// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import { ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { LayerPopover } from './layer-popover';
import styles from './toolbar.module.css';

type MockLayer = {
  id: number;
};

const initialLayers: MockLayer[] = [
  { id: 1 },
  { id: 2 },
];

export function LayerStrip() {
  const [layers, setLayers] = useState(initialLayers);
  const [activeLayerId, setActiveLayerId] = useState(initialLayers[0].id);
  const [openLayerId, setOpenLayerId] = useState<number | null>(null);
  const activeButtonRef = useRef<HTMLButtonElement>(null);
  const nextLayerIdRef = useRef(initialLayers.length + 1);

  useEffect(() => {
    activeButtonRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeLayerId]);

  const addLayer = () => {
    const nextId = nextLayerIdRef.current++;
    setOpenLayerId(null);
    setLayers((currentLayers) => [...currentLayers, { id: nextId }]);
    setActiveLayerId(nextId);
  };

  const deleteActiveLayer = () => {
    if (layers.length <= 1) return;

    const deletedIndex = layers.findIndex((layer) => layer.id === activeLayerId);
    if (deletedIndex < 0) return;

    const nextLayers = layers.filter((layer) => layer.id !== activeLayerId);
    const nextIndex = Math.min(deletedIndex, nextLayers.length - 1);

    setOpenLayerId(null);
    setLayers(nextLayers);
    setActiveLayerId(nextLayers[nextIndex].id);
  };

  const activeLayerIndex = layers.findIndex((layer) => layer.id === activeLayerId);
  const activeLayerName = String(activeLayerIndex + 1);
  const triggerId = `layer-popover-trigger-${activeLayerId}`;
  const isPopoverOpen = openLayerId === activeLayerId;

  return (
    <LayerPopover
      layerName={activeLayerName}
      open={isPopoverOpen}
      triggerId={isPopoverOpen ? triggerId : null}
      canDelete={layers.length > 1}
      onDelete={deleteActiveLayer}
      onOpenChange={(open) => setOpenLayerId(open ? activeLayerId : null)}
    >
      <div className={styles.layerStrip} role="group" aria-label="图层列表">
        <div className={styles.layerStripScroller}>
          {layers.map((layer, index) => {
            const displayIndex = index + 1;
            const isActive = layer.id === activeLayerId;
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
                    setOpenLayerId(null);
                    setActiveLayerId(layer.id);
                  }}
                >
                  {displayIndex}
                </button>
              );
            }

            return (
              <PopoverPrimitive.Trigger
                key={layer.id}
                id={triggerId}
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
