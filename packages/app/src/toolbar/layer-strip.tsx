// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { useEffect, useRef, useState } from 'react';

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
  const activeButtonRef = useRef<HTMLButtonElement>(null);
  const nextLayerIdRef = useRef(initialLayers.length + 1);

  useEffect(() => {
    activeButtonRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeLayerId]);

  const addLayer = () => {
    const nextId = nextLayerIdRef.current++;
    setLayers((currentLayers) => [...currentLayers, { id: nextId, name: String(nextId) }]);
    setActiveLayerId(nextId);
  };

  return (
    <div className={styles.layerStrip} role="group" aria-label="图层列表">
      <div className={styles.layerStripScroller}>
        {layers.map((layer) => {
          const isActive = layer.id === activeLayerId;
          return (
            <button
              key={layer.id}
              ref={isActive ? activeButtonRef : null}
              className={`${styles.layerButton} ${isActive ? styles.layerActive : ''}`}
              type="button"
              aria-pressed={isActive}
              aria-label={`图层 ${layer.name}`}
              onClick={() => setActiveLayerId(layer.id)}
            >
              {layer.name}
            </button>
          );
        })}
        <button className={styles.addLayerButton} type="button" aria-label="添加图层" onClick={addLayer}>+</button>
      </div>
    </div>
  );
}
