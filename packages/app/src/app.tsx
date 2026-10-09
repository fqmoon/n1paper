// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { hexToU32RGBA, N1Paper, type BrushMaterial, type PaperEvent, type PaperImportResult, type PaperShaderVersionWarning } from 'n1paper';

import { finishBoot, setBootStatus, showBootError } from './boot';
import wasmUrl from 'n1paper/n1paper-core.wasm?url';

import { AutosaveScheduler } from './autosave-scheduler';
import { installAutosavePageLifecycle } from './autosave-page-lifecycle';
import type { PaperCanvasController } from './components/paper-canvas';
import { DrawingSurface } from './components/drawing-surface';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/dialog/AlertDialog';
import { OverlayStackProvider } from './components/dialog/OverlayStack';
import { dispatchPaperStatus, PaperStatusPanel } from './paper-status-panel';
import { installPaperDebugApi } from './debug-paper';
import { CurrentPaperSession } from './paper-workspace/current-paper-session';
import { newPaperOptions } from './paper-background';
import { PaperWorkspace } from './paper-workspace/paper-workspace';
import type { PaperLoadState } from './paper-workspace/use-paper-workspace';
import { Sidebar } from './sidebar/sidebar';
import { LayerRail } from './toolbar/layer-rail';
import { ShaderEditorSessionWindow, type ShaderTarget } from './shader-editor/shader-editor-window';
import { useShaderEditorSession, type ShaderTemplateSnapshot } from './shader-editor/shader-editor-session';
import { ShaderTemplateManager, type ShaderTemplateDirectoryItem } from './templates/shader-template-manager';
import type { ShaderTemplate as StoredShaderTemplate } from './templates/shader-template';
import { SaveAsTemplateDialog, ShaderTemplateLibraryDialog, type ShaderTemplate as LibraryShaderTemplate, type ShaderTemplateApplyResult, type ShaderTemplateLibraryDialogProps } from './template-library';
import { animationFrameRateSettingToFrameRate, loadAnimationFrameRateSetting, loadRenderResolutionSetting, loadSpeedSmoothingStrength, loadPositionSmoothingStrength, renderResolutionScale, saveAnimationFrameRateSetting, saveRenderResolutionSetting, saveSpeedSmoothingStrength, savePositionSmoothingStrength, type AnimationFrameRateSetting, type RenderResolutionSetting } from './settings/app-settings';
import { SettingsDialog } from './settings/settings-dialog';
import { positionSmoothingWindowMs } from './input/position-smoothing';
import { speedSmoothingWindowMs } from './input/speed-smoothing';

function currentDevicePixelRatio(): number {
  const ratio = window.devicePixelRatio;
  return Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
}

type WorkspaceSession = {
  autosave: AutosaveScheduler;
  currentPaper: CurrentPaperSession;
  workspace: PaperWorkspace;
};
type DeviceLostEvent = Extract<PaperEvent, { type: 'devicelost' }>;
type DeviceLostSaveState =
  | { status: 'saving' }
  | { status: 'saved' }
  | { status: 'failed'; message: string }
  | { status: 'unavailable'; message: string };
type ShaderEditBinding = {
  target: ShaderTarget;
  paper: N1Paper;
  material: BrushMaterial;
  autosave: AutosaveScheduler;
};

export interface ActiveLayerShaderPaper {
  readonly layers: {
    readonly active: {
      getBrushMaterial(): Pick<BrushMaterial, 'getShaderApiVersion' | 'getShaderSource' | 'setShaderSource' | 'isUsingFallbackPipeline' | 'getShaderCompilationDiagnostics'>;
    } | null;
  };
  requestRender(): void;
}

interface ShaderTemplateMaterial extends Pick<BrushMaterial, 'getShaderApiVersion' | 'getShaderSource' | 'setShaderSource' | 'isUsingFallbackPipeline' | 'getShaderCompilationDiagnostics'> {}

interface ShaderTemplateEditorSession {
  getSnapshot(): { target: ShaderTarget | null };
  isDirty(): boolean;
  reset(source: string): void;
}

interface ShaderFallbackPaper {
  readonly layers: {
    readonly items: readonly { readonly id: string }[];
  };
  getShaderFallbackLayers(): readonly { readonly id: string }[];
}

function getShaderFallbackLayerNumbers(paper: ShaderFallbackPaper): number[] {
  const fallbackIds = new Set(paper.getShaderFallbackLayers().map((layer) => layer.id));
  return paper.layers.items.reduce<number[]>((numbers, layer, index) => {
    if (fallbackIds.has(layer.id)) numbers.push(index + 1);
    return numbers;
  }, []);
}

interface ShaderVersionWarningPaper {
  readonly layers: {
    readonly items: readonly { readonly id: string }[];
  };
}

interface DisplayedShaderVersionWarning extends PaperShaderVersionWarning {
  readonly layerNumber: number;
}

function getShaderVersionWarnings(
  paper: ShaderVersionWarningPaper,
  result: PaperImportResult | undefined,
): DisplayedShaderVersionWarning[] {
  if (!result || result.shaderVersionWarnings.length === 0) return [];
  const warningById = new Map(result.shaderVersionWarnings.map((warning) => [warning.layerId, warning]));
  return paper.layers.items.flatMap((layer, index) => {
    const warning = warningById.get(layer.id);
    return warning ? [{ ...warning, layerNumber: index + 1 }] : [];
  });
}

export interface ShaderTemplateEditorCoordinator {
  session: ShaderTemplateEditorSession;
  target: ShaderTarget | null;
  confirmOverwrite(): boolean | Promise<boolean>;
  isCurrent?(): boolean;
  beforeApply?(): void;
}

export interface AppTemplateStore {
  initialize(): Promise<readonly ShaderTemplateDirectoryItem[]>;
  listTemplates(): readonly ShaderTemplateDirectoryItem[];
  createTemplate(draft: Omit<ShaderTemplateDirectoryItem, 'uuid' | 'source'>): Promise<ShaderTemplateDirectoryItem>;
  renameTemplate(uuid: string, name: string): Promise<ShaderTemplateDirectoryItem>;
  deleteTemplate(uuid: string): Promise<void>;
}

export interface AppProps {
  /** The App-owned store. A default store is assembled when omitted. */
  templateStore?: AppTemplateStore;
  /** Kept injectable so the shared library UI remains independently owned. */
  TemplateLibrary?: ComponentType<ShaderTemplateLibraryDialogProps>;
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

/** Apply a template to the active Layer at call time, never to a stored Brush. */
async function writeShaderTemplateToActiveLayer(
  paper: ActiveLayerShaderPaper,
  template: Pick<StoredShaderTemplate, 'shaderSource' | 'shaderApiVersion'>,
): Promise<ShaderTemplateMaterial> {
  const activeLayer = paper.layers.active;
  if (!activeLayer) throw new Error('An active Layer is required to apply a shader template');
  const material = activeLayer.getBrushMaterial();
  if (material.getShaderApiVersion() !== template.shaderApiVersion) {
    console.warn(`Applying Shader template API v${template.shaderApiVersion} to Material API v${material.getShaderApiVersion()}; compatibility is not guaranteed.`);
  }
  // Shader source is a primitive immutable value; passing this snapshot does
  // not retain a mutable reference to the template record.
  await material.setShaderSource(template.shaderSource.slice());
  paper.requestRender();
  return material;
}

export async function applyShaderTemplateToActiveLayer(
  paper: ActiveLayerShaderPaper,
  template: Pick<StoredShaderTemplate, 'shaderSource' | 'shaderApiVersion'>,
): Promise<ShaderTemplateApplyResult> {
  const material = await writeShaderTemplateToActiveLayer(paper, template);
  return { usingFallbackPipeline: material.isUsingFallbackPipeline() };
}

function hasSameShaderTarget(left: ShaderTarget | null, right: ShaderTarget | null): boolean {
  return left !== null
    && right !== null
    && left.paperId === right.paperId
    && left.layerId === right.layerId;
}

/** Coordinate template application with the App-owned Shader Editor session. */
export async function applyShaderTemplateWithEditor(
  paper: ActiveLayerShaderPaper,
  template: Pick<StoredShaderTemplate, 'shaderSource' | 'shaderApiVersion'>,
  editor: ShaderTemplateEditorCoordinator,
): Promise<boolean> {
  const snapshot = editor.session.getSnapshot();
  const activeLayer = paper.layers.active;
  const templateSnapshot = { shaderSource: template.shaderSource, shaderApiVersion: template.shaderApiVersion };
  const targetMatches = hasSameShaderTarget(snapshot.target, editor.target);
  // Session snapshots are stable until a draft, commit, or session lifetime changes.
  const sessionUnchanged = () => editor.session.getSnapshot() === snapshot;
  if (targetMatches && editor.session.isDirty()) {
    if (!await editor.confirmOverwrite()) return false;
    if (paper.layers.active !== activeLayer || !sessionUnchanged() || editor.isCurrent?.() === false) return false;
  }

  editor.beforeApply?.();
  const material = await writeShaderTemplateToActiveLayer(paper, templateSnapshot);
  const appliedSource = material.getShaderSource();
  if (targetMatches && sessionUnchanged() && editor.isCurrent?.() !== false) {
    editor.session.reset(appliedSource);
  }
  return true;
}

function defaultTemplateName(now = new Date()) {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `未命名 ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

export function App({
  templateStore: suppliedTemplateStore,
  TemplateLibrary: TemplateLibraryView = ShaderTemplateLibraryDialog,
}: AppProps = {}) {
  const [templateStore] = useState(() => suppliedTemplateStore ?? new ShaderTemplateManager());
  const [templates, setTemplates] = useState<readonly LibraryShaderTemplate[]>([]);
  const [templateLibraryOpen, setTemplateLibraryOpen] = useState(false);
  const [settingsDialogOpen, setSettingsDialogOpen] = useState(false);
  const [animationFrameRateSetting, setAnimationFrameRateSetting] = useState<AnimationFrameRateSetting>(() => loadAnimationFrameRateSetting());
  const [renderResolutionSetting, setRenderResolutionSetting] = useState<RenderResolutionSetting>(() => loadRenderResolutionSetting());
  const [positionSmoothingStrength, setPositionSmoothingStrength] = useState(() => loadPositionSmoothingStrength());
  const [speedSmoothingStrength, setSpeedSmoothingStrength] = useState(() => loadSpeedSmoothingStrength());
  const [devicePixelRatio, setDevicePixelRatio] = useState(currentDevicePixelRatio);
  const [saveTemplateDialogOpen, setSaveTemplateDialogOpen] = useState(false);
  const [saveTemplateDefaultName, setSaveTemplateDefaultName] = useState('');
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const [paper, setPaper] = useState<N1Paper | null>(null);
  const [workspaceSession, setWorkspaceSession] = useState<WorkspaceSession | null>(null);
  const [paperLoadState, setPaperLoadState] = useState<PaperLoadState>('loading');
  const [deviceLost, setDeviceLost] = useState(false);
  const [deviceLostSaveState, setDeviceLostSaveState] = useState<DeviceLostSaveState | null>(null);
  const [openToolPopover, setOpenToolPopover] = useState<'layer' | 'brush' | 'eraser' | null>(null);
  useEffect(() => { setOpenToolPopover(null); }, [paper, paperLoadState, deviceLost]);
  useEffect(() => {
    if (!canvas || !openToolPopover) return;
    const onCanvasPointerDown = (event: PointerEvent) => {
      setOpenToolPopover(null);
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    canvas.addEventListener('pointerdown', onCanvasPointerDown, { capture: true });
    return () => canvas.removeEventListener('pointerdown', onCanvasPointerDown, { capture: true });
  }, [canvas, openToolPopover]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [shaderFallbackLayerNumbers, setShaderFallbackLayerNumbers] = useState<readonly number[]>([]);
  const [shaderFallbackWarningVisible, setShaderFallbackWarningVisible] = useState(false);
  const [shaderVersionWarnings, setShaderVersionWarnings] = useState<readonly DisplayedShaderVersionWarning[]>([]);
  const [shaderVersionWarningVisible, setShaderVersionWarningVisible] = useState(false);
  const [layoutRoot, setLayoutRoot] = useState<HTMLElement | null>(null);
  const [triggerRoot, setTriggerRoot] = useState<HTMLElement | null>(null);
  const paperRef = useRef<N1Paper | null>(null);
  const paperLoadStateRef = useRef<PaperLoadState>('loading');
  const deviceLostRef = useRef(false);
  const inputRef = useRef<PaperCanvasController | null>(null);
  const statusEventsRef = useRef(new EventTarget());
  const statusElementRef = useRef<HTMLDivElement>(null);
  const workspaceBusyRef = useRef(false);
  const shaderBindingRef = useRef<ShaderEditBinding | null>(null);
  const pendingTemplateSnapshotRef = useRef<ShaderTemplateSnapshot | null>(null);
  const templateInitializationRef = useRef<Promise<void> | null>(null);

  const refreshTemplates = () => {
    setTemplates(templateStore.listTemplates());
  };

  const reportTemplateError = (caught: unknown) => {
    setError(describeError(caught));
  };

  const handleDeviceLost = async (
    currentPaperSession: CurrentPaperSession | null,
    autosave: AutosaveScheduler | null,
    event: DeviceLostEvent,
  ) => {
    if (deviceLostRef.current) return;
    deviceLostRef.current = true;
    showBootError(`WebGPU device lost during startup${event.message ? `: ${event.message}` : ''}`);
    try { inputRef.current?.endActiveStroke(); }
    catch { /* The terminal error must still be shown if input cleanup fails. */ }
    setLoading(false);
    setError('');
    setDeviceLost(true);

    // A loss before the persisted Paper has finished loading must not save the
    // runtime's initial/empty state over an existing document.
    if (!currentPaperSession || !autosave || paperLoadStateRef.current !== 'ready') {
      setDeviceLostSaveState({
        status: 'unavailable',
        message: '当前 Paper 尚未完成加载，未执行自动保存。',
      });
      return;
    }

    setDeviceLostSaveState({ status: 'saving' });
    try {
      autosave.discardPending();
      await autosave.waitForIdle();
      const result = await currentPaperSession.saveCurrentPaper();
      if (result !== 'saved') {
        setDeviceLostSaveState({
          status: 'unavailable',
          message: '当前 Paper 正在切换或尚未完成绑定，未执行自动保存。',
        });
        return;
      }
      setDeviceLostSaveState({ status: 'saved' });
    } catch (caught) {
      setDeviceLostSaveState({ status: 'failed', message: describeError(caught) });
    }
  };

  const reportDeviceLost = (
    currentPaperSession: CurrentPaperSession | null,
    autosave: AutosaveScheduler | null,
    event: DeviceLostEvent,
  ) => {
    console.error('WebGPU device lost', {
      source: event.source,
      reason: event.reason,
      message: event.message,
    });
    void handleDeviceLost(currentPaperSession, autosave, event);
  };

  const isPaperReady = () => !deviceLostRef.current && paperLoadStateRef.current === 'ready';

  const templateLibraryFocusRef = useRef<HTMLElement | null>(null);
  const brushTrigger = () => document.querySelector<HTMLButtonElement>('[aria-label="画笔"]');
  const openTemplateLibrary = () => {
    if (!isPaperReady()) return;
    const origin = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    templateLibraryFocusRef.current = origin?.closest('[data-slot="brush-popover"]') ? brushTrigger() : origin;
    setTemplateLibraryOpen(true);
  };
  const closeTemplateLibrary = () => {
    setTemplateLibraryOpen(false);
  };

  const updatePaperLoadState = (nextState: PaperLoadState) => {
    paperLoadStateRef.current = nextState;
    setPaperLoadState(nextState);
  };

  const updateShaderFallbackWarning = (currentPaper: N1Paper) => {
    if (deviceLostRef.current) return;
    const fallbackPaper = currentPaper as unknown as ShaderFallbackPaper;
    const layerNumbers = getShaderFallbackLayerNumbers(fallbackPaper);
    setShaderFallbackLayerNumbers(layerNumbers);
    setShaderFallbackWarningVisible(layerNumbers.length > 0);
  };

  const dismissShaderFallbackWarning = () => setShaderFallbackWarningVisible(false);

  const updateShaderVersionWarning = (currentPaper: ShaderVersionWarningPaper, result?: PaperImportResult) => {
    if (deviceLostRef.current) return;
    const warnings = getShaderVersionWarnings(currentPaper, result);
    setShaderVersionWarnings(warnings);
    setShaderVersionWarningVisible(warnings.length > 0);
  };

  const dismissShaderVersionWarning = () => setShaderVersionWarningVisible(false);

  const applyShaderSource = async (source: string, target: ShaderTarget) => {
    if (!isPaperReady()) throw new Error('当前 Paper 无法加载，请切换或新建');
    const binding = shaderBindingRef.current;
    if (!binding || binding.target.paperId !== target.paperId || binding.target.layerId !== target.layerId) {
      throw new Error('Shader Editor session target is no longer available');
    }
    await binding.material.setShaderSource(source);
    binding.paper.requestRender();
  };

  const { session: shaderSession, target: shaderTarget } = useShaderEditorSession({ onApply: applyShaderSource });
  const [shaderConfirmation, setShaderConfirmation] = useState<{
    kind: 'overwrite' | 'discard';
    snapshot: ReturnType<typeof shaderSession.getSnapshot>;
    binding: ShaderEditBinding | null;
    resolve?: (confirmed: boolean) => void;
  } | null>(null);

  const shaderConfirmationFocusRef = useRef<HTMLElement | null>(null);

  const shaderConfirmationIsCurrent = () => shaderConfirmation !== null
    && shaderConfirmation.snapshot === shaderSession.getSnapshot()
    && shaderConfirmation.binding === shaderBindingRef.current
    && shaderConfirmation.binding?.paper === paperRef.current
    && shaderConfirmation.snapshot.target?.paperId === workspaceSession?.currentPaper.currentPaperId
    && isPaperReady()
    && (shaderConfirmation.kind !== 'overwrite' || (templateLibraryOpen
      && paperRef.current?.layers.active.id === shaderConfirmation.snapshot.target?.layerId));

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

  const applyTemplate = async (template: LibraryShaderTemplate): Promise<ShaderTemplateApplyResult> => {
    if (!isPaperReady()) throw new Error('当前 Paper 无法加载，请切换或新建');
    const currentPaper = paperRef.current;
    if (!currentPaper) throw new Error('A Paper is required to apply a shader template');
    const activeLayer = currentPaper.layers.active;
    if (!activeLayer) throw new Error('An active Layer is required to apply a shader template');
    const activeMaterial = activeLayer.getBrushMaterial();
    const paperId = workspaceSession?.currentPaper.currentPaperId;
    const activeTarget = activeLayer && paperId != null
      ? { paperId, layerId: activeLayer.id }
      : null;
    try {
      const applied = await applyShaderTemplateWithEditor(currentPaper, template, {
        session: shaderSession,
        beforeApply: () => inputRef.current?.endActiveStroke(),
        target: activeTarget,
        confirmOverwrite: () => new Promise<boolean>((resolve) => {
          shaderConfirmationFocusRef.current = document.querySelector<HTMLElement>(`[data-template-uuid="${CSS.escape(template.uuid)}"]`);
          setShaderConfirmation({ kind: 'overwrite', snapshot: shaderSession.getSnapshot(), binding: shaderBindingRef.current, resolve });
        }),
        isCurrent: () => isPaperReady() && paperRef.current === currentPaper
          && workspaceSession?.currentPaper.currentPaperId === paperId
          && currentPaper.layers.active === activeLayer && activeLayer.getBrushMaterial() === activeMaterial,
      });
      return { usingFallbackPipeline: applied && activeMaterial.isUsingFallbackPipeline() };
    } catch (caught) {
      reportTemplateError(caught);
      throw caught;
    }
  };

  const runTemplateMutation = async (mutation: () => Promise<void>) => {
    setError('');
    try {
      await templateInitializationRef.current;
      await mutation();
      refreshTemplates();
    } catch (caught) {
      reportTemplateError(caught);
      throw caught;
    }
  };

  const createTemplateFromSnapshot = (name: string) => runTemplateMutation(async () => {
    const snapshot = pendingTemplateSnapshotRef.current;
    if (!snapshot) throw new Error('No shader template snapshot is pending');
    await templateStore.createTemplate({
      name,
      shaderSource: snapshot.shaderSource.slice(),
      shaderApiVersion: snapshot.shaderApiVersion,
    });
  });

  const renameTemplate = (uuid: string, name: string) => runTemplateMutation(async () => {
    await templateStore.renameTemplate(uuid, name);
  });

  const deleteTemplate = (uuid: string) => runTemplateMutation(async () => {
    await templateStore.deleteTemplate(uuid);
  });

  const saveDraftAsTemplate = (snapshot: ShaderTemplateSnapshot) => {
    if (!isPaperReady()) return;
    // Capture a standalone value before opening the name dialog. In
    // particular, later editor edits cannot change the pending create.
    pendingTemplateSnapshotRef.current = Object.freeze({
      shaderSource: snapshot.shaderSource.slice(),
      shaderApiVersion: snapshot.shaderApiVersion,
    });
    setSaveTemplateDefaultName(defaultTemplateName());
    setSaveTemplateDialogOpen(true);
  };

  const templateWarning = (template: LibraryShaderTemplate) => {
    const activeLayer = paperRef.current?.layers.active;
    if (!activeLayer) return undefined;
    try {
      return activeLayer.getBrushMaterial().getShaderApiVersion() === template.shaderApiVersion
        ? undefined
        : '模板版本不兼容，可能存在风险。';
    } catch {
      return undefined;
    }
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

  const openShaderWindow = () => {
    if (!isPaperReady() || shaderTarget) return;
    const currentPaper = paperRef.current;
    const currentWorkspaceSession = workspaceSession;
    const activeLayer = currentPaper?.layers.active;
    const paperId = currentWorkspaceSession?.currentPaper.currentPaperId;
    if (!currentPaper || !currentWorkspaceSession || !activeLayer || !paperId) return;

    const material = activeLayer.getBrushMaterial();
    const committedSource = material.getShaderSource();
    const target = { paperId, layerId: activeLayer.id };
    const binding = {
      target,
      paper: currentPaper,
      material,
      autosave: currentWorkspaceSession.autosave,
    };
    // The session notification can synchronously render the Editor, so make
    // its Material state available before opening that session.
    shaderBindingRef.current = binding;
    if (!shaderSession.open(target, committedSource)) shaderBindingRef.current = null;
  };

  const requestShaderClose = () => {
    // Keep the editor mounted while its sibling save dialog is active. Both
    // dialogs listen for Escape independently, so the editor must reject the
    // same dismissal event that closes the save dialog.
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
    ? shaderBindingRef.current.material
    : null;
  const shaderUsesFallbackPipeline = shaderMaterial?.isUsingFallbackPipeline() ?? false;
  const shaderCompilationDiagnostics = shaderMaterial?.getShaderCompilationDiagnostics() ?? [];

  const saveTemplateDialog = saveTemplateDialogOpen ? {
    open: true,
    defaultName: saveTemplateDefaultName,
    onOpenChange: (open: boolean) => {
      if (!open) {
        pendingTemplateSnapshotRef.current = null;
        setSaveTemplateDialogOpen(false);
      }
    },
  } : undefined;

  const updateAnimationFrameRateSetting = (nextSetting: AnimationFrameRateSetting) => {
    setAnimationFrameRateSetting(nextSetting);
    paperRef.current?.animation.setFrameRate(animationFrameRateSettingToFrameRate(nextSetting));
    saveAnimationFrameRateSetting(nextSetting);
  };

  const updateRenderResolutionSetting = (nextSetting: RenderResolutionSetting) => {
    setRenderResolutionSetting(nextSetting);
    saveRenderResolutionSetting(nextSetting);
  };

  const updatePositionSmoothingStrength = (strength: number) => {
    setPositionSmoothingStrength(strength);
    savePositionSmoothingStrength(strength);
  };

  const updateSpeedSmoothingStrength = (strength: number) => {
    setSpeedSmoothingStrength(strength);
    saveSpeedSmoothingStrength(strength);
  };

  const runWorkspaceOperation = async (operation: () => Promise<void>) => {
    if (deviceLostRef.current || workspaceBusyRef.current) return;
    workspaceBusyRef.current = true;
    if (layoutRoot) layoutRoot.inert = true;
    setLoading(true);
    const loadingShownAt = performance.now();
    setError('');
    try {
      inputRef.current?.endActiveStroke();
      await operation();
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      const remaining = 200 - (performance.now() - loadingShownAt);
      if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
      setLoading(false);
      if (layoutRoot) layoutRoot.inert = false;
      workspaceBusyRef.current = false;
    }
  };

  useEffect(() => {
    let query: MediaQueryList | null = null;
    const update = () => {
      const dpr = currentDevicePixelRatio();
      setDevicePixelRatio(dpr);
      query?.removeEventListener('change', update);
      query = typeof window.matchMedia === 'function' ? window.matchMedia(`(resolution: ${dpr}dppx)`) : null;
      query?.addEventListener('change', update);
    };
    update();
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('resize', update);
      query?.removeEventListener('change', update);
    };
  }, []);

  useEffect(() => {
    const element = statusElementRef.current;
    if (element) new PaperStatusPanel(element, statusEventsRef.current);
  }, []);

  useEffect(() => {
    if (!canvas) return;
    let disposed = false;
    let initializedPaper: N1Paper | null = null;
    let handleChange: ((event: { source: string }) => void) | null = null;
    let onDeviceLost: ((event: PaperEvent) => void) | null = null;
    let removeAutosavePageLifecycle: (() => void) | null = null;
    let removePaperDebugApi: (() => void) | null = null;

    const initialize = async () => {
      try {
        // The stored Paper decides whether this runtime needs the App-owned
        // fresh-Paper description at all; opening the Workspace first avoids
        // compiling a background Shader that an import is about to replace.
        setBootStatus('Opening workspace');
        const workspace = new PaperWorkspace();
        await workspace.initialize();
        if (disposed) return;
        const storedPaperId = workspace.getCurrentPaperId();

        setBootStatus('Starting drawing engine');
        const nextPaper = await N1Paper.create({
          canvas,
          wasmUrl,
          ...(storedPaperId === null ? newPaperOptions() : {}),
        });
        if (disposed) return;
        nextPaper.animation.setFrameRate(animationFrameRateSettingToFrameRate(animationFrameRateSetting));
        initializedPaper = nextPaper;
        paperRef.current = nextPaper;

        // Subscribe immediately: N1Paper replays a loss that happened during
        // its own initialization, while the null session prevents saving an
        // un-loaded runtime Paper.
        let activePaperSession: CurrentPaperSession | null = null;
        let activeAutosave: AutosaveScheduler | null = null;
        onDeviceLost = (event) => {
          if (event.type !== 'devicelost') return;
          reportDeviceLost(activePaperSession, activeAutosave, event);
        };
        nextPaper.addEventListener('devicelost', onDeviceLost);
        if (deviceLostRef.current) return;

        const currentPaperSession = new CurrentPaperSession({
          paper: nextPaper,
          persistence: workspace,
        });
        activePaperSession = currentPaperSession;

        const saveCurrentPaper = async () => {
          if (!isPaperReady() || currentPaperSession.state !== 'bound') return 'deferred' as const;
          if (nextPaper.isStrokeActive) return 'deferred' as const;
          dispatchPaperStatus(statusEventsRef.current, { operation: 'save', state: 'running' });
          try {
            const result = await currentPaperSession.saveCurrentPaper();
            if (result !== 'saved') return 'deferred' as const;
            dispatchPaperStatus(statusEventsRef.current, { operation: 'save', state: 'complete' });
            return 'saved' as const;
          } catch (caught) {
            dispatchPaperStatus(statusEventsRef.current, { operation: 'save', state: 'failed' });
            throw caught;
          }
        };
        const autosave = new AutosaveScheduler({ saveCurrentPaper, showError: setError });
        activeAutosave = autosave;
        removeAutosavePageLifecycle = installAutosavePageLifecycle(autosave, () => {
          try { inputRef.current?.endActiveStroke(); }
          catch { /* The unload confirmation still protects unsaved content. */ }
        }, document, window, shaderSession);
        removePaperDebugApi = installPaperDebugApi({
          enabled: import.meta.env.DEV,
          windowTarget: window,
          workspace,
          autosave,
          endActiveStroke: () => inputRef.current?.endActiveStroke(),
          onDeviceLost: () => reportDeviceLost(currentPaperSession, autosave, {
            type: 'devicelost',
            source: 'device',
            reason: 'unknown',
            message: 'Simulated by the development helper',
          }),
        });
        setWorkspaceSession({ autosave, currentPaper: currentPaperSession, workspace });
        setPaper(nextPaper);
        handleChange = (event) => {
          if (event.source !== 'load' && isPaperReady()) autosave.requestAutoSave();
        };
        nextPaper.addEventListener('contentchange', handleChange);
        nextPaper.addEventListener('viewchange', handleChange);

        setBootStatus('Opening current Paper');
        let paperId = storedPaperId;
        let importResult: PaperImportResult | undefined;
        if (paperId === null) {
          paperId = (await workspace.createPaper(nextPaper.exportPaperFile())).id;
        } else {
          try {
            importResult = await nextPaper.importPaperFile(await workspace.loadPaper(paperId));
          } catch (caught) {
            if (!disposed) {
              updatePaperLoadState('failed');
              setError(`当前 Paper 无法加载，请切换或新建：${describeError(caught)}`);
            }
            return;
          }
        }
        currentPaperSession.bind(paperId);
        if (disposed || deviceLostRef.current) return;
        updateShaderVersionWarning(nextPaper, importResult);
        updateShaderFallbackWarning(nextPaper);

        if (!disposed && !deviceLostRef.current) updatePaperLoadState('ready');
      } catch (caught) {
        if (!disposed) showBootError(describeError(caught));
      }
    };
    void initialize();

    return () => {
      disposed = true;
      if (initializedPaper) {
        if (handleChange) {
          initializedPaper.removeEventListener('contentchange', handleChange);
          initializedPaper.removeEventListener('viewchange', handleChange);
        }
        if (onDeviceLost) initializedPaper.removeEventListener('devicelost', onDeviceLost);
      }
      removeAutosavePageLifecycle?.();
      removePaperDebugApi?.();
    };
  }, [canvas]);

  useEffect(() => {
    if (paperLoadState !== 'ready' && paperLoadState !== 'failed') return;
    if (!paper || !workspaceSession || !canvas || deviceLost) return;
    const frame = window.requestAnimationFrame(() => finishBoot());
    return () => window.cancelAnimationFrame(frame);
  }, [canvas, deviceLost, paper, paperLoadState, workspaceSession]);

  useEffect(() => {
    if (paperLoadState !== 'failed') return;
    workspaceSession?.autosave.discardPending?.();
    void workspaceSession?.autosave.waitForIdle?.();
    shaderSession.discard();
    shaderBindingRef.current = null;
    pendingTemplateSnapshotRef.current = null;
    setTemplateLibraryOpen(false);
    setSaveTemplateDialogOpen(false);
    setShaderFallbackLayerNumbers([]);
    setShaderFallbackWarningVisible(false);
    setShaderVersionWarnings([]);
    setShaderVersionWarningVisible(false);
  }, [paperLoadState, workspaceSession, shaderSession]);

  useEffect(() => {
    if (!paper) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (workspaceBusyRef.current) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      if (!isPaperReady()) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        if (event.target instanceof HTMLTextAreaElement || (event.target instanceof HTMLElement && event.target.isContentEditable)) return;
        event.preventDefault();
        event.shiftKey ? paper.redo() : paper.undo();
      }
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [paper]);

  // Workspace operations create fresh runtime Papers through newPaper(); this
  // adapter describes the App-owned Layers before the caller exports the fresh
  // Paper to storage.
  const editablePaper = useMemo(() => (paper ? {
    animation: paper.animation,
    exportPaperFile: () => paper.exportPaperFile(),
    importPaperFile: (bytes: Uint8Array) => paper.importPaperFile(bytes),
    newPaper: () => paper.newPaper(newPaperOptions()),
  } : null), [paper]);

  return (
    <OverlayStackProvider>
      <div ref={setLayoutRoot} className="app-shell">
        {!deviceLost && paper && editablePaper && canvas && layoutRoot && triggerRoot && workspaceSession && (
          <Sidebar
            layoutRoot={layoutRoot}
            triggerRoot={triggerRoot}
            canvas={canvas}
            paper={editablePaper}
            workspace={workspaceSession.workspace}
            autosave={workspaceSession.autosave}
            currentPaper={workspaceSession.currentPaper}
            onOpenSettings={() => setSettingsDialogOpen(true)}
            onPaperLoadFailed={() => {
              if (deviceLostRef.current) return;
              updatePaperLoadState('failed');
            }}
            onPaperLoaded={(result) => {
              if (deviceLostRef.current) return;
              updateShaderVersionWarning(paper, result);
              updateShaderFallbackWarning(paper);
              updatePaperLoadState('ready');
            }}
            onWorkspaceOperation={runWorkspaceOperation}
            paperLoadState={paperLoadState}
          />
        )}
        <main className="main">
          <header className="topbar"><div ref={setTriggerRoot}></div></header>
          <div className="canvas-area">
            <DrawingSurface
              ref={inputRef}
              onCanvasReady={setCanvas}
              paper={paperLoadState === 'ready' && !deviceLost ? paper ?? undefined : undefined}
              resolutionScale={renderResolutionScale(renderResolutionSetting, devicePixelRatio)}
              positionWindowMs={positionSmoothingWindowMs(positionSmoothingStrength)}
              speedWindowMs={speedSmoothingWindowMs(speedSmoothingStrength)}
              canInteract={isPaperReady}
              onBeforeMaterialMutation={() => inputRef.current?.endActiveStroke()}
              eraserPopoverOpen={openToolPopover === 'eraser'}
              onEraserPopoverOpenChange={(open) => setOpenToolPopover((current) => open ? 'eraser' : current === 'eraser' ? null : current)}
              onBeforeLayerMutation={() => inputRef.current?.endActiveStroke()}
              onClearLayer={() => { paper?.clearLayer(); }}
              brushPopoverOpen={openToolPopover === 'brush'}
              onBrushPopoverOpenChange={(open) => setOpenToolPopover((current) => open ? 'brush' : current === 'brush' ? null : current)}
              onEditShader={openShaderWindow}
              onOpenTemplateLibrary={openTemplateLibrary}
            />
            {paperLoadState === 'ready' && !deviceLost && paper && <LayerRail
              paper={paper}
              popoverOpen={openToolPopover === 'layer'}
              onPopoverOpenChange={(open) => setOpenToolPopover((current) => open ? 'layer' : current === 'layer' ? null : current)}
              onBeforeLayerMutation={() => inputRef.current?.endActiveStroke()}
            />}
            {paperLoadState === 'failed' && !deviceLost && (
              <div className="paper-load-failure-overlay" data-slot="paper-load-failure" role="alert">
                <strong>当前 Paper 无法加载</strong>
                <span>请从侧栏切换其他 Paper 或新建 Paper</span>
              </div>
            )}
            {!deviceLost && shaderVersionWarningVisible && shaderVersionWarnings.length > 0 && (
              <div className="paper-shader-warning paper-shader-version-warning" data-slot="paper-shader-version-warning" role="alert">
                <span>
                  此 Paper 的 {shaderVersionWarnings.map((warning) => `Layer ${warning.layerNumber}（文件声明 Shader API v${warning.fileShaderApiVersion}，当前版本 v${warning.materialShaderApiVersion}）`).join('、')} 版本不一致，已按当前版本尝试加载。
                </span>
                <button type="button" aria-label="关闭 Shader 版本警告" onClick={dismissShaderVersionWarning}>关闭</button>
              </div>
            )}
            {!deviceLost && shaderFallbackWarningVisible && shaderFallbackLayerNumbers.length > 0 && (
              <div className="paper-shader-warning" data-slot="paper-shader-fallback-warning" role="alert">
                <span>
                  此 Paper 的 Layer {shaderFallbackLayerNumbers.join('、')} 的 Shader 无法编译，已使用默认渲染。
                </span>
                <button type="button" aria-label="关闭 Shader 警告" onClick={dismissShaderFallbackWarning}>关闭</button>
              </div>
            )}
            {!deviceLost && <div id="error-message" role="alert" style={{ display: error ? 'block' : undefined }}>{error}</div>}
            <div ref={statusElementRef} id="paper-status" aria-live="polite"></div>
          </div>
        </main>
      </div>
      {deviceLost && (
        <div className="paper-device-lost-overlay" data-slot="paper-device-lost" role="alert">
          <strong>WebGPU 设备已丢失</strong>
          {deviceLostSaveState?.status === 'saving' && <span>正在自动保存当前 Paper…</span>}
          {deviceLostSaveState?.status === 'saved' && <span>当前 Paper 已自动保存。</span>}
          {deviceLostSaveState?.status === 'failed' && <span>当前 Paper 自动保存失败：{deviceLostSaveState.message}</span>}
          {deviceLostSaveState?.status === 'unavailable' && <span>{deviceLostSaveState.message}</span>}
          <span>请刷新页面后恢复</span>
        </div>
      )}
      {!deviceLost && paper && (
        <SettingsDialog
          open={settingsDialogOpen}
          value={animationFrameRateSetting}
          onValueChange={updateAnimationFrameRateSetting}
          renderResolution={renderResolutionSetting}
          onRenderResolutionChange={updateRenderResolutionSetting}
          positionSmoothingStrength={positionSmoothingStrength}
          onPositionSmoothingStrengthChange={updatePositionSmoothingStrength}
          speedSmoothingStrength={speedSmoothingStrength}
          onSpeedSmoothingStrengthChange={updateSpeedSmoothingStrength}
          devicePixelRatio={devicePixelRatio}
          onOpenChange={setSettingsDialogOpen}
        />
      )}
      {paperLoadState === 'ready' && !deviceLost && <TemplateLibraryView
        resolutionScale={renderResolutionScale(renderResolutionSetting, devicePixelRatio)}
        wasmUrl={wasmUrl}
        open={templateLibraryOpen}
        finalFocus={() => templateLibraryFocusRef.current?.isConnected ? templateLibraryFocusRef.current : brushTrigger()}
        onOpenChange={(open) => {
          if (!open) closeTemplateLibrary();
        }}
        templates={templates}
        templateWarning={templateWarning}
        onApply={applyTemplate}
        onRenameTemplate={renameTemplate}
        onDeleteTemplate={deleteTemplate}
        onError={reportTemplateError}
      />}
      {paperLoadState === 'ready' && !deviceLost && shaderTarget && (
        <ShaderEditorSessionWindow
          session={shaderSession}
          finalFocus={brushTrigger}
          shaderApiVersion={shaderBindingRef.current?.material.getShaderApiVersion()}
          usingFallbackPipeline={shaderUsesFallbackPipeline}
          shaderCompilationDiagnostics={shaderCompilationDiagnostics}
          onRequestClose={requestShaderClose}
          onOpenTemplateLibrary={openTemplateLibrary}
          onSaveTemplate={saveDraftAsTemplate}
        />
      )}
      {paperLoadState === 'ready' && !deviceLost && saveTemplateDialog && (
        <SaveAsTemplateDialog
          open={saveTemplateDialog.open}
          defaultName={saveTemplateDialog.defaultName}
          onOpenChange={saveTemplateDialog.onOpenChange}
          finalFocus={() => document.querySelector<HTMLElement>('[data-slot="shader-save-template-trigger"]')}
          onCreateTemplate={createTemplateFromSnapshot}
          onError={reportTemplateError}
        />
      )}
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
      <div className="workspace-loading" role="status" aria-live="polite" hidden={!loading}>
        <span className="workspace-loading-spinner" aria-hidden="true"></span>
        <span>正在处理 Paper…</span>
      </div>
      <div className="app-version">-1paper v{N1Paper.version}</div>
    </OverlayStackProvider>
  );
}
