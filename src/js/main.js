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

class App {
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
        this.activeTool = 'brush';

        // Bidirectional mapping table
        this._brushToLayerMap = new Map();
        this._layerToLastBrushMap = new Map();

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
            const layer0 = new Layer(this.renderer, this.renderer.device, this.renderer.context, this.wasmModule);
            const layer1 = new Layer(this.renderer, this.renderer.device, this.renderer.context, this.wasmModule);
            this.layers.push(layer0, layer1);
            this.activeLayerIndex = 0;

            // 初始化画笔预设及层级映射
            const brush0 = new Brush({ name: 'Black Brush (Layer 1)', baseWidth: 0.005, color: hexToU32RGBA('#000000') });
            const brush1 = new Brush({ name: 'Red Brush (Layer 2)', baseWidth: 0.010, color: hexToU32RGBA('#FF0000') });
            this.brushes.push(brush0, brush1);

            this._brushToLayerMap.set(0, 0); // Red Brush -> Layer 0
            this._brushToLayerMap.set(1, 1); // Yellow Brush -> Layer 1

            this._layerToLastBrushMap.set(0, 0); // Layer 0 defaults to Brush 0
            this._layerToLastBrushMap.set(1, 1); // Layer 1 defaults to Brush 1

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
            console.log('App initialized successfully');
            this.inited = true
        } catch (error) {
            console.error('Failed to initialize triangle app:', error);
            this.showError(error.message);
        }
    }

    async loadWasmModule() {
        try {
            const originWasmModule = await createWasmModule();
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
            console.log('WASM module loaded successfully, content=', this.wasmModule);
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
        if (this.activeLayer) {
            if (this.activeTool === 'eraser') {
                this.activeLayer.eraseStrokes(x, y, 0.02);
            } else if (this.activeBrush) {
                this.activeLayer.strokeStart(x, y, pressure, tilt, ori, time, this.activeBrush);
            }
            this.requestRenderOnce();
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
        if (this.activeLayer) {
            if (this.activeTool === 'eraser') {
                this.activeLayer.eraseStrokes(x, y, 0.02);
            } else if (this.activeBrush) {
                this.activeLayer.strokeDrawing(x, y, pressure, tilt, ori, time, this.activeBrush);
            }
            this.requestRenderOnce();
        }
    }

    /**
     * Ends the current stroke.
     */
    strokeEnd() {
        if (this.activeLayer) {
            if (this.activeTool === 'eraser') {
                this.activeLayer.eraseEnd();
            } else {
                this.activeLayer.strokeEnd();
            }
            this.requestRenderOnce();
        }
    }

    /**
     * Cancels/discards the current stroke.
     */
    strokeCancel() {
        if (this.activeLayer) {
            if (this.activeTool === 'eraser') {
                this.activeLayer.eraseEnd();
            } else {
                this.activeLayer.strokeCancel();
            }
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
        viewer.zoom = viewer.zoom * zoomFactor;

        viewer.left = worldMouse[0] - x / viewer.zoom;
        viewer.top = worldMouse[1] - y / viewer.zoom;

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

        // Bidirectional update: update active brush when active layer changes
        const targetBrushIndex = this._layerToLastBrushMap.get(index);
        if (targetBrushIndex !== undefined && this.activeBrushIndex !== targetBrushIndex) {
            this.switchBrush(targetBrushIndex);
        }

        this.requestRenderOnce();
    }

    switchTool(tool) {
        if (tool === 'eraser') {
            this.activeTool = 'eraser';
            const eraserBtn = document.getElementById('eraser-btn');
            if (eraserBtn) eraserBtn.classList.add('active');
            for (let i = 0; i < this.brushes.length; i++) {
                const btn = document.getElementById(`brush-${i}-btn`);
                if (btn) btn.classList.remove('active');
            }
            
            // Fixedly activate the bottom layer (index 0)
            this.activeLayerIndex = 0;
            if (this._touchStateMachine) {
                this._touchStateMachine.reset();
            }
            for (let i = 0; i < this.layers.length; i++) {
                if (i === this.activeLayerIndex) {
                    this.layers[i].setOpacity(1.0);
                } else {
                    this.layers[i].setOpacity(0.5);
                }
            }
            this.requestRenderOnce();
        } else if (tool === 'brush') {
            this.activeTool = 'brush';
            const eraserBtn = document.getElementById('eraser-btn');
            if (eraserBtn) eraserBtn.classList.remove('active');
            for (let i = 0; i < this.brushes.length; i++) {
                const btn = document.getElementById(`brush-${i}-btn`);
                if (btn) {
                    if (i === this.activeBrushIndex) {
                        btn.classList.add('active');
                    } else {
                        btn.classList.remove('active');
                    }
                }
            }
        }
    }

    switchBrush(index) {
        if (index < 0 || index >= this.brushes.length) return;
        this.activeBrushIndex = index;
        console.log(`Switched to brush: ${this.brushes[index].name}`);

        // Get the layer bound to this brush
        const targetLayerIndex = this._brushToLayerMap.get(index);
        if (targetLayerIndex !== undefined) {
            // Update the last active brush record for this layer
            this._layerToLastBrushMap.set(targetLayerIndex, index);

            // If the active layer is not the target layer, switch it programmatically
            if (this.activeLayerIndex !== targetLayerIndex) {
                this.switchLayer(targetLayerIndex);
            }
        }

        this.switchTool('brush');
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

// 页面加载完成后初始化应用
let app;

document.addEventListener('DOMContentLoaded', async () => {
    app = new App();

    await app.init();

    // 初始化后手动resize下
    app.handleResize();

    const reloadBtn = document.getElementById('reload-btn');
    const resizeBtn = document.getElementById('resize-btn');

    if (reloadBtn) {
        reloadBtn.addEventListener('click', () => {
            app.reload();
        });
    }

    if (resizeBtn) {
        resizeBtn.addEventListener('click', () => {
            app.handleResize();
        });
    }

    const brush0Btn = document.getElementById('brush-0-btn');
    const brush1Btn = document.getElementById('brush-1-btn');

    if (brush0Btn) {
        brush0Btn.addEventListener('click', () => {
            app.switchBrush(0);
        });
    }

    if (brush1Btn) {
        brush1Btn.addEventListener('click', () => {
            app.switchBrush(1);
        });
    }

    const eraserBtn = document.getElementById('eraser-btn');
    if (eraserBtn) {
        eraserBtn.addEventListener('click', () => {
            app.switchTool('eraser');
        });
    }
});

// 导出给HTML使用
window.App = App;
