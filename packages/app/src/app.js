// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Brush, hexToU32RGBA, N1Paper } from 'n1paper';
import wasmUrl from 'n1paper/n1paper-core.wasm?url';
import './style.css';
import { AutosaveScheduler } from './autosave-scheduler.js';
import { loadPaperBytes, savePaperBytes } from './browser-storage.js';
import { downloadBytes, readFileBytes } from './local-file.js';
import { dispatchPaperStatus, PaperStatusPanel } from './paper-status-panel.js';
import { CanvasInput } from './input/canvas-input.js';
import { SidebarLayout } from './sidebar-layout.js';

async function main() {
  const root = document.querySelector('#container');
  const canvas = document.querySelector('#webgpu-canvas');
  const error = document.querySelector('#error-message');
  const statusEvents = new EventTarget();
  new PaperStatusPanel(document.querySelector('#paper-status'), statusEvents);
  new SidebarLayout({
    root,
    sidebar: document.querySelector('#sidebar'),
    toggle: document.querySelector('#sidebar-toggle'),
    closeButton: document.querySelector('#sidebar-close'),
    canvas,
  });
  const status = (detail) => dispatchPaperStatus(statusEvents, detail);
  const showError = (message) => { error.textContent = message; error.style.display = 'block'; };
  const clearError = () => { error.textContent = ''; error.style.display = 'none'; };
  const waitForStatusPaint = () => new Promise((resolve) => requestAnimationFrame(resolve));
  const runPaperLoad = async (load) => {
    status({ operation: 'load', state: 'running' });
    await waitForStatusPaint();
    try {
      const didLoad = await load();
      status({ operation: 'load', state: didLoad ? 'complete' : 'idle' });
    } catch (error) {
      status({ operation: 'load', state: 'failed' });
      throw error;
    }
  };

const paper = await N1Paper.create({ canvas, wasmUrl });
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

try {
  await runPaperLoad(async () => {
    const bytes = await loadPaperBytes();
    if (!bytes) return false;
    paper.importPaperFile(bytes);
    return true;
  });
} catch (error) {
  showError(error.message);
}

new CanvasInput({ canvas, paper });
new ResizeObserver(() => paper.resize()).observe(canvas);

const save = async () => {
  status({ operation: 'save', state: 'running' });
  await waitForStatusPaint();
  try {
    await savePaperBytes(paper.exportPaperFile());
    status({ operation: 'save', state: 'complete' });
  } catch (error) {
    status({ operation: 'save', state: 'failed' });
    throw error;
  }
};
const autosave = new AutosaveScheduler({ saveCurrentPaper: save, showError });
paper.addEventListener('contentchange', () => autosave.requestAutoSave());
paper.addEventListener('viewchange', () => autosave.requestAutoSave());
document.querySelectorAll('[data-brush]').forEach((button) => button.addEventListener('click', () => {
  const name = button.dataset.brush;
  if (name === selected && presets[name].brush.type === 'eraser' && confirm('是否清空对应图层的画布内容？')) paper.clearLayer();
  else selectPreset(name);
}));
document.querySelector('#undo-btn').addEventListener('click', () => paper.undo());
document.querySelector('#redo-btn').addEventListener('click', () => paper.redo());
document.querySelector('#save-browser-btn').addEventListener('click', () => autosave.requestManualSave().catch((e) => showError(e.message)));
document.querySelector('#load-browser-btn').addEventListener('click', async () => {
  try {
    await runPaperLoad(async () => {
      const bytes = await loadPaperBytes();
      if (!bytes) return false;
      paper.importPaperFile(bytes);
      return true;
    });
    clearError();
  } catch (error) {
    showError(error.message);
  }
});
document.querySelector('#export-paper-btn').addEventListener('click', () => downloadBytes(paper.exportPaperFile(), 'paper.n1paper'));
const fileInput = document.querySelector('#paper-file-input');
document.querySelector('#open-paper-btn').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', async () => { try { const file = fileInput.files?.[0]; if (file) paper.importPaperFile(await readFileBytes(file)); clearError(); } catch (e) { showError(e.message); } finally { fileInput.value = ''; } });
document.addEventListener('keydown', (event) => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); event.shiftKey ? paper.redo() : paper.undo(); } });
}

main().catch((error) => {
  console.error('Failed to initialize -1paper App:', error);
  const errorElement = document.querySelector('#error-message');
  errorElement.textContent = error.message;
  errorElement.style.display = 'block';
});
