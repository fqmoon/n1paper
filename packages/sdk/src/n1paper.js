// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { WebGPURenderer } from './webgpu-renderer.js';
import createWasmModule from '#n1paper-core';
import { Layer } from './layer.js';
import { Viewer } from './viewer.js';
import { shouldRequestRenderForStroke } from './render-scheduling.js';
import { decodePaperFile, encodePaperFile } from './paper-file/paper-file.js';
import { version as SDK_VERSION } from '../package.json';

/** A DOM-independent, two-layer PAPER editor. */
export class N1Paper {
  static version = SDK_VERSION;

  static async create(options) {
    const paper = new N1Paper(options);
    await paper.init();
    return paper;
  }

  constructor({ canvas, wasmUrl } = {}) {
    if (!canvas) throw new TypeError('N1Paper.create requires a canvas');
    if (typeof wasmUrl !== 'string' || wasmUrl.trim() === '') throw new TypeError('N1Paper.create requires wasmUrl');
    this.canvas = canvas;
    this.wasmUrl = wasmUrl;
    this.renderer = null;
    this.wasmModule = null;
    this.layers = [];
    this.activeLayerIndex = 0;
    this.activeBrush = null;
    this._mutableViewer = null;
    this._eventListeners = new Map();
    this._renderQueued = false;
    this._activeStroke = false;
    this._strokeBrush = null;
    this.destroyed = false;
  }

  async init() {
    const origin = await createWasmModule({
      locateFile: (name) => name.endsWith('.wasm') ? this.wasmUrl : name,
    });
    const wasmVersion = origin.UTF8ToString(origin._sd_get_version());
    if (wasmVersion !== N1Paper.version) {
      throw new Error(`N1Paper SDK/WASM version mismatch: SDK ${N1Paper.version}, WASM ${wasmVersion}`);
    }
    this.wasmVersion = wasmVersion;
    this.wasmModule = { instance: { exports: new Proxy(origin, { get(target, prop) {
      const internal = `_${String(prop)}`;
      return internal in target ? target[internal] : target[prop];
    } }) } };
    this.renderer = new WebGPURenderer(this.canvas);
    await this.renderer.init();
    this.layers = [this._createLayer(), this._createLayer()];
    this._mutableViewer = this.layers[1].viewer;
    this._applyLayerRuntimeState(this.layers, 0);
    this.resize();
  }

  addEventListener(type, listener) {
    if (typeof listener !== 'function') return;
    const listeners = this._eventListeners.get(type) ?? new Set();
    listeners.add(listener);
    this._eventListeners.set(type, listeners);
  }

  removeEventListener(type, listener) { this._eventListeners.get(type)?.delete(listener); }

  _dispatchEvent(type, source) {
    for (const listener of [...(this._eventListeners.get(type) ?? [])]) {
      try { Promise.resolve(listener({ type, source })).catch((error) => console.error(error)); }
      catch (error) { console.error(error); }
    }
  }

  _createLayer() { return new Layer(this.renderer, this.renderer.device, this.renderer.context, this.wasmModule); }

  _applyLayerRuntimeState(layers, activeIndex) {
    layers.forEach((layer, index) => {
      layer.setOpacity(index === activeIndex ? 1 : 0.5);
      layer.lastViewer?.copyFrom(layer.viewer);
      layer.setNeedsRedraw(true);
    });
  }

  get activeLayer() { return this.layers[this.activeLayerIndex] ?? null; }
  get isStrokeActive() { return this._activeStroke; }

  setActiveLayer(index) {
    this._assertIdle();
    if (!Number.isInteger(index) || index < 0 || index >= this.layers.length) throw new RangeError('Invalid layer index');
    this.activeLayerIndex = index;
    this._applyLayerRuntimeState(this.layers, index);
    this.requestRender();
  }

  setBrush(brush) { this._assertIdle(); if (!brush) throw new TypeError('Brush is required'); this.activeBrush = brush; }

  beginStroke(sample, brush = this.activeBrush) {
    if (this._activeStroke) throw new Error('A stroke is already active');
    if (!this.activeLayer || !brush) throw new Error('Set both an active layer and Brush before drawing');
    this._strokeBrush = brush;
    try { this._draw('strokeStart', sample); }
    catch (error) { this._strokeBrush = null; throw error; }
    this._activeStroke = true;
  }

  addStrokePoint(sample) { if (!this._activeStroke) throw new Error('No active stroke'); this._draw('strokeDrawing', sample); }

  endStroke() {
    if (!this._activeStroke) throw new Error('No active stroke');
    const brush = this._strokeBrush;
    let changed;
    try { changed = this.activeLayer.strokeEnd(brush); }
    finally { this._activeStroke = false; this._strokeBrush = null; }
    this.requestRender();
    if (changed) this._dispatchEvent('contentchange', 'stroke');
  }

  cancelStroke() {
    if (!this._activeStroke) throw new Error('No active stroke');
    const brush = this._strokeBrush;
    let changed;
    try { changed = this.activeLayer.strokeCancel(brush); }
    finally { this._activeStroke = false; this._strokeBrush = null; }
    this.requestRender();
    if (changed) this._dispatchEvent('contentchange', 'stroke');
  }

  _draw(method, sample) {
    const { x, y, pressure = -1, tilt = -1, ori = -1, time = performance.now() } = sample ?? {};
    if (![x, y].every(Number.isFinite)) throw new TypeError('Stroke samples require finite normalized x and y');
    this.activeLayer[method](x, y, pressure, tilt, ori, time, this._strokeBrush);
    if (shouldRequestRenderForStroke(this._strokeBrush, this.activeLayer)) this.requestRender();
  }

  undo() { this._assertIdle(); const changed = this.activeLayer?.undo(); this.requestRender(); if (changed) this._dispatchEvent('contentchange', 'undo'); return Boolean(changed); }
  redo() { this._assertIdle(); const changed = this.activeLayer?.redo(); this.requestRender(); if (changed) this._dispatchEvent('contentchange', 'redo'); return Boolean(changed); }
  clearLayer() { this._assertIdle(); const changed = this.activeLayer?.clear(); this.requestRender(); if (changed) this._dispatchEvent('contentchange', 'clear'); return Boolean(changed); }

  getView() {
    const { left, top, zoom } = this._mutableViewer;
    return { left, top, zoom };
  }

  pan(dx, dy) { this._assertIdle(); this._updateView({ left: this._mutableViewer.left - dx / this._mutableViewer.zoom, top: this._mutableViewer.top - dy / this._mutableViewer.zoom }); }
  zoomAt(zoom, x, y) {
    this.transformView({ zoom, anchorX: x, anchorY: y, targetX: x, targetY: y });
  }
  transformView({ zoom, anchorX, anchorY, targetX, targetY } = {}) {
    this._assertIdle();
    if (!(zoom > 0) || ![anchorX, anchorY, targetX, targetY].every(Number.isFinite)) throw new TypeError('transformView requires a positive zoom, anchor, and target');
    const world = [anchorX, anchorY]; this._mutableViewer.viewToWorld(world);
    this._updateView({ zoom, left: world[0] - targetX / zoom, top: world[1] - targetY / zoom });
  }
  _updateView(next) {
    const viewer = this._mutableViewer;
    const changed = Object.entries(next).some(([key, value]) => viewer[key] !== value);
    Object.assign(viewer, next);
    if (changed) this._dispatchEvent('viewchange', 'view');
    this.requestRender();
  }

  resize(width = this.canvas.clientWidth, height = this.canvas.clientHeight) {
    // ResizeObserver can report a transient collapsed layout while surrounding UI changes.
    if (!(width > 0 && height > 0)) return;
    this.renderer.resize(width, height); this.layers.forEach((layer) => layer.resize(width, height)); this.requestRender();
  }

  exportPaperFile() {
    this._assertIdle();
    let changed = false;
    const layerFiles = this.layers.map((layer) => { changed = Boolean(layer.commitInteraction?.()) || changed; return layer.exportLayerFile(); });
    if (changed) this._dispatchEvent('contentchange', 'commit');
    return encodePaperFile({ layerFiles });
  }

  importPaperFile(input) {
    this._assertIdle();
    const { layerFiles } = decodePaperFile(input);
    if (layerFiles.length !== 2) throw new RangeError('N1Paper accepts exactly two PAPER layers');
    const candidates = [];
    try {
      for (const file of layerFiles) { const layer = this._createLayer(); candidates.push(layer); layer.importLayerFile(file); }
      this._applyLayerRuntimeState(candidates, this.activeLayerIndex);
    } catch (error) { candidates.reverse().forEach((layer) => layer.cleanup()); throw error; }
    const viewChanged = candidates.some((layer, index) => !Viewer.isEqual(layer.viewer, this.layers[index].viewer));
    const old = this.layers; this.layers = candidates; this._mutableViewer = candidates[1].viewer;
    old.forEach((layer) => layer.cleanup()); this.requestRender(); this._dispatchEvent('contentchange', 'load');
    if (viewChanged) this._dispatchEvent('viewchange', 'load');
  }

  requestRender() {
    if (this._renderQueued || this.destroyed) return;
    this._renderQueued = true;
    requestAnimationFrame(() => { this._renderQueued = false; this._renderOnce(); });
  }
  _renderOnce() {
    if (this.destroyed || !this.renderer) return;
    let needsClear = false;
    this.layers.forEach((layer) => { if (!Viewer.isEqual(layer.viewer, layer.lastViewer)) { needsClear = true; layer.lastViewer.copyFrom(layer.viewer); } });
    this.renderer.beginFrame(needsClear);
    this.layers.forEach((layer) => { layer.render(needsClear || layer.getNeedsRedraw()); layer.setNeedsRedraw(false); });
    this.renderer.compositeLayers(this.layers); this.renderer.endFrame(null);
  }
  _assertIdle() { if (this.destroyed) throw new Error('N1Paper has been destroyed'); if (this._activeStroke) throw new Error('Cannot change editor state while a stroke is active'); }
  destroy() { if (this.destroyed) return; if (this._activeStroke) this.cancelStroke(); this.layers.forEach((layer) => layer.cleanup()); this.layers = []; this.renderer?.cleanup(); this.destroyed = true; }
}
