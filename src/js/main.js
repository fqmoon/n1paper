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

            // 创建渲染上下文并注册资源
            this.renderContext = new RenderContext(this.renderer.device, this.renderer.context);
            this.renderContext.registerPipeline(0, this.renderer.renderPipeline);
            
            // 初始化命令执行器
            this.commandExecutor = new CommandExecutor(this.renderContext);

            // 加载WASM模块
            await this.loadWasmModule();

            // 初始化WASM渲染器
            await this.initWasmRenderer();

            // 创建场景
            await this.createScene();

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

    async createScene() {
        const exports = this.wasmModule.instance.exports;

        // 创建多个不同颜色的三角形
        const triangles = [
            { size: 0.6, r: 1.0, g: 0.0, b: 0.0, offset: { x: -0.5, y: 0.3 } },  // 红色三角形
            { size: 0.5, r: 0.0, g: 1.0, b: 0.0, offset: { x: 0.5, y: 0.2 } },   // 绿色三角形
            { size: 0.4, r: 0.0, g: 0.0, b: 1.0, offset: { x: 0.0, y: -0.4 } },  // 蓝色三角形
            { size: 0.3, r: 1.0, g: 1.0, b: 0.0, offset: { x: -0.3, y: -0.2 } }, // 黄色三角形
            { size: 0.35, r: 1.0, g: 0.0, b: 1.0, offset: { x: 0.4, y: -0.1 } } // 紫色三角形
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

        // 复制命令数据到JS
        this.sceneData = {
            commands: new Uint8Array(exports.HEAPU8.buffer, commandPtr, commandSize),
            commandCount: commandCount,
            commandSize: commandSize
        };

        // 创建GPU缓冲区并添加到执行器
        this.setupBuffers();
    }

    setupBuffers() {
        const exports = this.wasmModule.instance.exports;

        // 获取场景对象数量
        const objectCount = exports._get_scene_object_count();
        console.log(`正在设置 ${objectCount} 个场景对象的GPU缓冲区...`);

        if (objectCount === 0) {
            console.warn('没有场景对象需要创建缓冲区');
            return;
        }

        // 三角形偏移量（与createScene中定义的顺序一致）
        const offsets = [
            { x: -0.5, y: 0.3 },   // 红色
            { x: 0.5, y: 0.2 },    // 绿色
            { x: 0.0, y: -0.4 },   // 蓝色
            { x: -0.3, y: -0.2 },  // 黄色
            { x: 0.4, y: -0.1 }    // 紫色
        ];

        // 为每个场景对象创建GPU缓冲区
        for (let i = 0; i < objectCount; i++) {
            // 获取对象的顶点数据
            const vertexCount = exports._get_object_vertex_count(i);
            const vertexPtr = exports._get_object_vertices(i);

            if (vertexCount > 0 && vertexPtr !== 0) {
                // 从WASM内存读取顶点数据
                const originalData = new Float32Array(exports.HEAPU8.buffer, vertexPtr, vertexCount * 3);

                // 应用偏移量
                const offset = offsets[i] || { x: 0, y: 0 };
                const vertexData = new Float32Array(vertexCount * 3);
                for (let j = 0; j < vertexCount; j++) {
                    vertexData[j * 3] = originalData[j * 3] + offset.x;      // x
                    vertexData[j * 3 + 1] = originalData[j * 3 + 1] + offset.y; // y
                    vertexData[j * 3 + 2] = originalData[j * 3 + 2];           // z
                }

                // 创建GPU顶点缓冲区
                const vertexBuffer = this.renderer.device.createBuffer({
                    size: vertexData.byteLength,
                    usage: GPUBufferUsage.VERTEX,
                    mappedAtCreation: true,
                });

                new Float32Array(vertexBuffer.getMappedRange()).set(vertexData);
                vertexBuffer.unmap();

                // 注册到渲染上下文（使用对象ID作为缓冲区ID）
                this.renderContext.registerVertexBuffer(i, vertexBuffer);
                console.log(`创建对象 ${i} 的顶点缓冲区: ${vertexCount} 个顶点 (偏移: ${offset.x}, ${offset.y})`);
            }

            // 获取对象的颜色数据
            const colorCount = exports._get_object_color_count(i);
            const colorPtr = exports._get_object_colors(i);

            if (colorCount > 0 && colorPtr !== 0) {
                // 从WASM内存读取颜色数据（颜色不需要偏移）
                const colorData = new Float32Array(exports.HEAPU8.buffer, colorPtr, colorCount * 3);

                // 创建GPU颜色缓冲区
                const colorBuffer = this.renderer.device.createBuffer({
                    size: colorData.byteLength,
                    usage: GPUBufferUsage.VERTEX,
                    mappedAtCreation: true,
                });

                new Float32Array(colorBuffer.getMappedRange()).set(colorData);
                colorBuffer.unmap();

                // 注册到渲染上下文（使用对象ID+1000作为缓冲区ID以避免冲突）
                this.renderContext.registerColorBuffer(i + 1000, colorBuffer);
                console.log(`创建对象 ${i} 的颜色缓冲区: ${colorCount} 个颜色`);
            }
        }

        console.log(`GPU缓冲区创建完成，共 ${objectCount} 个对象`);
    }

    _renderOnce() {
        console.log('=== renderOnce() 被调用 ===');

        if (this.commandExecutor && this.sceneData) {
            console.log('执行渲染命令...');
            this.commandExecutor.executeCommands(this.sceneData.commands);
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
