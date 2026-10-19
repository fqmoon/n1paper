// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';

import type { LayerStripLayer, LayerStripPaper } from './contracts';

interface LayerSnapshot {
  paper: LayerStripPaper;
  viewLinked: boolean;
  active: LayerStripLayer;
  layers: readonly LayerStripLayer[];
  enabled: readonly boolean[];
}

/** Shared by both containers; the Dock keeps pending operations alive across a container switch. */
export function useLayerActions(paper: LayerStripPaper, onBeforeLayerMutation?: () => void, canInteract: () => boolean = () => true, onError?: (message: string) => void) {
  const currentRef = useRef({ paper, canInteract, onError, mounted: true });
  const duplicateRef = useRef<object | null>(null);
  const [duplicatingLayer, setDuplicatingLayer] = useState<LayerStripLayer | null>(null);
  const [error, setError] = useState('');
  const snapshotRef = useRef<LayerSnapshot | null>(null);
  useLayoutEffect(() => {
    currentRef.current = { paper, canInteract, onError, mounted: true };
    return () => { currentRef.current.mounted = false; };
  }, [paper, canInteract, onError]);
  useLayoutEffect(() => {
    duplicateRef.current = null;
    setDuplicatingLayer(null);
    setError('');
  }, [paper]);

  const subscribe = useCallback((notify: () => void) => {
    paper.addEventListener('contentchange', notify);
    paper.addEventListener('viewchange', notify);
    return () => {
      paper.removeEventListener('contentchange', notify);
      paper.removeEventListener('viewchange', notify);
    };
  }, [paper]);
  const getSnapshot = useCallback(() => {
    const layers = paper.layers.items;
    const active = paper.layers.active;
    const previous = snapshotRef.current;
    // Import/replacement can reuse ids; identity determines whether a menu target is still valid.
    if (previous && previous.paper === paper && previous.active === active
      && previous.viewLinked === paper.viewLinked && previous.layers.length === layers.length
      && layers.every((layer, index) => previous.layers[index] === layer && previous.enabled[index] === layer.enabled)) {
      return previous;
    }
    const next: LayerSnapshot = { paper, active, viewLinked: paper.viewLinked, layers, enabled: layers.map((layer) => layer.enabled) };
    snapshotRef.current = next;
    return next;
  }, [paper]);
  useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  const isCurrent = (layer?: LayerStripLayer) => currentRef.current.mounted
    && currentRef.current.paper === paper && currentRef.current.canInteract()
    && (!layer || paper.layers.items.includes(layer));
  const reportError = (caught: unknown) => {
    const message = caught instanceof Error ? caught.message : String(caught);
    // An owning editor reports through its Notice; standalone Rails keep local feedback.
    if (currentRef.current.onError) currentRef.current.onError(message);
    else setError(message);
  };
  const run = (operation: () => void, layer?: LayerStripLayer): boolean => {
    if (!isCurrent(layer) || duplicateRef.current) return false;
    setError('');
    try {
      onBeforeLayerMutation?.();
      if (!isCurrent(layer)) return false;
      operation();
      return true;
    } catch (caught) {
      if (isCurrent()) reportError(caught);
      return false;
    }
  };

  return {
    paper, duplicating: duplicatingLayer !== null, duplicatingLayer, error: onError ? '' : error, isCurrent,
    clearError() { setError(''); },
    activate(layer: LayerStripLayer) {
      return layer !== paper.layers.active && run(() => paper.layers.activate(layer), layer);
    },
    toggleLinked() { return run(() => paper.setViewLinked(!paper.viewLinked)); },
    toggleEnabled(layer: LayerStripLayer) { return run(() => layer.setEnabled(!layer.enabled), layer); },
    add() {
      let added: LayerStripLayer | null = null;
      run(() => {
        added = paper.layers.add();
        paper.layers.activate(added);
      });
      return added;
    },
    move(layer: LayerStripLayer, delta: number) {
      const index = paper.layers.items.indexOf(layer);
      const targetIndex = index + delta;
      if (index < 0 || targetIndex < 0 || targetIndex >= paper.layers.items.length) return false;
      return run(() => paper.layers.move(layer, targetIndex), layer);
    },
    clear(layer: LayerStripLayer) { return run(() => { layer.clear(); }, layer); },
    remove(layer: LayerStripLayer) {
      if (paper.layers.items.length <= 1) return false;
      return run(() => { if (paper.layers.items.length > 1) paper.layers.remove(layer); }, layer);
    },
    async duplicate(layer: LayerStripLayer) {
      if (!isCurrent(layer) || duplicateRef.current) return null;
      const operation = {};
      duplicateRef.current = operation;
      setDuplicatingLayer(layer);
      setError('');
      try {
        onBeforeLayerMutation?.();
        if (!isCurrent(layer)) return null;
        const copy = await paper.layers.duplicate(layer);
        return isCurrent(layer) && duplicateRef.current === operation ? copy : null;
      } catch (caught) {
        if (isCurrent(layer) && duplicateRef.current === operation) reportError(caught);
        return null;
      } finally {
        if (currentRef.current.mounted && currentRef.current.paper === paper && duplicateRef.current === operation) {
          duplicateRef.current = null;
          setDuplicatingLayer(null);
        }
      }
    },
  };
}

export type LayerActions = ReturnType<typeof useLayerActions>;
