// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown } from 'lucide-react';
import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ShaderParamDefinition, ShaderParamValue } from 'n1paper';

import { InlineFeedback } from '@/components/feedback/Feedback';
import { ShaderParamsPanel } from '@/shared/shader-parameters/shader-params-panel';

import type { LayerBrushMaterial, LayerStripLayer, LayerStripPaper } from '../toolbar/contracts';

interface MaterialSnapshot {
  /** Null while the Layer no longer belongs to the Paper, or its Material is unreadable. */
  readonly material: LayerBrushMaterial | null;
  readonly definitions: readonly ShaderParamDefinition[];
  readonly values: Readonly<Record<string, ShaderParamValue>>;
  readonly revision: number;
}

/** Stable snapshot for a target that cannot be read; the owning Section is about to unmount. */
const UNAVAILABLE_MATERIAL: MaterialSnapshot = Object.freeze({
  material: null,
  definitions: Object.freeze([]) as readonly ShaderParamDefinition[],
  values: Object.freeze({}) as Readonly<Record<string, ShaderParamValue>>,
  revision: 0,
});

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function usePaperLayers(paper: LayerStripPaper) {
  const subscribe = useCallback((notify: () => void) => {
    paper.addEventListener('contentchange', notify);
    paper.addEventListener('viewchange', notify);
    return () => {
      paper.removeEventListener('contentchange', notify);
      paper.removeEventListener('viewchange', notify);
    };
  }, [paper]);
  const getSnapshot = useCallback(() => JSON.stringify({
    activeId: paper.layers.active.id,
    layers: paper.layers.items.map((layer) => [layer.id, layer.enabled]),
  }), [paper]);
  useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * Reads one Layer's Material independently of activation. The snapshot keeps
 * its identity until the Material, its definition list or its values change, so
 * the shared parameter panel only re-renders on real changes.
 */
function useLayerMaterial(paper: LayerStripPaper, layer: LayerStripLayer): MaterialSnapshot {
  const subscribe = useCallback((notify: () => void) => {
    paper.addEventListener('contentchange', notify);
    paper.addEventListener('viewchange', notify);
    return () => {
      paper.removeEventListener('contentchange', notify);
      paper.removeEventListener('viewchange', notify);
    };
  }, [paper]);
  const snapshotRef = useRef<MaterialSnapshot | null>(null);
  const getSnapshot = useCallback((): MaterialSnapshot => {
    let material: LayerBrushMaterial;
    let definitions: readonly ShaderParamDefinition[];
    let values: Readonly<Record<string, ShaderParamValue>>;
    try {
      if (!paper.layers.items.includes(layer)) return UNAVAILABLE_MATERIAL;
      material = layer.getBrushMaterial();
      definitions = material.getParameterDefinitions();
      values = material.getParameterValues();
    } catch {
      return UNAVAILABLE_MATERIAL;
    }
    const previous = snapshotRef.current;
    if (previous
      && previous.material === material
      && previous.definitions === definitions
      && previous.values === values) return previous;
    const sameTarget = previous !== null && previous.material === material && previous.definitions === definitions;
    const next: MaterialSnapshot = {
      material,
      definitions,
      values,
      revision: (previous?.revision ?? 0) + (sameTarget ? 0 : 1),
    };
    snapshotRef.current = next;
    return next;
  }, [layer, paper]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

interface LayerSectionProps {
  paper: LayerStripPaper;
  layer: LayerStripLayer;
  /** One-based display number, matching the Layer Rail. */
  number: number;
  active: boolean;
  enabled: boolean;
  collapsed: boolean;
  canInteract(): boolean;
  onActivate(): void;
  onToggleCollapsed(): void;
  onBeforeMaterialMutation(): void;
}

/**
 * One collapsible Layer entry. Its parameter panel binds to this Layer's own
 * Material, so editing a Layer never depends on, or changes, the active Layer.
 */
export function LayerSection({
  paper, layer, number, active, enabled, collapsed,
  canInteract, onActivate, onToggleCollapsed, onBeforeMaterialMutation,
}: LayerSectionProps) {
  const { material, definitions, values, revision } = useLayerMaterial(paper, layer);
  const [error, setError] = useState('');
  const label = `图层 ${number}${enabled ? '' : '（已禁用）'}`;

  // A detached control may fire from a render that already ended, so the guard
  // observes the latest interaction context instead of captured props only.
  const targetRef = useRef({ paper, layer, material, definitions, canInteract, revision });
  useLayoutEffect(() => {
    targetRef.current = { paper, layer, material, definitions, canInteract, revision };
  }, [paper, layer, material, definitions, canInteract, revision]);

  const isCurrentTarget = useCallback(() => {
    const target = targetRef.current;
    if (target.material === null || !target.canInteract()) return false;
    if (target.paper !== paper || target.layer !== layer || target.revision !== revision) return false;
    try {
      if (!paper.layers.items.includes(layer)) return false;
      const currentMaterial = layer.getBrushMaterial();
      return currentMaterial === target.material
        && currentMaterial.getParameterDefinitions() === target.definitions;
    } catch {
      return false;
    }
  }, [paper, layer, revision]);

  const getCurrentValue = useCallback((name: string): ShaderParamValue | null => {
    try {
      if (!isCurrentTarget() || material === null) return null;
      const value = material.getParameterValues()[name];
      return value === undefined ? null : value;
    } catch {
      return null;
    }
  }, [isCurrentTarget, material]);

  const changeParameter = (name: string, value: ShaderParamValue) => {
    try {
      if (!isCurrentTarget() || material === null) return;
      setError('');
      onBeforeMaterialMutation();
      if (!isCurrentTarget()) return;
      material.setParameter(name, value);
    } catch (caught) {
      setError(describeError(caught));
    }
  };

  return <div className="layer-section" data-layer-id={layer.id} data-active={String(active)} data-disabled={String(!enabled)} role="group" aria-label={label}>
    <div className="layer-section-header">
      <button
        className="layer-section-activate"
        type="button"
        aria-pressed={active}
        title={active ? `${label}（当前图层）` : `激活${label}`}
        onClick={onActivate}
      >
        <span className="layer-section-label">{label}</span>
        {active && <span className="layer-section-current" aria-hidden="true" />}
      </button>
      <button
        className="layer-section-toggle"
        type="button"
        aria-expanded={!collapsed}
        aria-label={`${collapsed ? '展开' : '折叠'}${label}`}
        title={collapsed ? '展开' : '折叠'}
        onClick={onToggleCollapsed}
      >
        {collapsed
          ? <ChevronRight size={18} strokeWidth={2.25} aria-hidden="true" />
          : <ChevronDown size={18} strokeWidth={2.25} aria-hidden="true" />}
      </button>
    </div>
    {!collapsed && <div className="layer-section-body">
      <ShaderParamsPanel
        key={revision}
        definitions={definitions}
        values={values}
        getCurrentValue={getCurrentValue}
        onChange={changeParameter}
        disabled={!canInteract()}
      />
      {error && <InlineFeedback tone="error" className="layer-section-error">{error}</InlineFeedback>}
    </div>}
  </div>;
}

export interface LayerSidebarProps {
  id?: string;
  paper: LayerStripPaper;
  collapsedLayerIds: ReadonlySet<string>;
  canInteract(): boolean;
  onToggleCollapsed(layerId: string): void;
  onExpandAll(): void;
  onCollapseAll(): void;
  onBeforeLayerMutation(): void;
  onBeforeMaterialMutation(): void;
}

/**
 * Overlay that exposes every Layer's parameters at once. It owns no layout
 * column and no responsive mode: the Canvas size never depends on it.
 */
export function LayerSidebar({
  id, paper, collapsedLayerIds, canInteract,
  onToggleCollapsed, onExpandAll, onCollapseAll,
  onBeforeLayerMutation, onBeforeMaterialMutation,
}: LayerSidebarProps) {
  usePaperLayers(paper);
  const [activationError, setActivationError] = useState('');
  const layers = paper.layers.items;
  const activeId = paper.layers.active.id;
  // Keep display order and numbering consistent with the Layer Rail.
  const rows = layers.map((layer, index) => ({ layer, number: index + 1 }));
  const allCollapsed = rows.every((row) => collapsedLayerIds.has(row.layer.id));
  const toggleAllLabel = allCollapsed ? '全部展开' : '全部折叠';

  const activateLayer = (layer: LayerStripLayer) => {
    if (layer.id === activeId) return;
    try {
      setActivationError('');
      onBeforeLayerMutation();
      paper.layers.activate(layer);
    } catch (caught) {
      setActivationError(describeError(caught));
    }
  };

  return <aside id={id} className="layer-sidebar" aria-label="图层侧栏">
    <div className="layer-sidebar-header">
      <h2>图层</h2>
      <div className="layer-sidebar-actions">
        <button
          type="button"
          aria-label={toggleAllLabel}
          title={toggleAllLabel}
          onClick={allCollapsed ? onExpandAll : onCollapseAll}
        >
          {allCollapsed
            ? <ChevronsUpDown size={18} aria-hidden="true" />
            : <ChevronsDownUp size={18} aria-hidden="true" />}
        </button>
      </div>
    </div>
    <div className="layer-sidebar-content">
      {activationError && <InlineFeedback tone="error" className="layer-sidebar-error">{activationError}</InlineFeedback>}
      {rows.map(({ layer, number }) => <LayerSection
        key={layer.id}
        paper={paper}
        layer={layer}
        number={number}
        active={layer.id === activeId}
        enabled={layer.enabled}
        collapsed={collapsedLayerIds.has(layer.id)}
        canInteract={canInteract}
        onActivate={() => activateLayer(layer)}
        onToggleCollapsed={() => onToggleCollapsed(layer.id)}
        onBeforeMaterialMutation={onBeforeMaterialMutation}
      />)}
    </div>
  </aside>;
}
