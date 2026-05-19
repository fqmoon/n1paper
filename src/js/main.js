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
            const { x, y, pressure, tilt, ori } = event[0];
            this._app.strokeStart(x, y, pressure, tilt, ori);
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

        const { x, y, pressure, tilt, ori } = pointer;
        this._app.strokeDrawing(x, y, pressure, tilt, ori);
    }
}

class Dragging1PointerTouchState extends TouchState {
    /**
     * @param {App} app 
     */
    constructor(app) {
        super();
        this._app = app
    }

    onEntry(event) {
        console.log('Entering Dragging1PointerTouchState');
        // TODO: Implement dragging logic for 1 pointer
    }

    onExit(event) {
        console.log('Exiting Dragging1PointerTouchState');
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

        const viewer = this._app.viewer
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
         * @type {TouchStateMachine}
         */
        this._touchStateMachine = new TouchStateMachine({
            noneState: new NoneTouchState(this),
            drawingState: new DrawingTouchState(this),
            dragging1PointerTouchState: new Dragging1PointerTouchState(this),
            dragging2PointerTouchState: new Dragging2PointerTouchState(this),
        })

        this.inited = false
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

            const initialLayer = new Layer(this.renderer, this.renderer.device, this.renderer.context, this.wasmModule);
            this.layers.push(initialLayer);
            this.activeLayerIndex = 0;

            this.drawingManager = new TouchManager(this.canvas);
            this.drawingManager.addEventListener((evtName, evt) => {
                this._touchStateMachine.dispatch(evtName, evt)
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
     */
    strokeStart(x, y, pressure, tilt, ori) {
        if (this.activeLayer) {
            this.activeLayer.strokeStart(x, y, pressure, tilt, ori);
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
     */
    strokeDrawing(x, y, pressure, tilt, ori) {
        if (this.activeLayer) {
            this.activeLayer.strokeDrawing(x, y, pressure, tilt, ori);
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

    get viewer() {
        return this.activeLayer ? this.activeLayer.viewer : null;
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
            layer.render();
        }

        this.renderer.endFrame();
    }

    requestRenderOnce() {
        requestAnimationFrame(() => this._renderOnce());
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
            this.requestRenderOnce();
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
});

// 导出给HTML使用
window.App = App;