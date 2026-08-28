// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { useEffect, useRef, useState } from 'react';
// @ts-expect-error The SDK package currently ships JavaScript without declarations.
import { Brush, hexToU32RGBA, N1Paper } from 'n1paper';
import wasmUrl from 'n1paper/n1paper-core.wasm?url';

import { AutosaveScheduler } from './autosave-scheduler';
import { installAutosavePageLifecycle } from './autosave-page-lifecycle';
import { PaperCanvas, type PaperCanvasController } from './components/paper-canvas';
import { dispatchPaperStatus, PaperStatusPanel } from './paper-status-panel';
import { PaperWorkspace } from './paper-workspace/paper-workspace';
import { Sidebar } from './sidebar/sidebar';
import { Toolbar, type ToolbarPreset } from './toolbar/toolbar';

type Preset = ToolbarPreset & { brush: Brush; layer: number };
type WorkspaceSession = {
  autosave: AutosaveScheduler;
  blankPaperBytes: Uint8Array;
  workspace: PaperWorkspace;
};

const presets: Record<string, Preset> = {
  black: { brush: new Brush({ baseWidth: 0.005, color: hexToU32RGBA('#000000') }), layer: 0, label: '画笔 1 (黑)', color: '#000000', id: 'black', type: 'brush' },
  eraser0: { brush: new Brush({ baseWidth: 0.02, type: 'eraser' }), layer: 0, label: '橡皮擦', color: '#007aff', id: 'eraser0', type: 'eraser' },
  red: { brush: new Brush({ baseWidth: 0.01, color: hexToU32RGBA('#ff0000') }), layer: 1, label: '画笔 2 (红)', color: '#ff3b30', id: 'red', type: 'brush' },
  eraser1: { brush: new Brush({ baseWidth: 0.02, type: 'eraser' }), layer: 1, label: '橡皮擦 2', color: '#007aff', id: 'eraser1', type: 'eraser' },
};

function createEraserBrush(layer: number): Brush {
  const brush = presets[`eraser${layer}`]?.brush;
  if (!brush) throw new Error(`No eraser preset for layer ${layer}`);
  return new Brush({ name: brush.name, baseWidth: brush.baseWidth, color: brush.color, type: brush.type });
}

export function App() {
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const [paper, setPaper] = useState<N1Paper | null>(null);
  const [workspaceSession, setWorkspaceSession] = useState<WorkspaceSession | null>(null);
  const [selectedPreset, setSelectedPreset] = useState('black');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [layoutRoot, setLayoutRoot] = useState<HTMLElement | null>(null);
  const [triggerRoot, setTriggerRoot] = useState<HTMLElement | null>(null);
  const paperRef = useRef<N1Paper | null>(null);
  const inputRef = useRef<PaperCanvasController | null>(null);
  const workspaceRef = useRef<PaperWorkspace | null>(null);
  const statusEventsRef = useRef(new EventTarget());
  const statusElementRef = useRef<HTMLDivElement>(null);
  const workspaceBusyRef = useRef(false);

  const selectPreset = (id: string) => {
    const preset = presets[id];
    const currentPaper = paperRef.current;
    if (!preset || !currentPaper) return;
    currentPaper.setActiveLayer(preset.layer);
    currentPaper.setBrush(preset.brush);
    setSelectedPreset(id);
  };

  const runWorkspaceOperation = async (operation: () => Promise<void>) => {
    if (workspaceBusyRef.current) return;
    workspaceBusyRef.current = true;
    if (layoutRoot) layoutRoot.inert = true;
    let loadingShownAt: number | null = null;
    const loadingTimer = setTimeout(() => {
      setLoading(true);
      loadingShownAt = performance.now();
    }, 180);
    setError('');
    try {
      inputRef.current?.endActiveStroke();
      await operation();
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      clearTimeout(loadingTimer);
      if (loadingShownAt !== null) {
        const remaining = 200 - (performance.now() - loadingShownAt);
        if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
      }
      setLoading(false);
      if (layoutRoot) layoutRoot.inert = false;
      workspaceBusyRef.current = false;
    }
  };

  const save = async () => {
    const currentPaper = paperRef.current;
    const workspace = workspaceRef.current;
    const paperId = workspace?.getCurrentPaperId();
    if (!currentPaper || !workspace || paperId === null || paperId === undefined) return 'deferred';
    if (currentPaper.isStrokeActive) return 'deferred';
    dispatchPaperStatus(statusEventsRef.current, { operation: 'save', state: 'running' });
    try {
      await workspace.savePaper(paperId, currentPaper.exportPaperFile());
      dispatchPaperStatus(statusEventsRef.current, { operation: 'save', state: 'complete' });
      return 'saved' as const;
    } catch (caught) {
      dispatchPaperStatus(statusEventsRef.current, { operation: 'save', state: 'failed' });
      throw caught;
    }
  };

  useEffect(() => {
    const element = statusElementRef.current;
    if (element) new PaperStatusPanel(element, statusEventsRef.current);
  }, []);

  useEffect(() => {
    if (!canvas) return;
    let disposed = false;
    let initializedPaper: N1Paper | null = null;
    let handleChange: ((event: Event & { source?: string }) => void) | null = null;
    let removeAutosavePageLifecycle: (() => void) | null = null;

    const initialize = async () => {
      try {
        const nextPaper = await N1Paper.create({ canvas, wasmUrl });
        if (disposed) return;
        initializedPaper = nextPaper;
        paperRef.current = nextPaper;
        const blankPaperBytes = nextPaper.exportPaperFile();
        const workspace = new PaperWorkspace();
        await workspace.initialize();
        if (disposed) return;
        workspaceRef.current = workspace;

        let paperId = workspace.getCurrentPaperId();
        if (paperId === null) paperId = (await workspace.createPaper(blankPaperBytes.slice())).id;
        else nextPaper.importPaperFile(await workspace.loadPaper(paperId));

        selectPreset('black');
        const autosave = new AutosaveScheduler({ saveCurrentPaper: save, showError: setError });
        removeAutosavePageLifecycle = installAutosavePageLifecycle(autosave, () => {
          try { inputRef.current?.endActiveStroke(); }
          catch { /* The unload confirmation still protects unsaved content. */ }
        });
        handleChange = (event) => {
          if (event.source !== 'load') autosave.requestAutoSave();
        };
        nextPaper.addEventListener('contentchange', handleChange);
        nextPaper.addEventListener('viewchange', handleChange);
        if (!disposed) {
          setWorkspaceSession({ autosave, blankPaperBytes, workspace });
          setPaper(nextPaper);
        }
      } catch (caught) {
        if (!disposed) setError((caught as Error).message);
      }
    };
    void initialize();

    return () => {
      disposed = true;
      if (initializedPaper && handleChange) {
        initializedPaper.removeEventListener('contentchange', handleChange);
        initializedPaper.removeEventListener('viewchange', handleChange);
      }
      removeAutosavePageLifecycle?.();
    };
  }, [canvas]);

  useEffect(() => {
    if (!paper) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (workspaceBusyRef.current) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        event.shiftKey ? paper.redo() : paper.undo();
      }
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [paper]);

  return (
    <>
      <div ref={setLayoutRoot} className="app-shell">
        {paper && canvas && layoutRoot && triggerRoot && workspaceSession && (
          <Sidebar
            layoutRoot={layoutRoot}
            triggerRoot={triggerRoot}
            canvas={canvas}
            paper={paper}
            workspace={workspaceSession.workspace}
            autosave={workspaceSession.autosave}
            blankPaperBytes={workspaceSession.blankPaperBytes}
            onWorkspaceOperation={runWorkspaceOperation}
          />
        )}
        <main className="main">
          <header className="topbar"><div ref={setTriggerRoot}></div></header>
          <div className="canvas-area">
            <PaperCanvas
              ref={inputRef}
              onCanvasReady={setCanvas}
              paper={paper ?? undefined}
              getEraserBrush={() => createEraserBrush(paper.activeLayerIndex)}
            />
            {paper && <Toolbar
              presets={Object.values(presets)}
              selectedPreset={selectedPreset}
              onSelectPreset={selectPreset}
              onClearLayer={() => { if (confirm('是否清空对应图层的画布内容？')) paper.clearLayer(); }}
              onUndo={() => paper.undo()}
              onRedo={() => paper.redo()}
            />}
            <div id="error-message" role="alert" style={{ display: error ? 'block' : undefined }}>{error}</div>
            <div ref={statusElementRef} id="paper-status" aria-live="polite"></div>
          </div>
        </main>
      </div>
      <div className="workspace-loading" role="status" aria-live="polite" hidden={!loading}>
        <span className="workspace-loading-spinner" aria-hidden="true"></span>
        <span>正在处理 Paper…</span>
      </div>
      <div className="app-version">-1paper v{N1Paper.version}</div>
    </>
  );
}
