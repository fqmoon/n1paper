// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Brush, hexToU32RGBA, N1Paper } from 'n1paper';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import wasmUrl from 'n1paper/n1paper-core.wasm?url';
import './style.css';
import { AutosaveScheduler } from './autosave-scheduler.js';
import { downloadBytes } from './local-file.js';
import { dispatchPaperStatus, PaperStatusPanel } from './paper-status-panel.js';
import { PaperWorkspace } from './paper-workspace';
import { PaperCanvas } from './components/paper-canvas.tsx';
import { mountSidebar } from './sidebar/sidebar.tsx';

async function main() {
  const root = document.querySelector('#container');
  const paperCanvasRoot = createRoot(document.querySelector('#paper-canvas-root'));
  let resolveCanvas;
  const canvasReady = new Promise((resolve) => { resolveCanvas = resolve; });
  const onCanvasReady = (canvas) => resolveCanvas(canvas);
  paperCanvasRoot.render(createElement(PaperCanvas, { onCanvasReady }));
  const canvas = await canvasReady;
  const errorElement = document.querySelector('#error-message');
  const loading = document.querySelector('#workspace-loading');
  const statusEvents = new EventTarget();
  new PaperStatusPanel(document.querySelector('#paper-status'), statusEvents);

  const status = (detail) => dispatchPaperStatus(statusEvents, detail);
  const showError = (message) => {
    errorElement.textContent = message;
    errorElement.style.display = 'block';
  };
  const clearError = () => {
    errorElement.textContent = '';
    errorElement.style.display = 'none';
  };
  const waitForStatusPaint = () => new Promise((resolve) => requestAnimationFrame(resolve));

  const paper = await N1Paper.create({ canvas, wasmUrl });
  const blankPaperBytes = paper.exportPaperFile();
  const workspace = new PaperWorkspace();
  await workspace.initialize();

  let currentPaperId = workspace.getCurrentPaperId();
  if (currentPaperId === null) {
    const metadata = await workspace.createPaper(blankPaperBytes.slice());
    currentPaperId = metadata.id;
  } else {
    const bytes = await workspace.loadPaper(currentPaperId);
    paper.importPaperFile(bytes);
  }

  const presets = {
    black: { brush: new Brush({ baseWidth: 0.005, color: hexToU32RGBA('#000000') }), layer: 0 },
    red: { brush: new Brush({ baseWidth: 0.01, color: hexToU32RGBA('#ff0000') }), layer: 1 },
    eraser0: { brush: new Brush({ baseWidth: 0.02, type: 'eraser' }), layer: 0 },
    eraser1: { brush: new Brush({ baseWidth: 0.02, type: 'eraser' }), layer: 1 },
  };
  let selected = 'black';
  function selectPreset(name) {
    const preset = presets[name];
    paper.setActiveLayer(preset.layer);
    paper.setBrush(preset.brush);
    selected = name;
    document.querySelectorAll('[data-brush]').forEach((button) => {
      button.classList.toggle('active', button.dataset.brush === name);
    });
  }
  selectPreset(selected);

  paperCanvasRoot.render(createElement(PaperCanvas, { onCanvasReady, paper }));

  const save = async () => {
    const paperId = workspace.getCurrentPaperId();
    if (paperId === null) return;
    status({ operation: 'save', state: 'running' });
    await waitForStatusPaint();
    try {
      await workspace.savePaper(paperId, paper.exportPaperFile());
      status({ operation: 'save', state: 'complete' });
    } catch (caught) {
      status({ operation: 'save', state: 'failed' });
      throw caught;
    }
  };
  const autosave = new AutosaveScheduler({ saveCurrentPaper: save, showError });
  const handleChange = (event) => {
    if (event.source !== 'load') autosave.requestAutoSave();
  };
  paper.addEventListener('contentchange', handleChange);
  paper.addEventListener('viewchange', handleChange);

  let workspaceBusy = false;
  const workspaceLoadingDelay = 180;
  const workspaceLoadingMinimumDuration = 200;
  const runWorkspaceOperation = async (operation) => {
    if (workspaceBusy) return;
    workspaceBusy = true;
    root.inert = true;
    let loadingShownAt = null;
    const loadingTimer = setTimeout(() => {
      loading.hidden = false;
      loadingShownAt = performance.now();
    }, workspaceLoadingDelay);
    clearError();
    try {
      await operation();
    } catch (caught) {
      showError(caught.message);
    } finally {
      clearTimeout(loadingTimer);
      if (loadingShownAt !== null) {
        const remaining = workspaceLoadingMinimumDuration - (performance.now() - loadingShownAt);
        if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
      }
      loading.hidden = true;
      root.inert = false;
      workspaceBusy = false;
    }
  };
  window.addEventListener('keydown', (event) => {
    if (!workspaceBusy) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, { capture: true });

  let sidebar;
  const renderPaperList = async () => {
    sidebar.render(await workspace.listPapers(), workspace.getCurrentPaperId());
  };
  const selectPaper = async (id) => {
    if (id === workspace.getCurrentPaperId()) return;
    await autosave.flush();
    const previousBytes = paper.exportPaperFile();
    const targetBytes = await workspace.loadPaper(id);
    paper.importPaperFile(targetBytes);
    try {
      await workspace.setCurrentPaper(id);
    } catch (caught) {
      paper.importPaperFile(previousBytes);
      throw caught;
    }
    await renderPaperList();
  };
  const createPaper = async () => {
    await autosave.flush();
    const previousBytes = paper.exportPaperFile();
    paper.importPaperFile(blankPaperBytes);
    try {
      await workspace.createPaper(blankPaperBytes.slice());
    } catch (caught) {
      paper.importPaperFile(previousBytes);
      throw caught;
    }
    await renderPaperList();
  };
  const renamePaper = async (id, name) => {
    await autosave.flush();
    await workspace.renamePaper(id, name);
    await renderPaperList();
  };
  const deletePaper = async (id) => {
    await autosave.flush();
    const deletingCurrentPaper = id === workspace.getCurrentPaperId();
    const nextPaperId = await workspace.deletePaper(id);
    if (deletingCurrentPaper) {
      if (nextPaperId === null) {
        await workspace.createPaper(blankPaperBytes.slice());
        paper.importPaperFile(blankPaperBytes);
      } else {
        paper.importPaperFile(await workspace.loadPaper(nextPaperId));
      }
    }
    await renderPaperList();
  };

  sidebar = mountSidebar({
    root: document.querySelector('#sidebar'),
    layoutRoot: root,
    triggerRoot: document.querySelector('#sidebar-toggle-root'),
    canvas,
    onSelect: (id) => { void runWorkspaceOperation(() => selectPaper(id)); },
    onCreate: () => { void runWorkspaceOperation(createPaper); },
    onRename: (id, name) => { void runWorkspaceOperation(() => renamePaper(id, name)); },
    onDelete: (id) => { void runWorkspaceOperation(() => deletePaper(id)); },
  });
  await renderPaperList();

  document.querySelectorAll('[data-brush]').forEach((button) => button.addEventListener('click', () => {
    const name = button.dataset.brush;
    if (name === selected && presets[name].brush.type === 'eraser' && confirm('是否清空对应图层的画布内容？')) paper.clearLayer();
    else selectPreset(name);
  }));
  document.querySelector('#undo-btn').addEventListener('click', () => paper.undo());
  document.querySelector('#redo-btn').addEventListener('click', () => paper.redo());
  document.querySelector('#export-paper-btn').addEventListener('click', () => downloadBytes(paper.exportPaperFile(), 'paper.n1paper'));
  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      event.shiftKey ? paper.redo() : paper.undo();
    }
  });
}

main().catch((error) => {
  console.error('Failed to initialize -1paper App:', error);
  const errorElement = document.querySelector('#error-message');
  errorElement.textContent = error.message;
  errorElement.style.display = 'block';
});
