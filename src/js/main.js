import { WebGPURenderer } from './webgpu-renderer.js';
import { CommandExecutor } from './command-executor.js';
// TODO env?
import createWasmModule from "../wasm/wasm_core.js";

class TriangleApp {
    constructor() {
        this.renderer = null;
        this.commandExecutor = null;
        this.wasmModule = null;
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

            // 初始化命令执行器
            this.commandExecutor = new CommandExecutor(this.renderer.device, this.renderer.context);
            this.commandExecutor.setRenderPipeline(this.renderer.renderPipeline);

            // 加载WASM模块
            await this.loadWasmModule();

            // 初始化WASM渲染器
            await this.initWasmRenderer();

            // 创建场景
            await this.createScene();

            // 开始渲染循环
            this.render();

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
        
        // 获取场景对象数据（这里简化处理，假设只有一个三角形）
        // 在实际应用中，需要遍历所有场景对象来创建缓冲区
        
        // 创建示例三角形的顶点和颜色缓冲区
        const triangleSize = 0.6;
        const height = triangleSize * 0.866;
        const vertices = new Float32Array([
            // 顶点1: 顶部
            0.0,       height/2,   0.0,
            // 顶点2: 左下
            -triangleSize/2,   -height/2,   0.0,
            // 顶点3: 右下
            triangleSize/2,    -height/2,   0.0
        ]);
        
        const colors = new Float32Array([
            // 红色、绿色、蓝色
            1.0, 0.0, 0.0,
            0.0, 1.0, 0.0,
            0.0, 0.0, 1.0
        ]);
        
        // 创建GPU缓冲区
        const vertexBuffer = this.renderer.device.createBuffer({
            size: vertices.byteLength,
            usage: GPUBufferUsage.VERTEX,
            mappedAtCreation: true,
        });
        
        new Float32Array(vertexBuffer.getMappedRange()).set(vertices);
        vertexBuffer.unmap();
        
        const colorBuffer = this.renderer.device.createBuffer({
            size: colors.byteLength,
            usage: GPUBufferUsage.VERTEX,
            mappedAtCreation: true,
        });
        
        new Float32Array(colorBuffer.getMappedRange()).set(colors);
        colorBuffer.unmap();
        
        // 添加到命令执行器
        this.commandExecutor.addVertexBuffer(0, vertexBuffer);
        this.commandExecutor.addColorBuffer(1, colorBuffer);
        
        console.log('GPU缓冲区创建完成');
    }

    render() {
        if (this.commandExecutor && this.sceneData) {
            // 执行渲染命令
            this.commandExecutor.executeCommands(this.sceneData.commands);
        }
        
        // 继续渲染循环
        // requestAnimationFrame(() => this.render());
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
