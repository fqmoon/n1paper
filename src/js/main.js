import { WebGPURenderer } from './webgpu-renderer.js';
import { TouchManager } from './touch-manager.js';
import createWasmModule from "../wasm/wasm_core.js";
import { TouchState, TouchStateMachine } from './operation-state.js';
import { TouchPoint } from './touch-manager.js'
import { Layer } from './layer.js';
import { Viewer } from './viewer.js';

const EPSILON = 1e-6;

class NoneTouchState extends TouchState {
    /**
     * @param {App} app 
     */
    constructor(app) {
        super();
        this._app = app
    }

    onEntry(event) {
        console.log('Entering NoneTouchState');
    }

    onExit(event) {
        console.log('Exiting NoneTouchState');
    }
}

class DrawingTouchState extends TouchState {
    /**
     * @param {App} app 
     */
    constructor(app) {
        super();
        this._app = app
    }

    onEntry(event) {
        console.log('Entering DrawingTouchState');
        if (event && event.length === 1) {
            const { x, y, pressure, tilt, ori, time } = event[0];
            this._app.strokeStart(x, y, pressure, tilt, ori, time);
        } else {
            console.warn("DrawingTouchState entered without a single touch point.");
        }
    }

    onExit(event) {
        console.log('Exiting DrawingTouchState');
        this._app.strokeEnd();
    }

    /**
     * @param {TouchPoint[]} event 
     */
    onTouch(event) {
        if (!(event && event.length === 1))
            return;

        const pointer = event[0];
        if (pointer.type !== 'pointermove') {
            return
        }

        const { x, y, pressure, tilt, ori, time } = pointer;
        this._app.strokeDrawing(x, y, pressure, tilt, ori, time);
    }
}

class Dragging1PointerTouchState extends TouchState {
    /**
     * @param {App} app 
     */
    constructor(app) {
        super();
        this._app = app;
        this._lstPoint = null;
    }

    onEntry(event) {
        console.log('Entering Dragging1PointerTouchState');
        if (event && event.length > 0) {
            this._lstPoint = [event[0].x, event[0].y];
        }
    }

    onExit(event) {
        console.log('Exiting Dragging1PointerTouchState');
        this._lstPoint = null;
    }

    /**
     * @param {TouchPoint[]} event 
     */
    onTouch(event) {
        if (!(event && event.length >= 1)) return;

        const pointer = event[0];
        if (pointer.type !== 'pointermove') return;

        const viewer = this._app.mutableViewer;
        if (!viewer || !this._lstPoint) return;

        const dx = pointer.x - this._lstPoint[0];
        const dy = pointer.y - this._lstPoint[1];

        viewer.left -= dx / viewer.zoom;
        viewer.top -= dy / viewer.zoom;

        this._lstPoint = [pointer.x, pointer.y];
        this._app.requestRenderOnce();
    }
}

class Dragging2PointerTouchState extends TouchState {
    /**
     * @param {App} app 
     */
    constructor(app) {
        super();
        this._app = app

        this._working = false;
        this._lstCenter = null;
        this._lstSpan = 0.0
    }

    /**
     * @param {TouchPoint[]} event 
     */
    onEntry(event) {
        console.log('Entering Dragging2PointerTouchState');
        if (!event || event.length === 0) {
            console.warn("Dragging2PointerTouchState entered without any touch points.");
            return;
        }

        this._lstCenter = this._getCenter(event)
        this._lstSpan = this._getSpan(event, this._lstCenter)
        this._working = true;
    }

    /**
     * @param {TouchPoint[]} event 
     */
    onExit(event) {
        console.log('Exiting Dragging2PointerTouchState');

        /**
         * @type {[number,number]?}
         */
        this._lstCenter = null
        this._lstSpan = 0.0
        this._working = false;
    }

    /**
     * @param {TouchPoint[]} event 
     */
    onTouch(event) {
        if (!(event && event.length >= 1))
            return;

        if (!this._working) {
            console.warn("Dragging2PointerTouchState onTouch called but not working.");
            return;
        }

        const pointer = event[0];
        if (pointer.type !== 'pointermove') {
            console.warn("Dragging2PointerTouchState onTouch called with non-pointermove event");
            return;
        }

        if (!this._lstCenter) {
            console.warn("Dragging2PointerTouchState onTouch called but _lstCenter is null.");
            return;
        }

        const center = this._getCenter(event);
        const span = this._getSpan(event, center);

        if (span < EPSILON) {
            return;
        }

        const viewer = this._app.mutableViewer;
        if (!viewer) return;

        let worldCenter = [...this._lstCenter]
        viewer.viewToWorld(worldCenter);

        viewer.zoom = viewer.zoom * (span / this._lstSpan);
        viewer.left = worldCenter[0] - center[0] / viewer.zoom;
        viewer.top = worldCenter[1] - center[1] / viewer.zoom;

        this._lstCenter = center;
        this._lstSpan = span;

        this._app.requestRenderOnce();
    }

    /**
     * @param {TouchPoint[]} points
     * @returns {[number,number]?}
     */
    _getCenter(points) {
        if (!points || points.length === 0) {
            return null;
        }
        const sum = points.reduce((acc, tp) => {
            return [acc[0] + tp.x, acc[1] + tp.y];
        }, [0.0, 0.0]);
        return [sum[0] / points.length, sum[1] / points.length];
    }

    /**
     * @param {TouchPoint[]} points
     * @param {[number,number]} center
     * @returns {number}
     */
    _getSpan(points, center) {
        if (!points || points.length === 0 || !center) {
            return 0.0
        }
        console.assert(center.length == 2, "center wrong size")

        const sum = points.reduce((acc, tp) => {
            return acc + Math.sqrt(Math.pow(tp.x - center[0], 2) + Math.pow(tp.y - center[1], 2));
        }, 0.0);
        return sum / points.length * 2.0;
    }
}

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
            this.activeLayer.strokeStart(x, y, pressure, tilt, ori, time);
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
            this.activeLayer.strokeDrawing(x, y, pressure, tilt, ori, time);
            this.requestRenderOnce();
        }
    }

    /**
     * Ends the current stroke.
     */
    strokeEnd() {
        if (this.activeLayer) {
            this.activeLayer.strokeEnd();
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
            layer.render(needsClear);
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

        // 更新工具栏按钮样式
        for (let i = 0; i < this.layers.length; i++) {
            const btn = document.getElementById(`layer-${i}-btn`);
            if (btn) {
                if (i === this.activeLayerIndex) {
                    btn.classList.add('active');
                } else {
                    btn.classList.remove('active');
                }
            }
        }

        this.requestRenderOnce();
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

    const layer0Btn = document.getElementById('layer-0-btn');
    const layer1Btn = document.getElementById('layer-1-btn');

    if (layer0Btn) {
        layer0Btn.addEventListener('click', () => {
            app.switchLayer(0);
        });
    }

    if (layer1Btn) {
        layer1Btn.addEventListener('click', () => {
            app.switchLayer(1);
        });
    }
});

// 导出给HTML使用
window.App = App;
