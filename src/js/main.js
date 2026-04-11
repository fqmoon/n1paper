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
                () => this.wasmModule.instance.exports.HEAPU8  // 使用 getter 函数
            );
            // TODO registerPipeline应该不需要外界来调用
            this.renderContext.registerPipeline(0, this.renderer.renderPipeline);
            this.renderContext.registerPipeline(1, this.renderer.sdfPipeline);

            // 初始化命令执行器
            this.commandExecutor = new CommandExecutor(this.renderContext);

            // 初始化WASM渲染器
            await this.initWasmRenderer();

            // // 创建场景对象（只创建，不生成命令）
            // await this.createSceneObjects();

            // // 关键：先注册资源（初始化阶段，从WASM读取数据创建GPU缓冲区）
            // await this.registerResources();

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
            const wasmModule = await createWasmModule();
            this.wasmModule = { instance: { exports: wasmModule } };
            console.log('WASM module loaded successfully', this.wasmModule.instance.exports);
        } catch (error) {
            throw new Error(`Failed to load WASM module: ${error.message}`);
        }
    }

    async initWasmRenderer() {
        const exports = this.wasmModule.instance.exports;

        // 初始化渲染器 (最大100个对象，命令缓冲区64KB)
        const result = exports._init_renderer(100, 65536);
        if (result !== 0) {
            throw new Error('Failed to initialize WASM renderer');
        }

        console.log('WASM renderer initialized successfully');
    }

    // 创建场景对象（只创建，不生成命令）
    async createSceneObjects() {
        const exports = this.wasmModule.instance.exports;

        // 创建多个不同颜色的三角形
        const triangles = [
            { size: 0.6, r: 1.0, g: 0.0, b: 0.0 },  // 红色三角形
            { size: 0.5, r: 0.0, g: 1.0, b: 0.0 },   // 绿色三角形
            { size: 0.4, r: 0.0, g: 0.0, b: 1.0 },  // 蓝色三角形
            { size: 0.3, r: 1.0, g: 1.0, b: 0.0 }, // 黄色三角形
            { size: 0.35, r: 1.0, g: 0.0, b: 1.0 } // 紫色三角形
        ];

        console.log('创建场景对象...');

        // 创建三角形对象
        for (let i = 0; i < triangles.length; i++) {
            const triangle = triangles[i];
            const objectId = exports._create_triangle(triangle.size, triangle.r, triangle.g, triangle.b);

            if (objectId === -1) {
                throw new Error(`Failed to create triangle ${i}`);
            }

            console.log(`创建三角形对象 ${i}: ID=${objectId}, 大小=${triangle.size}, 颜色=(${triangle.r}, ${triangle.g}, ${triangle.b})`);
        }

        console.log('场景对象创建完成');
    }

    async createStrokes() {
        const exports = this.wasmModule.instance.exports;

        const pointCount = 3;
        const eleCount = 2;
        const eleSize = eleCount * 4;
        const size = eleSize * pointCount;
        const verticePtr = exports._malloc(size);
        const view = new Float32Array(exports.HEAPU8.buffer, verticePtr, pointCount * eleCount);

        view[0] = 0.2; view[1] = 0.2;
        view[2] = 0.0; view[3] = 0.5;
        view[4] = 0.7; view[5] = 0.9;

        const id = exports._add_stroke(verticePtr);
        const layout = this.renderer.getStrokeLayout()
        this.renderContext.getSrcMgr().registerStroke(id, view, layout);
        console.log(`create strokes over, id=${id}`);
    }

    // 生成渲染命令（在资源注册之后调用）
    async generateRenderCommands() {
        const exports = this.wasmModule.instance.exports;

        // 生成渲染命令
        exports._generate_scene_render_commands();

        // 获取渲染命令数据
        const commandCount = exports._get_render_command_count();
        const commandSize = exports._get_render_commands_size();
        const commandPtr = exports._get_render_commands();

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

    // 资源注册阶段：执行 REGISTER_RESOURCE 命令，从WASM读取数据创建GPU缓冲区
    async registerResources() {
        const exports = this.wasmModule.instance.exports;

        // 生成资源注册命令
        const commandCount = exports._generate_resource_registration_commands();
        console.log(`生成 ${commandCount} 个资源注册命令`);

        if (commandCount === 0) {
            console.warn('没有资源注册命令');
            return;
        }

        // 获取命令数据
        const commandPtr = exports._get_render_commands();
        const commandSize = exports._get_render_commands_size();

        if (!commandPtr || commandSize === 0) {
            console.warn('资源注册命令数据为空');
            return;
        }

        const commandData = new Uint8Array(exports.HEAPU8.buffer, commandPtr, commandSize);

        // 执行资源注册命令（只执行一次，不开始渲染帧）
        this.commandExecutor.executeResourceRegistration(commandData);

        console.log('资源注册完成');

        // 注意：此时命令缓冲区已被重置，需要重新生成渲染命令
        // 这将在 generateRenderCommands() 中完成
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
        if (this.wasmModule) {
            const exports = this.wasmModule.instance.exports;
            if (exports._cleanup_renderer) {
                exports._cleanup_renderer();
            }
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
