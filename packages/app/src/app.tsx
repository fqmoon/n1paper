// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { useEffect, useRef, useState } from 'react';
// @ts-expect-error The SDK package currently ships JavaScript without declarations.
import { Brush, hexToU32RGBA, N1Paper } from 'n1paper';
import wasmUrl from 'n1paper/n1paper-core.wasm?url';

// @ts-expect-error Legacy JavaScript module without declarations.
import { AutosaveScheduler } from './autosave-scheduler.js';
import { PaperCanvas } from './components/paper-canvas';
// @ts-expect-error Legacy JavaScript module without declarations.
import { downloadBytes } from './local-file.js';
// @ts-expect-error Legacy JavaScript module without declarations.
import { dispatchPaperStatus, PaperStatusPanel } from './paper-status-panel.js';
import { PaperWorkspace } from './paper-workspace';
import { Sidebar } from './sidebar/sidebar';
import { Toolbar, type ToolbarPreset } from './toolbar/toolbar';

type PaperList = Awaited<ReturnType<PaperWorkspace['listPapers']>>;
type Preset = ToolbarPreset & { brush: Brush; layer: number };
type WorkspaceActions = {
  selectPaper(id: string): Promise<void>;
  createPaper(): Promise<void>;
  renamePaper(id: string, name: string): Promise<void>;
  deletePaper(id: string): Promise<void>;
};

const presets: Record<string, Preset> = {
  black: { brush: new Brush({ baseWidth: 0.005, color: hexToU32RGBA('#000000') }), layer: 0, label: '画笔 1 (黑)', color: '#000000', id: 'black', type: 'brush' },
  eraser0: { brush: new Brush({ baseWidth: 0.02, type: 'eraser' }), layer: 0, label: '橡皮擦', color: '#007aff', id: 'eraser0', type: 'eraser' },
  red: { brush: new Brush({ baseWidth: 0.01, color: hexToU32RGBA('#ff0000') }), layer: 1, label: '画笔 2 (红)', color: '#ff3b30', id: 'red', type: 'brush' },
  eraser1: { brush: new Brush({ baseWidth: 0.02, type: 'eraser' }), layer: 1, label: '橡皮擦 2', color: '#007aff', id: 'eraser1', type: 'eraser' },
};

export function App() {
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const [paper, setPaper] = useState<N1Paper | null>(null);
  const [papers, setPapers] = useState<PaperList>([]);
  const [currentPaperId, setCurrentPaperId] = useState<string | null>(null);
  const [selectedPreset, setSelectedPreset] = useState('black');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [layoutRoot, setLayoutRoot] = useState<HTMLElement | null>(null);
  const [sidebarRoot, setSidebarRoot] = useState<HTMLElement | null>(null);
  const [triggerRoot, setTriggerRoot] = useState<HTMLElement | null>(null);
  const paperRef = useRef<N1Paper | null>(null);
  const workspaceRef = useRef<PaperWorkspace | null>(null);
  const workspaceActionsRef = useRef<WorkspaceActions | null>(null);
  const statusEventsRef = useRef(new EventTarget());
  const statusElementRef = useRef<HTMLDivElement>(null);
  const workspaceBusyRef = useRef(false);

  const refreshPaperList = async () => {
    const workspace = workspaceRef.current;
    if (!workspace) return;
    setPapers(await workspace.listPapers());
    setCurrentPaperId(workspace.getCurrentPaperId());
  };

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
    if (!currentPaper || !workspace || paperId === null || paperId === undefined) return;
    dispatchPaperStatus(statusEventsRef.current, { operation: 'save', state: 'running' });
    await new Promise((resolve) => requestAnimationFrame(resolve));
    try {
      await workspace.savePaper(paperId, currentPaper.exportPaperFile());
      dispatchPaperStatus(statusEventsRef.current, { operation: 'save', state: 'complete' });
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
        handleChange = (event) => {
          if (event.source !== 'load') autosave.requestAutoSave();
        };
        nextPaper.addEventListener('contentchange', handleChange);
        nextPaper.addEventListener('viewchange', handleChange);
        await refreshPaperList();

        const selectPaper = async (id: string) => {
          if (id === workspace.getCurrentPaperId()) return;
          await autosave.flush();
          const previousBytes = nextPaper.exportPaperFile();
          nextPaper.importPaperFile(await workspace.loadPaper(id));
          try {
            await workspace.setCurrentPaper(id);
          } catch (caught) {
            nextPaper.importPaperFile(previousBytes);
            throw caught;
          }
          await refreshPaperList();
        };
        const createPaper = async () => {
          await autosave.flush();
          const previousBytes = nextPaper.exportPaperFile();
          nextPaper.importPaperFile(blankPaperBytes);
          try {
            await workspace.createPaper(blankPaperBytes.slice());
          } catch (caught) {
            nextPaper.importPaperFile(previousBytes);
            throw caught;
          }
          await refreshPaperList();
        };
        const renamePaper = async (id: string, name: string) => {
          await autosave.flush();
          await workspace.renamePaper(id, name);
          await refreshPaperList();
        };
        const deletePaper = async (id: string) => {
          await autosave.flush();
          const deletingCurrentPaper = id === workspace.getCurrentPaperId();
          const nextPaperId = await workspace.deletePaper(id);
          if (deletingCurrentPaper) {
            if (nextPaperId === null) {
              await workspace.createPaper(blankPaperBytes.slice());
              nextPaper.importPaperFile(blankPaperBytes);
            } else nextPaper.importPaperFile(await workspace.loadPaper(nextPaperId));
          }
          await refreshPaperList();
        };
        workspaceActionsRef.current = { selectPaper, createPaper, renamePaper, deletePaper };
        if (!disposed) setPaper(nextPaper);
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
        <aside ref={setSidebarRoot} id="sidebar" className="sidebar" aria-label="工作区侧栏">
          {paper && canvas && layoutRoot && sidebarRoot && triggerRoot && (
            <Sidebar
              root={sidebarRoot}
              layoutRoot={layoutRoot}
              triggerRoot={triggerRoot}
              canvas={canvas}
              papers={papers}
              currentPaperId={currentPaperId}
              onSelect={(id) => { void runWorkspaceOperation(async () => { await workspaceActionsRef.current?.selectPaper(id); }); }}
              onCreate={() => { void runWorkspaceOperation(async () => { await workspaceActionsRef.current?.createPaper(); }); }}
              onRename={(id, name) => { void runWorkspaceOperation(async () => { await workspaceActionsRef.current?.renamePaper(id, name); }); }}
              onDelete={(id) => { void runWorkspaceOperation(async () => { await workspaceActionsRef.current?.deletePaper(id); }); }}
            />
          )}
        </aside>
        <main className="main">
          <header className="topbar"><div ref={setTriggerRoot}></div></header>
          <div className="canvas-area">
            <PaperCanvas onCanvasReady={setCanvas} paper={paper ?? undefined} />
            {paper && <Toolbar
              presets={Object.values(presets)}
              selectedPreset={selectedPreset}
              onSelectPreset={selectPreset}
              onClearLayer={() => { if (confirm('是否清空对应图层的画布内容？')) paper.clearLayer(); }}
              onUndo={() => paper.undo()}
              onRedo={() => paper.redo()}
              onExport={() => downloadBytes(paper.exportPaperFile(), 'paper.n1paper')}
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
    </>
  );
}
