import { WebGPURenderer } from './webgpu-renderer.js';
import { RenderContext } from './render-context.js';
import { DrawingInteractionManager } from './drawing-interaction-manager.js'; // Import the new class
import createWasmModule from "../wasm/wasm_core.js";

class App {
    constructor() {
        /** @type WebGPURenderer */
        this.renderer = null;
        this.wasmModule = null;
        /**
         * @type HTMLCanvasElement
         */
        this.canvas = null;

        this._wasmCtx = null;
        // 后期JS端对context二次封装更合理
        this._wasmDrawingCtx = null;

        this._curRenderType = 'history'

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
            this.drawingManager = new DrawingInteractionManager(this.canvas, this);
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

        this._wasmCtx = exports.Context_new();
        if (this._wasmCtx == 0) {
            throw new Error('Failed to initialize WASM context');
        }

        this._wasmDrawingCtx = exports.Context_new();
        if (this._wasmDrawingCtx == 0) {
            throw new Error('Failed to initialize WASM context');
        }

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

        // history strokes
        {
            const ctx = this._wasmCtx
            const strokeId = exports.Context_create_stroke(ctx);
            this._currentDrawingStrokeId = strokeId;
            console.log(`Start stroke with ID: ${strokeId}`);
            exports.Context_last_stroke_add_point(ctx, x, y, 0.0, 0.01, 0xFFFFFFFF, pressure, tilt, ori, 0);
        }
        // drawing stroke
        {
            const ctx = this._wasmDrawingCtx
            const strokeId = exports.Context_create_stroke(ctx);
            exports.Context_last_stroke_add_point(ctx, x, y, 0.0, 0.01, 0xFFFFFFFF, pressure, tilt, ori, 0);

            const pointsPtr = exports.Context_get_all_points_ptr(ctx);
            const pointCount = exports.Context_get_all_points_count(ctx);
            // TODO 应该直接取字节长，或者至少从WASM中取到元素字节长度
            const pointsView = new Uint8Array(exports.HEAPU8.buffer, pointsPtr, pointCount * 40);

            const strokesPtr = exports.Context_get_strokes_ptr(ctx);
            const strokesCount = exports.Context_get_strokes_count(ctx);
            const strokesView = new Uint8Array(exports.HEAPU8.buffer, strokesPtr, strokesCount * 24);

            this._curRenderType = 'drawing'
            this._getCurStrokesGpuObj().rewriteWholeData(pointsView, strokesView);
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

        // history strokes
        {
            const ctx = this._wasmCtx;
            exports.Context_last_stroke_add_point(ctx, x, y, 0.0, 0.01, 0xFFFFFFFF, pressure, tilt, ori, 0);
        }
        // drawing stroke
        {
            const ctx = this._wasmDrawingCtx
            exports.Context_clear(ctx)
            exports.Context_create_stroke(ctx)
            const lst = this._lastTouchPoint
            exports.Context_last_stroke_add_point(ctx, lst.x, lst.y, 0.0, 0.01, 0xFFFFFFFF, lst.pressure, lst.tilt, lst.ori, 0);
            exports.Context_last_stroke_add_point(ctx, x, y, 0.0, 0.01, 0xFFFFFFFF, pressure, tilt, ori, 0);

            const pointsPtr = exports.Context_get_all_points_ptr(ctx);
            const pointCount = exports.Context_get_all_points_count(ctx);
            const pointsView = new Uint8Array(exports.HEAPU8.buffer, pointsPtr, pointCount * 40); // 40 bytes per StrokePoint

            const strokesPtr = exports.Context_get_strokes_ptr(ctx);
            const strokesCount = exports.Context_get_strokes_count(ctx);
            const strokesView = new Uint8Array(exports.HEAPU8.buffer, strokesPtr, strokesCount * 24); // 24 bytes per Stroke

            this._getCurStrokesGpuObj().rewriteWholeData(pointsView, strokesView);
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

        this._currentDrawingStrokeId = null;
        exports.Context_clear(this._wasmDrawingCtx)

        // cpu data -> gpu data
        {
            const ctx = this._wasmCtx

            // TODO refile 重复代码
            const pointsPtr = exports.Context_get_all_points_ptr(ctx);
            const pointCount = exports.Context_get_all_points_count(ctx);
            // TODO 应该直接取字节长，或者至少从WASM中取到元素字节长度
            const pointsView = new Uint8Array(exports.HEAPU8.buffer, pointsPtr, pointCount * 40);

            const strokesPtr = exports.Context_get_strokes_ptr(ctx);
            const strokesCount = exports.Context_get_strokes_count(ctx);
            const strokesView = new Uint8Array(exports.HEAPU8.buffer, strokesPtr, strokesCount * 24);

            this._curRenderType = 'history'
            this._getCurStrokesGpuObj().rewriteWholeData(pointsView, strokesView);
        }

        this._lastTouchPoint = null
    }

    _renderOnce() {
        console.debug('render once');
        if (!this.inited) return

        this.renderer.beginFrame();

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
            exports.Context_free(this._wasmCtx);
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