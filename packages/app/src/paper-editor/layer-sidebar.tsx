// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { ArrowDown, ArrowUp, ChevronRight, ChevronsDownUp, ChevronsUpDown, Copy, Eraser, Eye, EyeOff, LibraryBig, Link, LoaderCircle, Plus, SquarePenIcon, Trash2, Unlink } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { selectLocalizedText, type ShaderParamDefinition, type ShaderParamValue } from 'n1paper';

import { Button } from '@/components/button/Button';
import { CollapsePanel, CollapseRoot, CollapseToggle } from '@/components/collapse/Collapse';
import { InlineFeedback } from '@/components/feedback/Feedback';
import { ListItemRow, ListItemRowButton, ListItemRowLabel } from '@/components/list-item-row/ListItemRow';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/dialog/AlertDialog';
import { FieldLabel } from '@/components/field-label/FieldLabel';
import { shaderTextLanguageTag, t } from '@/i18n/i18n';
import { ShaderParamsPanel } from '@/shared/shader-parameters/shader-params-panel';

import type { LayerBrushMaterial, LayerStripLayer, LayerStripPaper } from '../toolbar/contracts';
import type { LayerActions } from '../toolbar/use-layer-actions';

interface MaterialSnapshot {
  /** Null while the Layer no longer belongs to the Paper, or its Material is unreadable. */
  readonly material: LayerBrushMaterial | null;
  readonly definitions: readonly ShaderParamDefinition[];
  readonly values: Readonly<Record<string, ShaderParamValue>>;
  /** Whether the committed Shader source uses this Layer's own strokes. */
  readonly acceptStrokes: boolean;
  /** Effect display name declared by the Shader source; empty when it declares none. */
  readonly name: string;
  /** Effect description declared by the Shader source; empty when it declares none. */
  readonly description: string;
  readonly revision: number;
}

/** Stable snapshot for a target that cannot be read; the owning Section is about to unmount. */
const UNAVAILABLE_MATERIAL: MaterialSnapshot = Object.freeze({
  material: null,
  definitions: Object.freeze([]) as readonly ShaderParamDefinition[],
  values: Object.freeze({}) as Readonly<Record<string, ShaderParamValue>>,
  // An unreadable Material must not hide the Section's activation entry point.
  acceptStrokes: true,
  name: '',
  description: '',
  revision: 0,
});

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Reads one Layer's Material independently of activation. The snapshot keeps
 * its identity until the Material, its definition list, its values or its
 * Shader metadata change, so the shared parameter panel only re-renders on real
 * changes.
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
    let acceptStrokes: boolean;
    let name: string;
    let description: string;
    try {
      if (!paper.layers.items.includes(layer)) return UNAVAILABLE_MATERIAL;
      material = layer.getBrushMaterial();
      definitions = material.getParameterDefinitions();
      values = material.getParameterValues();
      const metadata = material.getShaderMetadata();
      acceptStrokes = metadata.acceptStrokes;
      const languageTag = shaderTextLanguageTag();
      name = selectLocalizedText(metadata, 'name', languageTag)?.trim() ?? '';
      description = selectLocalizedText(metadata, 'description', languageTag)?.trim() ?? '';
    } catch {
      return UNAVAILABLE_MATERIAL;
    }
    const previous = snapshotRef.current;
    if (previous
      && previous.material === material
      && previous.definitions === definitions
      && previous.values === values
      && previous.acceptStrokes === acceptStrokes
      && previous.name === name
      && previous.description === description) return previous;
    const sameTarget = previous !== null && previous.material === material && previous.definitions === definitions;
    const next: MaterialSnapshot = {
      material,
      definitions,
      values,
      acceptStrokes,
      name,
      description,
      // A metadata-only change must not remount the parameter controls.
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
  /** Zero-based display number from the complete Layer collection, matching the Layer Rail. */
  number: number;
  /** The Layer the SDK currently activates, whether or not its Shader uses strokes. */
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
  const { material, definitions, values, acceptStrokes, name, description, revision } = useLayerMaterial(paper, layer);
  const [error, setError] = useState('');
  // The identity text stays name-free; the activation rail and action controls reuse it.
  const layerLabel = enabled ? t('layer.label', number) : t('layer.labelDisabled', number);
  // The visible title row, the Section group name and the expand/collapse entry point share this text.
  const displayLabel = name ? `${layerLabel} · ${name}` : layerLabel;
  const index = paper.layers.items.indexOf(layer);
  const pending = actions.duplicating || !actions.isCurrent(layer);
  const duplicating = actions.duplicatingLayer === layer;
  const sectionRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const revealOnExpandRef = useRef(false);
  const previousPositionRef = useRef<{ layer: LayerStripLayer; active: boolean; index: number } | null>(null);
  const activeLayer = paper.layers.active;
  // A Layer whose Shader ignores strokes can still be the SDK active Layer, but
  // the Sidebar shows no activation state or reveal for it.
  const shownActive = active && acceptStrokes;
  const confirmationTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [confirmation, setConfirmation] = useState<{ paper: LayerStripPaper; layer: LayerStripLayer; action: 'clear' | 'delete' } | null>(null);
  const confirmationValid = confirmation !== null && confirmation.paper === paper
    && confirmation.layer === layer && index >= 0 && actions.isCurrent(layer);
  const canDelete = paper.layers.items.length > 1 && !pending;

  useLayoutEffect(() => {
    const previous = previousPositionRef.current;
    previousPositionRef.current = { layer, active: shownActive, index };
    const reveal = (!collapsed && revealOnExpandRef.current)
      || (shownActive && (!previous || previous.layer !== layer || !previous.active || previous.index !== index));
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
  }, [active, activeLayer, collapsed, index, layer, revealOwnerRef, shownActive]);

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

  return <CollapseRoot ref={sectionRef} open={!collapsed} onOpenChange={(open) => {
    revealOwnerRef.current = null;
    revealOnExpandRef.current = open;
    onToggleCollapsed();
  }} className="layer-section" data-layer-id={layer.id} data-active={String(shownActive)} data-disabled={String(!enabled)} role="group" aria-label={displayLabel}>
    {acceptStrokes
      ? <span className="layer-section-rail" aria-hidden="true">
        <span className="layer-section-indicator" />
      </span>
      : <div className="layer-section-rail-placeholder" aria-hidden="true" />}
    <div className="layer-section-card">
      <ListItemRow
        className="layer-section-header"
        actions={<Button
          className="layer-section-eye"
          variant="ghost"
          size="icon"
          type="button"
          aria-label={t('layer.toggleEnabledAria', number, enabled)}
          aria-pressed={enabled}
          title={t('layer.toggleEnabled', enabled)}
          disabled={pending}
          onClick={() => actions.toggleEnabled(layer)}
        >
          {enabled ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}
        </Button>}
      >
        <CollapseToggle
          ref={toggleRef}
          render={<Button variant="disclosure" size="icon" />}
          className="layer-section-toggle"
          type="button"
          aria-label={t('layer.toggleCollapsedAria', displayLabel, collapsed)}
          title={t('layer.toggleCollapsed', collapsed)}
        >
          <ChevronRight size={18} strokeWidth={2.25} aria-hidden="true" />
        </CollapseToggle>
        {acceptStrokes
          ? <ListItemRowButton
            className="layer-section-activate"
            type="button"
            aria-label={t('layer.activate', displayLabel)}
            aria-pressed={active}
            title={active ? t('layer.current', layerLabel) : t('layer.activate', layerLabel)}
            disabled={pending}
            onClick={onActivate}
          >
            <ListItemRowLabel className="layer-section-label">
              <span className="layer-section-name-id">{layerLabel}</span>
              {name && <span className="layer-section-name">{` · ${name}`}</span>}
            </ListItemRowLabel>
          </ListItemRowButton>
          : <div className="layer-section-activate-static">
            <ListItemRowLabel className="layer-section-label">
              <span className="layer-section-name-id">{layerLabel}</span>
              {name && <span className="layer-section-name">{` · ${name}`}</span>}
            </ListItemRowLabel>
          </div>}
      </ListItemRow>
      <CollapsePanel ref={panelRef} id={`layer-section-body-${layer.id}`} className="layer-section-panel" inert={collapsed} aria-hidden={collapsed || undefined}>
        <div className="layer-section-body">
          <div className="layer-section-actions" role="group" aria-label={t('layer.sectionActionsAria', number)} aria-busy={duplicating}>
            <Button variant="ghost" size="icon" type="button"
              aria-label={t('layer.moveUpAria', number)} title={t('layer.moveUp')}
              disabled={pending || index <= 0} onClick={() => actions.move(layer, -1)}
            ><ArrowUp aria-hidden="true" /></Button>
            <Button variant="ghost" size="icon" type="button"
              aria-label={t('layer.moveDownAria', number)} title={t('layer.moveDown')}
              disabled={pending || index < 0 || index >= paper.layers.items.length - 1} onClick={() => actions.move(layer, 1)}
            ><ArrowDown aria-hidden="true" /></Button>
            <Button variant="ghost" size="icon" type="button"
              aria-label={t('layer.duplicateAria', number)} title={duplicating ? t('layer.duplicating') : t('layer.duplicate')}
              aria-busy={duplicating} disabled={pending} onClick={() => { void actions.duplicate(layer); }}
            >{duplicating ? <LoaderCircle aria-hidden="true" /> : <Copy aria-hidden="true" />}</Button>
            <Button className="layer-section-clear" data-tone="danger" variant="ghost" size="icon" type="button"
              aria-label={t('layer.clearAria', number)} title={t('layer.clear')} disabled={pending}
              onClick={(event) => {
                if (pending || !actions.isCurrent(layer)) return;
                confirmationTriggerRef.current = event.currentTarget;
                setConfirmation({ paper, layer, action: 'clear' });
              }}
            ><Eraser aria-hidden="true" /></Button>
            <Button className="layer-section-delete" data-tone="danger" variant="ghost" size="icon" type="button"
              aria-label={t('layer.deleteAria', number)} title={t('layer.delete')} disabled={!canDelete}
              onClick={(event) => {
                if (!canDelete) return;
                confirmationTriggerRef.current = event.currentTarget;
                setConfirmation({ paper, layer, action: 'delete' });
              }}
            ><Trash2 aria-hidden="true" /></Button>
          </div>
          <div className="layer-section-shader-header">
            <FieldLabel
              className="layer-section-shader-title"
              title={name || undefined}
              help={name && description ? {
                label: t('layer.helpLabel', name),
                content: description,
                disabled: !canInteract(),
              } : undefined}
            >{name || t('layer.effectFallback')}</FieldLabel>
            <div className="layer-section-shader-actions">
              <Button variant="ghost" size="icon" type="button" aria-label={t('layer.openTemplateLibraryAria', number)} title={t('layer.openTemplateLibrary')}
                disabled={pending || !canInteract()}
                onClick={() => { if (isCurrentTarget()) onOpenTemplateLibrary?.(layer); }}
              ><LibraryBig aria-hidden="true" /></Button>
              <Button variant="ghost" size="icon" type="button" aria-label={t('layer.editShaderAria', number)} title={t('layer.editShader')}
                disabled={pending || !canInteract()}
                onClick={() => { if (isCurrentTarget()) onEditShader?.(layer); }}
              ><SquarePenIcon aria-hidden="true" /></Button>
            </div>
          </div>
          <div className="layer-section-params">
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
        </div>
      </CollapsePanel>
    </div>
    <AlertDialog open={confirmationValid} onOpenChange={(next) => { if (!next) setConfirmation(null); }}>
      <AlertDialogContent finalFocus={() => confirmationTriggerRef.current}>
        <AlertDialogHeader>
          <AlertDialogTitle>{confirmation?.action === 'clear'
            ? t('layer.clearConfirmTitle', number)
            : active ? t('layer.deleteCurrentConfirmTitle') : t('layer.deleteConfirmTitle', number)}</AlertDialogTitle>
          <AlertDialogDescription>{confirmation?.action === 'clear'
            ? t('layer.clearConfirmDescription')
            : t('layer.confirmDescription')}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel label={t('common.cancel')} />
          <AlertDialogAction label={t('common.confirm')} variant="destructive" disabled={confirmation?.action === 'clear' ? pending : !canDelete} onClick={() => {
            setConfirmation(null);
            if (!confirmationValid) return;
            if (confirmation.action === 'clear') actions.clear(layer);
            else actions.remove(layer);
          }} />
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </CollapseRoot>;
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
  const linkLabel = t(paper.viewLinked ? 'layer.link' : 'layer.unlink');
  // Keep display order and numbering consistent with the Layer Rail: the
  // number is the zero-based index in the complete Layer collection.
  const rows = layers.map((layer, index) => ({ layer, number: index }));
  const allCollapsed = rows.every((row) => collapsedLayerIds.has(row.layer.id));
  const toggleAllLabel = allCollapsed ? t('layer.expandAll') : t('layer.collapseAll');

  return <aside id={id} className="layer-sidebar" aria-label={t('layer.sidebar.label')}>
    <div className="layer-sidebar-header">
      <h2>{t('layer.sidebar.title')}</h2>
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
            ? <Link aria-hidden="true" />
            : <Unlink aria-hidden="true" />}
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
    </div>
    <div className="layer-sidebar-footer">
      {actions.error && <InlineFeedback tone="error" className="layer-sidebar-error">{actions.error}</InlineFeedback>}
      <Button
        type="button"
        aria-label={t('layer.add')}
        disabled={actions.duplicating || !canInteract()}
        onClick={() => { actions.add(); }}
      ><Plus data-icon="inline-start" aria-hidden="true" />{t('layer.add')}</Button>
    </div>
  </aside>;
}
