import { WebGPURenderer } from './webgpu-renderer.js';
import { CommandExecutor } from './command-executor.js';
import { RenderContext } from './render-context.js';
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
        this.sceneData = null;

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

            // 初始化命令执行器
            this.commandExecutor = new CommandExecutor(this.renderContext);

            // 初始化WASM渲染器
            await this.initWasmRenderer();

            await this.createStrokes();

            // 最后生成渲染命令（资源注册后，避免被覆盖）
            await this.generateRenderCommands();

            // 开始渲染循环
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

        // 初始化渲染器 (最大100个对象，命令缓冲区64KB)
        this._wasmCmdBuf = exports.CommandBuffer_new(1024 * 64);
        this._wasmScene = exports.Scene_new(100);
        if (this._wasmScene == 0) {
            throw new Error('Failed to initialize WASM scene');
        }

        console.log('WASM renderer initialized successfully');
    }

    async createStrokes() {
        const exports = this.wasmModule.instance.exports;

        const pointCount = 3;
        const eleCount = 2;
        const eleSize = eleCount * 4;
        const size = eleSize * pointCount;
        const verticePtr = exports.malloc(size);
        const view = new Float32Array(exports.HEAPU8.buffer, verticePtr, pointCount * eleCount);

        view[0] = 0.2; view[1] = 0.2;
        view[2] = 0.0; view[3] = 0.5;
        view[4] = 0.7; view[5] = 0.9;

        const id = exports.Scene_add_stroke(this._wasmScene, verticePtr);
        const layout = this.renderer.getStrokeLayout()
        this.renderContext.getSrcMgr().registerStroke(id, view, layout);
        console.log(`create strokes over, id=${id}`);
    }

    // 生成渲染命令（在资源注册之后调用）
    async generateRenderCommands() {
        const exports = this.wasmModule.instance.exports;

        // 生成渲染命令
        exports.Scene_generate_render_commands(this._wasmScene, this._wasmCmdBuf);

        // 获取渲染命令数据
        const commandCount = exports.CommandBuffer_get_commmand_count(this._wasmCmdBuf);
        const commandSize = exports.CommandBuffer_get_command_size(this._wasmCmdBuf);
        const commandPtr = exports.CommandBuffer_get_data(this._wasmCmdBuf);

        if (!commandPtr || commandCount === 0) {
            throw new Error('No render commands generated');
        }

        console.log(`生成了 ${commandCount} 个渲染命令，总大小 ${commandSize} 字节`);

        // 复制命令数据到JS（使用当前内存，防止WASM内存增长导致引用失效）
        const currentHeap = exports.HEAPU8;
        this.sceneData = {
            commands: new Uint8Array(currentHeap.buffer, commandPtr, commandSize),
            commandPtr: commandPtr,
            commandSize: commandSize
        };
    }

    _renderOnce() {
        console.log('=== renderOnce() 被调用 ===');

        if (this.commandExecutor && this.sceneData) {
            console.log('执行渲染命令...');
            // 重新获取命令数据（防止WASM内存增长导致引用失效）
            const exports = this.wasmModule.instance.exports;
            const currentHeap = exports.HEAPU8;
            const commands = new Uint8Array(
                currentHeap.buffer,
                this.sceneData.commandPtr,
                this.sceneData.commandSize
            );
            this.commandExecutor.executeCommands(commands);
            console.log('命令执行完成');
        } else {
            console.log('缺少commandExecutor或sceneData');
            console.log('commandExecutor:', this.commandExecutor);
            console.log('sceneData:', this.sceneData);
        }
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
            const width = Math.min(window.innerWidth * 0.8, 800);
            const height = Math.min(window.innerHeight * 0.6, 600);
            this.renderer.resize(width, height);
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

        this.sceneData = null;
    }
}

// 页面加载完成后初始化应用
let app;

document.addEventListener('DOMContentLoaded', async () => {
    app = new TriangleApp();

    // 初始化应用
    await app.init();

    // 处理窗口大小调整
    window.addEventListener('resize', () => {
        app.handleResize();
    });

    // 初始调整大小
    app.handleResize();

    // 设置按钮事件监听器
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
