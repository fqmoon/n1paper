// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import { SquarePenIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { ShaderParamValue } from 'n1paper';

import type { LayerBrushMaterial, LayerStripLayer, LayerStripPaper } from './layer-rail';
import { ShaderParamsPanel } from './shader-params-panel';
import styles from './toolbar.module.css';

interface BrushParametersSnapshot {
  readonly paper: LayerStripPaper;
  readonly layer: LayerStripLayer;
  readonly material: LayerBrushMaterial;
  readonly definitions: ReturnType<LayerBrushMaterial['getParameterDefinitions']>;
  readonly values: ReturnType<LayerBrushMaterial['getParameterValues']>;
  readonly revision: number;
}

export interface BrushPopoverProps {
  paper: LayerStripPaper;
  children: ReactNode;
  open: boolean;
  onOpenChange(open: boolean): void;
  canInteract(): boolean;
  onBeforeMaterialMutation?(): void;
  onEditShader?(): void;
  onOpenTemplateLibrary?(): void;
}

export function BrushPopover({ paper, children, open, onOpenChange, canInteract, onBeforeMaterialMutation, onEditShader, onOpenTemplateLibrary }: BrushPopoverProps) {
  const subscribe = useCallback((notify: () => void) => {
    paper.addEventListener('contentchange', notify);
    paper.addEventListener('viewchange', notify);
    return () => {
      paper.removeEventListener('contentchange', notify);
      paper.removeEventListener('viewchange', notify);
    };
  }, [paper]);
  const snapshotRef = useRef<BrushParametersSnapshot | undefined>(undefined);
  const getSnapshot = useCallback((): BrushParametersSnapshot => {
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

  const changeParameter = (name: string, value: ShaderParamValue) => {
    if (!open || !canInteract()) return;
    setError('');
    try {
      // A detached control must not write through a material from its former target.
      const isCurrentTarget = () => {
        const currentLayer = paper.layers.active;
        const currentMaterial = currentLayer.getBrushMaterial();
        return open && canInteract()
          && currentLayer === activeLayer
          && currentMaterial === material
          && currentMaterial.getParameterDefinitions() === definitions;
      };
      if (!isCurrentTarget()) return;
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
        <PopoverPrimitive.Popup data-slot="brush-popover" className={`${styles.layerPopover} ${styles.brushPopover}`} aria-label="画笔面板">
          <PopoverPrimitive.Title className={styles.layerPopoverTitle}>画笔</PopoverPrimitive.Title>
          <div className={styles.shaderParamsViewport}>
            <ShaderParamsPanel key={panelKey} definitions={definitions} values={values} onChange={changeParameter} disabled={pending} parentOpen={open} />
          </div>
          <div className={styles.shaderActions}>
            <button
              className={styles.shaderTemplateButton}
              type="button"
              disabled={pending}
              onClick={() => {
                onOpenChange(false);
                onOpenTemplateLibrary?.();
              }}
            >
              模板库
            </button>
            <button
              className={styles.shaderEditButton}
              type="button"
              aria-label="Edit WGSL"
              title="Edit WGSL"
              disabled={pending}
              onClick={() => {
                onOpenChange(false);
                onEditShader?.();
              }}
            >
              <SquarePenIcon size={16} aria-hidden="true" />
            </button>
          </div>
          {error && <div className={styles.layerPopoverError} role="alert">{error}</div>}
        </PopoverPrimitive.Popup>
      </PopoverPrimitive.Positioner>
    </PopoverPrimitive.Portal>
  </PopoverPrimitive.Root>;
}
