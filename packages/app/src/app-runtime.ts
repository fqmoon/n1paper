// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { N1Paper, type PaperEvent, type PaperImportResult } from 'n1paper';
import wasmUrl from 'n1paper/n1paper-core.wasm?url';

import { finishBoot, setBootStatus, showBootError, showBootFailure } from './boot';
import { classifyBootFailure } from './boot-failure';
import { t } from './i18n/i18n';
import { AutosaveScheduler } from './autosave-scheduler';
import { installAutosavePageLifecycle } from './autosave-page-lifecycle';
import type { PaperCanvasController } from './paper-editor/paper-canvas';
import { dispatchPaperStatus } from './paper-status-panel';
import { installPaperDebugApi } from './debug-paper';
import { CurrentPaperSession } from './paper-workspace/current-paper-session';
import { newLogoPaperOptions, replayLogoPaperStrokes } from './logo-paper';
import { PaperWorkspace } from './paper-workspace/paper-workspace';
import type { PaperLoadState } from './paper-workspace/use-paper-workspace';
import type { ShaderEditorSession } from './shader-editor/shader-editor-session';
import { animationFrameRateSettingToFrameRate, type AnimationFrameRateSetting } from './settings/app-settings';

import type { WorkspaceSession } from './paper-workspace/workspace-session';

type DeviceLostEvent = Extract<PaperEvent, { type: 'devicelost' }>;

export type DeviceLostSaveState =
  | { status: 'saving' }
  | { status: 'saved' }
  | { status: 'failed'; message: string }
  | { status: 'unavailable'; message: string };

/** A fresh object per successful load, so the diagnostics projection can refresh. */
export type LoadedPaper = { result?: PaperImportResult } | null;

function describeError(caught: unknown) {
  if (caught instanceof Error && caught.message) return caught.message;
  if (typeof caught === 'string' && caught) return caught;
  if (caught && typeof caught === 'object' && 'message' in caught) {
    const message = (caught as { message?: unknown }).message;
    if (typeof message === 'string' && message) return message;
  }
  return t('common.errorUnknown');
}

export interface UseAppRuntimeOptions {
  canvas: HTMLCanvasElement | null;
  layoutRoot: HTMLElement | null;
  inputRef: RefObject<PaperCanvasController | null>;
  shaderSession: ShaderEditorSession;
  animationFrameRateSetting: AnimationFrameRateSetting;
  statusEvents: EventTarget;
}

export interface AppRuntime {
  paper: N1Paper | null;
  workspaceSession: WorkspaceSession | null;
  paperLoadState: PaperLoadState;
  deviceLost: boolean;
  deviceLostSaveState: DeviceLostSaveState | null;
  error: string;
  reportError(message: string): void;
  loading: boolean;
  isPaperReady: () => boolean;
  runWorkspaceOperation: (operation: () => Promise<void>) => Promise<void>;
  onPaperLoaded: (result?: PaperImportResult) => void;
  onPaperLoadFailed: () => void;
  loadedPaper: LoadedPaper;
}

/**
 * Owns the SDK runtime: Workspace/CurrentPaperSession/Autosave resources, the
 * device-lost terminal path, workspace operations, shortcuts, and boot
 * completion. Stable callbacks read refs so they never observe stale
 * device/load/layout state.
 */
export function useAppRuntime({
  canvas,
  layoutRoot,
  inputRef,
  shaderSession,
  animationFrameRateSetting,
  statusEvents,
}: UseAppRuntimeOptions): AppRuntime {
  const [paper, setPaper] = useState<N1Paper | null>(null);
  const [workspaceSession, setWorkspaceSession] = useState<WorkspaceSession | null>(null);
  const [paperLoadState, setPaperLoadState] = useState<PaperLoadState>('loading');
  const [deviceLost, setDeviceLost] = useState(false);
  const [deviceLostSaveState, setDeviceLostSaveState] = useState<DeviceLostSaveState | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadedPaper, setLoadedPaper] = useState<LoadedPaper>(null);
  const paperLoadStateRef = useRef<PaperLoadState>('loading');
  const deviceLostRef = useRef(false);
  const workspaceBusyRef = useRef(false);
  const layoutRootRef = useRef<HTMLElement | null>(null);
  layoutRootRef.current = layoutRoot;

  const updatePaperLoadState = (nextState: PaperLoadState) => {
    paperLoadStateRef.current = nextState;
    setPaperLoadState(nextState);
  };

  const handleDeviceLost = async (
    currentPaperSession: CurrentPaperSession | null,
    autosave: AutosaveScheduler | null,
    event: DeviceLostEvent,
  ) => {
    if (deviceLostRef.current) return;
    deviceLostRef.current = true;
    showBootFailure({
      kind: 'device-lost',
      detail: `WebGPU device lost${event.message ? `: ${event.message}` : ''}`,
    });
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
        message: t('notice.autosave.notLoaded'),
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
          message: t('notice.autosave.notBound'),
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

  const isPaperReady = useCallback(() => !deviceLostRef.current && paperLoadStateRef.current === 'ready', []);

  const onPaperLoaded = useCallback((result?: PaperImportResult) => {
    if (deviceLostRef.current) return;
    paperLoadStateRef.current = 'ready';
    setPaperLoadState('ready');
    setLoadedPaper({ result });
  }, []);

  const onPaperLoadFailed = useCallback(() => {
    if (deviceLostRef.current) return;
    paperLoadStateRef.current = 'failed';
    setPaperLoadState('failed');
  }, []);

  const runWorkspaceOperation = useCallback(async (operation: () => Promise<void>) => {
    if (deviceLostRef.current || workspaceBusyRef.current) return;
    workspaceBusyRef.current = true;
    const root = layoutRootRef.current;
    if (root) root.inert = true;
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
      if (root) root.inert = false;
      workspaceBusyRef.current = false;
    }
  }, [inputRef]);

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
        setBootStatus(t('boot.status.openingWorkspace'));
        const workspace = new PaperWorkspace();
        await workspace.initialize();
        if (disposed) return;
        const storedPaperId = workspace.getCurrentPaperId();

        setBootStatus(t('boot.status.startingEngine'));
        const nextPaper = await N1Paper.create({
          canvas,
          wasmUrl,
          ...(storedPaperId === null ? newLogoPaperOptions() : {}),
        });
        if (disposed) return;
        nextPaper.animation.setFrameRate(animationFrameRateSettingToFrameRate(animationFrameRateSetting));
        // An empty Workspace opens on the Logo Paper: the strokes are replayed
        // before anything is persisted or observed, so no autosave is triggered.
        if (storedPaperId === null) replayLogoPaperStrokes(nextPaper);
        initializedPaper = nextPaper;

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
          dispatchPaperStatus(statusEvents, { operation: 'save', state: 'running' });
          try {
            const result = await currentPaperSession.saveCurrentPaper();
            if (result !== 'saved') return 'deferred' as const;
            dispatchPaperStatus(statusEvents, { operation: 'save', state: 'complete' });
            return 'saved' as const;
          } catch (caught) {
            dispatchPaperStatus(statusEvents, { operation: 'save', state: 'failed' });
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

        setBootStatus(t('boot.status.openingPaper'));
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
              setError(t('notice.loadFailed.detail', describeError(caught)));
            }
            return;
          }
        }
        currentPaperSession.bind(paperId);
        if (disposed || deviceLostRef.current) return;
        setLoadedPaper({ result: importResult });
        updatePaperLoadState('ready');
      } catch (caught) {
        if (!disposed) showBootFailure(classifyBootFailure(caught));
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
  }, [paperLoadState, workspaceSession]);

  useEffect(() => {
    const runHistory = (redo: boolean) => {
      if (!paper || !isPaperReady() || workspaceBusyRef.current || paper.isStrokeActive) return;
      redo ? paper.redo() : paper.undo();
    };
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
        runHistory(event.shiftKey);
      }
    };
    // Mouse events cover side buttons pressed while another button is held,
    // for which Pointer Events do not emit another pointerdown.
    const onMouseHistory = (event: MouseEvent) => {
      if (event.button !== 3 && event.button !== 4) return;
      // Only events delivered to the canvas belong to this shortcut. Dialog
      // backdrops and other UI retain their default side-button behavior.
      event.preventDefault();
      if (event.type === 'mousedown') runHistory(event.button === 4);
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    canvas?.addEventListener('mousedown', onMouseHistory, { capture: true });
    canvas?.addEventListener('mouseup', onMouseHistory, { capture: true });
    canvas?.addEventListener('auxclick', onMouseHistory, { capture: true });
    return () => {
      window.removeEventListener('keydown', onKeyDown, { capture: true });
      canvas?.removeEventListener('mousedown', onMouseHistory, { capture: true });
      canvas?.removeEventListener('mouseup', onMouseHistory, { capture: true });
      canvas?.removeEventListener('auxclick', onMouseHistory, { capture: true });
    };
  }, [canvas, paper, isPaperReady]);

  return {
    paper,
    workspaceSession,
    paperLoadState,
    deviceLost,
    deviceLostSaveState,
    error,
    reportError: setError,
    loading,
    isPaperReady,
    runWorkspaceOperation,
    onPaperLoaded,
    onPaperLoadFailed,
    loadedPaper,
  };
}
