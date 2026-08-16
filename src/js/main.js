// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { App } from './app.js';
import { AutosaveScheduler } from './autosave-scheduler.js';
import { loadPaperBytes, savePaperBytes } from './browser-storage.js';
import { downloadBytes, readFileBytes } from './local-file.js';
import { dispatchPaperStatus, PaperStatusPanel } from './paper-status-panel.js';

export { App };

document.addEventListener('DOMContentLoaded', async () => {
    const paperStatusEvents = new EventTarget();
    new PaperStatusPanel(document.getElementById('paper-status'), paperStatusEvents);
    const dispatchStatus = (detail) => dispatchPaperStatus(paperStatusEvents, detail);

    // UI boundary exception: status events update the DOM synchronously, but
    // persistence work can immediately block the next render. Wait for one
    // paint opportunity so the strong running status is actually visible.
    const waitForStatusPaint = () => new Promise((resolve) => requestAnimationFrame(resolve));
    const runPaperLoad = async (load) => {
        dispatchStatus({ operation: 'load', state: 'running' });
        await waitForStatusPaint();
        try {
            const didLoad = await load();
            dispatchStatus({ operation: 'load', state: didLoad ? 'complete' : 'idle' });
        } catch (error) {
            dispatchStatus({ operation: 'load', state: 'failed' });
            throw error;
        }
    };
    const app = new App();

    await app.init();
    app.handleResize();
    if (app.inited) {
        try {
            await runPaperLoad(async () => {
                const storedPaper = await loadPaperBytes();
                if (!storedPaper) return false;
                app.importPaperFile(storedPaper);
                return true;
            });
        } catch (error) {
            app.showError(error.message);
        }
    }

    const saveCurrentPaper = async () => {
        dispatchStatus({ operation: 'save', state: 'running' });
        await waitForStatusPaint();
        try {
            await savePaperBytes(app.exportPaperFile());
        } catch (error) {
            dispatchStatus({ operation: 'save', state: 'failed' });
            throw error;
        }
        dispatchStatus({ operation: 'save', state: 'complete' });
    };

    const autosave = new AutosaveScheduler({
        saveCurrentPaper,
        showError: (message) => app.showError(message),
    });
    const requestAutoSave = () => autosave.requestAutoSave();
    app.addEventListener('contentchange', requestAutoSave);
    app.addEventListener('viewchange', requestAutoSave);

    const reloadBtn = document.getElementById('reload-btn');
    const resizeBtn = document.getElementById('resize-btn');
    const undoBtn = document.getElementById('undo-btn');
    const redoBtn = document.getElementById('redo-btn');
    const brush0Btn = document.getElementById('brush-0-btn');
    const brush1Btn = document.getElementById('brush-1-btn');
    const eraserBtn = document.getElementById('eraser-btn');
    const eraser2Btn = document.getElementById('eraser-2-btn');
    const openPaperBtn = document.getElementById('open-paper-btn');
    const exportPaperBtn = document.getElementById('export-paper-btn');
    const saveBrowserBtn = document.getElementById('save-browser-btn');
    const loadBrowserBtn = document.getElementById('load-browser-btn');
    const paperFileInput = document.getElementById('paper-file-input');

    reloadBtn?.addEventListener('click', () => app.reload());
    resizeBtn?.addEventListener('click', () => app.handleResize());
    undoBtn?.addEventListener('click', () => app.undo());
    redoBtn?.addEventListener('click', () => app.redo());
    brush0Btn?.addEventListener('click', () => app.switchBrush(0));
    brush1Btn?.addEventListener('click', () => app.switchBrush(1));
    eraserBtn?.addEventListener('click', () => app.switchBrush(2));
    eraser2Btn?.addEventListener('click', () => app.switchBrush(3));

    app.updateUndoRedoButtons();

    document.addEventListener('keydown', (event) => {
        if (event.defaultPrevented || event.isComposing || event.altKey) return;
        if (!event.ctrlKey && !event.metaKey) return;
        if (event.key.toLowerCase() !== 'z') return;

        const target = event.target;
        if (target instanceof HTMLInputElement ||
            target instanceof HTMLTextAreaElement ||
            target instanceof HTMLSelectElement ||
            target?.isContentEditable) {
            return;
        }

        event.preventDefault();
        if (event.shiftKey) {
            app.redo();
        } else {
            app.undo();
        }
    });

    const paperActionButtons = [
        openPaperBtn,
        exportPaperBtn,
        saveBrowserBtn,
        loadBrowserBtn,
    ].filter(Boolean);
    let isPaperOperationInProgress = false;

    const setPaperOperationInProgress = (inProgress) => {
        isPaperOperationInProgress = inProgress;
        for (const button of paperActionButtons) {
            button.disabled = inProgress;
        }
    };

    const runPaperOperation = async (operation) => {
        if (isPaperOperationInProgress) return;
        setPaperOperationInProgress(true);
        try {
            await operation();
        } catch (error) {
            app.showError(error.message);
        } finally {
            setPaperOperationInProgress(false);
        }
    };

    if (openPaperBtn && paperFileInput) {
        openPaperBtn.addEventListener('click', () => {
            if (!isPaperOperationInProgress) {
                paperFileInput.click();
            }
        });

        paperFileInput.addEventListener('change', async () => {
            const file = paperFileInput.files?.[0];
            if (!file || isPaperOperationInProgress) {
                paperFileInput.value = '';
                return;
            }

            try {
                await runPaperOperation(async () => {
                    await runPaperLoad(async () => {
                        const bytes = await readFileBytes(file);
                        app.importPaperFile(bytes);
                        return true;
                    });
                    app.clearError();
                });
            } finally {
                paperFileInput.value = '';
            }
        });
    }

    exportPaperBtn?.addEventListener('click', () => {
        runPaperOperation(() => {
            downloadBytes(app.exportPaperFile(), 'paper.n1paper');
        });
    });

    saveBrowserBtn?.addEventListener('click', () => {
        runPaperOperation(async () => {
            await autosave.requestManualSave();
            app.clearError();
        });
    });

    loadBrowserBtn?.addEventListener('click', () => {
        runPaperOperation(async () => {
            await runPaperLoad(async () => {
                const bytes = await loadPaperBytes();
                if (!bytes) return false;
                app.importPaperFile(bytes);
                return true;
            });
            app.clearError();
        });
    });
});

window.App = App;
