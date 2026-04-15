import { WebGPURenderer } from './webgpu-renderer.js';
import { CommandExecutor } from './command-executor.js';
import { RenderContext } from './render-context.js';
import { DrawingInteractionManager } from './drawing-interaction-manager.js'; // Import the new class
import createWasmModule from "../wasm/wasm_core.js";

class TriangleApp {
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

        this._wasmCmdBuf = null;
        this._wasmScene = null;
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

        // TODO 这2个都必须是方法，不然会有引用失效问题
        // 初始化渲染器 (最大100个对象，命令缓冲区64KB)
        this._wasmCmdBuf = exports.CommandBuffer_new(1024 * 64);
        this._wasmScene = exports.Scene_new(100);
        if (this._wasmScene == 0) {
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

        const strokeId = exports.Scene_create_stroke(this._wasmScene);
        const strokePtr = exports.Scene_get_stroke(this._wasmScene, strokeId);

        this._currentDrawingStrokeId = strokeId;
        // TODO wasm是不是应该对JS端接口，全部用id访问，而指针是作为内部的接口
        this._currentDrawingStrokePtr = strokePtr;

        // void Stroke_add_point(Stroke *stroke, float x, float y, float z, float width, uint32_t color, float pressure, float tilt, float ori, uint64_t time);
        exports.Stroke_add_point(strokePtr, x, y, 0.0, 0.01, 0xFFFFFFFF, pressure, tilt, ori, 0);

        const wasmMemoryInfo = new Uint32Array(exports.HEAPU8.buffer, strokePtr, 2);
        const pointsPtr = wasmMemoryInfo[0];
        const pointCount = wasmMemoryInfo[1];
        const view = new Uint8Array(exports.HEAPU8.buffer, pointsPtr, pointCount * 40);

        const layout = this.renderer.getStrokeLayout()
        this.renderContext.getSrcMgr().registerStroke(strokeId, view, layout);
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
        if (this._currentDrawingStrokePtr === null) {
            console.warn('No stroke is currently being drawn.');
            return;
        }

        const exports = this.wasmModule.instance.exports;

        exports.Stroke_add_point(this._currentDrawingStrokePtr, x, y, 0.0, 0.01, 0xFFFFFFFF, pressure, tilt, ori, 0);

        const wasmMemoryInfo = new Uint32Array(exports.HEAPU8.buffer, this._currentDrawingStrokePtr, 2);
        const pointsPtr = wasmMemoryInfo[0];
        const pointCount = wasmMemoryInfo[1];
        const view = new Uint8Array(exports.HEAPU8.buffer, pointsPtr, pointCount * 40); // 40 bytes per StrokePoint

        this.renderContext.getSrcMgr().updateStroke(this._currentDrawingStrokeId, view);
    }

    /**
     * Ends the current stroke.
     */
    endStroke() {
        if (this._currentDrawingStrokePtr === null) return;
        this._currentDrawingStrokeId = null;
        this._currentDrawingStrokePtr = null;
        console.log('Stroke ended.');
    }

    _renderOnce() {
        console.log('=== renderOnce() 被调用 ===');

        if (!this.commandExecutor) {
            console.log('_renderOnce failed, commandExecutor:', this.commandExecutor);
            return;
        }

        const exports = this.wasmModule.instance.exports;

        // 有没有办法多线程
        console.log('生成渲染命令...');
        exports.Scene_generate_render_commands(this._wasmScene, this._wasmCmdBuf);
        const commandCount = exports.CommandBuffer_get_commmand_count(this._wasmCmdBuf);
        const commandSize = exports.CommandBuffer_get_command_size(this._wasmCmdBuf);
        const commandPtr = exports.CommandBuffer_get_data(this._wasmCmdBuf);
        if (!commandPtr) {
            throw new Error('No render commands generated');
        }
        console.log(`生成了 ${commandCount} 个渲染命令，总大小 ${commandSize} 字节`);

        console.log('执行渲染命令...');
        const currentHeap = exports.HEAPU8;
        const commands = new Uint8Array(
            currentHeap.buffer,
            commandPtr,
            commandSize,
        );
        this.commandExecutor.executeCommands(commands);
        console.log('命令执行完成');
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
        if (this.wasmModule && this._wasmScene) {
            const exports = this.wasmModule.instance.exports;
            exports.Scene_clean(this._wasmScene);
            this._wasmScene = null;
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
    app = new TriangleApp();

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
window.TriangleApp = TriangleApp;
