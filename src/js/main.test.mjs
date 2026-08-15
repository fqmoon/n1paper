// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { App } from './main.js';
import { decodeContainer, encodeContainer } from './paper-file/container.js';
import { decodeLayerFile, encodeLayerFile } from './paper-file/layer-file.js';
import { decodePaperFile, encodePaperFile } from './paper-file/paper-file.js';

function layerFile(left, timeline = { pos: 1, end: 2 }) {
    return encodeLayerFile({
        view: { left, top: -left, zoom: 1.5 },
        timeline,
        pointsData: new Uint8Array(),
        strokesData: new Uint8Array(),
    });
}

class FakeLayer {
    constructor(file = null, { failImport = false } = {}) {
        this.file = file;
        this.failImport = failImport;
        this.viewer = { left: 0, top: 0, zoom: 1 };
        this.lastViewer = {
            copyFrom: (viewer) => {
                this.lastViewer.left = viewer.left;
                this.lastViewer.top = viewer.top;
                this.lastViewer.zoom = viewer.zoom;
            },
        };
        this._currentDrawingStrokeId = null;
        this._lastEraserPoint = null;
        this._opacity = 1;
        this.needsRedraw = false;
        this.cleaned = false;
        this.exportCount = 0;
    }

    exportLayerFile() {
        this.exportCount += 1;
        this._currentDrawingStrokeId = null;
        this._lastEraserPoint = null;
        return this.file;
    }

    importLayerFile(file) {
        if (this.failImport) throw new Error('injected GPU upload failure');
        const decoded = decodeLayerFile(file);
        this.file = file;
        Object.assign(this.viewer, decoded.view);
        this.timeline = decoded.timeline;
    }

    setOpacity(value) {
        this._opacity = value;
    }

    setNeedsRedraw(value) {
        this.needsRedraw = value;
    }

    cleanup() {
        this.cleaned = true;
    }
}

function appWithOldLayers() {
    const app = new App();
    const oldLayers = [new FakeLayer(layerFile(1)), new FakeLayer(layerFile(2))];
    app.layers = oldLayers;
    app.activeLayerIndex = 1;
    app.mutableViewer = oldLayers[1].viewer;
    app.requestRenderOnce = () => {};
    app.updateUndoRedoButtons = () => {};
    return { app, oldLayers };
}

test('App PAPER export commits both layer gestures and preserves layer order on import', () => {
    const { app, oldLayers } = appWithOldLayers();
    oldLayers[0]._currentDrawingStrokeId = 11;
    oldLayers[1]._lastEraserPoint = { x: 1, y: 2 };

    const paper = app.exportPaperFile();
    expect(oldLayers[0].exportCount).toBe(1);
    expect(oldLayers[1].exportCount).toBe(1);
    expect(oldLayers[0]._currentDrawingStrokeId).toBeNull();
    expect(oldLayers[1]._lastEraserPoint).toBeNull();
    expect(decodePaperFile(paper).layerFiles).toHaveLength(2);

    const candidates = [];
    app._createLayer = () => {
        const candidate = new FakeLayer();
        candidates.push(candidate);
        return candidate;
    };
    app.importPaperFile(paper);

    expect(app.layers).toEqual(candidates);
    expect(app.layers.map((layer) => layer.viewer.left)).toEqual([1, 2]);
    expect(app.activeLayerIndex).toBe(1);
    expect(app.layers.map((layer) => layer._opacity)).toEqual([0.5, 1]);
    expect(app.mutableViewer).toBe(app.layers[1].viewer);
    expect(oldLayers.every((layer) => layer.cleaned)).toBe(true);
});

test('App PAPER import keeps the current paper when a candidate layer fails', () => {
    const { app, oldLayers } = appWithOldLayers();
    const paper = app.exportPaperFile();
    const candidates = [];
    let createCount = 0;
    app._createLayer = () => {
        const candidate = new FakeLayer(null, { failImport: createCount++ === 1 });
        candidates.push(candidate);
        return candidate;
    };

    expect(() => app.importPaperFile(paper)).toThrow(/injected GPU upload failure/);
    expect(app.layers).toBe(oldLayers);
    expect(app.mutableViewer).toBe(oldLayers[1].viewer);
    expect(candidates.every((layer) => layer.cleaned)).toBe(true);
});

test('App PAPER import rejects an active interaction before changing state', () => {
    const { app, oldLayers } = appWithOldLayers();
    oldLayers[1]._currentDrawingStrokeId = 7;

    const paper = appWithOldLayers().app.exportPaperFile();
    expect(() => app.importPaperFile(paper)).toThrow(/interaction is active/);
    expect(app.layers).toBe(oldLayers);
    expect(oldLayers[1]._currentDrawingStrokeId).toBe(7);
});

test('App PAPER import rejects a layer count other than two without replacing the paper', () => {
    const { app, oldLayers } = appWithOldLayers();
    const oneLayerPaper = encodePaperFile({ layerFiles: [layerFile(9)] });

    expect(() => app.importPaperFile(oneLayerPaper)).toThrow(/exactly two PAPER layers/);
    expect(app.layers).toBe(oldLayers);
    expect(oldLayers.every((layer) => !layer.cleaned)).toBe(true);
});

test('App PAPER import keeps the current paper when a nested LAYER is malformed', () => {
    const { app, oldLayers } = appWithOldLayers();
    const valid = app.exportPaperFile();
    const container = decodeContainer(valid);
    const malformed = encodeContainer({
        payloads: [
            container.payloads[0],
            container.payloads[1],
            new Uint8Array([0, 1, 2]),
        ],
    });

    expect(() => app.importPaperFile(malformed)).toThrow(/Invalid PAPER layer/);
    expect(app.layers).toBe(oldLayers);
    expect(oldLayers.every((layer) => !layer.cleaned)).toBe(true);
});
