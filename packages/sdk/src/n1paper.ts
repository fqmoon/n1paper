// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { WebGPURenderer } from './webgpu-renderer.js';
import createWasmModule from '#n1paper-core';
import { Layer } from './layer.js';
import type { LayerImportResult } from './layer.js';
import type { PaperShaderParameterWarning } from './shader-parameter-recovery.js';
import { LayerManager } from './layer-manager.js';
import { LayerCompositor } from './layer-compositor.js';
import { PaperLayers } from './paper-layers.js';
import { PaperAnimation } from './paper-animation.js';
import { PaperLayer } from './paper-layer.js';
import { createLayerId } from './layer-id.js';
import type { LayerId } from './layer-id.js';
import { Viewer } from './viewer.js';
import type { Brush } from './brush.js';
import type { N1PaperCoreModule } from './n1paper-core.js';
import type { N1PaperRuntimeExports, WasmModule } from './runtime-types.js';
import { DEFAULT_POINTER_STATE, normalizePointerState, POINTER_ACTION_NONE, TOOL_NONE } from './pointer-state.js';
import type { N1PointerState } from './pointer-state.js';

/** Appearance of one Layer of a fresh Paper. Every field is optional. */
export interface PaperLayerOptions {
  /** WGSL source applied to the Layer's Brush Material; parameters use its declared defaults. */
  shaderSource?: string;
}

/**
 * The fresh-Paper description. `newPaper()` accepts exactly the same shape, so
 * creating a runtime Paper and resetting it describe one document model.
 */
export interface NewPaperOptions {
  /**
   * Layers in display and compositing order. Omitted means one plain Layer
   * using the SDK default Stroke Material.
   */
  layers?: readonly PaperLayerOptions[];
  /** Zero-based index of the active Layer; defaults to 0. */
  activeLayerIndex?: number;
}

export interface N1PaperOptions extends NewPaperOptions {
  canvas: HTMLCanvasElement;
  wasmUrl: string;
}

function failOptions(message: string): never { throw new TypeError(message); }

function copyLayerOptions(value: unknown, index: number): PaperLayerOptions {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    failOptions(`layers[${index}] must be an object`);
  }
  for (const key of Object.keys(value)) {
    if (key !== 'shaderSource') failOptions(`layers[${index}].${key} is not supported`);
  }
  const { shaderSource } = value as PaperLayerOptions;
  if (shaderSource !== undefined && (typeof shaderSource !== 'string' || shaderSource.trim() === '')) {
    failOptions(`layers[${index}].shaderSource must be a non-blank string`);
  }
  return Object.freeze({
    ...(shaderSource === undefined ? {} : { shaderSource }),
  });
}

/**
 * Validates and copies a fresh-Paper description so later caller mutation cannot
 * change an in-flight asynchronous Layer build.
 */
function copyNewPaperOptions(options: NewPaperOptions | undefined): NewPaperOptions {
  if (options === undefined) return Object.freeze({ activeLayerIndex: 0 });
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    failOptions('New Paper options must be an object');
  }
  for (const key of Object.keys(options)) {
    if (key !== 'layers' && key !== 'activeLayerIndex') failOptions(`New Paper option ${key} is not supported`);
  }
  const { layers, activeLayerIndex } = options;
  let copiedLayers: readonly PaperLayerOptions[] | undefined;
  if (layers !== undefined) {
    if (!Array.isArray(layers) || layers.length === 0) {
      throw new RangeError('A fresh Paper needs at least one Layer');
    }
    copiedLayers = Object.freeze(layers.map((layer, index) => copyLayerOptions(layer, index)));
  }
  const layerCount = copiedLayers?.length ?? 1;
  if (activeLayerIndex !== undefined
    && (!Number.isSafeInteger(activeLayerIndex) || activeLayerIndex < 0 || activeLayerIndex >= layerCount)) {
    throw new RangeError(`activeLayerIndex must be an integer within the ${layerCount} fresh Layer(s)`);
  }
  return Object.freeze({
    ...(copiedLayers === undefined ? {} : { layers: copiedLayers }),
    activeLayerIndex: activeLayerIndex ?? 0,
  });
}

export interface PaperShaderVersionWarning {
  readonly layerId: LayerId;
  readonly fileShaderApiVersion: number;
  readonly materialShaderApiVersion: number;
}

export interface PaperImportResult {
  readonly shaderVersionWarnings: readonly PaperShaderVersionWarning[];
  /** Saved parameters ignored or replaced by declared defaults during this import. */
  readonly shaderParameterWarnings: readonly PaperShaderParameterWarning[];
}

/** The operation selected once at the beginning of a Stroke gesture. */
export type ToolType = 'draw' | 'erase';

/** A Draw or Erase input; neither operation derives its radius from Brush. */
export interface StrokeSample {
  /** Normalized view-space position. */
  x: number;
  y: number;
  /** Final world-space radius, computed by the caller. */
  radius: number;
}

export interface N1PaperDeviceLostInfo {
  readonly reason: GPUDeviceLostReason;
  readonly message: string;
}

export type PaperEventType = 'contentchange' | 'viewchange' | 'devicelost' | 'frame' | 'rendererror';
export type PaperEvent =
  | { type: 'contentchange' | 'viewchange'; source: string }
  | { type: 'frame'; source: 'renderer'; realTimeUs: number; animationTimeUs: number }
  | { type: 'rendererror'; source: 'renderer'; error: unknown }
  | { type: 'devicelost'; source: 'device'; reason: GPUDeviceLostReason; message: string };
export type PaperEventListener = (event: PaperEvent) => void | Promise<void>;
import { RenderScheduler } from './render-scheduler.js';
import type { ContinuousRenderSource, RenderFrameReason } from './render-scheduler.js';
import { decodePaperFile, encodePaperFile } from './paper-file/paper-file.js';
import { version as SDK_VERSION } from '../package.json';

let nextPaperLogId = 0;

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

/** Owns temporary resources until they are adopted or the operation ends. */
interface PaperReplacement {
  releaseCandidates: (() => void) | null;
}

/**
 * A DOM-independent PAPER editor.
 *
 * While an asynchronous newPaper() or importPaperFile() replacement is pending,
 * drawing/erasing, history/view changes, Layer mutations (including Brush/Material
 * updates), export, and further new/import/duplicate requests are rejected.
 * Reads, resize(), pointer input, animation frame-rate configuration, and destroy() remain
 * available. Replacement notifications run after the new collection is fully
 * adopted and the protection is released, so listeners can export it.
 */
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
  readonly animation: PaperAnimation;
  private _eventListeners: Map<PaperEventType, Set<PaperEventListener>>;
  private _deviceLostInfo: N1PaperDeviceLostInfo | null;
  private readonly _renderScheduler: RenderScheduler;
  private readonly _compositor: LayerCompositor;
  private _pointerState: Readonly<N1PointerState> = DEFAULT_POINTER_STATE;
  private _animationFrameRate = 0;
  private _animationClock: { paused: boolean; timeUs: number; startedAt: number | null }
    = { paused: false, timeUs: 0, startedAt: null };
  private readonly _document: Document | null;
  private _continuousRenderSource: ContinuousRenderSource | null = null;
  private readonly _logId = ++nextPaperLogId;
  private _renderFailureCount = 0;
  private _activeTool: ToolType | null;
  private readonly _newPaperOptions: NewPaperOptions;
  private _viewLinked = true;
  private _replacement: PaperReplacement | null = null;
  destroyed: boolean;

  static async create(options: N1PaperOptions): Promise<N1Paper> {
    const paper = new N1Paper(options);
    await paper.init();
    return paper;
  }

  constructor(options: Partial<N1PaperOptions> = {}) {
    const { canvas, wasmUrl } = options;
    if (!canvas) throw new TypeError('N1Paper.create requires a canvas');
    if (typeof wasmUrl !== 'string' || wasmUrl.trim() === '') throw new TypeError('N1Paper.create requires wasmUrl');
    // Validate the fresh-Paper description before any GPU resource exists.
    this._newPaperOptions = copyNewPaperOptions({ layers: options.layers, activeLayerIndex: options.activeLayerIndex });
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
      duplicate: (layer, index) => this._duplicateLayer(layer, index),
      remove: (layer) => this._removeLayer(layer),
      move: (layer, index) => this._moveLayer(layer, index),
      activate: (layer) => this._activateLayer(layer),
    });
    this.animation = new PaperAnimation({
      setFrameRate: (frameRate) => this._setAnimationFrameRate(frameRate),
      pause: () => this._pauseAnimation(),
      resume: () => this._resumeAnimation(),
      setTime: (timeUs) => this._setAnimationTime(timeUs),
      getTime: () => this._readAnimationTime(),
    });
    this._eventListeners = new Map();
    this._deviceLostInfo = null;
    this._renderScheduler = new RenderScheduler((timestamp, reason) => this._renderOnce(timestamp, reason));
    this._compositor = new LayerCompositor(() => this._layerManager.entries, () => this.renderer);
    this._activeTool = null;
    this.destroyed = false;
    this._document = canvas.ownerDocument ?? (typeof document === 'undefined' ? null : document);
    this._document?.addEventListener('visibilitychange', this._visibilityChanged);
  }

  async init() {
    const manager = new LayerManager<Layer>(() => this._createLayer());
    const replacement = this._beginReplacement(() => manager.destroy());
    try {
      const origin = await createWasmModule({
        locateFile: (name) => name.endsWith('.wasm') ? this.wasmUrl : name,
      });
      this._assertReplacement(replacement);
      const wasmVersion = origin.UTF8ToString(origin._sd_get_version());
      if (wasmVersion !== N1Paper.version) {
        throw new Error(`N1Paper SDK/WASM version mismatch: SDK ${N1Paper.version}, WASM ${wasmVersion}`);
      }
      this.wasmVersion = wasmVersion;
      this.wasmModule = { instance: { exports: createRuntimeExports(origin) } };
      this.renderer = new WebGPURenderer(this.canvas, (info) => this._handleDeviceLost(info));
      await this.renderer.init();
      this._assertReplacement(replacement);
      // Initial Layers are private until the entire description is ready.
      await this._populateLayers(manager, this._newPaperOptions, replacement);
      this._adoptLayerManager(manager, replacement);
      this.resize();
    } catch (error) {
      this._finishReplacement(replacement);
      // A failed create() does not expose a Paper the caller could destroy.
      try {
        // Renderer initialization may have settled after an earlier destroy().
        if (this.destroyed) this.renderer?.destroy();
        else this.destroy();
      } catch (cleanupError) { console.error(cleanupError); }
      throw error;
    } finally {
      this._finishReplacement(replacement);
    }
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
    this._compositor.invalidateOutput();
    this._deviceLostInfo = { reason: info.reason, message: info.message };
    this._syncContinuousRenderSource();
    this._dispatchEvent('devicelost', this._deviceLostInfo);
  }

  _dispatchEvent(type: 'contentchange' | 'viewchange', source: string): void;
  _dispatchEvent(type: 'devicelost', info: N1PaperDeviceLostInfo): void;
  _dispatchEvent(type: PaperEventType, value: string | N1PaperDeviceLostInfo): void {
    const event = type === 'devicelost'
      ? this._createDeviceLostEvent(value as N1PaperDeviceLostInfo)
      : { type, source: value as string } as PaperEvent;
    this._notifyListeners(event);
  }

  private _notifyListeners(event: PaperEvent): void {
    for (const listener of [...(this._eventListeners.get(event.type) ?? [])]) {
      this._notifyEvent(listener, event);
    }
  }

  private _createLayer(): Layer {
    if (!this.renderer || !this.wasmModule || !this.renderer.device || !this.renderer.context) {
      throw new Error('N1Paper has not been initialized');
    }
    let layer: Layer;
    layer = new Layer(
      this.renderer,
      this.renderer.device,
      this.renderer.context,
      this.wasmModule,
      () => this.isStrokeActive,
      () => {
        if (!this._isCommittedLayer(layer)) return;
        this._invalidateLayer(layer);
        this._syncDynamicLayerState();
        this.requestRender();
        this._dispatchEvent('contentchange', 'material');
      },
      () => {
        if (!this._isCommittedLayer(layer)) return;
        this._dispatchEvent('contentchange', 'brush');
      },
      () => {
        this._assertNotDestroyed();
        if (this._isCommittedLayer(layer)) this._assertNoReplacement();
      },
    );
    return layer;
  }

  /** True throughout either a Draw or an Erase gesture, even if Erase has not hit anything. */
  get isStrokeActive() { return this._activeTool !== null; }

  /** Configure the Paper's single animation continuous-render source. */
  private _setAnimationFrameRate(frameRate: number): void {
    if (typeof frameRate !== 'number' || Number.isNaN(frameRate) || frameRate < 0) {
      throw new RangeError('animation frameRate must be a non-negative number or Infinity');
    }
    const previousRate = this._getEffectiveAnimationRate();
    this._animationFrameRate = frameRate;
    this._syncContinuousRenderSource();
    if (previousRate !== this._getEffectiveAnimationRate()) {
      this.invalidateFrom(0);
      this.requestRender();
    }
  }

  /** Freeze the animation clock and request a final static-state frame. */
  private _pauseAnimation(): void {
    this._assertAnimationControl();
    if (this._animationClock.paused) return;
    this._freezeAnimationTime();
    this._animationClock.paused = true;
    this._syncContinuousRenderSource();
    this.invalidateFrom(0);
    this.requestRender();
  }

  /** A null anchor also protects a newly selected, not-yet-rendered position. */
  private _freezeAnimationTime(): void {
    const clock = this._animationClock;
    if (clock.startedAt !== null) {
      const output = this._compositor.getOutput();
      if (output) clock.timeUs = output.animationTimeUs;
      else {
        try { clock.timeUs = this._getAnimationTime(performance.now()); }
        catch { /* An overflowing clock must still be able to stop. */ }
      }
      clock.startedAt = null;
    }
  }

  /** Allow playback when FPS, visible animated Layers and page visibility permit it. */
  private _resumeAnimation(): void {
    this._assertAnimationControl();
    if (this._animationClock.paused) {
      this._animationClock.paused = false;
      this._compositor.invalidateFrom(0);
      this.requestRender();
    }
    this._syncContinuousRenderSource();
  }

  /** Set shader microseconds, preserving paused/playing state and valid old output. */
  private _setAnimationTime(timeUs: number): void {
    this._assertAnimationControl();
    if (!Number.isSafeInteger(timeUs) || timeUs < 0) {
      throw new RangeError('animation time must be non-negative safe integer microseconds');
    }
    this._animationClock = { paused: this._animationClock.paused, timeUs, startedAt: null };
    this._compositor.invalidateFrom(0);
    this.requestRender();
  }

  /** Current animation position; frame.animationTimeUs identifies successful output. */
  private _readAnimationTime(): number {
    this._assertNotDestroyed();
    return this._getAnimationTime(performance.now());
  }

  private _getAnimationTime(rafTimestamp: number): number {
    const clock = this._animationClock;
    const timeUs = clock.startedAt === null
      ? clock.timeUs
      : clock.timeUs + Math.max(0, Math.round((rafTimestamp - clock.startedAt) * 1000));
    if (!Number.isSafeInteger(timeUs) || timeUs < 0) {
      throw new RangeError('animation time must be non-negative safe integer microseconds');
    }
    return timeUs;
  }

  private _assertAnimationControl(): void {
    this._assertNotDestroyed();
    this._assertNoReplacement();
    if (this._deviceLostInfo) throw new Error('WebGPU device has been lost');
  }

  private _createPaperLayer(id: LayerId, runtimeLayer: Layer = this._layerManager.entries.find((entry) => entry.id === id)!.layer): PaperLayer {
    const state = { valid: true };
    const Constructor = PaperLayer as unknown as new (
      id: LayerId,
      state: { valid: boolean },
      layer: Layer,
      getEnabled: () => boolean,
      setEnabled: (enabled: boolean) => void,
      clear: () => boolean,
    ) => PaperLayer;
    const layer = new Constructor(
      id, state, runtimeLayer,
      () => this._layerManager.isEnabled(id),
      (enabled) => this._setLayerEnabled(layer, enabled),
      (): boolean => this._clearLayer(layer),
    );
    this._paperLayerStates.set(id, state);
    return layer;
  }
  /** A fresh Paper with no description is one plain Layer, which is active. */
  private _createDefaultLayers(manager: LayerManager<Layer>): void {
    manager.createInitial(1);
  }
  /** Fills a private collection; the replacement owns failure cleanup. */
  private async _populateLayers(manager: LayerManager<Layer>, options: NewPaperOptions, replacement: PaperReplacement): Promise<void> {
    this._assertReplacement(replacement);
    const specs = options.layers;
    if (specs === undefined) {
      this._createDefaultLayers(manager);
      return;
    }
    manager.createInitial(specs.length);
    const layers = manager.layers;
    for (let index = 0; index < specs.length; index += 1) {
      this._assertReplacement(replacement);
      const { shaderSource } = specs[index];
      if (shaderSource !== undefined) {
        await layers[index].getBrushMaterial().setShaderSource(shaderSource);
        this._assertReplacement(replacement);
      }
    }
    manager.setActiveId(manager.ids[options.activeLayerIndex ?? 0], 0);
  }

  private _beginReplacement(releaseCandidates: () => void): PaperReplacement {
    this._assertNotDestroyed();
    this._assertNoReplacement();
    const replacement = { releaseCandidates };
    this._replacement = replacement;
    this._syncContinuousRenderSource();
    return replacement;
  }

  private _assertReplacement(replacement: PaperReplacement): void {
    this._assertNotDestroyed();
    if (this._replacement !== replacement) throw new Error('Paper replacement is no longer current');
  }

  private _finishReplacement(replacement: PaperReplacement): void {
    const release = replacement.releaseCandidates;
    replacement.releaseCandidates = null;
    try {
      release?.();
    } catch (error) {
      console.error('Failed to release Paper candidates', error);
    } finally {
      if (this._replacement === replacement) {
        this._replacement = null;
        this._syncContinuousRenderSource();
        this._requestPendingStableFrame();
        this._requestPendingPointerFrame();
      }
    }
  }

  /** Performs fallible texture updates before changing the public collection. */
  private _adoptLayerManager(nextManager: LayerManager<Layer>, replacement: PaperReplacement): void {
    this._assertReplacement(replacement);
    const { width, height } = this.canvas;
    nextManager.layers.forEach((layer) => layer.resize(width, height));
    this._assertReplacement(replacement);
    const previousManager = this._layerManager;
    this._animationClock = { paused: this._animationClock.paused, timeUs: 0, startedAt: null };
    this._compositor.invalidateOutput();
    this._compositor.resetSamples();
    this._layerManager = nextManager;
    replacement.releaseCandidates = null; // Ownership has moved to the Paper.
    for (const id of this._paperLayers.keys()) this._invalidatePaperLayer(id);
    this._paperLayers.clear(); this._paperLayerStates.clear();
    this._createPaperLayers();
    this._viewLinked = true;
    this.invalidateFrom(0);
    // Cleanup failures must not report an adopted Paper as a failed build.
    try { previousManager.destroy(); } catch (error) { console.error('Failed to release previous Paper Layers', error); }
    this._finishReplacement(replacement);
  }

  /** Builds a described collection, then adopts it; nothing is replaced on build failure. */
  private async _replaceLayersFromOptions(options: NewPaperOptions): Promise<void> {
    const manager = new LayerManager<Layer>(() => this._createLayer());
    const replacement = this._beginReplacement(() => manager.destroy());
    try {
      await this._populateLayers(manager, options, replacement);
      this._adoptLayerManager(manager, replacement);
      this.requestRender(); this._dispatchEvent('contentchange', 'new'); this._dispatchEvent('viewchange', 'new');
    } finally {
      this._finishReplacement(replacement);
    }
  }

  private _isCommittedLayer(layer: Layer): boolean {
    return !this.destroyed && this._layerManager.layers.includes(layer);
  }
  private _createPaperLayers(): void {
    this._paperLayers = new Map(this._layerManager.entries.map(({ id, layer }) => [id, this._createPaperLayer(id, layer)]));
    this._syncDynamicLayerState();
  }

  /** Only committed, enabled Layers participate in animation scheduling. */
  private _syncDynamicLayerState(): void {
    this._syncContinuousRenderSource();
  }

  private invalidateFrom(index: number): void {
    this._compositor.invalidateFrom(index);
  }

  private _invalidateLayer(layer: Layer): void {
    const index = this._layerManager.layers.indexOf(layer);
    if (index !== -1) this.invalidateFrom(index);
  }

  /** Shader playback configuration, independent of continuous-source eligibility. */
  private _getEffectiveAnimationRate(): number {
    if (this._animationClock.paused || this._animationFrameRate === 0) return 0;
    if (this._animationFrameRate === Infinity) return -1;
    return Math.max(2 ** -149, Math.min(3.4028234663852886e38, this._animationFrameRate));
  }

  private _canPlayAnimation(): boolean {
    return !this.destroyed
      && !this._deviceLostInfo
      && !this._replacement
      && !this._document?.hidden
      && !this._animationClock.paused
      && this._animationFrameRate > 0
      && this._compositor.animatedLayerCount > 0;
  }

  private readonly _visibilityChanged = (): void => {
    this._syncContinuousRenderSource();
    this._requestPendingStableFrame();
  };

  private _syncContinuousRenderSource(realTimeUs = Date.now() * 1000): void {
    this._compositor.syncAnimation(realTimeUs, this._layerManager.activeIndex, this._getEffectiveAnimationRate());
    if (!this._canPlayAnimation()) {
      this._freezeAnimationTime();
      const hadSource = this._continuousRenderSource !== null;
      this._continuousRenderSource?.release();
      this._continuousRenderSource = null;
      if (hadSource) this._logAnimation('source_stopped', {
        reason: this.destroyed ? 'destroyed' : this._deviceLostInfo ? 'device_lost'
          : this._replacement ? 'replacement' : this._document?.hidden ? 'hidden'
            : this._animationClock.paused ? 'paused' : this._animationFrameRate === 0 ? 'zero_fps' : 'no_demand',
      }, realTimeUs);
      return;
    }

    const schedulerFrameRate = this._animationFrameRate === Infinity ? 0 : this._animationFrameRate;
    if (this._continuousRenderSource) {
      const changed = this._continuousRenderSource.frameRate !== schedulerFrameRate;
      this._continuousRenderSource.setFrameRate(schedulerFrameRate);
      if (changed) this._logAnimation('source_rate_changed', {}, realTimeUs);
      return;
    }
    this._continuousRenderSource = this._renderScheduler.createContinuousSource({ frameRate: schedulerFrameRate });
    this._logAnimation('source_started', {}, realTimeUs);
  }

  /** State transitions only: these logs are intentionally available in release builds. */
  private _logAnimation(event: string, details: Record<string, string | number | boolean | null> = {}, realTimeUs = Date.now() * 1000, level: 'info' | 'warn' = 'info'): void {
    try {
      console[level](`[n1paper] animation.${event}`, {
        paperId: this._logId, realTimeUs,
        activeLayerId: this._layerManager.activeId,
        activeLayerIndex: this._layerManager.activeIndex,
        frameRate: this._animationFrameRate === Infinity ? 'display' : this._animationFrameRate,
        paused: this._animationClock.paused, hidden: Boolean(this._document?.hidden),
        sourceActive: this._continuousRenderSource !== null,
        ...this._compositor.getDiagnostics(), ...details,
      });
    } catch { /* A host's console collector must not affect rendering or scheduling. */ }
  }

  /** Log failures 1, 2, 4, 8... so even an indefinitely failing RAF chain stays bounded. */
  private _logRenderFailure(error: unknown, realTimeUs: number, failure: 'incomplete' | 'exception'): void {
    const failures = ++this._renderFailureCount;
    if (!Number.isInteger(Math.log2(failures))) return;
    this._logAnimation('frame_failed', {
      failure, failures,
      errorName: error instanceof Error ? error.name : typeof error,
      errorMessage: error instanceof Error ? error.message.slice(0, 256) : 'Non-Error thrown',
      retry: this.destroyed || this._deviceLostInfo || this._replacement || this._document?.hidden
        ? 'suspended' : this._continuousRenderSource ? 'continuous'
          : this._compositor.hasPendingStableFrame ? 'ordinary' : 'next_request',
    }, realTimeUs, 'warn');
  }

  /** Static playback and resumed visibility still need a successfully submitted stable frame. */
  private _requestPendingStableFrame(): void {
    if (!this.destroyed && !this._deviceLostInfo && !this._replacement && !this._document?.hidden
      && !this._continuousRenderSource && this._compositor.hasPendingStableFrame) this.requestRender();
  }

  private _requestPendingPointerFrame(): void {
    if (!this.destroyed && !this._deviceLostInfo && !this._replacement
      && this._compositor.hasPendingPointerFrame) this.requestRender();
  }

  private _getDynamicLayerCount(): number {
    return this._compositor.animatedLayerCount;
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

  private _setLayerEnabled(layer: PaperLayer, enabled: boolean): void {
    this._assertIdle();
    const id = this._requireCurrentPaperLayer(layer);
    const index = this._layerManager.ids.indexOf(id);
    if (!this._layerManager.setEnabled(id, enabled)) return;
    this.invalidateFrom(index);
    this._syncDynamicLayerState();
    this.requestRender();
    this._dispatchEvent('contentchange', 'layerenabled');
  }

  /**
   * Owns the state checks and effects behind PaperLayer.clear. The handle may name
   * an inactive or disabled Layer; only content that actually changed is invalidated
   * and reported through contentchange 'clear'.
   */
  private _clearLayer(layer: PaperLayer): boolean {
    this._assertIdle();
    const id = this._requireCurrentPaperLayer(layer);
    const runtime = this._layerManager.entries.find((entry) => entry.id === id)!.layer;
    const changed = runtime.clear();
    if (changed) this._invalidateLayer(runtime);
    this.requestRender();
    if (changed) this._dispatchEvent('contentchange', 'clear');
    return Boolean(changed);
  }

  private _addLayer(index = this._layerManager.layers.length): PaperLayer {
    this._assertIdle();
    const previousActiveIndex = this._layerManager.activeIndex;
    const { id, layer } = this._layerManager.add(index);
    // A new Layer has no content, so it also owns no view: start it at the view the user is
    // looking at. Its default (0, 0, 1) would put it in another world frame, and because a
    // saved radius is world space, the same Brush would render at yet another zoom there.
    const currentViewer = this._layerManager.activeLayer?.viewer;
    if (currentViewer) layer.viewer.copyFrom(currentViewer);
    const paperLayer = this._createPaperLayer(id, layer);
    this._paperLayers.set(id, paperLayer);
    this.invalidateFrom(previousActiveIndex === this._layerManager.activeIndex ? index : 0);
    this._syncDynamicLayerState();
    this.requestRender(); this._dispatchEvent('contentchange', 'layeradd');
    return paperLayer;
  }
  private async _duplicateLayer(source: PaperLayer, index?: number): Promise<PaperLayer> {
    this._assertIdle();
    const sourceId = this._requireCurrentPaperLayer(source);
    const manager = this._layerManager;
    if (index !== undefined && (!Number.isInteger(index) || index < 0 || index > manager.ids.length)) {
      throw new RangeError('Invalid layer index');
    }
    const sourceEntry = manager.entries.find((entry) => entry.id === sourceId)!;
    // The LAYER file and PAPER-level enabled flag describe one invocation-time snapshot.
    const enabled = sourceEntry.enabled;
    const file = sourceEntry.layer.exportLayerFile();
    let candidate: Layer | null = null;
    try {
      candidate = this._createLayer();
      await candidate.importLayerFile(file);
      this._assertIdle();
      if (this._layerManager !== manager || this._paperLayers.get(sourceId) !== source) {
        throw new Error('Source Layer is no longer current');
      }
      const insertIndex = index === undefined ? manager.ids.indexOf(sourceId) + 1 : index;
      if (insertIndex < 0 || insertIndex > manager.ids.length) throw new RangeError('Invalid layer index');
      const id = createLayerId();
      // _createPaperLayer prepares a private validity state; neither it nor the
      // candidate is exposed until the manager has accepted the new entry.
      if (manager.ids.includes(id)) throw new RangeError('Layer ID must be unique and non-empty');
      const handle = this._createPaperLayer(id, candidate);
      let inserted = false;
      try {
        manager.insert({ id, layer: candidate, enabled }, insertIndex);
        inserted = true;
        this._paperLayers.set(id, handle);
        manager.setActiveId(id);
      } catch (error) {
        // A failed synchronous commit must not expose or retain the candidate.
        if (inserted) manager.remove(id);
        this._paperLayers.delete(id);
        this._invalidatePaperLayer(id);
        this._paperLayerStates.delete(id);
        throw error;
      }
      candidate = null; // The manager now owns the independent runtime Layer.
      this.invalidateFrom(0);
      this._syncDynamicLayerState();
      this.requestRender();
      this._dispatchEvent('contentchange', 'layerduplicate');
      this._dispatchEvent('viewchange', 'layeractive');
      return handle;
    } finally {
      candidate?.destroy();
    }
  }
  private _removeLayer(layer: PaperLayer): void {
    this._assertIdle();
    const id = this._requireCurrentPaperLayer(layer);
    const wasActive = id === this._layerManager.activeId;
    const index = this._layerManager.ids.indexOf(id);
    const previousActiveIndex = this._layerManager.activeIndex;
    const removed = this._layerManager.remove(id);
    this._paperLayers.delete(id); this._invalidatePaperLayer(id); this._paperLayerStates.delete(id);
    // Removing the top Layer still needs a valid top texture to present.
    this.invalidateFrom(wasActive || previousActiveIndex !== this._layerManager.activeIndex
      ? 0 : Math.min(index, this._layerManager.layers.length - 1));
    this._syncDynamicLayerState();
    removed.layer.destroy(); this.requestRender(); this._dispatchEvent('contentchange', 'layerremove');
    if (wasActive) this._dispatchEvent('viewchange', 'layerremove');
  }
  private _moveLayer(layer: PaperLayer, index: number): boolean {
    this._assertIdle();
    const id = this._requireCurrentPaperLayer(layer);
    const oldIndex = this._layerManager.ids.indexOf(id);
    const changed = this._layerManager.move(id, index);
    if (!changed) return false;
    this.invalidateFrom(Math.min(oldIndex, index));
    this._syncDynamicLayerState();
    this.requestRender(); this._dispatchEvent('contentchange', 'layerreorder'); return true;
  }
  private _activateLayer(layer: PaperLayer): void {
    this._assertIdle();
    const id = this._requireCurrentPaperLayer(layer);
    const previousId = this._layerManager.activeId;
    const previousIndex = this._layerManager.activeIndex;
    this._layerManager.setActiveId(id);
    if (previousId !== id) this.invalidateFrom(Math.min(previousIndex, this._layerManager.activeIndex));
    this._syncDynamicLayerState();
    if (previousId !== id) this._logAnimation('layer_switched', {
      previousLayerId: previousId,
      stateChangedAtUs: this._layerManager.entries[this._layerManager.activeIndex].stateChangedAtUs,
      durationSeconds: this._layerManager.activeLayer!._getShaderParameters().n1_animation_layer_switch_time,
    });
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
    this._assertNotDestroyed();
    this._assertNoReplacement();
    if (!brush) throw new TypeError('Brush is required');
    this._activeRuntimeLayer().setBrush(brush);
  }

  /** Begins a gesture with a fixed tool; the caller supplies the final world-space radius. */
  beginStroke(sample: StrokeSample, type: ToolType = 'draw'): void {
    this._assertNotDestroyed();
    this._assertNoReplacement();
    this._assertReady();
    if (this.isStrokeActive) throw new Error('A stroke is already active');
    if (type !== 'draw' && type !== 'erase') throw new TypeError('Stroke tool type must be draw or erase');
    this._inputStroke('strokeStart', sample, type);
    this._activeTool = type;
  }

  addStrokePoint(sample: StrokeSample): void {
    if (this._activeTool === null) throw new Error('No active stroke');
    this._inputStroke('strokeDrawing', sample, this._activeTool);
  }

  /** Replaces provisional Draw data without committing or changing the active gesture. */
  replaceActiveStroke(samples: readonly StrokeSample[]): void {
    this._assertReady();
    this._assertNoReplacement();
    if (this._activeTool !== 'draw') throw new Error('An active draw stroke is required');
    if (!Array.isArray(samples) || samples.length === 0) throw new TypeError('Stroke samples must be a non-empty array');
    for (const sample of samples) this._assertStrokeSample(sample);
    const layer = this._activeRuntimeLayer();
    layer.replaceActiveStroke(samples);
    this._invalidateLayer(layer);
    this.requestRender();
  }

  /** Overwrites an existing provisional Draw range; x/y are view-space, radius is world-space. */
  updateActiveStrokeRange(startIndex: number, samples: readonly StrokeSample[]): void {
    this._assertReady();
    this._assertNoReplacement();
    if (this._activeTool !== 'draw') throw new Error('An active draw stroke is required');
    if (!Number.isSafeInteger(startIndex) || startIndex < 0) throw new RangeError('Start index must be a safe non-negative integer');
    if (!Array.isArray(samples) || samples.length === 0) throw new TypeError('Stroke samples must be a non-empty array');
    for (const sample of samples) this._assertStrokeSample(sample);
    const layer = this._activeRuntimeLayer();
    layer.updateActiveStrokeRange(startIndex, samples);
    this._invalidateLayer(layer);
    this.requestRender();
  }

  /** Commits the active Draw or Erase gesture; an effective commit replaces the Redo branch. */
  endStroke() {
    const type = this._activeTool;
    if (type === null) throw new Error('No active stroke');
    const layer = this._activeRuntimeLayer();
    let changed;
    try { changed = type === 'draw' ? layer.strokeEnd() : layer.eraseEnd(); }
    finally { this._activeTool = null; }
    if (type === 'draw' || changed) this._invalidateLayer(layer);
    this.requestRender();
    if (changed) this._dispatchEvent('contentchange', 'stroke');
  }

  /**
   * Discards the active Draw or Erase preview without modifying content or Undo/Redo.
   * Restores the displayed content without emitting a contentchange event.
   */
  cancelStroke() {
    const type = this._activeTool;
    if (type === null) throw new Error('No active stroke');
    const layer = this._activeRuntimeLayer();
    let changed;
    try { changed = type === 'draw' ? layer.strokeCancel() : layer.eraseCancel(); }
    finally { this._activeTool = null; }
    if (type === 'draw' || changed) this._invalidateLayer(layer);
    this.requestRender();
  }

  private _assertStrokeSample(sample: StrokeSample): void {
    const { x, y, radius } = sample ?? {};
    if (![x, y].every(Number.isFinite)) throw new TypeError('Stroke samples require finite normalized x and y');
    if (typeof radius !== 'number' || !Number.isFinite(radius) || !Number.isFinite(Math.fround(radius)) || Math.fround(radius) <= 0) {
      throw new TypeError('Stroke samples require a positive f32 world-space radius');
    }
  }

  private _inputStroke(method: 'strokeStart' | 'strokeDrawing', sample: StrokeSample, type: ToolType): void {
    this._assertStrokeSample(sample);
    const { x, y, radius } = sample;
    const layer = this._activeRuntimeLayer();
    let contentChanged = true;
    if (type === 'erase') contentChanged = layer.eraseStrokes(x, y, radius);
    else layer[method](x, y, radius);
    if (contentChanged) {
      this._invalidateLayer(layer);
      this.requestRender();
    }
  }

  undo() { this._assertIdle(); const layer = this._activeRuntimeLayer(); const changed = layer.undo(); if (changed) this._invalidateLayer(layer); this.requestRender(); if (changed) this._dispatchEvent('contentchange', 'undo'); return Boolean(changed); }
  redo() { this._assertIdle(); const layer = this._activeRuntimeLayer(); const changed = layer.redo(); if (changed) this._invalidateLayer(layer); this.requestRender(); if (changed) this._dispatchEvent('contentchange', 'redo'); return Boolean(changed); }

  /** Whether the active Layer's committed history contains an Undo step, regardless of an active gesture. */
  get canUndo(): boolean { return this._activeRuntimeLayer().canUndo; }

  /** Whether the active Layer's committed history contains a Redo step, regardless of an active gesture. */
  get canRedo(): boolean { return this._activeRuntimeLayer().canRedo; }

  get viewLinked(): boolean { return this._viewLinked; }

  setViewLinked(linked: boolean): void {
    this._assertIdle();
    if (typeof linked !== 'boolean') throw new TypeError('viewLinked must be a boolean');
    if (this._viewLinked === linked) return;
    this._viewLinked = linked;
    this._dispatchEvent('viewchange', 'viewlink');
  }

  getView() {
    const { left, top, zoom } = this._requireViewer();
    return { left, top, zoom };
  }

  pan(dx: number, dy: number): void {
    this._assertIdle();
    const viewers = this._viewLinked ? this._layerManager.layers.map((layer) => layer.viewer) : [this._requireViewer()];
    this._updateViews(viewers.map((viewer) => ({
      viewer, next: { left: viewer.left - dx / viewer.zoom, top: viewer.top - dy / viewer.zoom },
    })));
  }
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
    if (!this._viewLinked) {
      const world: [number, number] = [anchorX as number, anchorY as number];
      this._requireViewer().viewToWorld(world);
      this._updateView({ zoom: validZoom, left: world[0] - validTargetX / validZoom, top: world[1] - validTargetY / validZoom });
      return;
    }

    const scale = validZoom / this._requireViewer().zoom;
    const transforms = this._layerManager.layers.map((layer) => {
      const viewer = layer.viewer;
      const world: [number, number] = [anchorX as number, anchorY as number];
      viewer.viewToWorld(world);
      return { viewer, world, left: viewer.left, top: viewer.top, zoom: viewer.zoom };
    });
    let changed = false;
    let dirtyFrom: number | null = null;
    for (const [index, { viewer, world, left, top, zoom: previousZoom }] of transforms.entries()) {
      viewer.zoom = previousZoom * scale;
      // Use this Layer's effective (possibly clamped) zoom to keep its anchor at the target.
      viewer.left = world[0] - validTargetX / viewer.zoom;
      viewer.top = world[1] - validTargetY / viewer.zoom;
      const viewerChanged = viewer.left !== left || viewer.top !== top || viewer.zoom !== previousZoom;
      if (viewerChanged) dirtyFrom ??= index;
      changed = changed || viewerChanged;
    }
    this._finishViewUpdate(changed, dirtyFrom);
  }
  _updateView(next: Partial<{ left: number; top: number; zoom: number }>): void {
    this._updateViews([{ viewer: this._requireViewer(), next }]);
  }
  private _updateViews(updates: readonly { viewer: Viewer; next: Partial<{ left: number; top: number; zoom: number }> }[]): void {
    let changed = false;
    let dirtyFrom: number | null = null;
    const viewerIndices = new Map(this._layerManager.layers.map((layer, index) => [layer.viewer, index]));
    for (const { viewer, next } of updates) {
      const { left, top, zoom } = viewer;
      changed = (Object.keys(next) as (keyof typeof next)[]).some((key) => viewer[key] !== next[key]) || changed;
      if (next.left !== undefined) viewer.left = next.left;
      if (next.top !== undefined) viewer.top = next.top;
      if (next.zoom !== undefined) viewer.zoom = next.zoom;
      if (viewer.left !== left || viewer.top !== top || viewer.zoom !== zoom) {
        const index = viewerIndices.get(viewer);
        if (index !== undefined) dirtyFrom = dirtyFrom === null ? index : Math.min(dirtyFrom, index);
      }
    }
    this._finishViewUpdate(changed, dirtyFrom);
  }
  private _finishViewUpdate(changed: boolean, dirtyFrom: number | null): void {
    if (dirtyFrom !== null) this.invalidateFrom(dirtyFrom);
    if (changed) this._dispatchEvent('viewchange', 'view');
    this.requestRender();
  }

  resize(width = this.canvas.clientWidth, height = this.canvas.clientHeight) {
    // ResizeObserver can report a transient collapsed layout while surrounding UI changes.
    if (!(width > 0 && height > 0)) return;
    if (!this.renderer) throw new Error('N1Paper has not been initialized');
    this._compositor.invalidateOutput();
    this.renderer.resize(width, height); this._layerManager.layers.forEach((layer: Layer) => layer.resize(width, height)); this._compositor.invalidateResizeFrom(0); this.requestRender();
  }

  /**
   * Replaces the current Paper with a fresh one and invalidates its old Layer handles.
   * Returns synchronously when layers are omitted; otherwise await the returned
   * Promise before using or exporting the new Paper. Invalid options throw
   * synchronously; a failed asynchronous build rejects without replacing the old
   * contents or handles, and emits no replacement notifications.
   * Shader compilation diagnostics preserve the source with fallback rendering
   * and do not reject the build. Success emits content/view changes with source 'new'.
   * @see N1Paper for operations allowed while replacement is pending.
   */
  newPaper(options: NewPaperOptions = {}): void | Promise<void> {
    this._assertIdle();
    const fresh = copyNewPaperOptions(options);
    // A plain collection is still replaced synchronously; a described one has
    // to compile every Layer it names before it can be adopted.
    if (fresh.layers === undefined) {
      const manager = new LayerManager<Layer>(() => this._createLayer());
      const replacement = this._beginReplacement(() => manager.destroy());
      try {
        this._createDefaultLayers(manager);
        this._adoptLayerManager(manager, replacement);
        this.requestRender(); this._dispatchEvent('contentchange', 'new'); this._dispatchEvent('viewchange', 'new');
      } finally {
        this._finishReplacement(replacement);
      }
      return;
    }
    return this._replaceLayersFromOptions(fresh);
  }

  /** Current Layers whose persisted shader is rendered through the default fallback pipeline. */
  getShaderFallbackLayers(): readonly PaperLayer[] {
    return this._getPaperLayers().filter((layer) => layer.getBrushMaterial().isUsingFallbackPipeline());
  }

  exportPaperFile() {
    this._assertIdle();
    let changed = false;
    const layers = this._layerManager.entries.map(({ id, layer, enabled }) => {
      changed = Boolean(layer.commitInteraction?.()) || changed;
      return { id, file: layer.exportLayerFile(), enabled };
    });
    if (changed) this._dispatchEvent('contentchange', 'commit');
    return encodePaperFile({ layers, activeLayerId: this._layerManager.activeId });
  }

  /**
   * Imports a PAPER file, replacing the current contents only after the whole
   * file is ready. A rejected import preserves the old contents and Layer handles
   * and emits no replacement notifications. Invalid saved parameters are ignored
   * or use declared defaults and are reported in the import result. Shader
   * compilation diagnostics keep the stored source with fallback rendering and
   * do not reject the import.
   * Success invalidates old handles and emits a content change with source 'load';
   * a view change with the same source is emitted only when the view changes.
   * @see N1Paper for operations allowed while replacement is pending.
   */
  async importPaperFile(input: unknown): Promise<PaperImportResult> {
    this._assertIdle();
    const { layers, activeLayerId } = decodePaperFile(input);
    const candidates: { id: LayerId; layer: Layer; enabled: boolean }[] = [];
    const shaderVersionWarnings: PaperShaderVersionWarning[] = [];
    const shaderParameterWarnings: PaperShaderParameterWarning[] = [];
    const replacement = this._beginReplacement(() => {
      for (const { layer } of candidates.splice(0).reverse()) {
        try { layer.destroy(); } catch (error) { console.error('Failed to release Paper candidate Layer', error); }
      }
    });
    try {
      for (const { id, file, enabled } of layers) {
        this._assertReplacement(replacement);
        const layer = this._createLayer();
        candidates.push({ id, layer, enabled });
        const result: LayerImportResult = await layer.importLayerFile(file);
        this._assertReplacement(replacement);
        for (const warning of result.shaderParameterWarnings) {
          shaderParameterWarnings.push(Object.freeze({ ...warning, layerId: id }));
        }
        if (result.shaderVersionWarning) {
          shaderVersionWarnings.push(Object.freeze({
            layerId: id,
            fileShaderApiVersion: result.shaderVersionWarning.fileShaderApiVersion,
            materialShaderApiVersion: result.shaderVersionWarning.materialShaderApiVersion,
          }));
        }
      }
      const nextManager = LayerManager.fromEntries(
        () => this._createLayer(),
        candidates,
        activeLayerId ?? this._layerManager.activeId,
      );
      replacement.releaseCandidates = () => nextManager.destroy();
      const previousManager = this._layerManager;
      const previousLayersById = new Map(previousManager.entries.map(({ id, layer }) => [id, layer]));
      const viewChanged = previousManager.activeId !== nextManager.activeId || candidates.some(({ id, layer }) => {
        const previousLayer = previousLayersById.get(id);
        return !previousLayer || !Viewer.isEqual(layer.viewer, previousLayer.viewer);
      });
      this._adoptLayerManager(nextManager, replacement);
      this.requestRender(); this._dispatchEvent('contentchange', 'load');
      if (viewChanged) this._dispatchEvent('viewchange', 'load');
      return Object.freeze({
        shaderVersionWarnings: Object.freeze(shaderVersionWarnings),
        shaderParameterWarnings: Object.freeze(shaderParameterWarnings),
      });
    } finally {
      this._finishReplacement(replacement);
    }
  }

  /**
   * Updates transient input in canvas rendering pixels. Legal during strokes or
   * document replacement; this does not modify or persist document contents.
   * Only committed, enabled pointer-dependent shaders request an ordinary frame.
   */
  setPointerState(state: N1PointerState): void {
    this._assertNotDestroyed();
    const next = normalizePointerState(state);
    const previous = this._pointerState;
    if (next.x === previous.x && next.y === previous.y
      && next.device === previous.device && next.action === previous.action
      && next.toolType === previous.toolType && next.toolSize === previous.toolSize) return;
    this._pointerState = next;
    if (this._compositor.invalidatePointer()) this.requestRender();
  }

  /**
   * Ends tracking by clearing the action and tool intent, retaining the last
   * position and device. A cleared snapshot carries no tool, so a Shader that
   * only reads the tool has nothing to act on.
   */
  clearPointerState(): void {
    this._assertNotDestroyed();
    const previous = this._pointerState;
    if (previous.action === POINTER_ACTION_NONE && previous.toolType === TOOL_NONE) return;
    this.setPointerState({
      ...previous, action: POINTER_ACTION_NONE, toolType: TOOL_NONE, toolSize: 0,
    });
  }

  requestRender() {
    if (this.destroyed || this._deviceLostInfo) return;
    this._renderScheduler.requestFrame();
  }
  /**
   * Copies the last valid, submitted viewport without rendering or waiting for a
   * new frame. Dirty editor state can therefore still yield the previous image.
   * Resolves to an independently owned bitmap; the caller must close() it.
   * Rejects when no output is available, during replacement, or after device loss
   * or destruction. The GPU copy is submitted before this method returns.
   */
  captureImage(): Promise<ImageBitmap> {
    try {
      this._assertReady();
      this._assertNoReplacement();
      if (this._deviceLostInfo) throw new Error('WebGPU device has been lost');
      const output = this._compositor.getOutput();
      if (!output) throw new Error('No valid rendered Paper frame is available');
      return this.renderer!.captureImage(output.texture, output.width, output.height);
    } catch (error) { return Promise.reject(error); }
  }
  _renderOnce(rafTimestamp: number, _reason: RenderFrameReason) {
    if (this.destroyed || this._deviceLostInfo || !this.renderer || this._replacement) return;
    const realTimeUs = Date.now() * 1000;
    try {
      this._syncContinuousRenderSource(realTimeUs);
      const hadPendingStableFrame = this._compositor.hasPendingStableFrame;
      const animationTimeUs = this._getAnimationTime(rafTimestamp);
      const encodeTime = (timeUs: number): [number, number] => [timeUs >>> 0, Math.floor(timeUs / 0x1_0000_0000) >>> 0];
      const result = this._compositor.render(encodeTime(realTimeUs), encodeTime(animationTimeUs),
        this._layerManager.activeIndex, this._getEffectiveAnimationRate(), this._pointerState);
      if (result === 'incomplete') {
        this._syncContinuousRenderSource(realTimeUs);
        this._requestPendingStableFrame();
        const error = new Error('Paper frame composition did not complete');
        this._logRenderFailure(error, realTimeUs, 'incomplete');
        this._notifyListeners({ type: 'rendererror', source: 'renderer', error });
      }
      if (result === 'rendered') {
        const clock = this._animationClock;
        this._syncContinuousRenderSource(realTimeUs);
        if (hadPendingStableFrame && !this._compositor.hasPendingStableFrame) {
          this._logAnimation('stable_frame_submitted', {}, realTimeUs);
        }
        if (this._renderFailureCount > 0) {
          this._logAnimation('render_recovered', { failures: this._renderFailureCount }, realTimeUs);
          this._renderFailureCount = 0;
        }
        if (this._canPlayAnimation() && clock.startedAt === null) clock.startedAt = rafTimestamp;
        this._notifyListeners({ type: 'frame', source: 'renderer', realTimeUs, animationTimeUs });
      }
    } catch (error) {
      this._compositor.invalidateOutput();
      this._syncContinuousRenderSource(realTimeUs);
      this._requestPendingStableFrame();
      this._logRenderFailure(error, realTimeUs, 'exception');
      this._notifyListeners({ type: 'rendererror', source: 'renderer', error });
      throw error;
    }
  }
  private _requireViewer(): Viewer { return this._activeRuntimeLayer().viewer; }

  private _assertNotDestroyed(): void {
    if (this.destroyed) throw new Error('N1Paper has been destroyed');
  }
  private _assertNoReplacement(): void {
    if (this._replacement) throw new Error('Cannot change editor state while a Paper replacement is in progress');
  }
  private _assertReady(): void {
    this._assertNotDestroyed();
    if (!this.renderer || !this.wasmModule || !this._layerManager.activeLayer) throw new Error('N1Paper has not been initialized');
  }
  _assertIdle() {
    this._assertReady();
    this._assertNoReplacement();
    if (this.isStrokeActive) throw new Error('Cannot change editor state while a stroke is active');
  }
  /**
   * Releases resources and invalidates Layer handles. An in-flight replacement
   * cannot commit after destruction and its Promise rejects. Safe to call again.
   */
  destroy() {
    if (this.destroyed) return;
    // End a stroke while its Layer is still usable, then prevent reentrant work.
    try { if (this.isStrokeActive) this.cancelStroke(); }
    finally {
      this.destroyed = true;
      this._document?.removeEventListener('visibilitychange', this._visibilityChanged);
      this._compositor.invalidateOutput();
      this._renderScheduler.stop();
      const hadSource = this._continuousRenderSource !== null;
      this._continuousRenderSource?.release();
      this._continuousRenderSource = null;
      if (hadSource) this._logAnimation('source_stopped', { reason: 'destroyed' });
      if (this._replacement) this._finishReplacement(this._replacement);
      for (const id of this._paperLayers.keys()) this._invalidatePaperLayer(id);
      this._paperLayers.clear(); this._paperLayerStates.clear();
      try { this._layerManager.destroy(); }
      finally { this.renderer?.destroy(); }
    }
  }
}
