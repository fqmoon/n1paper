// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test, vi } from 'vitest';
import { App } from './app.js';
import { decodeLayerFile, encodeLayerFile } from './paper-file/layer-file.js';
import { encodePaperFile } from './paper-file/paper-file.js';

function layerFile(left) {
    return encodeLayerFile({
        view: { left, top: -left, zoom: 1 },
        timeline: { pos: 0, end: 0 },
        pointsData: new Uint8Array(),
        strokesData: new Uint8Array(),
    });
}

class FakeLayer {
    constructor(file = layerFile(0)) {
        this.file = file;
        this.viewer = { left: 0, top: 0, zoom: 1, viewToWorld: (point) => {
            point[0] = point[0] / this.viewer.zoom + this.viewer.left;
            point[1] = point[1] / this.viewer.zoom + this.viewer.top;
        } };
        this.lastViewer = { copyFrom: () => {} };
        this._currentDrawingStrokeId = null;
        this._lastEraserPoint = null;
        this.strokeEndChanged = false;
        this.strokeCancelChanged = false;
        this.undoChanged = false;
        this.redoChanged = false;
        this.commitChanged = false;
        this.clearChanged = false;
        this.cleaned = false;
    }

    strokeEnd() { return this.strokeEndChanged; }
    strokeCancel() { return this.strokeCancelChanged; }
    undo() { return this.undoChanged; }
    redo() { return this.redoChanged; }
    commitInteraction() { return this.commitChanged; }
    exportLayerFile() { return this.file; }
    importLayerFile(file) {
        this.file = file;
        Object.assign(this.viewer, decodeLayerFile(file).view);
    }
    setOpacity() {}
    setNeedsRedraw() {}
    getNeedsRedraw() { return false; }
    resize() {}
    clear() { return this.clearChanged; }
    cleanup() { this.cleaned = true; }
}

function createApp() {
    const app = new App();
    const layers = [new FakeLayer(), new FakeLayer()];
    app.layers = layers;
    app.activeLayerIndex = 0;
    app.mutableViewer = layers[1].viewer;
    app.activeBrushIndex = 0;
    app.brushes = [{ type: 'brush' }, { type: 'eraser' }];
    app.requestRenderOnce = () => {};
    app.updateUndoRedoButtons = () => {};
    return { app, layers };
}

test('App listener 去重、移除与异常不会阻断状态变化或其他 listener', async () => {
    const { app, layers } = createApp();
    const received = [];
    const listener = (event) => received.push(event);
    const throwingListener = () => { throw new Error('sync'); };
    const rejectingListener = () => Promise.reject(new Error('async'));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    app.addEventListener('contentchange', listener);
    app.addEventListener('contentchange', listener);
    app.addEventListener('contentchange', throwingListener);
    app.addEventListener('contentchange', rejectingListener);
    layers[0].strokeEndChanged = true;

    app.strokeEnd();
    await Promise.resolve();
    expect(received).toEqual([{ type: 'contentchange' }]);
    expect(errorSpy).toHaveBeenCalledTimes(2);

    app.removeEventListener('contentchange', listener);
    app.removeEventListener('contentchange', throwingListener);
    app.removeEventListener('contentchange', rejectingListener);
    app.strokeEnd();
    expect(received).toHaveLength(1);
    errorSpy.mockRestore();
});

test('App 仅在 Layer 报告正式 timeline 变化时发送 contentchange', () => {
    const { app, layers } = createApp();
    const changes = [];
    app.addEventListener('contentchange', (event) => changes.push(event.type));

    app.strokeEnd();
    app.strokeCancel();
    app.undo();
    app.redo();
    expect(changes).toEqual([]);

    layers[0].strokeEndChanged = true;
    app.strokeEnd();
    layers[0].strokeEndChanged = false;
    app.activeBrushIndex = 1;
    layers[0].strokeCancelChanged = true;
    app.strokeCancel();
    layers[0].undoChanged = true;
    app.undo();
    layers[0].redoChanged = true;
    app.redo();
    expect(changes).toEqual(['contentchange', 'contentchange', 'contentchange', 'contentchange']);
});

test('App 导出提交交互、导入成功发送 contentchange，并按 clear 变化状态发送事件', () => {
    const { app, layers } = createApp();
    const changes = [];
    const viewChanges = [];
    app.addEventListener('contentchange', (event) => changes.push(event.type));
    app.addEventListener('viewchange', (event) => viewChanges.push(event.type));
    layers[0].commitChanged = true;
    app.exportPaperFile();
    expect(changes).toEqual(['contentchange']);

    const paper = encodePaperFile({ layerFiles: [layerFile(3), layerFile(4)] });
    app._createLayer = () => new FakeLayer();
    app.importPaperFile(paper);
    expect(changes).toEqual(['contentchange', 'contentchange']);
    expect(viewChanges).toEqual(['viewchange']);

    app._brushToLayerMap.set(1, 0);
    app.activeBrushIndex = 1;
    vi.stubGlobal('confirm', () => true);
    app.layers[0].clearChanged = true;
    app.switchBrush(1);
    app.layers[0].clearChanged = false;
    app.switchBrush(1);
    vi.unstubAllGlobals();
    expect(changes).toEqual(['contentchange', 'contentchange', 'contentchange']);
});

test('App 仅在单指、双指与滚轮实际更新 Viewer 时发送 viewchange', () => {
    const { app } = createApp();
    const changes = [];
    app.addEventListener('viewchange', (event) => changes.push(event.type));
    const single = app._touchStateMachine._states.dragging_1_pointer;
    single.onEntry([{ x: 0, y: 0 }]);
    single.onTouch([{ type: 'pointermove', x: 1, y: 2 }]);
    single.onTouch([{ type: 'pointermove', x: 1, y: 2 }]);

    const double = app._touchStateMachine._states.dragging_2_pointer;
    double.onEntry([{ x: 0, y: 0 }, { x: 2, y: 0 }]);
    double.onTouch([{ type: 'pointermove', x: 0, y: 0 }, { type: 'pointermove', x: 4, y: 0 }]);

    app.canvas = { getBoundingClientRect: () => ({ width: 100, height: 100 }) };
    app.handleWheel({ offsetX: 20, offsetY: 30, deltaY: 1 });
    app.handleWheel({ offsetX: 20, offsetY: 30, deltaY: 0 });
    expect(changes).toEqual(['viewchange', 'viewchange', 'viewchange']);

    app.inited = false;
    app._renderOnce();
    app.renderer = { resize: () => {} };
    app.canvas = { clientWidth: 100, clientHeight: 100 };
    app.handleResize();
    app.switchLayer(0);
    app.switchBrush(0);
    expect(changes).toEqual(['viewchange', 'viewchange', 'viewchange']);
});
