// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import { ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { LayerPopover } from './layer-popover';
import styles from './toolbar.module.css';

type MockLayer = {
  id: number;
  name: string;
};

const initialLayers: MockLayer[] = [
  { id: 1, name: '1' },
  { id: 2, name: '2' },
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
    setLayers((currentLayers) => [...currentLayers, { id: nextId, name: String(nextId) }]);
    setActiveLayerId(nextId);
  };

  const activeLayer = layers.find((layer) => layer.id === activeLayerId)!;
  const triggerId = `layer-popover-trigger-${activeLayerId}`;
  const isPopoverOpen = openLayerId === activeLayerId;

  return (
    <LayerPopover
      layerName={activeLayer.name}
      open={isPopoverOpen}
      triggerId={isPopoverOpen ? triggerId : null}
      onOpenChange={(open) => setOpenLayerId(open ? activeLayerId : null)}
    >
      <div className={styles.layerStrip} role="group" aria-label="图层列表">
        <div className={styles.layerStripScroller}>
          {layers.map((layer) => {
            const isActive = layer.id === activeLayerId;
            const className = `${styles.layerButton} ${isActive ? styles.layerActive : ''}`;
            if (!isActive) {
              return (
                <button
                  key={layer.id}
                  className={className}
                  type="button"
                  aria-pressed="false"
                  aria-label={`图层 ${layer.name}`}
                  onClick={() => {
                    setOpenLayerId(null);
                    setActiveLayerId(layer.id);
                  }}
                >
                  {layer.name}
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
                aria-label={`图层 ${layer.name}`}
              >
                {layer.name}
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
