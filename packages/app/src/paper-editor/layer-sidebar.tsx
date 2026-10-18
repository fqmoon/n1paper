// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Link2, MoreHorizontal, Plus, Unlink2 } from 'lucide-react';
import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { ShaderParamDefinition, ShaderParamValue } from 'n1paper';

import { Button } from '@/components/button/Button';
import { InlineFeedback } from '@/components/feedback/Feedback';
import { ListItemRow, ListItemRowButton, ListItemRowLabel } from '@/components/list-item-row/ListItemRow';
import { PopoverTrigger } from '@/components/popover/Popover';
import { ShaderParamsPanel } from '@/shared/shader-parameters/shader-params-panel';

import type { LayerBrushMaterial, LayerStripLayer, LayerStripPaper } from '../toolbar/contracts';
import { LayerMenu } from '../toolbar/layer-menu';
import type { LayerActions } from '../toolbar/use-layer-actions';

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
  menu: ReactNode;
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
  paper, layer, number, active, enabled, collapsed, menu,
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
    <ListItemRow
      className="layer-section-header"
      menu={menu}
      actions={<Button
        className="layer-section-toggle"
        variant="ghost"
        size="icon"
        type="button"
        aria-expanded={!collapsed}
        aria-label={`${collapsed ? '展开' : '折叠'}${label}`}
        title={collapsed ? '展开' : '折叠'}
        onClick={onToggleCollapsed}
      >
        {collapsed
          ? <ChevronRight size={18} strokeWidth={2.25} aria-hidden="true" />
          : <ChevronDown size={18} strokeWidth={2.25} aria-hidden="true" />}
      </Button>}
    >
      <ListItemRowButton
        className="layer-section-activate"
        type="button"
        aria-pressed={active}
        title={active ? `${label}（当前图层）` : `激活${label}`}
        onClick={onActivate}
      >
        <ListItemRowLabel className="layer-section-label">{label}</ListItemRowLabel>
        {active && <span className="layer-section-current" aria-hidden="true" />}
      </ListItemRowButton>
    </ListItemRow>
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
  actions: LayerActions;
  collapsedLayerIds: ReadonlySet<string>;
  canInteract(): boolean;
  onToggleCollapsed(layerId: string): void;
  onExpandAll(): void;
  onCollapseAll(): void;
  onBeforeMaterialMutation(): void;
}

/**
 * Overlay that exposes every Layer's parameters at once. It owns no layout
 * column and no responsive mode: the Canvas size never depends on it.
 */
export function LayerSidebar({
  id, paper, actions, collapsedLayerIds, canInteract,
  onToggleCollapsed, onExpandAll, onCollapseAll,
  onBeforeMaterialMutation,
}: LayerSidebarProps) {
  const [menuLayer, setMenuLayer] = useState<LayerStripLayer | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const revealLayerRef = useRef<LayerStripLayer | null>(null);
  const layers = paper.layers.items;
  const activeId = paper.layers.active.id;
  const menuTarget = menuLayer ?? paper.layers.active;
  const linkLabel = paper.viewLinked ? 'Link' : 'Unlink';
  // Keep display order and numbering consistent with the Layer Rail.
  const rows = layers.map((layer, index) => ({ layer, number: index + 1 }));
  const allCollapsed = rows.every((row) => collapsedLayerIds.has(row.layer.id));
  const toggleAllLabel = allCollapsed ? '全部展开' : '全部折叠';

  useLayoutEffect(() => {
    const added = revealLayerRef.current;
    if (!added) return;
    revealLayerRef.current = null;
    if (!layers.includes(added)) return;
    const section = [...(contentRef.current?.querySelectorAll<HTMLElement>('.layer-section') ?? [])]
      .find((entry) => entry.dataset.layerId === added.id);
    section?.querySelector('.layer-section-header')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [layers]);

  return <LayerMenu
    actions={actions}
    target={menuTarget}
    open={menuOpen}
    triggerId={`layer-sidebar-menu-${menuTarget.id}`}
    triggerRef={menuTriggerRef}
    onOpenChange={setMenuOpen}
  ><aside id={id} className="layer-sidebar" aria-label="图层侧栏">
    <div className="layer-sidebar-header">
      <h2>图层</h2>
      <div className="layer-sidebar-controls">
        <button
          className="layer-sidebar-link"
          type="button"
          aria-label={linkLabel}
          aria-pressed={paper.viewLinked}
          title={linkLabel}
          disabled={actions.duplicating || !canInteract()}
          onClick={() => actions.toggleLinked()}
        >
          {paper.viewLinked
            ? <Link2 size={20} strokeWidth={2.25} aria-hidden="true" />
            : <Unlink2 size={20} strokeWidth={2.25} aria-hidden="true" />}
        </button>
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
    </div>
    <div ref={contentRef} className="layer-sidebar-content">
      {actions.error && !menuOpen && <InlineFeedback tone="error" className="layer-sidebar-error">{actions.error}</InlineFeedback>}
      {rows.map(({ layer, number }) => <LayerSection
        key={layer.id}
        paper={paper}
        layer={layer}
        number={number}
        active={layer.id === activeId}
        enabled={layer.enabled}
        collapsed={collapsedLayerIds.has(layer.id)}
        canInteract={canInteract}
        onActivate={() => actions.activate(layer)}
        onToggleCollapsed={() => onToggleCollapsed(layer.id)}
        onBeforeMaterialMutation={onBeforeMaterialMutation}
        menu={<PopoverTrigger
          render={<Button variant="ghost" size="icon" />}
          id={`layer-sidebar-menu-${layer.id}`}
          ref={layer === menuTarget ? menuTriggerRef : undefined}
          className="layer-section-menu"
          type="button"
          aria-label={`图层 ${number} 菜单`}
          title={`图层 ${number} 菜单`}
          disabled={!canInteract()}
          onClick={(event) => {
            event.preventBaseUIHandler();
            if (menuLayer !== layer) actions.clearError();
            setMenuLayer(layer);
            setMenuOpen(!(menuOpen && menuLayer === layer));
          }}
        ><MoreHorizontal size={18} aria-hidden="true" /></PopoverTrigger>}
      />)}
      <Button
        type="button"
        aria-label="添加图层"
        disabled={actions.duplicating || !canInteract()}
        onClick={() => {
          const added = actions.add();
          if (!added) return;
          revealLayerRef.current = added;
          setMenuOpen(false);
        }}
      ><Plus data-icon="inline-start" aria-hidden="true" />添加图层</Button>
    </div>
  </aside></LayerMenu>;
}
