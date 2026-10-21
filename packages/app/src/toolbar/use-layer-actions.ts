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
  acceptStrokes: readonly boolean[];
}

/**
 * Reads the stroke usage declared by the Layer's Shader source. An unreadable
 * Material keeps the Layer drawable instead of hiding its entry point.
 */
export function layerAcceptsStrokes(layer: LayerStripLayer): boolean {
  try {
    return layer.getBrushMaterial().getShaderMetadata().acceptStrokes;
  } catch {
    return true;
  }
}

/** The nearest Layer after `from`, then before it, whose Shader uses its own strokes. */
function findStrokeLayer(items: readonly LayerStripLayer[], from: number): LayerStripLayer | undefined {
  for (let index = from; index < items.length; index += 1) {
    if (layerAcceptsStrokes(items[index])) return items[index];
  }
  for (let index = Math.min(from - 1, items.length - 1); index >= 0; index -= 1) {
    if (layerAcceptsStrokes(items[index])) return items[index];
  }
  return undefined;
}

/** Shared by both containers; the Dock keeps pending operations alive across a container switch. */
export function useLayerActions(paper: LayerStripPaper, onBeforeLayerMutation?: () => void, canInteract: () => boolean = () => true, onError?: (message: string) => void, onViewLinkedChange?: (linked: boolean) => void) {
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
    const acceptStrokes = layers.map(layerAcceptsStrokes);
    // Import/replacement can reuse ids; identity determines whether a menu target is still valid.
    if (previous && previous.paper === paper && previous.active === active
      && previous.viewLinked === paper.viewLinked && previous.layers.length === layers.length
      && layers.every((layer, index) => previous.layers[index] === layer && previous.enabled[index] === layer.enabled
        && previous.acceptStrokes[index] === acceptStrokes[index])) {
      return previous;
    }
    const next: LayerSnapshot = { paper, active, viewLinked: paper.viewLinked, layers, enabled: layers.map((layer) => layer.enabled), acceptStrokes };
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

  // Automatic selection only prefers Layers whose Shader uses their strokes; the
  // SDK result stays untouched when no such Layer exists.
  const selectStrokeLayer = (from: number) => {
    const candidate = findStrokeLayer(paper.layers.items, from);
    if (candidate) paper.layers.activate(candidate);
  };

  return {
    paper, duplicating: duplicatingLayer !== null, duplicatingLayer, error: onError ? '' : error, isCurrent,
    clearError() { setError(''); },
    activate(layer: LayerStripLayer) {
      // A Layer whose Shader ignores strokes has no activation entry point; stale
      // controls must not activate it. Programmatic SDK activation stays valid.
      if (layer === paper.layers.active || !layerAcceptsStrokes(layer)) return false;
      let activated = false;
      return run(() => {
        if (layer === paper.layers.active || !layerAcceptsStrokes(layer)) return;
        paper.layers.activate(layer);
        activated = true;
      }, layer) && activated;
    },
    toggleLinked() {
      if (!run(() => paper.setViewLinked(!paper.viewLinked))) return false;
      onViewLinkedChange?.(paper.viewLinked);
      return true;
    },
    toggleEnabled(layer: LayerStripLayer) { return run(() => layer.setEnabled(!layer.enabled), layer); },
    add() {
      let added: LayerStripLayer | null = null;
      run(() => {
        const activeIndex = paper.layers.items.indexOf(paper.layers.active);
        if (activeIndex < 0) throw new Error('Active Layer is no longer available');
        added = paper.layers.add(activeIndex + 1);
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
      return run(() => {
        if (paper.layers.items.length <= 1) return;
        const index = paper.layers.items.indexOf(layer);
        const wasActive = paper.layers.active === layer;
        paper.layers.remove(layer);
        // Deleting the active Layer prefers its successor, then its predecessor,
        // and keeps the SDK's own fallback when every Layer ignores strokes.
        if (wasActive) selectStrokeLayer(index);
      }, layer);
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
        const activeBefore = paper.layers.active;
        const sourceAcceptsStrokes = layerAcceptsStrokes(layer);
        const copy = await paper.layers.duplicate(layer);
        if (!isCurrent(layer) || duplicateRef.current !== operation) return null;
        if (!sourceAcceptsStrokes) {
          // A copied Layer that ignores strokes would leave no drawing target, so
          // restore the previous one when it still qualifies, else the nearest.
          if (paper.layers.items.includes(activeBefore) && activeBefore !== copy && layerAcceptsStrokes(activeBefore)) {
            paper.layers.activate(activeBefore);
          } else {
            selectStrokeLayer(paper.layers.items.indexOf(copy) + 1);
          }
        }
        return copy;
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
