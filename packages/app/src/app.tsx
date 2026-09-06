// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { useEffect, useRef, useState } from 'react';
import { Brush, hexToU32RGBA, N1Paper, type BrushMaterial } from 'n1paper';
import wasmUrl from 'n1paper/n1paper-core.wasm?url';

import { AutosaveScheduler } from './autosave-scheduler';
import { installAutosavePageLifecycle } from './autosave-page-lifecycle';
import { PaperCanvas, type PaperCanvasController } from './components/paper-canvas';
import { dispatchPaperStatus, PaperStatusPanel } from './paper-status-panel';
import { PaperWorkspace } from './paper-workspace/paper-workspace';
import { Sidebar } from './sidebar/sidebar';
import { Toolbar, type ToolbarPaper, type ToolbarPreset } from './toolbar/toolbar';
import { ShaderEditorWindow, type ShaderTarget } from './shader-editor/shader-editor-window';
import { useShaderEditorSession } from './shader-editor/shader-editor-session';

type WorkspaceSession = {
  autosave: AutosaveScheduler;
  blankPaperBytes: Uint8Array;
  workspace: PaperWorkspace;
};
type ShaderEditBinding = {
  target: ShaderTarget;
  paper: N1Paper;
  material: BrushMaterial;
  autosave: AutosaveScheduler;
};

const eraserBrush = new Brush({ baseWidth: 0.02, type: 'eraser' });

function asToolbarPaper(paper: N1Paper): ToolbarPaper {
  return paper;
}

const presets: Record<string, ToolbarPreset> = {
  black: { label: '画笔 1 (黑)', color: '#000000', id: 'black', type: 'brush' },
  eraser: { label: '橡皮擦', color: '#007aff', id: 'eraser', type: 'eraser' },
};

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
  const shaderBindingRef = useRef<ShaderEditBinding | null>(null);

  const applyShaderSource = async (source: string, target: ShaderTarget) => {
    const binding = shaderBindingRef.current;
    if (!binding || binding.target.paperId !== target.paperId || binding.target.layerId !== target.layerId) {
      throw new Error('Shader Editor session target is no longer available');
    }
    await binding.material.setShaderSource(source);
    binding.paper.requestRender();
  };

  const shaderEditor = useShaderEditorSession({ onApply: applyShaderSource });
  const { session: shaderSession, target: shaderTarget, draft: shaderDraft, dirty: shaderDirty } = shaderEditor;

  const openShaderWindow = () => {
    if (shaderTarget) return;
    const currentPaper = paperRef.current;
    const workspace = workspaceRef.current;
    const currentWorkspaceSession = workspaceSession;
    const activeLayer = currentPaper?.layers.active;
    const paperId = workspace?.getCurrentPaperId();
    if (!currentPaper || !workspace || !currentWorkspaceSession || !activeLayer || !paperId) return;

    const material = activeLayer.getBrushMaterial();
    const committedSource = material.getShaderSource();
    const target = { paperId, layerId: activeLayer.id };
    if (!shaderSession.open(target, committedSource)) return;
    shaderBindingRef.current = {
      target,
      paper: currentPaper,
      material,
      autosave: currentWorkspaceSession.autosave,
    };
  };

  const requestShaderClose = () => {
    const closed = shaderSession.requestClose();
    if (closed) shaderBindingRef.current = null;
    return closed;
  };

  const selectPreset = (id: string) => {
    const preset = presets[id];
    if (!preset) return;
    const currentPaper = paperRef.current;
    const currentBrush = currentPaper?.activeBrush;
    if (currentPaper && currentBrush) {
      currentPaper.setBrush(new Brush({
        name: currentBrush.name,
        baseWidth: currentBrush.baseWidth,
        color: currentBrush.color,
        type: preset.type,
      }));
    }
    setSelectedPreset(id);
  };

  const updateBrush = (update: Pick<Brush, 'baseWidth' | 'color'>) => {
    const currentPaper = paperRef.current;
    if (!currentPaper) return;
    const currentBrush = currentPaper.activeBrush;
    if (!currentBrush) return;
    currentPaper.setBrush(new Brush({
      name: currentBrush.name,
      baseWidth: update.baseWidth,
      color: update.color,
      type: currentBrush.type,
    }));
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
    let handleChange: ((event: { source: string }) => void) | null = null;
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
        else await nextPaper.importPaperFile(await workspace.loadPaper(paperId));

        selectPreset('black');
        const autosave = new AutosaveScheduler({ saveCurrentPaper: save, showError: setError });
        removeAutosavePageLifecycle = installAutosavePageLifecycle(autosave, () => {
          try { inputRef.current?.endActiveStroke(); }
          catch { /* The unload confirmation still protects unsaved content. */ }
        }, document, window, shaderSession);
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
        if (event.target instanceof HTMLTextAreaElement || (event.target instanceof HTMLElement && event.target.isContentEditable)) return;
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
              getEraserBrush={() => eraserBrush}
            />
            {paper && <Toolbar
              paper={asToolbarPaper(paper)}
              presets={Object.values(presets)}
              selectedPreset={selectedPreset}
              onBrushWidthChange={(width) => {
                const currentBrush = paper.activeBrush;
                if (currentBrush) updateBrush({ baseWidth: width / 1000, color: currentBrush.color });
              }}
              onBrushColorChange={(color) => {
                const currentBrush = paper.activeBrush;
                if (currentBrush) updateBrush({ baseWidth: currentBrush.baseWidth, color: hexToU32RGBA(color) });
              }}
              onSelectPreset={selectPreset}
              onClearLayer={() => {
                if (confirm('是否清空对应图层的画布内容？')) paper.clearLayer();
              }}
              onEditShader={openShaderWindow}
              onUndo={() => paper.undo()}
              onRedo={() => paper.redo()}
            />}
            <div id="error-message" role="alert" style={{ display: error ? 'block' : undefined }}>{error}</div>
            <div ref={statusElementRef} id="paper-status" aria-live="polite"></div>
          </div>
        </main>
      </div>
      {shaderTarget && (
        <ShaderEditorWindow
          target={shaderTarget}
          draft={shaderDraft}
          dirty={shaderDirty}
          onDraftChange={shaderSession.changeDraft}
          onApply={shaderSession.apply}
          onRequestClose={requestShaderClose}
        />
      )}
      <div className="workspace-loading" role="status" aria-live="polite" hidden={!loading}>
        <span className="workspace-loading-spinner" aria-hidden="true"></span>
        <span>正在处理 Paper…</span>
      </div>
      <div className="app-version">-1paper v{N1Paper.version}</div>
    </>
  );
}
