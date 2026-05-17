import { WebGPURenderer } from './webgpu-renderer.js';
import { RenderContext } from './render-context.js';
import { TouchManager } from './touch-manager.js'; // Import the new class
import createWasmModule from "../wasm/wasm_core.js";
import { Viewer } from './viewer.js';
import { TouchState, TouchStateMachine } from './operation-state.js';
import { TouchPoint } from './touch-manager.js'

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
        let worldCenter = [...this._lstCenter]
        viewer.viewToWorld(worldCenter);

        viewer.scaling = viewer.scaling * (this._lstSpan / span);
        viewer.left = worldCenter[0] - center[0] * viewer.scaling;
        viewer.top = worldCenter[1] - center[1] * viewer.scaling;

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
        this._viewer = new Viewer();
        this._lastViewer = new Viewer();
        this.wasmModule = null;
        /**
         * @type HTMLCanvasElement
         */
        this.canvas = null;

        this._wasmCtx = null;
        // 后期JS端对context二次封装更合理
        this._wasmDrawingCtx = null;

        this._curRenderType = 'history'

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

            // 创建渲染上下文（WASM内存引用会在需要时动态获取）
            this.renderContext = new RenderContext(
                this.renderer,
                this.renderer.device,
                this.renderer.context,
                this.wasmModule,
            );

            await this.initWasmRenderer();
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

    async initWasmRenderer() {
        const exports = this.wasmModule.instance.exports;

        this._wasmCtx = exports.sd_new_strokecontext();
        if (this._wasmCtx == 0) {
            throw new Error('Failed to initialize WASM context');
        }

        this._wasmDrawingCtx = exports.sd_new_strokecontext();
        if (this._wasmDrawingCtx == 0) {
            throw new Error('Failed to initialize WASM context');
        }

        // TODO wasm应该有专用的对象来管理了
        this._sizeofStroke = exports.sd_sizeof_stroke();
        this._sizeofPoint = exports.sd_sizeof_point();
        console.log(`in wasm: sizeofStroke=${this._sizeofStroke}, sizeofPoint=${this._sizeofPoint}`)

        console.log('WASM renderer initialized successfully');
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
        const exports = this.wasmModule.instance.exports;

        let pos = [x, y]
        this._viewer.viewToWorld(pos);
        x = pos[0]
        y = pos[1]

        // history strokes
        {
            const ctx = this._wasmCtx
            const strokeId = exports.sd_create_stroke(ctx);
            this._currentDrawingStrokeId = strokeId;
            console.log(`Start stroke with ID: ${strokeId}`);
            exports.sd_add_point(ctx, x, y, 0.0, 0.01, 0xFFFFFFFF, pressure, tilt, ori, 0);
        }
        // drawing stroke
        {
            const ctx = this._wasmDrawingCtx
            const strokeId = exports.sd_create_stroke(ctx);
            exports.sd_add_point(ctx, x, y, 0.0, 0.01, 0xFFFFFFFF, pressure, tilt, ori, 0);

            const pointsPtr = exports.sd_get_points(ctx);
            const pointCount = exports.sd_get_point_count(ctx);
            const pointsView = new Uint8Array(exports.HEAPU8.buffer, pointsPtr, pointCount * this._sizeofPoint);

            const strokesPtr = exports.sd_get_strokes(ctx);
            const strokesCount = exports.sd_get_stroke_count(ctx);
            const strokesView = new Uint8Array(exports.HEAPU8.buffer, strokesPtr, strokesCount * this._sizeofStroke);

            const strokeAABB = exports.sd_get_aabb(ctx);
            // TODO WASM模块需要单独封装一层，处理指针和异常？
            const aabbView = new Float32Array(exports.HEAPU8.buffer, strokeAABB, 4);
            const [minX, minY, maxX, maxY] = aabbView;
            console.log(`Stroke AABB: min(${minX}, ${minY}), max(${maxX}, ${maxY})`);

            this._curRenderType = 'drawing'
            this._getCurStrokesGpuObj().writeData({
                pointsData: pointsView,
                pointBufferOffset: 0,
                strokesData: strokesView,
                strokeBufferOffset: 0,
                strokeCount: strokesCount,
                strokeAabbData: aabbView,
            });
        }
        this.requestRenderOnce();

        this._lastTouchPoint = { x, y, pressure, tilt, ori };
    }

    _getCurStrokesGpuObj() {
        return this.renderContext.getStrokesGpuObj(this._curRenderType)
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
        if (this._currentDrawingStrokeId === null) {
            console.warn('No stroke is currently being drawn.');
            return;
        }

        const exports = this.wasmModule.instance.exports;

        let pos = [x, y]
        this._viewer.viewToWorld(pos);
        x = pos[0]
        y = pos[1]

        // history strokes
        {
            const ctx = this._wasmCtx;
            exports.sd_add_point(ctx, x, y, 0.0, 0.01, 0xFFFFFFFF, pressure, tilt, ori, 0);
        }
        // drawing stroke
        {
            const ctx = this._wasmDrawingCtx
            exports.sd_clear_strokecontext(ctx)
            exports.sd_create_stroke(ctx)
            const lst = this._lastTouchPoint
            exports.sd_add_point(ctx, lst.x, lst.y, 0.0, 0.01, 0xFFFFFFFF, lst.pressure, lst.tilt, lst.ori, 0);
            exports.sd_add_point(ctx, x, y, 0.0, 0.01, 0xFFFFFFFF, pressure, tilt, ori, 0);

            const pointsPtr = exports.sd_get_points(ctx);
            const pointCount = exports.sd_get_point_count(ctx);
            const pointsView = new Uint8Array(exports.HEAPU8.buffer, pointsPtr, pointCount * this._sizeofPoint);

            const strokesPtr = exports.sd_get_strokes(ctx);
            const strokesCount = exports.sd_get_stroke_count(ctx);
            const strokesView = new Uint8Array(exports.HEAPU8.buffer, strokesPtr, strokesCount * this._sizeofStroke);

            const strokeAABB = exports.sd_get_aabb(ctx);
            // TODO WASM模块需要单独封装一层，处理指针和异常？
            const aabbView = new Float32Array(exports.HEAPU8.buffer, strokeAABB, 4);
            // const [minX, minY, maxX, maxY] = aabbView;
            // console.log(`Stroke AABB: min(${minX}, ${minY}), max(${maxX}, ${maxY})`);

            this._getCurStrokesGpuObj().writeData({
                pointsData: pointsView,
                pointBufferOffset: 0,
                strokesData: strokesView,
                strokeBufferOffset: 0,
                strokeCount: strokesCount,
                strokeAabbData: aabbView,
            });
        }
        this.requestRenderOnce();

        this._lastTouchPoint = { x, y, pressure, tilt, ori };
    }

    /**
     * Ends the current stroke.
     */
    strokeEnd() {
        console.log('Stroke ended.');

        const exports = this.wasmModule.instance.exports;
        // cpu data -> gpu data
        {
            const ctx = this._wasmCtx

            // TODO refine 重复代码
            const pointCount = exports.sd_get_point_count(ctx);
            const strokeCount = exports.sd_get_stroke_count(ctx);
            console.log(`strokeEnd, whole history data: pointCnt=${pointCount}, strokeCnt=${strokeCount}`)

            const stroke = exports.sd_get_stroke_at(ctx, this._currentDrawingStrokeId);
            console.assert(stroke, "stroke is null");
            const strokeCnt = 1;

            const pointIdx = exports.sd_stroke_get_point_idx(stroke);
            const pointCnt = exports.sd_stroke_get_point_count(stroke);
            const point = exports.sd_get_point_at(ctx, pointIdx);
            console.assert(point, "point is null");

            const pointsData = new Uint8Array(exports.HEAPU8.buffer, point, pointCnt * this._sizeofPoint);
            const strokesData = new Uint8Array(exports.HEAPU8.buffer, stroke, strokeCnt * this._sizeofStroke);

            // TODO wrong aabb, it's should be whole stroke
            const strokeAABB = exports.sd_get_aabb(ctx);
            // TODO WASM模块需要单独封装一层，处理指针和异常？
            const aabbView = new Float32Array(exports.HEAPU8.buffer, strokeAABB, 4);
            const [minX, minY, maxX, maxY] = aabbView;
            console.log(`Stroke AABB: min(${minX}, ${minY}), max(${maxX}, ${maxY})`);

            this._curRenderType = 'history'
            this._getCurStrokesGpuObj().writeData({
                pointsData: pointsData,
                pointBufferOffset: pointIdx * this._sizeofPoint,
                strokesData: strokesData,
                strokeBufferOffset: this._currentDrawingStrokeId * this._sizeofStroke,
                strokeCount: strokeCount,
                strokeAabbData: aabbView,
            });
        }

        this._currentDrawingStrokeId = null;
        exports.sd_clear_strokecontext(this._wasmDrawingCtx)

        this._lastTouchPoint = null
    }

    get viewer() {
        return this._viewer
    }

    _renderOnce() {
        console.debug('render once');
        if (!this.inited) return

        const needsClear = Viewer.isEqual(this._viewer, this._lastViewer);
        if (needsClear) {
            this._lastViewer.copyFrom(this._viewer)
        }
        this.renderer.beginFrame(needsClear);

        // 临时用，设置一下view矩阵
        this.renderer.updateViewer(this._viewer.array);

        let bindGroup = this._getCurStrokesGpuObj().getBindGroup()
        if (bindGroup)
            this.renderer.drawStrokes(bindGroup)
        else
            console.warn(`bindGroup is null!`)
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
            this._curRenderType = 'history'
            this.requestRenderOnce();
        }
    }

    reload() {
        console.log('重新加载应用...');
        this.cleanup();
        this.init();
    }

    cleanup() {
        if (this.wasmModule && this._wasmCtx) {
            const exports = this.wasmModule.instance.exports;
            exports.sd_delete_strokecontext(this._wasmCtx);
            this._wasmCtx = null;
        }

        if (this.renderContext) {
            this.renderContext.cleanup();
        }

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