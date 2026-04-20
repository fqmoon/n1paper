import { WebGPURenderer } from './webgpu-renderer.js';
import { CommandExecutor } from './command-executor.js';
import { RenderContext } from './render-context.js';
import { DrawingInteractionManager } from './drawing-interaction-manager.js'; // Import the new class
import createWasmModule from "../wasm/wasm_core.js";

class App {
    constructor() {
        /** @type WebGPURenderer */
        this.renderer = null;
        /**
         * @type CommandExecutor
         */
        this.commandExecutor = null;
        this.wasmModule = null;
        /**
         * @type HTMLCanvasElement
         */
        this.canvas = null;

        this._wasmCtx = null;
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

            this.commandExecutor = new CommandExecutor(this.renderContext);
            await this.initWasmRenderer();
            this.drawingManager = new DrawingInteractionManager(this.canvas, this);
            this.requestRenderOnce();

            console.log('Triangle app with command-based rendering initialized successfully');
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
            throw new Error('Failed to initialize WASM scene');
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
    startStroke(x, y, pressure, tilt, ori) {
        const exports = this.wasmModule.instance.exports;

        const strokeId = exports.Context_create_stroke(this._wasmCtx);

        this._currentDrawingStrokeId = strokeId;

        // void Stroke_add_point(Stroke *stroke, float x, float y, float z, float width, uint32_t color, float pressure, float tilt, float ori, uint64_t time);
        exports.Context_add_stroke_point(this._wasmCtx, strokeId, x, y, 0.0, 0.01, 0xFFFFFFFF, pressure, tilt, ori, 0);

        // 获取笔画点数据，用于注册WebGPU资源
        const pointsPtr = exports.Context_get_all_points_ptr(this._wasmCtx, strokeId);
        const pointCount = exports.Context_get_all_points_count(this._wasmCtx, strokeId);
        const view = new Uint8Array(exports.HEAPU8.buffer, pointsPtr, pointCount * 40);

        const layout = this.renderer.getStrokeLayout()
        this.renderContext.getSrcMgr().registerStroke(0, view, layout);
        console.log(`Started stroke with ID: ${strokeId}`);
    }

    /**
     * Adds a point to the current stroke.
     * @param {number} x Normalized X coordinate [0, 1].
     * @param {number} y Normalized Y coordinate [0, 1].
     * @param {number} pressure Pressure value.
     * @param {number} tilt Tilt value.
     * @param {number} ori Orientation value.
     */
    addPointToStroke(x, y, pressure, tilt, ori) {
        if (this._currentDrawingStrokeId === null) {
            console.warn('No stroke is currently being drawn.');
            return;
        }

        const exports = this.wasmModule.instance.exports;

        exports.Context_add_stroke_point(this._wasmCtx, this._currentDrawingStrokeId, x, y, 0.0, 0.01, 0xFFFFFFFF, pressure, tilt, ori, 0);
        const pointsPtr = exports.Context_get_all_points_ptr(this._wasmCtx, this._currentDrawingStrokeId);
        const pointCount = exports.Context_get_all_points_count(this._wasmCtx, this._currentDrawingStrokeId);
        const view = new Uint8Array(exports.HEAPU8.buffer, pointsPtr, pointCount * 40); // 40 bytes per StrokePoint

        this.renderContext.getSrcMgr().updateStroke(0, view);
    }

    /**
     * Ends the current stroke.
     */
    endStroke() { // TODO: WASM侧是否需要一个end_stroke来做清理？
        this._currentDrawingStrokeId = null;
        console.log('Stroke ended.');
    }

    _renderOnce() {
        console.log('=== renderOnce() 被调用 ===');

        this.renderer.beginFrame();
        this.renderer.drawStrokes(this.renderContext.getSrcMgr().getResource(0).bindGroup)
        this.renderer.endFrame();

        // 弃用命令

        // if (!this.commandExecutor) {
            // console.log('_renderOnce failed, commandExecutor:', this.commandExecutor);
            // return;
        // }

        // const exports = this.wasmModule.instance.exports;

        // // 有没有办法多线程
        // console.log('生成渲染和业务命令...');
        // exports.Context_generate_render_commands(this._wasmCtx);
        // const commandCount = exports.Context_get_command_count(this._wasmCtx);
        // const commandSize = exports.Context_get_command_buffer_size(this._wasmCtx);
        // const commandPtr = exports.Context_get_command_buffer_data(this._wasmCtx);
        // if (!commandPtr) {
        //     throw new Error('No render commands generated');
        // }
        // console.log(`生成了 ${commandCount} 个渲染命令，总大小 ${commandSize} 字节`);

        // console.log('执行渲染命令...');
        // const currentHeap = exports.HEAPU8;
        // const commands = new Uint8Array(
        //     currentHeap.buffer,
        //     commandPtr,
        //     commandSize,
        // );
        // this.commandExecutor.executeCommands(commands);
        // console.log('命令执行完成');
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
