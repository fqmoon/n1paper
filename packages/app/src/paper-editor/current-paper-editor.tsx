// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { memo, useCallback, useEffect, useRef, useState, type ComponentType, type RefObject } from 'react';
import type { BrushMaterial, N1Paper, PaperImportResult, PaperShaderVersionWarning } from 'n1paper';
import wasmUrl from 'n1paper/n1paper-core.wasm?url';
import type { WorkspaceSession } from '../paper-workspace/workspace-session';
import type { PaperLoadState } from '../paper-workspace/use-paper-workspace';
import type { PaperCanvasController } from './paper-canvas';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '../components/dialog/AlertDialog';
import { Notice, NoticeRegion } from '../components/feedback/Feedback';
import { PaperStatusPanel } from '../paper-status-panel';
import { ShaderEditorSessionWindow } from '../shader-editor/shader-editor-window';
import type { ShaderTarget } from '../shader-editor/contracts';
import { useShaderEditorSession, type ShaderEditorSession, type ShaderTemplateSnapshot } from '../shader-editor/shader-editor-session';
import { applyShaderTemplateWithEditor, hasSameShaderTarget } from '../shader-editor/apply-shader-template';
import type { AppTemplateStore } from '../templates/app-template-store';
import { SaveAsTemplateDialog, type ShaderTemplate as LibraryShaderTemplate, type ShaderTemplateApplyResult, type ShaderTemplateLibraryDialogProps } from '../template-library';
import { PaperDrawingRegion } from './paper-drawing-region';

interface ShaderEditBinding {
  target: ShaderTarget;
  paper: N1Paper;
  material: BrushMaterial;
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
  return '操作失败，发生未知错误';
}

function defaultTemplateName(now = new Date()) {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `未命名 ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

/** Current document editing owns its dialogs and projections, not the Workspace. */
export const CurrentPaperEditor = memo(function CurrentPaperEditor({
  paper, workspaceSession, paperLoadState, deviceLost, loadedPaper, canvas,
  onCanvasReady, onTriggerRootReady, inputRef, shaderSession: suppliedShaderSession,
  templateStore, TemplateLibrary: TemplateLibraryView, resolutionScale, positionWindowMs,
  speedWindowMs, isPaperReady, runtimeError, reportError: setError, statusEvents,
}: CurrentPaperEditorProps) {
  const [templates, setTemplates] = useState<readonly LibraryShaderTemplate[]>([]);
  const [templateLibraryOpen, setTemplateLibraryOpen] = useState(false);
  const [saveTemplateDialogOpen, setSaveTemplateDialogOpen] = useState(false);
  const [saveTemplateDefaultName, setSaveTemplateDefaultName] = useState('');
  const [shaderFallbackLayerNumbers, setShaderFallbackLayerNumbers] = useState<readonly number[]>([]);
  const [shaderFallbackWarningVisible, setShaderFallbackWarningVisible] = useState(false);
  const [shaderVersionWarnings, setShaderVersionWarnings] = useState<readonly DisplayedShaderVersionWarning[]>([]);
  const [shaderVersionWarningVisible, setShaderVersionWarningVisible] = useState(false);
  const shaderBindingRef = useRef<ShaderEditBinding | null>(null);
  const pendingTemplateSnapshotRef = useRef<ShaderTemplateSnapshot | null>(null);
  const templateInitializationRef = useRef<Promise<void> | null>(null);
  const templateLibraryFocusRef = useRef<HTMLElement | null>(null);
  const shaderConfirmationFocusRef = useRef<HTMLElement | null>(null);
  const statusElementRef = useRef<HTMLDivElement>(null);
  // A late template failure can stay local only while the dialog session that
  // started it is still showing. Tokens keep a reopened dialog from being
  // mistaken for the original session that no longer exists.
  const activeCarriersRef = useRef<Record<TemplateCarrier, object | null>>({ library: null, saveAs: null });

  const carriesTemplateFailureLocally = (carrier: TemplateCarrier, token: object | null) =>
    token !== null && activeCarriersRef.current[carrier] === token && isPaperReady();

  useEffect(() => {
    const element = statusElementRef.current;
    if (!element) return;
    const panel = new PaperStatusPanel(element, statusEvents);
    return () => panel.destroy();
  }, [statusEvents]);

  useEffect(() => {
    if (!paper || !loadedPaper || deviceLost) return;
    const fallbackIds = new Set(paper.getShaderFallbackLayers().map((layer) => layer.id));
    const layerNumbers = paper.layers.items.reduce<number[]>((numbers, layer, index) => {
      if (fallbackIds.has(layer.id)) numbers.push(index + 1);
      return numbers;
    }, []);
    const warningById = new Map(loadedPaper.result?.shaderVersionWarnings.map((warning) => [warning.layerId, warning]) ?? []);
    const warnings = paper.layers.items.flatMap((layer, index) => {
      const warning = warningById.get(layer.id);
      return warning ? [{ ...warning, layerNumber: index + 1 }] : [];
    });
    setShaderFallbackLayerNumbers(layerNumbers);
    setShaderFallbackWarningVisible(layerNumbers.length > 0);
    setShaderVersionWarnings(warnings);
    setShaderVersionWarningVisible(warnings.length > 0);
  }, [paper, loadedPaper, deviceLost]);

  const applyShaderSource = async (source: string, target: ShaderTarget) => {
    if (!isPaperReady()) throw new Error('当前 Paper 无法加载，请切换或新建');
    const binding = shaderBindingRef.current;
    if (!binding || binding.target.paperId !== target.paperId || binding.target.layerId !== target.layerId) {
      throw new Error('Shader Editor session target is no longer available');
    }
    await binding.material.setShaderSource(source);
    binding.paper.requestRender();
  };
  const { session: shaderSession, target: shaderTarget } = useShaderEditorSession({ onApply: applyShaderSource }, suppliedShaderSession);
  const [shaderConfirmation, setShaderConfirmation] = useState<{
    kind: 'overwrite' | 'discard';
    snapshot: ReturnType<typeof shaderSession.getSnapshot>;
    binding: ShaderEditBinding | null;
    resolve?: (confirmed: boolean) => void;
  } | null>(null);

  const shaderConfirmationIsCurrent = () => shaderConfirmation !== null
    && shaderConfirmation.snapshot === shaderSession.getSnapshot()
    && shaderConfirmation.binding === shaderBindingRef.current
    && shaderConfirmation.binding?.paper === paper
    && shaderConfirmation.snapshot.target?.paperId === workspaceSession?.currentPaper.currentPaperId
    && isPaperReady()
    && (shaderConfirmation.kind !== 'overwrite' || (templateLibraryOpen
      && paper?.layers.active.id === shaderConfirmation.snapshot.target?.layerId));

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

  useEffect(() => {
    if (paperLoadState !== 'failed') return;
    shaderSession.discard();
    shaderBindingRef.current = null;
    pendingTemplateSnapshotRef.current = null;
    activeCarriersRef.current.library = null;
    activeCarriersRef.current.saveAs = null;
    setTemplateLibraryOpen(false);
    setSaveTemplateDialogOpen(false);
    setShaderFallbackLayerNumbers([]);
    setShaderFallbackWarningVisible(false);
    setShaderVersionWarnings([]);
    setShaderVersionWarningVisible(false);
  }, [paperLoadState, shaderSession]);

  const finishShaderConfirmation = (confirmed: boolean) => {
    if (!shaderConfirmation) return;
    const current = shaderConfirmationIsCurrent();
    shaderConfirmation.resolve?.(confirmed && current);
    setShaderConfirmation(null);
    if (confirmed && current && shaderConfirmation.kind === 'discard') {
      shaderSession.discard();
      shaderBindingRef.current = null;
    }
  };

  const brushTrigger = useCallback(() => document.querySelector<HTMLButtonElement>('[aria-label="画笔"]'), []);
  const openTemplateLibrary = useCallback(() => {
    if (!isPaperReady()) return;
    const origin = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    templateLibraryFocusRef.current = origin?.closest('[data-slot="layer-params-popover"]') ? brushTrigger() : origin;
    activeCarriersRef.current.library = {};
    setTemplateLibraryOpen(true);
  }, [isPaperReady, brushTrigger]);

  const refreshTemplates = () => setTemplates(templateStore.listTemplates());
  const reportTemplateError = (caught: unknown) => setError(describeError(caught));
  const applyTemplate = async (template: LibraryShaderTemplate): Promise<ShaderTemplateApplyResult> => {
    setError('');
    const carrier = activeCarriersRef.current.library;
    try {
      if (!isPaperReady()) throw new Error('当前 Paper 无法加载，请切换或新建');
      const currentPaper = paper;
      if (!currentPaper) throw new Error('A Paper is required to apply a shader template');
      const activeLayer = currentPaper.layers.active;
      if (!activeLayer) throw new Error('An active Layer is required to apply a shader template');
      const activeMaterial = activeLayer.getBrushMaterial();
      const paperId = workspaceSession?.currentPaper.currentPaperId;
      const activeTarget = paperId != null ? { paperId, layerId: activeLayer.id } : null;
      const applied = await applyShaderTemplateWithEditor(currentPaper, template, {
        session: shaderSession,
        beforeApply: () => inputRef.current?.endActiveStroke(),
        target: activeTarget,
        confirmOverwrite: () => new Promise<boolean>((resolve) => {
          shaderConfirmationFocusRef.current = document.querySelector<HTMLElement>(`[data-template-uuid="${CSS.escape(template.uuid)}"]`);
          setShaderConfirmation({ kind: 'overwrite', snapshot: shaderSession.getSnapshot(), binding: shaderBindingRef.current, resolve });
        }),
        isCurrent: () => isPaperReady()
          && workspaceSession?.currentPaper.currentPaperId === paperId
          && currentPaper.layers.active === activeLayer && activeLayer.getBrushMaterial() === activeMaterial,
      });
      return { usingFallbackPipeline: applied && activeMaterial.isUsingFallbackPipeline() };
    } catch (caught) {
      // The library owns the failure while that session is still open; once it is
      // gone (or was reopened) the area-level message is the only remaining carrier.
      if (!carriesTemplateFailureLocally('library', carrier)) reportTemplateError(caught);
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
    const activeLayer = paper?.layers.active;
    if (!activeLayer) return undefined;
    try {
      return activeLayer.getBrushMaterial().getShaderApiVersion() === template.shaderApiVersion ? undefined : '模板版本不兼容，可能存在风险。';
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

  const openShaderWindow = useCallback(() => {
    if (!isPaperReady() || shaderSession.getTarget()) return;
    const activeLayer = paper?.layers.active;
    const paperId = workspaceSession?.currentPaper.currentPaperId;
    if (!paper || !workspaceSession || !activeLayer || !paperId) return;
    const material = activeLayer.getBrushMaterial();
    const committedSource = material.getShaderSource();
    const target = { paperId, layerId: activeLayer.id };
    // Publish the Material binding before synchronous session notifications.
    shaderBindingRef.current = { target, paper, material };
    if (!shaderSession.open(target, committedSource)) shaderBindingRef.current = null;
  }, [isPaperReady, shaderSession, paper, workspaceSession]);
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
  const shaderMaterial = shaderTarget !== null && shaderBindingRef.current !== null && hasSameShaderTarget(shaderTarget, shaderBindingRef.current.target)
    ? shaderBindingRef.current.material : null;

  return <>
    <main className="main">
      <header className="topbar"><div ref={onTriggerRootReady}></div></header>
      <div className="canvas-area">
        <PaperDrawingRegion
          canvas={canvas} onCanvasReady={onCanvasReady} paper={paper}
          paperLoadState={paperLoadState} deviceLost={deviceLost} inputRef={inputRef}
          resolutionScale={resolutionScale} positionWindowMs={positionWindowMs} speedWindowMs={speedWindowMs}
          canInteract={isPaperReady} onEditShader={openShaderWindow} onOpenTemplateLibrary={openTemplateLibrary}
        />
        {paperLoadState === 'failed' && !deviceLost && <div className="paper-load-failure-overlay" data-slot="paper-load-failure" role="alert">
          <strong>当前 Paper 无法加载</strong><span>请从侧栏切换其他 Paper 或新建 Paper</span>
        </div>}
        <NoticeRegion label="画布提示">
          <div ref={statusElementRef} id="paper-status" aria-live="polite"></div>
          {!deviceLost && runtimeError && <Notice
            id="error-message" data-slot="paper-error" tone="error"
            dismissAriaLabel="关闭错误提示" onDismiss={() => setError('')}
          >
            {runtimeError}
          </Notice>}
          {!deviceLost && shaderVersionWarningVisible && shaderVersionWarnings.length > 0 && <Notice
            data-slot="paper-shader-version-warning" tone="warning" dismissAriaLabel="关闭 Shader 版本警告"
            onDismiss={() => setShaderVersionWarningVisible(false)}
          >
            此 Paper 的 {shaderVersionWarnings.map((warning) => `Layer ${warning.layerNumber}（文件声明 Shader API v${warning.fileShaderApiVersion}，当前版本 v${warning.materialShaderApiVersion}）`).join('、')} 版本不一致，已按当前版本尝试加载。
          </Notice>}
          {!deviceLost && shaderFallbackWarningVisible && shaderFallbackLayerNumbers.length > 0 && <Notice
            data-slot="paper-shader-fallback-warning" tone="warning" dismissAriaLabel="关闭 Shader 警告"
            onDismiss={() => setShaderFallbackWarningVisible(false)}
          >
            此 Paper 的 Layer {shaderFallbackLayerNumbers.join('、')} 的 Shader 无法编译，已使用默认渲染。
          </Notice>}
        </NoticeRegion>
      </div>
    </main>
    {paperLoadState === 'ready' && !deviceLost && <TemplateLibraryView
      resolutionScale={resolutionScale}
      wasmUrl={wasmUrl}
      open={templateLibraryOpen}
      finalFocus={() => templateLibraryFocusRef.current?.isConnected ? templateLibraryFocusRef.current : brushTrigger()}
      onOpenChange={(open) => {
        if (open) return;
        activeCarriersRef.current.library = null;
        setTemplateLibraryOpen(false);
      }}
      templates={templates} templateWarning={templateWarning} onApply={applyTemplate}
      onRenameTemplate={renameTemplate} onDeleteTemplate={deleteTemplate}
    />}
    {paperLoadState === 'ready' && !deviceLost && shaderTarget && <ShaderEditorSessionWindow
      session={shaderSession} finalFocus={brushTrigger} material={shaderMaterial}
      paper={paper} canInteract={isPaperReady} onBeforeParameterMutation={() => inputRef.current?.endActiveStroke()}
      onRequestClose={requestShaderClose} onOpenTemplateLibrary={openTemplateLibrary} onSaveTemplate={saveDraftAsTemplate}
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
      <AlertDialogContent finalFocus={() => shaderConfirmationFocusRef.current?.isConnected ? shaderConfirmationFocusRef.current : document.querySelector<HTMLElement>('[aria-pressed="true"][aria-label^="图层 "]')}>
        <AlertDialogHeader>
          <AlertDialogTitle>{shaderConfirmation?.kind === 'overwrite' ? '覆盖未应用的 Shader 更改？' : '丢弃未应用的 Shader 更改？'}</AlertDialogTitle>
          <AlertDialogDescription>{shaderConfirmation?.kind === 'overwrite' ? '应用模板将覆盖当前 Shader Editor 的未应用更改。' : '关闭 Shader Editor 将丢弃尚未应用的 WGSL 草稿。'}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>取消</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => finishShaderConfirmation(true)}>{shaderConfirmation?.kind === 'overwrite' ? '覆盖' : '丢弃'}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>;
});
