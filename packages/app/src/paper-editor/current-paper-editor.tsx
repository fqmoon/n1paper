// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type RefObject } from 'react';
import { isCompatibleShaderApiVersion } from 'n1paper';
import type { BrushMaterial, N1Paper, PaperImportResult, PaperShaderVersionWarning } from 'n1paper';
import wasmUrl from 'n1paper/n1paper-core.wasm?url';
import type { WorkspaceSession } from '../paper-workspace/workspace-session';
import type { PaperLoadState } from '../paper-workspace/use-paper-workspace';
import type { PaperCanvasController } from './paper-canvas';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '../components/dialog/AlertDialog';
import { Notice, NoticeRegion } from '../components/feedback/Feedback';
import { t } from '@/i18n/i18n';
import { formatLocalName } from '../paper-workspace/local-name';
import { groupShaderParameterWarnings, ShaderParameterRecoveryNotice } from './shader-parameter-recovery-notice';
import { dispatchPaperStatus, PaperStatusPanel } from '../paper-status-panel';
import { ShaderEditorSessionWindow } from '../shader-editor/shader-editor-window';
import type { ShaderTarget } from '../shader-editor/contracts';
import { useShaderEditorSession, type ShaderEditorSession, type ShaderTemplateSnapshot } from '../shader-editor/shader-editor-session';
import { applyShaderTemplateToTargetWithEditor, hasSameShaderTarget } from '../shader-editor/apply-shader-template';
import type { AppTemplateStore } from '../templates/app-template-store';
import { SaveAsTemplateDialog, type ShaderTemplate as LibraryShaderTemplate, type ShaderTemplateApplyResult, type ShaderTemplateLibraryDialogProps } from '../template-library';
import type { LayerStripLayer } from '../toolbar/contracts';
import { PaperDrawingRegion } from './paper-drawing-region';
import { useWorkspaceSidebar } from '../sidebar/workspace-layout';
import type { DrawingBlockedFeedback, DrawingBlockedListener } from '../input/drawing-feedback';

interface ShaderEditBinding {
  readonly target: ShaderTarget;
  readonly paper: N1Paper;
  readonly material: BrushMaterial;
  readonly layer: N1Paper['layers']['active'];
}

interface DisplayedShaderVersionWarning extends PaperShaderVersionWarning {
  readonly layerNumber: number;
}

/** Template dialogs that can carry a template failure locally while they stay open. */
type TemplateCarrier = 'library' | 'saveAs';

interface CurrentPaperEditorProps {
  paper: N1Paper | null;
  workspaceSession: WorkspaceSession | null;
  paperLoadState: PaperLoadState;
  deviceLost: boolean;
  loadedPaper: { result?: PaperImportResult } | null;
  canvas: HTMLCanvasElement | null;
  onCanvasReady(canvas: HTMLCanvasElement): void;
  onTriggerRootReady(root: HTMLDivElement | null): void;
  inputRef: RefObject<PaperCanvasController | null>;
  shaderSession: ShaderEditorSession;
  templateStore: AppTemplateStore;
  TemplateLibrary: ComponentType<ShaderTemplateLibraryDialogProps>;
  resolutionScale: number;
  positionWindowMs: number;
  speedWindowMs: number;
  holdToEraseEnabled: boolean;
  fingerDrawingEnabled: boolean;
  isPaperReady(): boolean;
  runtimeError: string;
  reportError(message: string): void;
  statusEvents: EventTarget;
}

function describeError(caught: unknown) {
  if (caught instanceof Error && caught.message) return caught.message;
  if (typeof caught === 'string' && caught) return caught;
  if (caught && typeof caught === 'object' && 'message' in caught) {
    const message = (caught as { message?: unknown }).message;
    if (typeof message === 'string' && message) return message;
  }
  return t('common.errorUnknown');
}

/** A fresh template starts with the same generated name a fresh Paper gets. */
function defaultTemplateName(now = new Date()) {
  return formatLocalName(now);
}

/** Current document editing owns its dialogs and projections, not the Workspace. */
export const CurrentPaperEditor = memo(function CurrentPaperEditor({
  paper, workspaceSession, paperLoadState, deviceLost, loadedPaper, canvas,
  onCanvasReady, onTriggerRootReady, inputRef, shaderSession: suppliedShaderSession,
  templateStore, TemplateLibrary: TemplateLibraryView, resolutionScale, positionWindowMs,
  speedWindowMs, holdToEraseEnabled, fingerDrawingEnabled, isPaperReady, runtimeError, reportError: setError, statusEvents,
}: CurrentPaperEditorProps) {
  const { closeOverlay: closeLayerSidebarOverlay } = useWorkspaceSidebar('layer');
  const [templates, setTemplates] = useState<readonly LibraryShaderTemplate[]>([]);
  const [templateLibraryOpen, setTemplateLibraryOpen] = useState(false);
  const [saveTemplateDialogOpen, setSaveTemplateDialogOpen] = useState(false);
  const [saveTemplateDefaultName, setSaveTemplateDefaultName] = useState('');
  const [shaderFallbackLayerNumbers, setShaderFallbackLayerNumbers] = useState<readonly number[]>([]);
  const [shaderFallbackWarningVisible, setShaderFallbackWarningVisible] = useState(false);
  const [shaderVersionWarnings, setShaderVersionWarnings] = useState<readonly DisplayedShaderVersionWarning[]>([]);
  const [shaderVersionWarningVisible, setShaderVersionWarningVisible] = useState(false);
  // Persisted-parameter recovery belongs to one load of one file. Keeping the
  // loaded result these states point at means a new load (a fresh object per
  // successful load) reopens the notice without any extra reset step.
  const [dismissedShaderParameterWarnings, setDismissedShaderParameterWarnings] = useState<object | null>(null);
  const [expandedShaderParameterWarnings, setExpandedShaderParameterWarnings] = useState<object | null>(null);
  const [drawingBlocked, setDrawingBlocked] = useState<DrawingBlockedFeedback | null>(null);
  const shaderBindingRef = useRef<ShaderEditBinding | null>(null);
  const templateBindingRef = useRef<ShaderEditBinding | null>(null);
  const shaderEditorFocusRef = useRef<HTMLElement | null>(null);
  const pendingTemplateSnapshotRef = useRef<ShaderTemplateSnapshot | null>(null);
  const templateInitializationRef = useRef<Promise<void> | null>(null);
  const templateLibraryFocusRef = useRef<HTMLElement | null>(null);
  const shaderConfirmationFocusRef = useRef<HTMLElement | null>(null);
  const statusElementRef = useRef<HTMLDivElement>(null);
  const viewLinkStatusElementRef = useRef<HTMLDivElement>(null);
  // A late template failure can stay local only while the dialog session that
  // started it is still showing. Tokens keep a reopened dialog from being
  // mistaken for the original session that no longer exists.
  const activeCarriersRef = useRef<Record<TemplateCarrier, object | null>>({ library: null, saveAs: null });

  const carriesTemplateFailureLocally = (carrier: TemplateCarrier, token: object | null) =>
    token !== null && activeCarriersRef.current[carrier] === token && isPaperReady();

  useEffect(() => {
    const element = statusElementRef.current;
    const viewLinkElement = viewLinkStatusElementRef.current;
    if (!element || !viewLinkElement) return;
    const panel = new PaperStatusPanel({ persistence: element, viewLink: viewLinkElement }, statusEvents);
    return () => panel.destroy();
  }, [statusEvents]);

  const onViewLinkedChange = useCallback((linked: boolean) => {
    dispatchPaperStatus(statusEvents, { operation: 'view-link', linked });
  }, [statusEvents]);

  useEffect(() => {
    if (!paper || !loadedPaper || deviceLost) return;
    const fallbackIds = new Set(paper.getShaderFallbackLayers().map((layer) => layer.id));
    const layerNumbers = paper.layers.items.reduce<number[]>((numbers, layer, index) => {
      if (fallbackIds.has(layer.id)) numbers.push(index);
      return numbers;
    }, []);
    const warningById = new Map(loadedPaper.result?.shaderVersionWarnings.map((warning) => [warning.layerId, warning]) ?? []);
    const warnings = paper.layers.items.flatMap((layer, index) => {
      const warning = warningById.get(layer.id);
      return warning ? [{ ...warning, layerNumber: index }] : [];
    });
    setShaderFallbackLayerNumbers(layerNumbers);
    setShaderFallbackWarningVisible(layerNumbers.length > 0);
    setShaderVersionWarnings(warnings);
    setShaderVersionWarningVisible(warnings.length > 0);
  }, [paper, loadedPaper, deviceLost]);

  const shaderParameterWarningGroups = useMemo(() => (paper && loadedPaper?.result
    ? groupShaderParameterWarnings(paper.layers.items, loadedPaper.result.shaderParameterWarnings)
    : []), [paper, loadedPaper]);

  // Async callbacks consult the latest document context, including transitions
  // that reuse the same runtime Paper for a different persisted document.
  const contextRef = useRef<{ paper: N1Paper | null; workspaceSession: WorkspaceSession | null; ready(): boolean } | null>(null);
  useLayoutEffect(() => {
    contextRef.current = { paper, workspaceSession, ready: () => paperLoadState === 'ready' && !deviceLost && isPaperReady() };
    return () => { contextRef.current = null; };
  }, [paper, workspaceSession, paperLoadState, deviceLost, isPaperReady]);

  const onDrawingBlocked = useCallback<DrawingBlockedListener>((feedback) => {
    setDrawingBlocked(feedback && contextRef.current?.ready() ? feedback : null);
  }, []);
  useLayoutEffect(() => {
    setDrawingBlocked(null);
  }, [paper, workspaceSession, paperLoadState, deviceLost, loadedPaper]);
  useEffect(() => {
    if (!drawingBlocked) return;
    const timeout = setTimeout(() => {
      setDrawingBlocked((current) => current === drawingBlocked ? null : current);
    }, 2500);
    return () => clearTimeout(timeout);
  }, [drawingBlocked]);

  const bindingIsCurrent = useCallback((binding: ShaderEditBinding | null): binding is ShaderEditBinding => {
    const context = contextRef.current;
    if (!binding || !context || !context.ready() || context.paper !== binding.paper
      || context.workspaceSession?.currentPaper.currentPaperId !== binding.target.paperId) return false;
    try {
      return binding.paper.layers.items.includes(binding.layer) && binding.layer.getBrushMaterial() === binding.material;
    } catch { return false; }
  }, []);

  const captureBinding = useCallback((requestedLayer: LayerStripLayer): ShaderEditBinding | null => {
    const layer = paper?.layers.items.find((candidate) => candidate === requestedLayer);
    const paperId = workspaceSession?.currentPaper.currentPaperId;
    if (!paper || !layer || !paperId || !isPaperReady()) return null;
    const binding = { target: { paperId, layerId: layer.id }, paper, layer, material: layer.getBrushMaterial() };
    return bindingIsCurrent(binding) ? binding : null;
  }, [paper, workspaceSession, isPaperReady, bindingIsCurrent]);

  const applyShaderSource = async (source: string, target: ShaderTarget) => {
    const binding = shaderBindingRef.current;
    const isCurrent = () => bindingIsCurrent(binding) && shaderBindingRef.current === binding && binding.target === target;
    if (!isCurrent() || !binding) throw new Error('Shader Editor session target is no longer available');
    inputRef.current?.endActiveStroke();
    if (!isCurrent()) throw new Error('Shader Editor session target is no longer available');
    await binding.material.setShaderSource(source);
    if (!isCurrent()) throw new Error('Shader Editor session target is no longer available');
    binding.paper.requestRender();
  };
  const { session: shaderSession, target: shaderTarget } = useShaderEditorSession({ onApply: applyShaderSource }, suppliedShaderSession);
  const [shaderConfirmation, setShaderConfirmation] = useState<{
    kind: 'overwrite' | 'discard';
    snapshot: ReturnType<typeof shaderSession.getSnapshot>;
    binding: ShaderEditBinding | null;
    libraryBinding?: ShaderEditBinding;
    resolve?: (confirmed: boolean) => void;
  } | null>(null);

  const shaderConfirmationIsCurrent = () => shaderConfirmation !== null
    && shaderConfirmation.snapshot === shaderSession.getSnapshot()
    && shaderConfirmation.binding === shaderBindingRef.current
    && bindingIsCurrent(shaderConfirmation.binding)
    && (shaderConfirmation.kind !== 'overwrite' || (templateLibraryOpen
      && shaderConfirmation.libraryBinding === templateBindingRef.current
      && bindingIsCurrent(shaderConfirmation.libraryBinding ?? null)
      && hasSameShaderTarget(shaderConfirmation.binding.target, shaderConfirmation.libraryBinding?.target ?? null)));

  useEffect(() => () => { shaderConfirmation?.resolve?.(false); }, [shaderConfirmation]);
  useEffect(() => {
    if (!shaderConfirmation) return;
    const invalidate = () => {
      if (!shaderConfirmationIsCurrent()) {
        shaderConfirmation.resolve?.(false);
        setShaderConfirmation(null);
      }
    };
    invalidate();
    return shaderSession.subscribe(invalidate);
  });

  useLayoutEffect(() => {
    const invalidate = () => {
      if (shaderBindingRef.current && (!bindingIsCurrent(shaderBindingRef.current) || !shaderSession.getTarget())) {
        shaderBindingRef.current = null;
        if (shaderSession.getTarget()) shaderSession.discard();
        pendingTemplateSnapshotRef.current = null;
        activeCarriersRef.current.saveAs = null;
        setSaveTemplateDialogOpen(false);
      }
      if (templateBindingRef.current && !bindingIsCurrent(templateBindingRef.current)) {
        templateBindingRef.current = null;
        activeCarriersRef.current.library = null;
        setTemplateLibraryOpen(false);
      }
    };
    invalidate();
    paper?.addEventListener('contentchange', invalidate);
    paper?.addEventListener('viewchange', invalidate);
    const unsubscribePaper = workspaceSession?.currentPaper.subscribe(invalidate);
    const unsubscribeShader = shaderSession.subscribe(invalidate);
    return () => {
      paper?.removeEventListener('contentchange', invalidate);
      paper?.removeEventListener('viewchange', invalidate);
      unsubscribePaper?.();
      unsubscribeShader();
    };
  }, [paper, workspaceSession, paperLoadState, deviceLost, shaderSession, bindingIsCurrent]);

  useLayoutEffect(() => () => {
    shaderBindingRef.current = null;
    templateBindingRef.current = null;
    activeCarriersRef.current = { library: null, saveAs: null };
    shaderSession.discard();
  }, [shaderSession]);

  useEffect(() => {
    if (paperLoadState !== 'failed') return;
    setShaderFallbackLayerNumbers([]);
    setShaderFallbackWarningVisible(false);
    setShaderVersionWarnings([]);
    setShaderVersionWarningVisible(false);
  }, [paperLoadState]);

  const finishShaderConfirmation = (confirmed: boolean) => {
    if (!shaderConfirmation) return;
    const current = shaderConfirmationIsCurrent();
    shaderConfirmation.resolve?.(confirmed && current);
    setShaderConfirmation(null);
    if (confirmed && current && shaderConfirmation.kind === 'discard') {
      shaderBindingRef.current = null;
      shaderSession.discard();
    }
  };

  // Selected by what the tool switch means, not by what it is called: the label
  // follows the interface language, while the value is the tool the App asked for.
  const brushTrigger = useCallback(() => document.querySelector<HTMLButtonElement>('[role="toolbar"] [data-selection-item][data-value="draw"]'), []);
  const layerDialogFallback = useCallback(() => document.querySelector<HTMLElement>('.layer-dock-toggle') ?? brushTrigger(), [brushTrigger]);
  const openTemplateLibrary = useCallback((layer: LayerStripLayer) => {
    const binding = captureBinding(layer);
    if (!binding || templateBindingRef.current) return;
    templateBindingRef.current = binding;
    const origin = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    templateLibraryFocusRef.current = origin;
    activeCarriersRef.current.library = {};
    setTemplateLibraryOpen(true);
  }, [captureBinding]);

  const refreshTemplates = () => setTemplates(templateStore.listTemplates());
  const reportTemplateError = (caught: unknown) => setError(describeError(caught));
  const libraryBinding = templateBindingRef.current;
  const libraryCarrier = activeCarriersRef.current.library;
  const applyTemplate = async (template: LibraryShaderTemplate): Promise<ShaderTemplateApplyResult> => {
    const carrier = libraryCarrier;
    const binding = libraryBinding;
    try {
      if (!bindingIsCurrent(binding) || templateBindingRef.current !== binding
        || activeCarriersRef.current.library !== carrier) throw new Error('模板库的目标图层已失效');
      setError('');
      const isCurrent = () => bindingIsCurrent(binding) && templateBindingRef.current === binding
        && activeCarriersRef.current.library === carrier;
      const applied = await applyShaderTemplateToTargetWithEditor({ ...binding, isCurrent }, template, {
        session: shaderSession,
        beforeApply: () => inputRef.current?.endActiveStroke(),
        target: binding.target,
        confirmOverwrite: () => new Promise<boolean>((resolve) => {
          shaderConfirmationFocusRef.current = document.querySelector<HTMLElement>(`[data-template-uuid="${CSS.escape(template.uuid)}"]`);
          setShaderConfirmation({ kind: 'overwrite', snapshot: shaderSession.getSnapshot(), binding: shaderBindingRef.current, libraryBinding: binding, resolve });
        }),
        isCurrent,
      });
      return { usingFallbackPipeline: applied && isCurrent() && binding.material.isUsingFallbackPipeline() };
    } catch (caught) {
      // The library owns the failure while that session is still open; once it is
      // gone (or was reopened) the area-level message is the only remaining carrier.
      if (bindingIsCurrent(binding) && !carriesTemplateFailureLocally('library', carrier)) reportTemplateError(caught);
      throw caught;
    }
  };

  // A dialog that is still open shows the failure locally; a closed or reopened
  // dialog session must not receive it, so the area message takes over instead.
  const runTemplateMutation = async (carrier: TemplateCarrier, mutation: () => Promise<void>) => {
    setError('');
    const token = activeCarriersRef.current[carrier];
    try {
      await templateInitializationRef.current;
      await mutation();
      refreshTemplates();
    } catch (caught) {
      if (!carriesTemplateFailureLocally(carrier, token)) reportTemplateError(caught);
      throw caught;
    }
  };
  const createTemplateFromSnapshot = (name: string) => runTemplateMutation('saveAs', async () => {
    const snapshot = pendingTemplateSnapshotRef.current;
    if (!snapshot) throw new Error('No shader template snapshot is pending');
    await templateStore.createTemplate({
      name, shaderSource: snapshot.shaderSource.slice(), shaderApiVersion: snapshot.shaderApiVersion,
    });
  });
  const renameTemplate = (uuid: string, name: string) => runTemplateMutation('library', async () => { await templateStore.renameTemplate(uuid, name); });
  const deleteTemplate = (uuid: string) => runTemplateMutation('library', async () => { await templateStore.deleteTemplate(uuid); });
  const saveDraftAsTemplate = (snapshot: ShaderTemplateSnapshot) => {
    if (!isPaperReady()) return;
    pendingTemplateSnapshotRef.current = Object.freeze({ shaderSource: snapshot.shaderSource.slice(), shaderApiVersion: snapshot.shaderApiVersion });
    setSaveTemplateDefaultName(defaultTemplateName());
    activeCarriersRef.current.saveAs = {};
    setSaveTemplateDialogOpen(true);
  };
  const templateWarning = (template: LibraryShaderTemplate) => {
    const binding = libraryBinding;
    if (!bindingIsCurrent(binding)) return undefined;
    try {
      return isCompatibleShaderApiVersion(template.shaderApiVersion) ? undefined : t('template.warning.incompatible');
    } catch { return undefined; }
  };

  useEffect(() => {
    let disposed = false;
    const initialization = templateStore.initialize().then(() => {
      if (!disposed) refreshTemplates();
    });
    templateInitializationRef.current = initialization;
    void initialization.catch((caught) => {
      if (!disposed) {
        refreshTemplates();
        reportTemplateError(caught);
      }
    });
    return () => { disposed = true; };
  }, [templateStore]);

  const openShaderWindow = useCallback((layer: LayerStripLayer) => {
    if (shaderSession.getTarget()) return;
    const binding = captureBinding(layer);
    if (!binding) return;
    const origin = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    shaderEditorFocusRef.current = origin;
    // Publish the full binding before synchronous session notifications.
    shaderBindingRef.current = binding;
    if (!shaderSession.open(binding.target, binding.material.getShaderSource())) {
      shaderBindingRef.current = null;
      return;
    }
    closeLayerSidebarOverlay();
  }, [captureBinding, shaderSession, closeLayerSidebarOverlay]);
  const requestShaderClose = () => {
    if (saveTemplateDialogOpen || templateLibraryOpen || shaderConfirmation) return false;
    if (shaderSession.isDirty()) {
      shaderConfirmationFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setShaderConfirmation({ kind: 'discard', snapshot: shaderSession.getSnapshot(), binding: shaderBindingRef.current });
      return false;
    }
    const closed = shaderSession.requestClose();
    if (closed) shaderBindingRef.current = null;
    return closed;
  };
  const shaderMaterial = shaderTarget !== null && shaderBindingRef.current?.paper === paper && bindingIsCurrent(shaderBindingRef.current) && hasSameShaderTarget(shaderTarget, shaderBindingRef.current.target)
    ? shaderBindingRef.current.material : null;

  return <>
    <main className="main">
      <header className="topbar"><div ref={onTriggerRootReady}></div></header>
      <div className="canvas-area">
        <PaperDrawingRegion
          canvas={canvas} onCanvasReady={onCanvasReady} paper={paper}
          paperLoadState={paperLoadState} deviceLost={deviceLost} inputRef={inputRef}
          resolutionScale={resolutionScale} positionWindowMs={positionWindowMs} speedWindowMs={speedWindowMs}
          holdToEraseEnabled={holdToEraseEnabled}
          fingerDrawingEnabled={fingerDrawingEnabled}
          canInteract={isPaperReady} onEditShader={openShaderWindow} onOpenTemplateLibrary={openTemplateLibrary}
          onLayerError={setError} onViewLinkedChange={onViewLinkedChange} onDrawingBlocked={onDrawingBlocked}
        />
        {paperLoadState === 'failed' && !deviceLost && <div className="paper-load-failure-overlay" data-slot="paper-load-failure" role="alert">
          <strong>{t('paper.loadFailure.title')}</strong><span>{t('paper.loadFailure.body')}</span>
        </div>}
        <NoticeRegion label={t('notice.region')}>
          <div ref={statusElementRef} id="paper-status" className="paper-operation-status" role="status" aria-live="polite"></div>
          <div ref={viewLinkStatusElementRef} id="paper-view-link-status" className="paper-operation-status" role="status" aria-live="polite"></div>
          {!deviceLost && paperLoadState === 'ready' && drawingBlocked && <Notice
            data-slot="paper-drawing-blocked" tone="info" role="status" aria-live="polite"
            dismissLabel={t('notice.dismiss')} dismissAriaLabel={t('notice.drawingBlocked.close')}
            onDismiss={() => setDrawingBlocked(null)}
          >
            {drawingBlocked.reason === 'layer-disabled'
              ? t('notice.drawingBlocked.layerDisabled')
              : t('notice.drawingBlocked.effect')}
          </Notice>}
          {!deviceLost && runtimeError && <Notice
            id="error-message" data-slot="paper-error" tone="error"
            dismissLabel={t('notice.dismiss')} dismissAriaLabel={t('notice.error.close')} onDismiss={() => setError('')}
          >
            {runtimeError}
          </Notice>}
          {!deviceLost && shaderVersionWarningVisible && shaderVersionWarnings.length > 0 && <Notice
            data-slot="paper-shader-version-warning" tone="warning"
            dismissLabel={t('notice.dismiss')} dismissAriaLabel={t('notice.shaderVersion.close')}
            onDismiss={() => setShaderVersionWarningVisible(false)}
          >
            {t('notice.shaderVersion.body', shaderVersionWarnings.map((warning) => t(
              'notice.shaderVersion.item',
              warning.layerNumber,
              warning.fileShaderApiVersion,
              warning.materialShaderApiVersion,
            )))}
          </Notice>}
          {!deviceLost && shaderFallbackWarningVisible && shaderFallbackLayerNumbers.length > 0 && <Notice
            data-slot="paper-shader-fallback-warning" tone="warning"
            dismissLabel={t('notice.dismiss')} dismissAriaLabel={t('notice.shaderFallback.close')}
            onDismiss={() => setShaderFallbackWarningVisible(false)}
          >
            {t('notice.shaderFallback.body', shaderFallbackLayerNumbers)}
          </Notice>}
          {!deviceLost && paperLoadState === 'ready' && loadedPaper !== null
            && dismissedShaderParameterWarnings !== loadedPaper && shaderParameterWarningGroups.length > 0 && <ShaderParameterRecoveryNotice
            groups={shaderParameterWarningGroups}
            expanded={expandedShaderParameterWarnings === loadedPaper}
            onToggleDetails={() => setExpandedShaderParameterWarnings(
              (current) => (current === loadedPaper ? null : loadedPaper),
            )}
            onDismiss={() => {
              setDismissedShaderParameterWarnings(loadedPaper);
              setExpandedShaderParameterWarnings(null);
            }}
          />}
        </NoticeRegion>
      </div>
    </main>
    {paperLoadState === 'ready' && !deviceLost && <TemplateLibraryView
      resolutionScale={resolutionScale}
      wasmUrl={wasmUrl}
      open={templateLibraryOpen}
      finalFocus={() => templateLibraryFocusRef.current?.isConnected ? templateLibraryFocusRef.current : layerDialogFallback()}
      onOpenChange={(open) => {
        if (open) return;
        activeCarriersRef.current.library = null;
        templateBindingRef.current = null;
        setTemplateLibraryOpen(false);
      }}
      templates={templates} templateWarning={templateWarning} onApply={applyTemplate}
      onRenameTemplate={renameTemplate} onDeleteTemplate={deleteTemplate}
    />}
    {paperLoadState === 'ready' && !deviceLost && shaderTarget && <ShaderEditorSessionWindow
      session={shaderSession} finalFocus={() => shaderEditorFocusRef.current?.isConnected ? shaderEditorFocusRef.current : layerDialogFallback()} material={shaderMaterial}
      paper={shaderBindingRef.current?.paper ?? null} canInteract={() => bindingIsCurrent(shaderBindingRef.current)} onBeforeParameterMutation={() => inputRef.current?.endActiveStroke()}
      onRequestClose={requestShaderClose} onOpenTemplateLibrary={() => {
        const binding = shaderBindingRef.current;
        if (bindingIsCurrent(binding)) openTemplateLibrary(binding.layer);
      }} onSaveTemplate={saveDraftAsTemplate}
    />}
    {paperLoadState === 'ready' && !deviceLost && saveTemplateDialogOpen && <SaveAsTemplateDialog
      open defaultName={saveTemplateDefaultName}
      onOpenChange={(open) => {
        if (open) return;
        activeCarriersRef.current.saveAs = null;
        pendingTemplateSnapshotRef.current = null;
        setSaveTemplateDialogOpen(false);
      }}
      finalFocus={() => document.querySelector<HTMLElement>('[data-slot="shader-save-template-trigger"]')}
      onCreateTemplate={createTemplateFromSnapshot}
    />}
    <AlertDialog open={shaderConfirmation !== null} onOpenChange={(open) => { if (!open) finishShaderConfirmation(false); }}>
      <AlertDialogContent finalFocus={() => shaderConfirmationFocusRef.current?.isConnected ? shaderConfirmationFocusRef.current : layerDialogFallback()}>
        <AlertDialogHeader>
          <AlertDialogTitle>{shaderConfirmation?.kind === 'overwrite' ? t('shader.confirm.overwrite.title') : t('shader.confirm.discard.title')}</AlertDialogTitle>
          <AlertDialogDescription>{shaderConfirmation?.kind === 'overwrite' ? t('shader.confirm.overwrite.body') : t('shader.confirm.discard.body')}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel label={t('common.cancel')} />
          <AlertDialogAction label={t('common.confirm')} variant="destructive" onClick={() => finishShaderConfirmation(true)} />
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>;
});
