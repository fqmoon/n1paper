// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Collapsible } from '@base-ui/react/collapsible';
import { ArrowDown, ArrowUp, ChevronRight, ChevronsDownUp, ChevronsUpDown, Copy, Eraser, Eye, EyeOff, LibraryBig, Link2, LoaderCircle, Plus, SquarePenIcon, Trash2, Unlink2 } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import type { ShaderParamDefinition, ShaderParamValue } from 'n1paper';

import { Button } from '@/components/button/Button';
import { InlineFeedback } from '@/components/feedback/Feedback';
import { ListItemRow, ListItemRowButton, ListItemRowLabel } from '@/components/list-item-row/ListItemRow';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/dialog/AlertDialog';
import { ShaderParamsPanel } from '@/shared/shader-parameters/shader-params-panel';

import type { LayerBrushMaterial, LayerStripLayer, LayerStripPaper } from '../toolbar/contracts';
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

function revealLayerSection(section: HTMLElement | null) {
  const content = section?.closest<HTMLElement>('.layer-sidebar-content');
  if (!content || !section) return;
  const bounds = section.getBoundingClientRect();
  const panel = section.querySelector<HTMLElement>('.layer-section-panel');
  const body = panel?.querySelector<HTMLElement>('.layer-section-body');
  // Measure the final layout, not the Panel's intermediate animated height.
  const height = bounds.height - (panel?.getBoundingClientRect().height ?? 0)
    + (section.hasAttribute('data-open') ? (body?.getBoundingClientRect().height ?? 0) : 0);
  const viewport = content.getBoundingClientRect();
  const delta = height > content.clientHeight || bounds.top < viewport.top
    ? bounds.top - viewport.top
    : Math.max(0, bounds.top + height - viewport.bottom);
  if (Math.abs(delta) > 1) content.scrollBy({ top: delta, behavior: 'instant' });
}

interface LayerSectionProps {
  paper: LayerStripPaper;
  layer: LayerStripLayer;
  /** One-based display number, matching the Layer Rail. */
  number: number;
  active: boolean;
  enabled: boolean;
  collapsed: boolean;
  actions: LayerActions;
  revealOwnerRef: RefObject<LayerStripLayer | null>;
  canInteract(): boolean;
  onActivate(): void;
  onToggleCollapsed(): void;
  onBeforeMaterialMutation(): void;
  onEditShader?(layer: LayerStripLayer): void;
  onOpenTemplateLibrary?(layer: LayerStripLayer): void;
}

/**
 * One collapsible Layer entry. Its parameter panel binds to this Layer's own
 * Material, so editing a Layer never depends on, or changes, the active Layer.
 */
export function LayerSection({
  paper, layer, number, active, enabled, collapsed, actions, revealOwnerRef,
  canInteract, onActivate, onToggleCollapsed, onBeforeMaterialMutation, onEditShader, onOpenTemplateLibrary,
}: LayerSectionProps) {
  const { material, definitions, values, revision } = useLayerMaterial(paper, layer);
  const [error, setError] = useState('');
  const label = `图层 ${number}${enabled ? '' : '（已禁用）'}`;
  const index = paper.layers.items.indexOf(layer);
  const pending = actions.duplicating || !actions.isCurrent(layer);
  const duplicating = actions.duplicatingLayer === layer;
  const sectionRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const revealOnExpandRef = useRef(false);
  const previousPositionRef = useRef<{ layer: LayerStripLayer; active: boolean; index: number } | null>(null);
  const activeLayer = paper.layers.active;
  const confirmationTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [confirmation, setConfirmation] = useState<{ paper: LayerStripPaper; layer: LayerStripLayer; action: 'clear' | 'delete' } | null>(null);
  const confirmationValid = confirmation !== null && confirmation.paper === paper
    && confirmation.layer === layer && index >= 0 && actions.isCurrent(layer);
  const canDelete = paper.layers.items.length > 1 && !pending;

  useLayoutEffect(() => {
    const previous = previousPositionRef.current;
    previousPositionRef.current = { layer, active, index };
    const reveal = (!collapsed && revealOnExpandRef.current)
      || (active && (!previous || previous.layer !== layer || !previous.active || previous.index !== index));
    revealOnExpandRef.current = false;
    const panel = panelRef.current;
    if (collapsed && panel?.contains(document.activeElement)) toggleRef.current?.focus({ preventScroll: true });
    if (!reveal) return;
    revealOwnerRef.current = layer;
    revealLayerSection(sectionRef.current);
    // A growing Panel can initially limit scrollTop. Correct once it reaches
    // its final size; a later toggle, activation or removal cancels this check.
    const onTransitionEnd = (event: TransitionEvent) => {
      if (event.target !== panel || event.propertyName !== 'height') return;
      panel?.removeEventListener('transitionend', onTransitionEnd);
      if (revealOwnerRef.current === layer) revealLayerSection(sectionRef.current);
    };
    panel?.addEventListener('transitionend', onTransitionEnd);
    return () => panel?.removeEventListener('transitionend', onTransitionEnd);
  }, [active, activeLayer, collapsed, index, layer, revealOwnerRef]);

  useEffect(() => {
    if (confirmation && !confirmationValid) setConfirmation(null);
  }, [confirmation, confirmationValid]);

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

  return <Collapsible.Root ref={sectionRef} open={!collapsed} onOpenChange={(open) => {
    revealOwnerRef.current = null;
    revealOnExpandRef.current = open;
    onToggleCollapsed();
  }} className="layer-section" data-layer-id={layer.id} data-active={String(active)} data-disabled={String(!enabled)} role="group" aria-label={label}>
    <Button
      variant="ghost"
      size="stretch"
      className="layer-section-rail"
      type="button"
      aria-label={`激活${label}`}
      aria-pressed={active}
      disabled={pending}
      title={active ? `${label}（当前图层）` : `激活${label}`}
      onClick={onActivate}
    >
      <span className="layer-section-indicator" aria-hidden="true" />
    </Button>
    <div className="layer-section-card">
      <ListItemRow
        className="layer-section-header"
        actions={<Button
          className="layer-section-eye"
          variant="ghost"
          size="icon"
          type="button"
          aria-label={`${enabled ? '禁用' : '启用'}图层 ${number}`}
          aria-pressed={enabled}
          title={enabled ? '禁用图层' : '启用图层'}
          disabled={pending}
          onClick={() => actions.toggleEnabled(layer)}
        >
          {enabled ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}
        </Button>}
      >
        <Collapsible.Trigger
          ref={toggleRef}
          render={<ListItemRowButton />}
          className="layer-section-toggle"
          type="button"
          aria-label={`${collapsed ? '展开' : '折叠'}${label}`}
          title={collapsed ? '展开' : '折叠'}
        >
          <ChevronRight size={18} strokeWidth={2.25} aria-hidden="true" />
          <ListItemRowLabel className="layer-section-label">{label}</ListItemRowLabel>
        </Collapsible.Trigger>
      </ListItemRow>
      <Collapsible.Panel ref={panelRef} id={`layer-section-body-${layer.id}`} className="layer-section-panel" inert={collapsed} aria-hidden={collapsed || undefined}>
        <div className="layer-section-body">
          <div className="layer-section-actions" role="group" aria-label={`图层 ${number} 操作`} aria-busy={duplicating}>
            <Button variant="ghost" size="icon" type="button"
              aria-label={`上移图层 ${number}`} title="上移一层"
              disabled={pending || index <= 0} onClick={() => actions.move(layer, -1)}
            ><ArrowUp aria-hidden="true" /></Button>
            <Button variant="ghost" size="icon" type="button"
              aria-label={`下移图层 ${number}`} title="下移一层"
              disabled={pending || index < 0 || index >= paper.layers.items.length - 1} onClick={() => actions.move(layer, 1)}
            ><ArrowDown aria-hidden="true" /></Button>
            <Button variant="ghost" size="icon" type="button"
              aria-label={`复制图层 ${number}`} title={duplicating ? '正在复制…' : '复制图层'}
              aria-busy={duplicating} disabled={pending} onClick={() => { void actions.duplicate(layer); }}
            >{duplicating ? <LoaderCircle aria-hidden="true" /> : <Copy aria-hidden="true" />}</Button>
            <Button className="layer-section-clear" data-tone="danger" variant="ghost" size="icon" type="button"
              aria-label={`清空图层 ${number}`} title="清空图层" disabled={pending}
              onClick={(event) => {
                if (pending || !actions.isCurrent(layer)) return;
                confirmationTriggerRef.current = event.currentTarget;
                setConfirmation({ paper, layer, action: 'clear' });
              }}
            ><Eraser aria-hidden="true" /></Button>
            <Button className="layer-section-delete" data-tone="danger" variant="ghost" size="icon" type="button"
              aria-label={`删除图层 ${number}`} title="删除图层" disabled={!canDelete}
              onClick={(event) => {
                if (!canDelete) return;
                confirmationTriggerRef.current = event.currentTarget;
                setConfirmation({ paper, layer, action: 'delete' });
              }}
            ><Trash2 aria-hidden="true" /></Button>
          </div>
          <div className="layer-section-shader-header">
            <span>渲染效果</span>
            <div className="layer-section-shader-actions">
              <Button variant="outline" type="button" aria-label={`打开图层 ${number} 模板库`} title="打开模板库"
                disabled={pending || !canInteract()}
                onClick={() => { if (isCurrentTarget()) onOpenTemplateLibrary?.(layer); }}
              ><LibraryBig aria-hidden="true" />模板</Button>
              <Button variant="outline" type="button" aria-label={`编辑图层 ${number} Shader`} title="打开 Shader Editor"
                disabled={pending || !canInteract()}
                onClick={() => { if (isCurrentTarget()) onEditShader?.(layer); }}
              ><SquarePenIcon aria-hidden="true" />编辑</Button>
            </div>
          </div>
          <ShaderParamsPanel
            key={revision}
            definitions={definitions}
            values={values}
            getCurrentValue={getCurrentValue}
            onChange={changeParameter}
            disabled={!canInteract()}
          />
          {error && <InlineFeedback tone="error" className="layer-section-error">{error}</InlineFeedback>}
        </div>
      </Collapsible.Panel>
    </div>
    <AlertDialog open={confirmationValid} onOpenChange={(next) => { if (!next) setConfirmation(null); }}>
      <AlertDialogContent finalFocus={() => confirmationTriggerRef.current}>
        <AlertDialogHeader>
          <AlertDialogTitle>{confirmation?.action === 'clear'
            ? `清空图层 ${number}？`
            : active ? '删除当前图层？' : `删除图层 ${number}？`}</AlertDialogTitle>
          <AlertDialogDescription>{confirmation?.action === 'clear'
            ? '将清空该图层的全部笔画，此操作不可撤销！'
            : '此操作不可撤销！'}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel />
          <AlertDialogAction variant="destructive" disabled={confirmation?.action === 'clear' ? pending : !canDelete} onClick={() => {
            setConfirmation(null);
            if (!confirmationValid) return;
            if (confirmation.action === 'clear') actions.clear(layer);
            else actions.remove(layer);
          }} />
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </Collapsible.Root>;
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
  onEditShader?(layer: LayerStripLayer): void;
  onOpenTemplateLibrary?(layer: LayerStripLayer): void;
}

/**
 * Overlay that exposes every Layer's parameters at once. It owns no layout
 * column and no responsive mode: the Canvas size never depends on it.
 */
export function LayerSidebar({
  id, paper, actions, collapsedLayerIds, canInteract,
  onToggleCollapsed, onExpandAll, onCollapseAll,
  onBeforeMaterialMutation, onEditShader, onOpenTemplateLibrary,
}: LayerSidebarProps) {
  const revealOwnerRef = useRef<LayerStripLayer | null>(null);
  const layers = paper.layers.items;
  const activeLayer = paper.layers.active;
  const linkLabel = paper.viewLinked ? 'Link' : 'Unlink';
  // Keep display order and numbering consistent with the Layer Rail.
  const rows = layers.map((layer, index) => ({ layer, number: index + 1 }));
  const allCollapsed = rows.every((row) => collapsedLayerIds.has(row.layer.id));
  const toggleAllLabel = allCollapsed ? '全部展开' : '全部折叠';

  return <aside id={id} className="layer-sidebar" aria-label="图层侧栏">
    <div className="layer-sidebar-header">
      <h2>图层</h2>
      <div className="layer-sidebar-controls">
        <Button
          className="layer-sidebar-link"
          variant="ghost"
          size="icon"
          type="button"
          aria-label={linkLabel}
          aria-pressed={paper.viewLinked}
          title={linkLabel}
          disabled={actions.duplicating || !canInteract()}
          onClick={() => actions.toggleLinked()}
        >
          {paper.viewLinked
            ? <Link2 aria-hidden="true" />
            : <Unlink2 aria-hidden="true" />}
        </Button>
        <div className="layer-sidebar-actions">
          <Button
            variant="ghost"
            size="icon"
            type="button"
            aria-label={toggleAllLabel}
            title={toggleAllLabel}
            onClick={() => {
              revealOwnerRef.current = null;
              if (allCollapsed) onExpandAll();
              else onCollapseAll();
            }}
          >
            {allCollapsed
              ? <ChevronsUpDown aria-hidden="true" />
              : <ChevronsDownUp aria-hidden="true" />}
          </Button>
        </div>
      </div>
    </div>
    <div className="layer-sidebar-content"
      onWheelCapture={() => { revealOwnerRef.current = null; }}
      onPointerDownCapture={() => { revealOwnerRef.current = null; }}
      onKeyDownCapture={() => { revealOwnerRef.current = null; }}
    >
      {actions.error && <InlineFeedback tone="error" className="layer-sidebar-error">{actions.error}</InlineFeedback>}
      {rows.map(({ layer, number }) => <LayerSection
        key={layer.id}
        paper={paper}
        layer={layer}
        number={number}
        active={layer === activeLayer}
        enabled={layer.enabled}
        collapsed={collapsedLayerIds.has(layer.id)}
        actions={actions}
        revealOwnerRef={revealOwnerRef}
        canInteract={canInteract}
        onActivate={() => actions.activate(layer)}
        onToggleCollapsed={() => onToggleCollapsed(layer.id)}
        onBeforeMaterialMutation={onBeforeMaterialMutation}
        onEditShader={onEditShader}
        onOpenTemplateLibrary={onOpenTemplateLibrary}
      />)}
      <Button
        type="button"
        aria-label="添加图层"
        disabled={actions.duplicating || !canInteract()}
        onClick={() => { actions.add(); }}
      ><Plus data-icon="inline-start" aria-hidden="true" />添加图层</Button>
    </div>
  </aside>;
}
