// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import { LibraryBig, SquarePenIcon } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { ShaderParamValue } from 'n1paper';

import { Button } from '../components/button/Button';
import type { LayerBrushMaterial, LayerStripLayer, LayerStripPaper } from './layer-rail';
import { ShaderParamsPanel } from './shader-params-panel';
import styles from './toolbar.module.css';

interface LayerParametersSnapshot {
  readonly paper: LayerStripPaper;
  readonly layer: LayerStripLayer;
  readonly material: LayerBrushMaterial;
  readonly definitions: ReturnType<LayerBrushMaterial['getParameterDefinitions']>;
  readonly values: ReturnType<LayerBrushMaterial['getParameterValues']>;
  readonly revision: number;
}

export interface LayerParamsPopoverProps {
  paper: LayerStripPaper;
  children: ReactNode;
  open: boolean;
  onOpenChange(open: boolean): void;
  canInteract(): boolean;
  onBeforeMaterialMutation?(): void;
  onEditShader?(): void;
  onOpenTemplateLibrary?(): void;
}

export function LayerParamsPopover({ paper, children, open, onOpenChange, canInteract, onBeforeMaterialMutation, onEditShader, onOpenTemplateLibrary }: LayerParamsPopoverProps) {
  const subscribe = useCallback((notify: () => void) => {
    paper.addEventListener('contentchange', notify);
    paper.addEventListener('viewchange', notify);
    return () => {
      paper.removeEventListener('contentchange', notify);
      paper.removeEventListener('viewchange', notify);
    };
  }, [paper]);
  const snapshotRef = useRef<LayerParametersSnapshot | undefined>(undefined);
  const getSnapshot = useCallback((): LayerParametersSnapshot => {
    const layer = paper.layers.active;
    const material = layer.getBrushMaterial();
    const definitions = material.getParameterDefinitions();
    const values = material.getParameterValues();
    const previous = snapshotRef.current;
    const samePanel = previous?.paper === paper && previous.layer === layer && previous.material === material
      && previous.definitions === definitions;
    if (samePanel && previous.values === values) return previous;
    const next = { paper, layer, material, definitions, values, revision: (previous?.revision ?? 0) + (samePanel ? 0 : 1) };
    snapshotRef.current = next;
    return next;
  }, [paper]);
  const { layer: activeLayer, material, definitions, values, revision: panelKey } = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const pending = !canInteract();
  const [error, setError] = useState('');
  useEffect(() => { setError(''); }, [paper, activeLayer, definitions]);

  // A detached control may fire from a render that already ended, so the guard
  // must observe the latest interaction context. Only context lives here; no
  // business values are copied.
  const interactionRef = useRef({ open, canInteract, paper, revision: panelKey });
  // Layout timing invalidates a closed or retargeted popover before any event.
  useLayoutEffect(() => { interactionRef.current = { open, canInteract, paper, revision: panelKey }; }, [open, canInteract, paper, panelKey]);

  // A detached control must neither read nor write through a former target. The
  // captured paper and revision must still match the latest popover context,
  // which also prevents a target that left and returned from reviving an old
  // lifecycle.
  const isCurrentTarget = useCallback(() => {
    const interaction = interactionRef.current;
    if (!interaction.open || !interaction.canInteract()) return false;
    if (interaction.paper !== paper || interaction.revision !== panelKey) return false;
    if (snapshotRef.current?.revision !== panelKey) return false;
    const currentLayer = paper.layers.active;
    const currentMaterial = currentLayer.getBrushMaterial();
    return currentLayer === activeLayer
      && currentMaterial === material
      && currentMaterial.getParameterDefinitions() === definitions;
  }, [paper, panelKey, activeLayer, material, definitions]);

  // Synchronous read of the captured target. It deliberately reads the Material
  // instead of the possibly-stale values prop, and never falls back to a
  // default or to a replaced target's data. The guard is inside the try so a
  // throwing getter still fails closed.
  const getCurrentValue = useCallback((name: string): ShaderParamValue | null => {
    try {
      if (!isCurrentTarget()) return null;
      const value = material.getParameterValues()[name];
      return value === undefined ? null : value;
    } catch {
      return null;
    }
  }, [isCurrentTarget, material]);

  const changeParameter = (name: string, value: ShaderParamValue) => {
    // The target check may itself read Material getters, so it stays inside the
    // try and must never let an exception escape to the event source.
    try {
      if (!isCurrentTarget()) return;
      setError('');
      onBeforeMaterialMutation?.();
      if (!isCurrentTarget()) return;
      material.setParameter(name, value);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  };

  return <PopoverPrimitive.Root open={open} onOpenChange={onOpenChange}>
    {children}
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Positioner className={styles.layerPopoverPositioner} side="top" align="center" sideOffset={12}>
        <PopoverPrimitive.Popup data-slot="layer-params-popover" className={`${styles.layerPopover} ${styles.layerParamsPopover}`} aria-label="图层参数">
          <div className={styles.layerParamsHeader}>
            <PopoverPrimitive.Title className={styles.layerParamsTitle}>图层参数</PopoverPrimitive.Title>
            <div className={styles.layerParamsActions}>
              <Button
                size="icon"
                variant="ghost"
                type="button"
                aria-label="打开模板库"
                title="打开模板库"
                disabled={pending}
                onClick={() => {
                  onOpenChange(false);
                  onOpenTemplateLibrary?.();
                }}
              >
                <LibraryBig aria-hidden="true" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                type="button"
                aria-label="打开 Shader Editor"
                title="打开 Shader Editor"
                disabled={pending}
                onClick={() => {
                  onOpenChange(false);
                  onEditShader?.();
                }}
              >
                <SquarePenIcon aria-hidden="true" />
              </Button>
            </div>
          </div>
          <div className={styles.layerPopoverDivider} aria-hidden="true" />
          <div className={styles.shaderParamsViewport}>
            <ShaderParamsPanel key={panelKey} definitions={definitions} values={values} getCurrentValue={getCurrentValue} onChange={changeParameter} disabled={pending} parentOpen={open} />
          </div>
          {error && <div className={styles.layerParamsError} role="alert">{error}</div>}
        </PopoverPrimitive.Popup>
      </PopoverPrimitive.Positioner>
    </PopoverPrimitive.Portal>
  </PopoverPrimitive.Root>;
}
