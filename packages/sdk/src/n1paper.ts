// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { WebGPURenderer } from './webgpu-renderer.js';
import createWasmModule from '#n1paper-core';
import { Layer } from './layer.js';
import type { LayerImportResult } from './layer.js';
import { LayerManager } from './layer-manager.js';
import { PaperLayers } from './paper-layers.js';
import { PaperLayer } from './paper-layer.js';
import type { LayerId } from './layer-id.js';
import { Viewer } from './viewer.js';
import { normalizeStrokePressure } from './brush.js';
import type { Brush } from './brush.js';
import type { N1PaperCoreModule } from './n1paper-core.js';
import type { N1PaperRuntimeExports, WasmModule } from './runtime-types.js';

export interface N1PaperOptions {
  canvas: HTMLCanvasElement;
  wasmUrl: string;
}

export interface PaperShaderVersionWarning {
  readonly layerId: LayerId;
  readonly fileShaderApiVersion: number;
  readonly materialShaderApiVersion: number;
}

export interface PaperImportResult {
  readonly shaderVersionWarnings: readonly PaperShaderVersionWarning[];
}

export interface StrokeSample {
  x?: number;
  y?: number;
  /** Finite pressure in [0, 1], or -1/omitted when the device provides none. */
  pressure?: number;
  tilt?: number;
  ori?: number;
  /** Unix epoch timestamp, rounded to the nearest microsecond. */
  timestampUs: number;
  /** Raw viewport-relative speed in viewport-width / second, supplied by the App. */
  viewportSpeed: number;
}

export interface N1PaperDeviceLostInfo {
  readonly reason: GPUDeviceLostReason;
  readonly message: string;
}

export type PaperEventType = 'contentchange' | 'viewchange' | 'devicelost';
export type PaperEvent =
  | { type: 'contentchange' | 'viewchange'; source: string }
  | { type: 'devicelost'; source: 'device'; reason: GPUDeviceLostReason; message: string };
export type PaperEventListener = (event: PaperEvent) => void | Promise<void>;
import { shouldRequestRenderForStroke } from './render-scheduling.js';
import { DRAWING_RENDER_MODE } from './render-policy.js';
import { RenderFrameReason as RenderFrameReasonValue } from './render-scheduler.js';
import { RenderScheduler } from './render-scheduler.js';
import type { ContinuousRenderSource, RenderFrameReason } from './render-scheduler.js';
import { decodePaperFile, encodePaperFile } from './paper-file/paper-file.js';
import { version as SDK_VERSION } from '../package.json';

function createRuntimeExports(core: N1PaperCoreModule): N1PaperRuntimeExports {
  return new Proxy(core, {
    get(target, property, receiver) {
      if (typeof property !== 'string') return Reflect.get(target, property, receiver);
      const coreProperty = `_${property}`;
      return Reflect.has(target, coreProperty)
        ? Reflect.get(target, coreProperty)
        : Reflect.get(target, property, receiver);
    },
  }) as unknown as N1PaperRuntimeExports;
}

/** A DOM-independent PAPER editor. */
export class N1Paper {
  static version = SDK_VERSION;

  canvas: HTMLCanvasElement;
  wasmUrl: string;
  wasmVersion?: string;
  renderer: WebGPURenderer | null;
  wasmModule: WasmModule | null;
  private _layerManager: LayerManager<Layer>;
  private _paperLayers: Map<LayerId, PaperLayer>;
  private _paperLayerStates: Map<LayerId, { valid: boolean }>;
  readonly layers: PaperLayers;
  private _eventListeners: Map<PaperEventType, Set<PaperEventListener>>;
  private _deviceLostInfo: N1PaperDeviceLostInfo | null;
  private readonly _renderScheduler: RenderScheduler;
  /** Derived from the current manager only; candidate import Layers are excluded. */
  private _dynamicLayerCount: number;
  private _animationFrameRate = 0;
  private _continuousRenderSource: ContinuousRenderSource | null = null;
  private _activeStroke: boolean;
  private _strokeBrush: Brush | null;
  destroyed: boolean;

  static async create(options: N1PaperOptions): Promise<N1Paper> {
    const paper = new N1Paper(options);
    await paper.init();
    return paper;
  }

  constructor({ canvas, wasmUrl }: Partial<N1PaperOptions> = {}) {
    if (!canvas) throw new TypeError('N1Paper.create requires a canvas');
    if (typeof wasmUrl !== 'string' || wasmUrl.trim() === '') throw new TypeError('N1Paper.create requires wasmUrl');
    this.canvas = canvas;
    this.wasmUrl = wasmUrl;
    this.renderer = null;
    this.wasmModule = null;
    this._layerManager = new LayerManager(() => this._createLayer());
    this._paperLayers = new Map();
    this._paperLayerStates = new Map();
    this.layers = new PaperLayers({
      getItems: () => this._getPaperLayers(),
      getActive: () => this._getActivePaperLayer(),
      add: (index) => this._addLayer(index),
      remove: (layer) => this._removeLayer(layer),
      move: (layer, index) => this._moveLayer(layer, index),
      activate: (layer) => this._activateLayer(layer),
    });
    this._eventListeners = new Map();
    this._deviceLostInfo = null;
    this._renderScheduler = new RenderScheduler((timestamp, reason) => this._renderOnce(timestamp, reason));
    this._dynamicLayerCount = 0;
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
    this.wasmModule = { instance: { exports: createRuntimeExports(origin) } };
    this.renderer = new WebGPURenderer(this.canvas, (info) => this._handleDeviceLost(info));
    await this.renderer.init();
    this._layerManager.createInitial();
    this._createPaperLayers();
    this._applyLayerRuntimeState(this._layerManager.layers, this._layerManager.activeIndex);
    this.resize();
  }

  addEventListener(type: PaperEventType, listener: PaperEventListener): void {
    if (typeof listener !== 'function') return;
    const listeners = this._eventListeners.get(type) ?? new Set();
    const isNewListener = !listeners.has(listener);
    listeners.add(listener);
    this._eventListeners.set(type, listeners);
    if (isNewListener && type === 'devicelost' && this._deviceLostInfo) {
      this._notifyEvent(listener, this._createDeviceLostEvent(this._deviceLostInfo));
    }
  }

  removeEventListener(type: PaperEventType, listener: PaperEventListener): void { this._eventListeners.get(type)?.delete(listener); }

  private _notifyEvent(listener: PaperEventListener, event: PaperEvent): void {
    try { Promise.resolve(listener(event)).catch((error) => console.error(error)); }
    catch (error) { console.error(error); }
  }

  private _createDeviceLostEvent(info: N1PaperDeviceLostInfo): PaperEvent {
    return { type: 'devicelost', source: 'device', reason: info.reason, message: info.message };
  }

  private _handleDeviceLost(info: N1PaperDeviceLostInfo): void {
    if (this.destroyed || this._deviceLostInfo) return;
    this._renderScheduler.stop();
    this._deviceLostInfo = { reason: info.reason, message: info.message };
    this._syncContinuousRenderSource();
    this._dispatchEvent('devicelost', this._deviceLostInfo);
  }

  _dispatchEvent(type: Exclude<PaperEventType, 'devicelost'>, source: string): void;
  _dispatchEvent(type: 'devicelost', info: N1PaperDeviceLostInfo): void;
  _dispatchEvent(type: PaperEventType, value: string | N1PaperDeviceLostInfo): void {
    const event = type === 'devicelost'
      ? this._createDeviceLostEvent(value as N1PaperDeviceLostInfo)
      : { type, source: value as string } as PaperEvent;
    for (const listener of [...(this._eventListeners.get(type) ?? [])]) {
      this._notifyEvent(listener, event);
    }
  }

  private _createLayer(): Layer {
    if (!this.renderer || !this.wasmModule || !this.renderer.device || !this.renderer.context) {
      throw new Error('N1Paper has not been initialized');
    }
    return new Layer(
      this.renderer,
      this.renderer.device,
      this.renderer.context,
      this.wasmModule,
      () => this._activeStroke,
      () => {
        this._syncDynamicLayerState();
        this.requestRender();
        this._dispatchEvent('contentchange', 'material');
      },
      () => {
        this._dispatchEvent('contentchange', 'brush');
      },
      () => {
        this.requestRender();
        this._dispatchEvent('contentchange', 'layer-color');
      },
    );
  }

  private _applyLayerRuntimeState(layers: readonly Layer[], activeIndex: number): void {
    layers.forEach((layer: Layer, index: number) => {
      layer.setOpacity(index === activeIndex ? 1 : 0.5);
      layer.lastViewer?.copyFrom(layer.viewer);
      layer.setNeedsRedraw(true);
    });
  }

  get isStrokeActive() { return this._activeStroke; }

  /** Configure the Paper's single animation continuous-render source. */
  setAnimationFrameRate(frameRate: number): void {
    if (typeof frameRate !== 'number' || Number.isNaN(frameRate) || frameRate < 0) {
      throw new RangeError('animation frameRate must be a non-negative number or Infinity');
    }
    this._animationFrameRate = frameRate;
    this._syncContinuousRenderSource();
  }

  private _createPaperLayer(id: LayerId, runtimeLayer: Layer = this._layerManager.entries.find((entry) => entry.id === id)!.layer): PaperLayer {
    const state = { valid: true };
    const Constructor = PaperLayer as unknown as new (
      id: LayerId,
      state: { valid: boolean },
      layer: Layer,
    ) => PaperLayer;
    const layer = new Constructor(id, state, runtimeLayer);
    this._paperLayerStates.set(id, state);
    return layer;
  }
  private _createPaperLayers(): void {
    this._paperLayers = new Map(this._layerManager.entries.map(({ id, layer }) => [id, this._createPaperLayer(id, layer)]));
    this._syncDynamicLayerState();
  }

  /** Internal Stage 4 foundation: only committed current Layers are counted. */
  private _syncDynamicLayerState(): void {
    this._dynamicLayerCount = this._layerManager.layers.reduce(
      (count, layer) => count + (typeof layer._isAnimationEnabled === 'function' && layer._isAnimationEnabled() ? 1 : 0),
      0,
    );
    this._syncContinuousRenderSource();
  }

  private _syncContinuousRenderSource(): void {
    const shouldRun = !this.destroyed
      && !this._deviceLostInfo
      && this._animationFrameRate > 0
      && this._dynamicLayerCount > 0;
    if (!shouldRun) {
      this._continuousRenderSource?.release();
      this._continuousRenderSource = null;
      return;
    }

    const schedulerFrameRate = this._animationFrameRate === Infinity ? 0 : this._animationFrameRate;
    if (this._continuousRenderSource) {
      this._continuousRenderSource.setFrameRate(schedulerFrameRate);
      return;
    }
    this._continuousRenderSource = this._renderScheduler.createContinuousSource({ frameRate: schedulerFrameRate });
  }

  private _getDynamicLayerCount(): number {
    return this._dynamicLayerCount;
  }
  private _invalidatePaperLayer(id: LayerId): void {
    const state = this._paperLayerStates.get(id);
    if (state) state.valid = false;
  }
  private _getPaperLayers(): readonly PaperLayer[] {
    this._assertReady();
    return this._layerManager.ids.map((id) => this._paperLayers.get(id)!);
  }
  private _getActivePaperLayer(): PaperLayer {
    this._assertReady();
    return this._paperLayers.get(this._layerManager.activeId!)!;
  }
  private _requireCurrentPaperLayer(layer: PaperLayer): LayerId {
    this._assertReady();
    if (!(layer instanceof PaperLayer)) throw new TypeError('Layer must be a current PaperLayer');
    const id = layer.id;
    if (this._paperLayers.get(id) !== layer) throw new RangeError('Layer does not belong to this Paper');
    return id;
  }
  private _activeRuntimeLayer(): Layer {
    this._assertReady();
    return this._layerManager.activeLayer!;
  }

  private _addLayer(index = this._layerManager.layers.length): PaperLayer {
    this._assertIdle();
    const { id, layer } = this._layerManager.add(index);
    const paperLayer = this._createPaperLayer(id, layer);
    this._paperLayers.set(id, paperLayer);
    this._syncDynamicLayerState();
    this._applyLayerRuntimeState(this._layerManager.layers, this._layerManager.activeIndex);
    this.requestRender(); this._dispatchEvent('contentchange', 'layeradd');
    return paperLayer;
  }
  private _removeLayer(layer: PaperLayer): void {
    this._assertIdle();
    const id = this._requireCurrentPaperLayer(layer);
    const wasActive = id === this._layerManager.activeId;
    const removed = this._layerManager.remove(id);
    this._paperLayers.delete(id); this._invalidatePaperLayer(id); this._paperLayerStates.delete(id);
    this._syncDynamicLayerState();
    this._applyLayerRuntimeState(this._layerManager.layers, this._layerManager.activeIndex);
    removed.layer.destroy(); this.requestRender(); this._dispatchEvent('contentchange', 'layerremove');
    if (wasActive) this._dispatchEvent('viewchange', 'layerremove');
  }
  private _moveLayer(layer: PaperLayer, index: number): boolean {
    this._assertIdle();
    const changed = this._layerManager.move(this._requireCurrentPaperLayer(layer), index);
    if (!changed) return false;
    this._applyLayerRuntimeState(this._layerManager.layers, this._layerManager.activeIndex);
    this.requestRender(); this._dispatchEvent('contentchange', 'layerreorder'); return true;
  }
  private _activateLayer(layer: PaperLayer): void {
    this._assertIdle();
    const id = this._requireCurrentPaperLayer(layer);
    const previousId = this._layerManager.activeId;
    this._layerManager.setActiveId(id);
    this._applyLayerRuntimeState(this._layerManager.layers, this._layerManager.activeIndex);
    this.requestRender();
    if (previousId !== id) this._dispatchEvent('viewchange', 'layeractive');
  }

  get activeBrush(): Brush | null {
    return this._layerManager.activeLayer?.getBrush() ?? null;
  }

  set activeBrush(brush: Brush | null) {
    if (!brush) throw new TypeError('Brush is required');
    this.setBrush(brush);
  }

  setBrush(brush: Brush): void {
    if (!brush) throw new TypeError('Brush is required');
    this._activeRuntimeLayer().setBrush(brush);
  }

  beginStroke(sample: StrokeSample, brush?: Brush): void {
    if (this._activeStroke) throw new Error('A stroke is already active');
    brush ??= this.activeBrush ?? undefined;
    if (!this._activeRuntimeLayer() || !brush) throw new Error('Set both an active layer and Brush before drawing');
    this._strokeBrush = brush;
    try { this._draw('strokeStart', sample); }
    catch (error) { this._strokeBrush = null; throw error; }
    this._activeStroke = true;
  }

  addStrokePoint(sample: StrokeSample): void { if (!this._activeStroke) throw new Error('No active stroke'); this._draw('strokeDrawing', sample); }

  endStroke() {
    if (!this._activeStroke) throw new Error('No active stroke');
    const brush = this._strokeBrush;
    let changed;
    try { changed = this._activeRuntimeLayer()?.strokeEnd(brush ?? undefined) ?? false; }
    finally { this._activeStroke = false; this._strokeBrush = null; }
    this.requestRender();
    if (changed) this._dispatchEvent('contentchange', 'stroke');
  }

  cancelStroke() {
    if (!this._activeStroke) throw new Error('No active stroke');
    const brush = this._strokeBrush;
    let changed;
    try { changed = this._activeRuntimeLayer()?.strokeCancel(brush ?? undefined) ?? false; }
    finally { this._activeStroke = false; this._strokeBrush = null; }
    this.requestRender();
    if (changed) this._dispatchEvent('contentchange', 'stroke');
  }

  _draw(method: 'strokeStart' | 'strokeDrawing', sample: StrokeSample): void {
    const { x, y, pressure = -1, tilt = -1, ori = -1, timestampUs, viewportSpeed } = sample ?? {};
    const validPressure = normalizeStrokePressure(pressure);
    if (![x, y].every(Number.isFinite)) throw new TypeError('Stroke samples require finite normalized x and y');
    if (!Number.isSafeInteger(timestampUs) || timestampUs < 0) {
      throw new TypeError('Stroke samples require a non-negative safe-integer timestampUs');
    }
    const layer = this._activeRuntimeLayer();
    const brush = this._strokeBrush;
    if (!layer || !brush || x === undefined || y === undefined) throw new Error('No active layer or Brush');
    // Eraser gestures do not create Points. Pen Points carry the App's
    // viewport-relative speed without deriving it from DOM state here. Raw values,
    // including non-finite ones, stay available to custom Shaders; Brush normalizes
    // speed only when precomputing the default-geometry radius.
    if (brush.type !== 'eraser' && typeof viewportSpeed !== 'number') {
      throw new TypeError('Stroke samples require numeric viewportSpeed');
    }
    layer[method](x, y, validPressure, tilt, ori, timestampUs, brush, viewportSpeed);
    if (shouldRequestRenderForStroke(brush, layer)) this.requestRender();
  }

  undo() { this._assertIdle(); const changed = this._activeRuntimeLayer()?.undo(); this.requestRender(); if (changed) this._dispatchEvent('contentchange', 'undo'); return Boolean(changed); }
  redo() { this._assertIdle(); const changed = this._activeRuntimeLayer()?.redo(); this.requestRender(); if (changed) this._dispatchEvent('contentchange', 'redo'); return Boolean(changed); }
  clearLayer() { this._assertIdle(); const changed = this._activeRuntimeLayer()?.clear(); this.requestRender(); if (changed) this._dispatchEvent('contentchange', 'clear'); return Boolean(changed); }

  getView() {
    const { left, top, zoom } = this._requireViewer();
    return { left, top, zoom };
  }

  pan(dx: number, dy: number): void { this._assertIdle(); const viewer = this._requireViewer(); this._updateView({ left: viewer.left - dx / viewer.zoom, top: viewer.top - dy / viewer.zoom }); }
  zoomAt(zoom: number, x: number, y: number): void {
    this.transformView({ zoom, anchorX: x, anchorY: y, targetX: x, targetY: y });
  }
  transformView({ zoom, anchorX, anchorY, targetX, targetY }: {
    zoom?: number;
    anchorX?: number;
    anchorY?: number;
    targetX?: number;
    targetY?: number;
  } = {}) {
    this._assertIdle();
    if (!((zoom as number) > 0) || ![anchorX, anchorY, targetX, targetY].every(Number.isFinite)) throw new TypeError('transformView requires a positive zoom, anchor, and target');
    const validZoom = zoom as number;
    const validTargetX = targetX as number;
    const validTargetY = targetY as number;
    const world: [number, number] = [anchorX as number, anchorY as number]; this._requireViewer().viewToWorld(world);
    this._updateView({ zoom: validZoom, left: world[0] - validTargetX / validZoom, top: world[1] - validTargetY / validZoom });
  }
  _updateView(next: Partial<{ left: number; top: number; zoom: number }>): void {
    const viewer = this._requireViewer();
    const changed = (Object.keys(next) as (keyof typeof next)[]).some((key) => viewer[key] !== next[key]);
    if (next.left !== undefined) viewer.left = next.left;
    if (next.top !== undefined) viewer.top = next.top;
    if (next.zoom !== undefined) viewer.zoom = next.zoom;
    if (changed) this._dispatchEvent('viewchange', 'view');
    this.requestRender();
  }

  resize(width = this.canvas.clientWidth, height = this.canvas.clientHeight) {
    // ResizeObserver can report a transient collapsed layout while surrounding UI changes.
    if (!(width > 0 && height > 0)) return;
    if (!this.renderer) throw new Error('N1Paper has not been initialized');
    this.renderer.resize(width, height); this._layerManager.layers.forEach((layer: Layer) => layer.resize(width, height)); this.requestRender();
  }

  newPaper(): void {
    this._assertIdle();
    const nextManager = new LayerManager<Layer>(() => this._createLayer());
    try {
      nextManager.createInitial();
      this._applyLayerRuntimeState(nextManager.layers, nextManager.activeIndex);
    } catch (error) {
      nextManager.destroy();
      throw error;
    }

    const previousManager = this._layerManager;
    this._layerManager = nextManager;
    for (const id of this._paperLayers.keys()) this._invalidatePaperLayer(id);
    this._paperLayers.clear(); this._paperLayerStates.clear();
    this._createPaperLayers();
    previousManager.destroy();
    this.requestRender(); this._dispatchEvent('contentchange', 'new'); this._dispatchEvent('viewchange', 'new');
  }

  /** Current Layers whose persisted shader is rendered through the default fallback pipeline. */
  getShaderFallbackLayers(): readonly PaperLayer[] {
    return this._getPaperLayers().filter((layer) => layer.getBrushMaterial().isUsingFallbackPipeline());
  }

  exportPaperFile() {
    this._assertIdle();
    let changed = false;
    const layers = this._layerManager.entries.map(({ id, layer }) => {
      changed = Boolean(layer.commitInteraction?.()) || changed;
      return { id, file: layer.exportLayerFile() };
    });
    if (changed) this._dispatchEvent('contentchange', 'commit');
    return encodePaperFile({ layers, activeLayerId: this._layerManager.activeId });
  }

  async importPaperFile(input: unknown): Promise<PaperImportResult> {
    this._assertIdle();
    const { layers, activeLayerId } = decodePaperFile(input);
    const candidates: { id: LayerId; layer: Layer }[] = [];
    const shaderVersionWarnings: PaperShaderVersionWarning[] = [];
    let nextManager: LayerManager<Layer> | null = null;
    try {
      for (const { id, file } of layers) {
        const layer = this._createLayer();
        candidates.push({ id, layer });
        const result: LayerImportResult = await layer.importLayerFile(file);
        if (result?.shaderVersionWarning) {
          shaderVersionWarnings.push(Object.freeze({
            layerId: id,
            fileShaderApiVersion: result.shaderVersionWarning.fileShaderApiVersion,
            materialShaderApiVersion: result.shaderVersionWarning.materialShaderApiVersion,
          }));
        }
      }
      nextManager = LayerManager.fromEntries(
        () => this._createLayer(),
        candidates,
        activeLayerId ?? this._layerManager.activeId,
      );
      this._applyLayerRuntimeState(nextManager.layers, nextManager.activeIndex);
    } catch (error) {
      if (nextManager) nextManager.destroy();
      else candidates.reverse().forEach((entry) => entry.layer.destroy());
      throw error;
    }
    if (!nextManager) throw new Error('Failed to create imported Layer collection');
    const previousManager = this._layerManager;
    const previousLayersById = new Map(previousManager.entries.map(({ id, layer }) => [id, layer]));
    const viewChanged = previousManager.activeId !== nextManager.activeId || candidates.some(({ id, layer }) => {
      const previousLayer = previousLayersById.get(id);
      return !previousLayer || !Viewer.isEqual(layer.viewer, previousLayer.viewer);
    });
    this._layerManager = nextManager;
    for (const id of this._paperLayers.keys()) this._invalidatePaperLayer(id);
    this._paperLayers.clear(); this._paperLayerStates.clear();
    this._createPaperLayers();
    previousManager.destroy();
    this.requestRender(); this._dispatchEvent('contentchange', 'load');
    if (viewChanged) this._dispatchEvent('viewchange', 'load');
    return Object.freeze({ shaderVersionWarnings: Object.freeze(shaderVersionWarnings) });
  }

  requestRender() {
    if (this.destroyed || this._deviceLostInfo) return;
    this._renderScheduler.requestFrame();
  }
  _renderOnce(rafTimestamp: number, _reason: RenderFrameReason) {
    if (this.destroyed || this._deviceLostInfo || !this.renderer) return;
    const timestampUs = Math.round((performance.timeOrigin + rafTimestamp) * 1000);
    const time: [low: number, high: number] = [
      timestampUs >>> 0,
      Math.floor(timestampUs / 0x1_0000_0000) >>> 0,
    ];
    let needsClear = false;
    const layers = this._layerManager.layers;
    layers.forEach((layer: Layer) => { if (!Viewer.isEqual(layer.viewer, layer.lastViewer)) { needsClear = true; layer.lastViewer.copyFrom(layer.viewer); } });
    this.renderer.beginFrame(time, needsClear);
    if (DRAWING_RENDER_MODE === 'full-rebuild') {
      const renderLayers = new Set<Layer>();
      if (needsClear) {
        layers.forEach((layer: Layer) => renderLayers.add(layer));
      }
      if ((_reason & RenderFrameReasonValue.Ordinary) !== 0) {
        layers.forEach((layer: Layer) => {
          if (layer._isFullRebuildDirty()) renderLayers.add(layer);
        });
      }
      if ((_reason & RenderFrameReasonValue.Continuous) !== 0) {
        layers.forEach((layer: Layer) => {
          if (layer._isAnimationEnabled()) renderLayers.add(layer);
        });
      }
      renderLayers.forEach((layer: Layer) => {
        if (layer._renderFullRebuild()) {
          layer._clearColorRebuildDirty();
          layer.setNeedsRedraw(false);
        }
      });
    } else if (_reason === RenderFrameReasonValue.Continuous) {
      layers.forEach((layer: Layer) => {
        if (!layer._isAnimationEnabled()) return;
        // During a gesture the incremental GPU object contains only the active
        // Stroke. Clearing it for animation would discard already-rendered history.
        if (layer._isColorRebuildDirty() || layer._hasActiveDrawing()) {
          if (layer._renderFullRebuild()) {
            layer._clearColorRebuildDirty();
            layer.setNeedsRedraw(false);
          }
          return;
        }
        layer.render(true);
        layer.setNeedsRedraw(false);
      });
    } else {
      layers.forEach((layer: Layer) => {
        if (layer._isColorRebuildDirty()) {
          if (layer._renderFullRebuild()) {
            layer._clearColorRebuildDirty();
            layer.setNeedsRedraw(false);
          }
          return;
        }
        layer.render(needsClear || layer.getNeedsRedraw());
        layer.setNeedsRedraw(false);
      });
    }
    this.renderer.compositeLayers(layers); this.renderer.endFrame(null);
  }
  private _requireViewer(): Viewer { return this._activeRuntimeLayer().viewer; }

  private _assertReady(): void {
    if (this.destroyed) throw new Error('N1Paper has been destroyed');
    if (!this.renderer || !this.wasmModule || !this._layerManager.activeLayer) throw new Error('N1Paper has not been initialized');
  }
  _assertIdle() { this._assertReady(); if (this._activeStroke) throw new Error('Cannot change editor state while a stroke is active'); }
  destroy() {
    if (this.destroyed) return;
    this._renderScheduler.stop();
    this._continuousRenderSource?.release();
    this._continuousRenderSource = null;
    if (this._activeStroke) this.cancelStroke();
    for (const id of this._paperLayers.keys()) this._invalidatePaperLayer(id);
    this._paperLayers.clear(); this._paperLayerStates.clear();
    this._layerManager.destroy();
    this._dynamicLayerCount = 0;
    this.renderer?.destroy();
    this.destroyed = true;
  }
}
