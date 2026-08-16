// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { WebGPURenderer } from './webgpu-renderer.js';
import { TouchManager } from './touch-manager.js';
import createWasmModule from "../wasm/wasm_core.js";
import { TouchStateMachine } from './touch/operation-state.js';
import { Layer } from './layer.js';
import { Viewer } from './viewer.js';
import { NoneTouchState } from './touch/none-touch-state.js';
import { DrawingTouchState } from './touch/drawing-touch-state.js';
import { Dragging1PointerTouchState } from './touch/dragging-1-pointer-touch-state.js';
import { Dragging2PointerTouchState } from './touch/dragging-2-pointer-touch-state.js';
import { Brush, hexToU32RGBA } from './brush.js';
import { shouldRequestRenderForStroke } from './render-scheduling.js';
import { decodePaperFile, encodePaperFile } from './paper-file/paper-file.js';

export class App {
    constructor() {
        /** @type WebGPURenderer */
        this.renderer = null;
        this.wasmModule = null;
        /**
         * @type HTMLCanvasElement
         */
        this.canvas = null;

        this.layers = [];
        this.activeLayerIndex = -1;

        this.brushes = [];
        this.activeBrushIndex = -1;

        // Brush to Layer mapping table
        this._brushToLayerMap = new Map();

        /** @type {Map<string, Set<Function>>} */
        this._eventListeners = new Map();

        /**
         * @type {Viewer?}
         * The viewer that can be mutated by touch/wheel operations.
         * Always points to the top layer's viewer.
         */
        this.mutableViewer = null;

        /**
         * @type {boolean}
         * Deduplication flag: ensures only one _renderOnce per animation frame.
         */
        this._renderOver = false;

        /**
         * @type {TouchStateMachine}
         */
        this._touchStateMachine = new TouchStateMachine({
            noneState: new NoneTouchState(this),
            drawingState: new DrawingTouchState(this),
            dragging1PointerTouchState: new Dragging1PointerTouchState(this),
            dragging2PointerTouchState: new Dragging2PointerTouchState(this),
            onStateChange: (oldState, newState, context) => {
                this.updateCursor(newState, context);
            }
        })

        this.inited = false
    }

    /**
     * Updates the canvas cursor centrally based on state and space key press.
     * @param {string} stateName
     * @param {object} [context]
     */
    updateCursor(stateName, context) {
        if (!this.drawingManager) return;
        const isSpace = context ? context.isSpacePressed : this.drawingManager.isSpacePressed;
        if (stateName === 'dragging_1_pointer' || stateName === 'dragging_2_pointer') {
            this.drawingManager.setCursor('grabbing');
        } else if (stateName === 'none') {
            this.drawingManager.setCursor(isSpace ? 'grab' : 'default');
        } else {
            this.drawingManager.setCursor('default');
        }
    }

    get activeLayer() {
        if (this.activeLayerIndex >= 0 && this.activeLayerIndex < this.layers.length) {
            return this.layers[this.activeLayerIndex];
        }
        return null;
    }

    get activeBrush() {
        if (this.activeBrushIndex >= 0 && this.activeBrushIndex < this.brushes.length) {
            return this.brushes[this.activeBrushIndex];
        }
        return null;
    }

    addEventListener(type, listener) {
        if (typeof listener !== 'function') return;
        let listeners = this._eventListeners.get(type);
        if (!listeners) {
            listeners = new Set();
            this._eventListeners.set(type, listeners);
        }
        listeners.add(listener);
    }

    removeEventListener(type, listener) {
        this._eventListeners.get(type)?.delete(listener);
    }

    _dispatchEvent(type) {
        const listeners = this._eventListeners.get(type);
        if (!listeners) return;

        for (const listener of [...listeners]) {
            try {
                const result = listener({ type });
                Promise.resolve(result).catch((error) => {
                    console.error(`Unhandled ${type} event listener rejection:`, error);
                });
            } catch (error) {
                console.error(`Unhandled ${type} event listener error:`, error);
            }
        }
    }

    updateMutableViewer({ left, top, zoom }) {
        const viewer = this.mutableViewer;
        if (!viewer) return false;

        const before = { left: viewer.left, top: viewer.top, zoom: viewer.zoom };
        if (zoom !== undefined) viewer.zoom = zoom;
        if (left !== undefined) viewer.left = typeof left === 'function' ? left(viewer) : left;
        if (top !== undefined) viewer.top = typeof top === 'function' ? top(viewer) : top;
        const changed = viewer.left !== before.left || viewer.top !== before.top || viewer.zoom !== before.zoom;
        if (changed) this._dispatchEvent('viewchange');
        return changed;
    }

    _createLayer() {
        return new Layer(this.renderer, this.renderer.device, this.renderer.context, this.wasmModule);
    }

    _applyLayerRuntimeState(layers, activeLayerIndex) {
        for (let i = 0; i < layers.length; i++) {
            layers[i].setOpacity(i === activeLayerIndex ? 1.0 : 0.5);
            if (layers[i].lastViewer && layers[i].viewer) {
                layers[i].lastViewer.copyFrom(layers[i].viewer);
            }
            layers[i].setNeedsRedraw(true);
        }
    }

    _hasActiveInteraction() {
        if (this._touchStateMachine._currentStateName !== 'none') return true;
        return this.layers.some((layer) =>
            layer._currentDrawingStrokeId !== null || layer._lastEraserPoint !== null);
    }

    /** Export the complete current two-layer PAPER file. */
    exportPaperFile() {
        if (this.layers.length !== 2) {
            throw new Error('The current App requires exactly two layers');
        }

        // Layer export is the persistence boundary: it commits drawing and
        // flushes erasing before any bytes are assembled.
        let contentChanged = false;
        for (const layer of this.layers) {
            contentChanged = Boolean(layer.commitInteraction?.()) || contentChanged;
        }
        const layerFiles = this.layers.map((layer) => layer.exportLayerFile());
        this._touchStateMachine.reset();
        if (contentChanged) this._dispatchEvent('contentchange');
        return encodePaperFile({ layerFiles });
    }

    /** Import a complete PAPER atomically into the current two-layer App. */
    importPaperFile(input) {
        if (this.layers.length !== 2) {
            throw new Error('The current App requires exactly two layers');
        }
        if (this._hasActiveInteraction()) {
            throw new Error('Cannot import a PAPER while an interaction is active');
        }

        // Decode the complete root and every nested LAYER before allocating
        // or swapping any application state.
        const { layerFiles } = decodePaperFile(input);
        if (layerFiles.length !== 2) {
            throw new RangeError('The current App accepts exactly two PAPER layers');
        }

        const candidates = [];
        const activeLayerIndex = this.activeLayerIndex >= 0 && this.activeLayerIndex < 2
            ? this.activeLayerIndex
            : 0;
        try {
            for (const layerFile of layerFiles) {
                const candidate = this._createLayer();
                candidates.push(candidate);
                candidate.importLayerFile(layerFile);
            }

            // Opacity is runtime state. Configure all fallible candidate GPU
            // writes before the live layer array is changed.
            this._applyLayerRuntimeState(candidates, activeLayerIndex);
        } catch (error) {
            for (const candidate of candidates.reverse()) {
                candidate.cleanup();
            }
            throw error;
        }

        const oldLayers = this.layers;
        const oldViewers = oldLayers.map((layer) => ({
            left: layer.viewer.left,
            top: layer.viewer.top,
            zoom: layer.viewer.zoom,
        }));
        this.layers = candidates;
        this.activeLayerIndex = activeLayerIndex;
        this.mutableViewer = this.layers[1].viewer;
        this._touchStateMachine.reset();
        this.requestRenderOnce();
        this.updateUndoRedoButtons();

        for (const layer of oldLayers) {
            layer.cleanup();
        }
        this._dispatchEvent('contentchange');
        if (this.layers.some((layer, index) => {
            const previous = oldViewers[index];
            return layer.viewer.left !== previous.left ||
                layer.viewer.top !== previous.top ||
                layer.viewer.zoom !== previous.zoom;
        })) {
            this._dispatchEvent('viewchange');
        }
    }

    async init() {
        try {
            // 获取canvas元素
            this.canvas = document.getElementById('webgpu-canvas');
            if (!this.canvas) {
                throw new Error('Canvas element not found');
            }

            this.resizeObserver = new ResizeObserver(entries => {
                for (let entry of entries) {
                    if (entry.target === this.canvas) {
                        this.handleResize();
                    }
                }
            });
            this.resizeObserver.observe(this.canvas);

            // 初始化WebGPU渲染器
            this.renderer = new WebGPURenderer(this.canvas);
            await this.renderer.init();

            // 加载WASM模块
            await this.loadWasmModule();

            // 初始化2个图层
            const layer0 = this._createLayer();
            const layer1 = this._createLayer();
            this.layers.push(layer0, layer1);
            this.activeLayerIndex = 0;

            // 初始化画笔预设及层级映射
            const brush0 = new Brush({ name: 'Black Brush (Layer 1)', baseWidth: 0.005, color: hexToU32RGBA('#000000') });
            const brush1 = new Brush({ name: 'Red Brush (Layer 2)', baseWidth: 0.010, color: hexToU32RGBA('#FF0000') });
            const eraserBrush = new Brush({ name: 'Eraser', baseWidth: 0.02, type: 'eraser' });
            const eraserBrush2 = new Brush({ name: 'Eraser 2', baseWidth: 0.02, type: 'eraser' });
            this.brushes.push(brush0, brush1, eraserBrush, eraserBrush2);

            this._brushToLayerMap.set(0, 0); // Black Brush -> Layer 0
            this._brushToLayerMap.set(1, 1); // Red Brush -> Layer 1
            this._brushToLayerMap.set(2, 0); // Eraser -> Layer 0 (Bottom layer)
            this._brushToLayerMap.set(3, 1); // Eraser 2 -> Layer 1 (Upper layer)

            this.activeBrushIndex = 0;

            // 初始设置非激活层的透明度为 0.5
            layer0.setOpacity(1.0);
            layer1.setOpacity(0.5);

            // mutableViewer 始终指向顶层图层 (layer1) 的 viewer，只有它可被操作
            this.mutableViewer = layer1.viewer;

            this.drawingManager = new TouchManager(this.canvas);
            this.drawingManager.addEventListener((evtName, evt) => {
                if (evtName === 'wheel') {
                    this.handleWheel(evt);
                } else {
                    this._touchStateMachine.dispatch(evtName, evt, {
                        isSpacePressed: this.drawingManager.isSpacePressed
                    });
                }
            });
            this.requestRenderOnce();
            console.info(`App initialized successfully (v${this.version})`);
            this.inited = true
        } catch (error) {
            console.error('Failed to initialize triangle app:', error);
            this.showError(error.message);
        }
    }

    async loadWasmModule() {
        try {
            const originWasmModule = await createWasmModule({
                locateFile: () => '/wasm/wasm_core.wasm'
            });
            this.wasmModule = {
                instance: {
                    // Proxy动态代理，以支持非下划线开头调用WASM里的C方法
                    exports: new Proxy(originWasmModule, {
                        get(target, prop) {
                            const interName = `_${prop}`
                            if (interName in target) {
                                return target[interName]
                            }
                            return target[prop]
                        }
                    })
                }
            };
            const wasmVersion = originWasmModule.UTF8ToString(originWasmModule._sd_get_version());
            this.version = wasmVersion;
            console.info(`WASM module loaded successfully (v${wasmVersion})`);
        } catch (error) {
            throw new Error(`Failed to load WASM module: ${error.message}`);
        }
    }

    /**
     * Starts a new stroke.
     * @param {number} x Normalized X coordinate [0, 1].
     * @param {number} y Normalized Y coordinate [0, 1].
     * @param {number} pressure Pressure value.
     * @param {number} tilt Tilt value.
     * @param {number} ori Orientation value.
     * @param {number} time Timestamp value.
     */
    strokeStart(x, y, pressure, tilt, ori, time) {
        if (this.activeLayer && this.activeBrush) {
            this.activeLayer.strokeStart(x, y, pressure, tilt, ori, time, this.activeBrush);
            this._requestRenderAfterStrokeInput();
        }
    }

    /**
     * Adds a point to the current stroke.
     * @param {number} x Normalized X coordinate [0, 1].
     * @param {number} y Normalized Y coordinate [0, 1].
     * @param {number} pressure Pressure value.
     * @param {number} tilt Tilt value.
     * @param {number} ori Orientation value.
     * @param {number} time Timestamp value.
     */
    strokeDrawing(x, y, pressure, tilt, ori, time) {
        if (this.activeLayer && this.activeBrush) {
            this.activeLayer.strokeDrawing(x, y, pressure, tilt, ori, time, this.activeBrush);
            this._requestRenderAfterStrokeInput();
        }
    }

    /**
     * Ends the current stroke.
     */
    strokeEnd() {
        if (this.activeLayer && this.activeBrush) {
            const contentChanged = this.activeLayer.strokeEnd(this.activeBrush);
            this._requestRenderAfterStrokeInput();
            this.updateUndoRedoButtons();
            if (contentChanged) this._dispatchEvent('contentchange');
        }
    }

    /**
     * Cancels/discards the current stroke.
     */
    strokeCancel() {
        if (this.activeLayer && this.activeBrush) {
            const contentChanged = this.activeLayer.strokeCancel(this.activeBrush);
            this._requestRenderAfterStrokeInput();
            if (contentChanged) this._dispatchEvent('contentchange');
        }
    }

    _requestRenderAfterStrokeInput() {
        if (shouldRequestRenderForStroke(this.activeBrush, this.activeLayer)) {
            this.requestRenderOnce();
        }
    }

    _renderOnce() {
        console.debug('render once');
        if (!this.inited) return

        let needsClear = false;
        for (const layer of this.layers) {
            // Viewer.isEqual returns true if NOT equal
            if (Viewer.isEqual(layer.viewer, layer.lastViewer)) {
                needsClear = true;
                layer.lastViewer.copyFrom(layer.viewer);
            }
        }

        this.renderer.beginFrame(needsClear);

        for (const layer of this.layers) {
            const clearLayer = needsClear || layer.getNeedsRedraw();
            layer.render(clearLayer);
            layer.setNeedsRedraw(false);
        }

        // 合成所有图层到 Canvas
        this.renderer.compositeLayers(this.layers);

        this.renderer.endFrame(null);
    }

    requestRenderOnce() {
        if (this._renderOver) return;
        this._renderOver = true;
        requestAnimationFrame(() => {
            this._renderOnce();
            this._renderOver = false;
        });
    }

    /**
     * Handles mouse wheel and trackpad pinch zooming.
     * @param {WheelEvent} event
     */
    handleWheel(event) {
        const viewer = this.mutableViewer;
        if (!viewer) return;

        // Ignore wheel zooming while actively drawing to prevent stroke distortion
        if (this._touchStateMachine._currentStateName === 'drawing') {
            return;
        }

        const rect = this.canvas.getBoundingClientRect();
        const x = event.offsetX / rect.width;
        const y = -event.offsetY / rect.width;

        const worldMouse = [x, y];
        viewer.viewToWorld(worldMouse);

        // Smooth zoom factor based on deltaY (works beautifully for trackpad pinch too!)
        const zoomFactor = Math.pow(0.999, event.deltaY);
        this.updateMutableViewer({
            zoom: viewer.zoom * zoomFactor,
            left: (updatedViewer) => worldMouse[0] - x / updatedViewer.zoom,
            top: (updatedViewer) => worldMouse[1] - y / updatedViewer.zoom,
        });

        this.requestRenderOnce();
    }

    _renderLoop() {
        this._renderOnce();

        // 继续渲染循环
        requestAnimationFrame(() => this._renderLoop());
    }

    beginRender() {
        requestAnimationFrame(() => this._renderLoop());
    }

    showError(message) {
        const errorDiv = document.getElementById('error-message');
        if (errorDiv) {
            errorDiv.textContent = message;
            errorDiv.style.display = 'block';
        }
    }

    clearError() {
        const errorDiv = document.getElementById('error-message');
        if (errorDiv) {
            errorDiv.textContent = '';
            errorDiv.style.display = 'none';
        }
    }

    handleResize() {
        if (this.canvas && this.renderer) {
            // canvas 元素的实际显示尺寸
            const displayWidth = this.canvas.clientWidth;
            const displayHeight = this.canvas.clientHeight;
            this.renderer.resize(displayWidth, displayHeight);
            for (const layer of this.layers) {
                layer.resize(displayWidth, displayHeight);
            }
            this.requestRenderOnce();
        }
    }

    switchLayer(index) {
        if (index < 0 || index >= this.layers.length) return;
        this.activeLayerIndex = index;

        // 重置触摸状态机以避免状态残留混乱
        if (this._touchStateMachine) {
            this._touchStateMachine.reset();
        }

        // 遍历所有图层并设置透明度（激活层 1.0，非激活层 0.5）
        for (let i = 0; i < this.layers.length; i++) {
            if (i === this.activeLayerIndex) {
                this.layers[i].setOpacity(1.0);
            } else {
                this.layers[i].setOpacity(0.5);
            }
        }

        this.requestRenderOnce();
        this.updateUndoRedoButtons();
    }

    undo() {
        if (this.activeLayer) {
            const contentChanged = this.activeLayer.undo();
            this.requestRenderOnce();
            if (contentChanged) this._dispatchEvent('contentchange');
        }
        this.updateUndoRedoButtons();
    }

    redo() {
        if (this.activeLayer) {
            const contentChanged = this.activeLayer.redo();
            this.requestRenderOnce();
            if (contentChanged) this._dispatchEvent('contentchange');
        }
        this.updateUndoRedoButtons();
    }

    updateUndoRedoButtons() {
        const undoBtn = document.getElementById('undo-btn');
        const redoBtn = document.getElementById('redo-btn');
        const exports = this.activeLayer?.wasmModule?.instance?.exports;
        const ctx = this.activeLayer?._wasmCtx;

        const canUndo = Boolean(ctx && exports?.sd_timeline_can_undo?.(ctx));
        const canRedo = Boolean(ctx && exports?.sd_timeline_can_redo?.(ctx));

        if (undoBtn) undoBtn.disabled = !canUndo;
        if (redoBtn) redoBtn.disabled = !canRedo;
    }

    switchBrush(index) {
        if (index < 0 || index >= this.brushes.length) return;

        // 橡皮擦已经激活，二次点击触发清空逻辑
        const isEraser = this.brushes[index].type === 'eraser';
        if (isEraser && this.activeBrushIndex === index) {
            if (confirm('是否清空对应图层的画布内容？')) {
                const targetLayerIndex = this._brushToLayerMap.get(index);
                if (targetLayerIndex !== undefined && this.layers[targetLayerIndex]) {
                    // TODO: Dispatch contentchange here after clear's change semantics are defined.
                    this.layers[targetLayerIndex].clear();
                    this.requestRenderOnce();
                    this.updateUndoRedoButtons();
                }
            }
            return;
        }

        this.activeBrushIndex = index;
        console.log(`Switched to brush: ${this.brushes[index].name}`);

        // Get the layer bound to this brush
        const targetLayerIndex = this._brushToLayerMap.get(index);
        if (targetLayerIndex !== undefined) {
            // If the active layer is not the target layer, switch it programmatically
            if (this.activeLayerIndex !== targetLayerIndex) {
                this.switchLayer(targetLayerIndex);
            }
        }

        // Update toolbar brush buttons active status styles
        const btnIds = ['brush-0-btn', 'brush-1-btn', 'eraser-btn', 'eraser-2-btn'];
        for (let i = 0; i < this.brushes.length; i++) {
            const btn = document.getElementById(btnIds[i]);
            if (btn) {
                if (i === this.activeBrushIndex) {
                    btn.classList.add('active');
                } else {
                    btn.classList.remove('active');
                }
            }
        }
    }

    reload() {
        console.log('重新加载应用...');
        this.cleanup();
        this.init();
    }

    cleanup() {
        for (const layer of this.layers) {
            layer.cleanup();
        }
        this.layers = [];
        this.activeLayerIndex = -1;
        this.mutableViewer = null;

        if (this.renderer) {
            this.renderer.cleanup();
        }
    }
}
