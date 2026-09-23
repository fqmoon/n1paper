// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { DEFAULT_WGSL_SOURCE } from './brush-material.js';
import { composeShaderModule, composeShaderSource, scanShaderAbiUsage, ShaderCompilationError, shaderPipelineKey, SHADER_API_VERSION } from './shader-abi.js';
import textureShaderCode from './texture.wgsl?raw';

export interface CompositeLayer {
    persistTex: GPUTexture | null;
    getCompositeBindGroup(layout: GPUBindGroupLayout, sampler: GPUSampler): GPUBindGroup | null;
}

/** Stable SDK diagnostics for a GPU device loss. */
export interface DeviceLostInfo {
    reason: GPUDeviceLostReason;
    message: string;
}

export class WebGPURenderer {
    canvas: HTMLCanvasElement;
    device!: GPUDevice;
    context!: GPUCanvasContext;
    sdfPipeline!: GPURenderPipeline;
    resources: Set<{ destroy?: () => void }>;
    private _strokeLayout!: GPUBindGroupLayout;
    private _uniformLayout!: GPUBindGroupLayout;
    private _spatialLayout!: GPUBindGroupLayout;
    private _sceneUniBuf!: GPUBuffer;
    private _compositeLayout!: GPUBindGroupLayout;
    private _compositePipeline!: GPURenderPipeline;
    private _strokePipelineLayout!: GPUPipelineLayout;
    private _strokeFormat!: GPUTextureFormat;
    private _strokePipelines = new Map<string, GPURenderPipeline>();
    private _strokePipelineCandidates = new Map<string, Promise<GPURenderPipeline>>();
    private _sampler!: GPUSampler;
    private currentEncoder: GPUCommandEncoder | null = null;
    private currentPass: GPURenderPassEncoder | null = null;
    private state: 'new' | 'ready' | 'destroyed' = 'new';
    private deviceLost = false;
    private destroying = false;
    private readonly onDeviceLost?: (info: DeviceLostInfo) => void;

    constructor(canvas: HTMLCanvasElement, onDeviceLost?: (info: DeviceLostInfo) => void) {
        this.canvas = canvas;
        this.onDeviceLost = onDeviceLost;
        // TODO 与ResourceMgr存在重复？现在没有使用
        // 此处只是当前类自己追踪以反注册，与object id相关的在ResourceManager中
        this.resources = new Set();
    }

    private _assertReady(): void {
        if (this.state === 'destroyed') {
            throw new Error('WebGPURenderer has been destroyed');
        }
        if (this.state !== 'ready') {
            throw new Error('WebGPURenderer has not been initialized');
        }
        if (this.deviceLost) {
            throw new Error('WebGPU device has been lost');
        }
    }

    private _requireEncoder(): GPUCommandEncoder {
        this._assertReady();
        if (!this.currentEncoder) {
            throw new Error('No active render frame');
        }
        return this.currentEncoder;
    }

    private _requirePass(): GPURenderPassEncoder {
        this._assertReady();
        if (!this.currentPass) {
            throw new Error('No active render pass');
        }
        return this.currentPass;
    }

    getStrokeLayout(): GPUBindGroupLayout {
        this._assertReady();
        return this._strokeLayout;
    }

    getSpatialLayout(): GPUBindGroupLayout {
        this._assertReady();
        return this._spatialLayout;
    }

    async init(): Promise<void> {
        if (this.state === 'destroyed') {
            throw new Error('WebGPURenderer has been destroyed');
        }
        if (this.state !== 'new') {
            throw new Error('WebGPURenderer is already initialized');
        }

        let acquiredDevice: GPUDevice | null = null;
        let acquiredContext: GPUCanvasContext | null = null;
        try {
            // 检查WebGPU支持
            if (!navigator.gpu) {
                if (!window.isSecureContext) {
                    throw new Error('WebGPU requires a secure context (HTTPS/localhost)');
                }
                throw new Error('WebGPU not supported by this browser or device');
            }

            // 请求适配器
            const adapter = await navigator.gpu.requestAdapter();
            if (!adapter) {
                throw new Error('Failed to get WebGPU adapter');
            }

            // 请求设备
            acquiredDevice = await adapter.requestDevice();
            this.device = acquiredDevice;
            void acquiredDevice.lost.then((info) => {
                if (this.destroying || this.state === 'destroyed' || this.deviceLost) return;
                this.deviceLost = true;
                try {
                    this.onDeviceLost?.({ reason: info.reason, message: info.message });
                } catch (error) {
                    console.error('WebGPU device-loss handler failed', error);
                }
            }).catch((error) => {
                console.error('WebGPU device.lost rejected', error);
            });

            // 配置canvas上下文
            const context = this.canvas.getContext('webgpu');
            if (!context) throw new Error('Failed to get WebGPU canvas context');
            acquiredContext = context;
            this.context = context;
            const canvasFormat = navigator.gpu.getPreferredCanvasFormat();

            context.configure({
                device: acquiredDevice,
                format: canvasFormat,
                usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_DST,
            });

            await this._createSdfPipeline(canvasFormat);
            this.state = 'ready';
        } catch (error) {
            this.destroying = true;
            try {
                acquiredContext?.unconfigure();
            } catch {
                // 保留初始化失败的原始异常。
            }
            try {
                acquiredDevice?.destroy();
            } catch {
                // 保留初始化失败的原始异常。
            }
            this._strokePipelines.clear();
            this._strokePipelineCandidates.clear();
            this.state = 'destroyed';
            throw error;
        }
    }

    createLayerUniformBindGroup(viewBuffer: GPUBuffer, layerColorBuffer: GPUBuffer): GPUBindGroup {
        this._assertReady();
        return this.device.createBindGroup({
            layout: this._uniformLayout,
            entries: [{
                binding: 0,
                resource: { buffer: this._sceneUniBuf }
            }, {
                binding: 1,
                resource: { buffer: viewBuffer }
            }, {
                binding: 2,
                resource: { buffer: layerColorBuffer }
            }]
        });
    }

    private async _createSdfPipeline(format: GPUTextureFormat): Promise<void> {
        this._strokeFormat = format;
        this._strokeLayout = this.device.createBindGroupLayout({
            entries: [{
                binding: 0,
                visibility: GPUShaderStage.FRAGMENT | GPUShaderStage.VERTEX,
                buffer: { type: 'read-only-storage' }
            }, {
                binding: 1,
                visibility: GPUShaderStage.FRAGMENT | GPUShaderStage.VERTEX,
                buffer: { type: 'read-only-storage' }
            }, {
                binding: 2,
                visibility: GPUShaderStage.FRAGMENT | GPUShaderStage.VERTEX,
                buffer: { type: 'uniform' }
            }, {
                binding: 3,
                visibility: GPUShaderStage.FRAGMENT | GPUShaderStage.VERTEX,
                buffer: { type: 'uniform' }
            }, {
                binding: 4,
                visibility: GPUShaderStage.FRAGMENT | GPUShaderStage.VERTEX,
                buffer: { type: 'uniform' }
            }]
        });

        this._spatialLayout = this.device.createBindGroupLayout({
            entries: [{
                binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' },
            }, {
                binding: 1, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' },
            }, {
                binding: 2, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' },
            }, {
                binding: 3, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' },
            }, {
                binding: 4, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' },
            }, {
                binding: 5, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' },
            }],
        });

        this._uniformLayout = this.device.createBindGroupLayout({
            entries: [{
                binding: 0,
                visibility: GPUShaderStage.FRAGMENT | GPUShaderStage.VERTEX,
                buffer: { type: 'uniform' }
            }, {
                binding: 1,
                visibility: GPUShaderStage.FRAGMENT | GPUShaderStage.VERTEX,
                buffer: { type: 'uniform' }
            }, {
                binding: 2,
                visibility: GPUShaderStage.FRAGMENT | GPUShaderStage.VERTEX,
                buffer: { type: 'uniform' }
            }]
        });

        this._sceneUniBuf = this.device.createBuffer({
            size: 16,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });

        const pipelineLayout = this.device.createPipelineLayout({
            bindGroupLayouts: [this._strokeLayout, this._uniformLayout, this._spatialLayout]
        });

        this._strokePipelineLayout = pipelineLayout;
        const defaultShaderModule = this.device.createShaderModule({
            code: composeShaderSource(DEFAULT_WGSL_SOURCE, SHADER_API_VERSION)
        });
        const defaultCompilation = await defaultShaderModule.getCompilationInfo();
        const defaultErrors = defaultCompilation.messages.filter((message) => message.type === 'error');
        if (defaultErrors.length > 0) {
            throw new Error(defaultErrors.map((message) => `Default Shader ABI WGSL line ${message.lineNum}:${message.linePos}: ${message.message}`).join('\n'));
        }
        const defaultPipeline = this._createStrokePipeline(defaultShaderModule, format);
        this.sdfPipeline = defaultPipeline;
        this._strokePipelines.set(shaderPipelineKey(DEFAULT_WGSL_SOURCE, SHADER_API_VERSION), defaultPipeline);

        const compositeShaderModule = this.device.createShaderModule({
            code: textureShaderCode
        });

        this._compositeLayout = this.device.createBindGroupLayout({
            entries: [{
                binding: 0,
                visibility: GPUShaderStage.FRAGMENT,
                texture: {}
            }, {
                binding: 1,
                visibility: GPUShaderStage.FRAGMENT,
                sampler: {}
            }, {
                binding: 2,
                visibility: GPUShaderStage.FRAGMENT,
                buffer: { type: 'uniform' }
            }]
        });

        this._compositePipeline = this.device.createRenderPipeline({
            layout: this.device.createPipelineLayout({
                bindGroupLayouts: [this._compositeLayout]
            }),
            vertex: {
                module: compositeShaderModule,
                entryPoint: 'n1_internal_vertex_main',
            },
            fragment: {
                module: compositeShaderModule,
                entryPoint: 'n1_internal_fragment_main',
                targets: [{
                    format,
                    blend: {
                        color: {
                            srcFactor: 'src-alpha',
                            dstFactor: 'one-minus-src-alpha',
                            operation: 'add',
                        },
                        alpha: {
                            srcFactor: 'one',
                            dstFactor: 'one-minus-src-alpha',
                            operation: 'add',
                        }
                    }
                }]
            },
            primitive: { topology: 'triangle-strip' }
        });

        this._sampler = this.device.createSampler({
            magFilter: 'linear',
            minFilter: 'linear',
        });

        if (defaultCompilation.messages.length > 0) {
            console.warn('Default Shader ABI WGSL 编译报告:');
            defaultCompilation.messages.forEach((msg: GPUCompilationMessage) => {
                console.log(`[${msg.type}] 行 ${msg.lineNum}:${msg.linePos} - ${msg.message}`);
            });
        }
    }

    private _createStrokePipeline(shaderModule: GPUShaderModule, format = this._strokeFormat): GPURenderPipeline {
        return this.device.createRenderPipeline({
            layout: this._strokePipelineLayout,
            vertex: {
                module: shaderModule,
                entryPoint: 'n1_vertex_main',
            },
            fragment: {
                module: shaderModule,
                entryPoint: 'n1_fragment_main',
                targets: [{ format }]
            },
            primitive: { topology: 'triangle-strip' }
        });
    }

    /** Return a cached Shader ABI pipeline for a user-owned WGSL module. */
    async getStrokePipeline(shaderSource: string, shaderApiVersion = SHADER_API_VERSION): Promise<GPURenderPipeline> {
        this._assertReady();
        if (typeof shaderSource !== 'string') {
            throw new TypeError('shaderSource must be a string');
        }
        const cacheKey = shaderPipelineKey(shaderSource, shaderApiVersion);
        const cachedPipeline = this._strokePipelines.get(cacheKey);
        if (cachedPipeline) return cachedPipeline;

        const pendingCandidate = this._strokePipelineCandidates.get(cacheKey);
        if (pendingCandidate) return pendingCandidate;

        const candidate = (async () => {
            for (const diagnostic of scanShaderAbiUsage(shaderSource)) {
                console.warn(`Shader ABI v${shaderApiVersion} warning at user line ${diagnostic.line}: ${diagnostic.message}`);
            }
            const composition = composeShaderModule(shaderSource, shaderApiVersion);
            const shaderModule = this.device.createShaderModule({ code: composition.source });
            const compilation = await shaderModule.getCompilationInfo();
            const errors = compilation.messages.filter((message) => message.type === 'error');
            if (errors.length > 0) {
                throw new ShaderCompilationError(errors.map((message) => ({
                    line: composition.userLineForComposedLine(message.lineNum),
                    column: Number.isFinite(message.linePos) && message.linePos > 0 ? message.linePos : null,
                    message: message.message,
                })));
            }
            let pipeline: GPURenderPipeline;
            try {
                pipeline = await this.device.createRenderPipelineAsync({
                    layout: this._strokePipelineLayout,
                    vertex: {
                        module: shaderModule,
                        entryPoint: 'n1_vertex_main',
                    },
                    fragment: {
                        module: shaderModule,
                        entryPoint: 'n1_fragment_main',
                        targets: [{ format: this._strokeFormat }]
                    },
                    primitive: { topology: 'triangle-strip' }
                });
            } catch (error) {
                this._assertReady();
                const message = error instanceof Error && error.message
                    ? error.message
                    : 'WebGPU rejected the shader pipeline candidate';
                throw new ShaderCompilationError([{ line: null, column: null, message }]);
            }
            this._assertReady();
            this._strokePipelines.set(cacheKey, pipeline);
            return pipeline;
        })();
        this._strokePipelineCandidates.set(cacheKey, candidate);
        try {
            return await candidate;
        } finally {
            if (this._strokePipelineCandidates.get(cacheKey) === candidate) {
                this._strokePipelineCandidates.delete(cacheKey);
            }
        }
    }

    destroy(): void {
        if (this.state === 'destroyed') return;
        this.destroying = true;

        const wasReady = this.state === 'ready';
        let destroyError: unknown;
        let hasDestroyError = false;
        const attempt = (operation: () => void): void => {
            try {
                operation();
            } catch (error) {
                if (!hasDestroyError) {
                    destroyError = error;
                    hasDestroyError = true;
                }
            }
        };

        try {
            if (this.currentPass) {
                attempt(() => this.currentPass?.end());
            }
            this.resources.forEach((resource) => attempt(() => resource.destroy?.()));
            if (wasReady) {
                attempt(() => this._sceneUniBuf.destroy());
                attempt(() => this.context.unconfigure());
                attempt(() => this.device.destroy());
            }
        } finally {
            this.currentPass = null;
            this.currentEncoder = null;
            this.resources.clear();
            this._strokePipelines.clear();
            this._strokePipelineCandidates.clear();
            this.state = 'destroyed';
        }

        if (hasDestroyError) throw destroyError;
    }

    resize(width: number, height: number): void {
        this._assertReady();
        this.canvas.width = width;
        this.canvas.height = height;

        console.log(`set uniform resolution=${width},${height}`);
        const resolution = new Float32Array([width, height]);
        this.device.queue.writeBuffer(this._sceneUniBuf, 0, resolution);
    }

    beginFrame(time: readonly [low: number, high: number] = [0, 0], clear = false): void {
        this._assertReady();
        if (this.currentEncoder) {
            throw new Error('A render frame is already active');
        }
        void clear;
        const encoder = this.device.createCommandEncoder();
        this.device.queue.writeBuffer(this._sceneUniBuf, 8, new Uint32Array(time));
        this.currentEncoder = encoder;
    }

    endFrame(activeTex: GPUTexture | null = null): void {
        const encoder = this._requireEncoder();
        if (this.currentPass) {
            throw new Error('Cannot end render frame while a render pass is active');
        }

        try {
            if (activeTex) {
                encoder.copyTextureToTexture(
                    { texture: activeTex },
                    { texture: this.context.getCurrentTexture() },
                    {
                        width: this.canvas.width,
                        height: this.canvas.height,
                    }
                );
            }

            const commandBuffer = encoder.finish();
            this.device.queue.submit([commandBuffer]);
        } finally {
            this.currentEncoder = null;
        }
    }

    beginRenderPass(
        texture: GPUTexture,
        uniformBindGroup: GPUBindGroup,
        clear = false,
        strokePipeline?: GPURenderPipeline,
    ): void {
        const encoder = this._requireEncoder();
        if (this.currentPass) {
            throw new Error('A render pass is already active');
        }

        this.currentPass = encoder.beginRenderPass({
            colorAttachments: [{
                view: texture.createView(),
                loadOp: clear ? 'clear' : 'load',
                storeOp: 'store',
                clearValue: { r: 0.0, g: 0.0, b: 0.0, a: 0.0 }
            }]
        });

        const pass = this._requirePass();
        pass.setPipeline(strokePipeline ?? this.sdfPipeline);
        pass.setBindGroup(1, uniformBindGroup);
    }

    endRenderPass(): void {
        const pass = this._requirePass();
        try {
            pass.end();
        } finally {
            this.currentPass = null;
        }
    }

    drawStrokes(bindGroup: GPUBindGroup, spatialBindGroup?: GPUBindGroup): void {
        const pass = this._requirePass();
        pass.setBindGroup(0, bindGroup);
        if (spatialBindGroup) pass.setBindGroup(2, spatialBindGroup);
        // vertex在shader内是硬编码的，对应4个顶点
        pass.draw(4);
    }

    compositeLayers(layers: Iterable<CompositeLayer>): void {
        const encoder = this._requireEncoder();
        if (this.currentPass) {
            throw new Error('Cannot composite layers while a render pass is active');
        }

        const canvasTexture = this.context.getCurrentTexture();
        this.currentPass = encoder.beginRenderPass({
            colorAttachments: [{
                view: canvasTexture.createView(),
                loadOp: 'clear',
                storeOp: 'store',
                clearValue: { r: 1.0, g: 1.0, b: 1.0, a: 1.0 }
            }]
        });

        try {
            const pass = this._requirePass();
            pass.setPipeline(this._compositePipeline);

            for (const layer of layers) {
                if (!layer.persistTex) continue;

                const bindGroup = layer.getCompositeBindGroup(this._compositeLayout, this._sampler);
                if (bindGroup) {
                    pass.setBindGroup(0, bindGroup);
                    pass.draw(4);
                }
            }
        } finally {
            try {
                this.currentPass?.end();
            } finally {
                this.currentPass = null;
            }
        }
    }
}
