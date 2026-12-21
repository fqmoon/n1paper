// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { DEFAULT_WGSL_SOURCE, DEFAULT_SHADER_PARAMETERS } from './brush-material.js';
import { composeShaderModule, composeShaderSource, scanShaderParameters, ShaderCompilationError, shaderPipelineKey, SHADER_API_VERSION } from './shader-abi.js';

import { encodeShaderStageUniform, SHADER_STAGE_UNIFORM_SIZE } from './shader-stage-uniform.js';
import { detectCanvasPresentCapabilities, QuantizedCanvasPresent, selectCanvasPresent } from './canvas-present.js';
import { DEFAULT_POINTER_STATE } from './pointer-state.js';
import type { N1PointerState } from './pointer-state.js';
import { WebGPUUnavailableError } from './webgpu-unavailable-error.js';

/**
 * Color format of Layer output textures and the base texture. Compatible canvases use
 * the same format so presentation stays one copy. WebKit and Gecko present through an
 * 8-bit canvas instead; see docs/adr/0009-float16-layer-textures.md.
 */
export const LAYER_TEXTURE_FORMAT: GPUTextureFormat = 'rgba16float';

/** Storage buffers already occupied by the fragment stage in groups 0 and 2 (3 + 5). */
export const EXISTING_FRAGMENT_STORAGE_BUFFERS = 8;
/** Highest storage-buffer count the renderer requests from the adapter for persistent buffers. */
export const PERSIST_STORAGE_BUFFER_LIMIT = 10;

/** Default Shader compilation report title; stays English with the rest of the SDK console output. */
export const DEFAULT_SHADER_COMPILATION_REPORT_TITLE = 'Default Shader ABI WGSL compilation report:';

/** One line of the default Shader compilation report; the message itself comes from the GPU compiler. */
export function formatDefaultShaderCompilationMessage(message: Pick<GPUCompilationMessage, 'type' | 'lineNum' | 'linePos' | 'message'>): string {
    return `[${message.type}] line ${message.lineNum}:${message.linePos} - ${message.message}`;
}

/** Bytes per pixel for the color formats this renderer can read back. */
export function bytesPerPixel(format: GPUTextureFormat): number {
    switch (format) {
        case 'rgba8unorm':
        case 'bgra8unorm':
            return 4;
        case 'rgba16float':
            return 8;
        default:
            throw new Error(`Unsupported frame format: ${format}`);
    }
}

/** IEEE-754 binary16 bits to Number; the texture stores little-endian half floats. */
export function decodeFloat16(bits: number): number {
    const sign = bits & 0x8000 ? -1 : 1;
    const exponent = (bits >> 10) & 0x1f;
    const fraction = bits & 0x3ff;
    if (exponent === 0) return sign * fraction * 2 ** -24;
    if (exponent === 0x1f) return fraction ? Number.NaN : sign * Number.POSITIVE_INFINITY;
    return sign * (1 + fraction / 1024) * 2 ** (exponent - 15);
}

/** Allocated size of the shared input uniform; bytes 0..24 carry the pointer and tool snapshots. */
const POINTER_UNIFORM_SIZE = 32;

/** Allocated size of the shared Scene Uniform; render and CSS sizes occupy the first 16 bytes. */
const SCENE_UNIFORM_SIZE = 48;
const SCENE_UNIFORM_CSS_RESOLUTION_OFFSET = 8;

function positiveDimension(value: number): number {
    return Number.isFinite(value) && value > 0 ? value : 1;
}

/**
 * CSS display size sampled from the canvas layout. Falls back to the backing size
 * as a whole pair, so a Shader conversion never divides by zero or NaN.
 */
function cssDisplayResolution(canvas: HTMLCanvasElement, width: number, height: number): [number, number] {
    const cssWidth = canvas.clientWidth;
    const cssHeight = canvas.clientHeight;
    if (Number.isFinite(cssWidth) && Number.isFinite(cssHeight) && cssWidth > 0 && cssHeight > 0) {
        return [cssWidth, cssHeight];
    }
    return [positiveDimension(width), positiveDimension(height)];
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
    private _pointerUniBuf!: GPUBuffer;
    private _stageLayout!: GPUBindGroupLayout;
    private _persistStageLayouts!: { readonly single: GPUBindGroupLayout; readonly dual: GPUBindGroupLayout };
    private _strokePipelineLayout!: GPUPipelineLayout;
    private _persistPipelineLayouts!: { readonly single: GPUPipelineLayout; readonly dual: GPUPipelineLayout };
    private _strokeFormat!: GPUTextureFormat;
    private _quantizedPresent?: QuantizedCanvasPresent;
    private _strokePipelines = new Map<string, GPURenderPipeline>();
    private _strokePipelineCandidates = new Map<string, Promise<GPURenderPipeline>>();
    private _sampler!: GPUSampler;
    private _baseTexture?: GPUTexture;
    private _defaultStageIndexBuffer?: GPUBuffer;
    private _defaultStageBindGroup?: GPUBindGroup;
    private currentEncoder: GPUCommandEncoder | null = null;
    private currentPass: GPURenderPassEncoder | null = null;
    private state: 'new' | 'ready' | 'destroyed' = 'new';
    private deviceLost = false;
    private destroying = false;
    private readonly captures = new Set<(error: Error) => void>();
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

    getBaseTexture(): GPUTexture {
        this._assertReady();
        return this._baseTexture!;
    }

    createStageBindGroup(inputTexture: GPUTexture, indexBuffer: GPUBuffer): GPUBindGroup {
        this._assertReady();
        return this._createStageBindGroup(inputTexture, indexBuffer);
    }

    /**
     * Stage bind group for a declared persistent layer. One buffer uses binding 3.
     * When both buffers exist, binding 3 is the pixel buffer and binding 4 is the memory buffer.
     * The memory ping-pong half lives in the uniform, not in a second binding.
     */
    createPersistStageBindGroup(
        inputTexture: GPUTexture,
        indexBuffer: GPUBuffer,
        buffer: GPUBuffer,
        memoryBuffer?: GPUBuffer,
    ): GPUBindGroup {
        this._assertReady();
        const entries: GPUBindGroupEntry[] = [
            { binding: 0, resource: inputTexture.createView() },
            { binding: 1, resource: this._sampler },
            { binding: 2, resource: { buffer: indexBuffer } },
            { binding: 3, resource: { buffer } },
        ];
        if (memoryBuffer) entries.push({ binding: 4, resource: { buffer: memoryBuffer } });
        return this.device.createBindGroup({
            layout: memoryBuffer ? this._persistStageLayouts.dual : this._persistStageLayouts.single,
            entries,
        });
    }

    /**
     * Zeroes a storage buffer on the queue. Safe to call between frames and during an
     * active frame: the clear is submitted before the not-yet-submitted frame encoder.
     */
    clearBuffer(buffer: GPUBuffer): void {
        this._assertReady();
        const encoder = this.device.createCommandEncoder();
        encoder.clearBuffer(buffer, 0, buffer.size);
        this.device.queue.submit([encoder.finish()]);
    }

    private _createStageBindGroup(inputTexture: GPUTexture, indexBuffer: GPUBuffer): GPUBindGroup {
        return this.device.createBindGroup({
            layout: this._stageLayout,
            entries: [{ binding: 0, resource: inputTexture.createView() }, {
                binding: 1, resource: this._sampler,
            }, {
                binding: 2, resource: { buffer: indexBuffer },
            }],
        });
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
            // 安全上下文先判：不安全时浏览器会把 navigator.gpu 整个藏起来，单看它无法
            // 区分「浏览器不支持」与「地址不是 HTTPS」。
            if (!window.isSecureContext) {
                throw new WebGPUUnavailableError(
                    'insecure-context',
                    'WebGPU requires a secure context (HTTPS/localhost)',
                );
            }
            // 检查WebGPU支持
            const gpu = navigator.gpu;
            if (!gpu) {
                throw new WebGPUUnavailableError(
                    'no-navigator-gpu',
                    'WebGPU not supported by this browser or device',
                );
            }

            // 请求适配器
            const adapter = await gpu.requestAdapter();
            if (!adapter) {
                throw new WebGPUUnavailableError('no-adapter', 'Failed to get WebGPU adapter');
            }

            // 持久缓冲需要额外的 fragment storage buffer 槽位；在加载任何文档之前总是请求
            // min(adapter, 10)，避免设备创建依赖文档内容。
            const requiredLimits: Record<string, number> = {
                maxStorageBuffersPerShaderStage: Math.min(adapter.limits.maxStorageBuffersPerShaderStage, PERSIST_STORAGE_BUFFER_LIMIT),
            };
            const adapterFragmentLimit = (adapter.limits as { maxStorageBuffersInFragmentStage?: number }).maxStorageBuffersInFragmentStage;
            if (typeof adapterFragmentLimit === 'number') {
                requiredLimits.maxStorageBuffersInFragmentStage = Math.min(adapterFragmentLimit, PERSIST_STORAGE_BUFFER_LIMIT);
            }

            // 请求设备
            acquiredDevice = await adapter.requestDevice({ requiredLimits });
            this.device = acquiredDevice;
            void acquiredDevice.lost.then((info) => {
                if (this.destroying || this.state === 'destroyed' || this.deviceLost) return;
                this.deviceLost = true;
                this.cancelCaptures(new Error('WebGPU device has been lost'));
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
            const capabilities = detectCanvasPresentCapabilities(navigator);
            const present = selectCanvasPresent(LAYER_TEXTURE_FORMAT, gpu, capabilities);
            context.configure({
                device: acquiredDevice,
                format: present.format,
                usage: present.usage,
                alphaMode: 'premultiplied',
            });

            await this._createSdfPipeline(LAYER_TEXTURE_FORMAT);
            if (present.quantize) this._quantizedPresent = await QuantizedCanvasPresent.create(acquiredDevice, present.format);
            this.state = 'ready';
        } catch (error) {
            this.destroying = true;
            try {
                acquiredContext?.unconfigure();
            } catch {
                // 保留初始化失败的原始异常。
            }
            try { this._sceneUniBuf?.destroy(); } catch { /* 保留初始化失败的原始异常。 */ }
            try { this._pointerUniBuf?.destroy(); } catch { /* 保留初始化失败的原始异常。 */ }
            try { this._defaultStageIndexBuffer?.destroy(); } catch { /* 保留初始化失败的原始异常。 */ }
            try { this._baseTexture?.destroy(); } catch { /* 保留初始化失败的原始异常。 */ }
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

    createLayerUniformBindGroup(viewBuffer: GPUBuffer, parameterBuffer: GPUBuffer): GPUBindGroup {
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
                resource: { buffer: parameterBuffer }
            }, {
                binding: 3,
                resource: { buffer: this._pointerUniBuf }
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
                binding: 3,
                visibility: GPUShaderStage.FRAGMENT | GPUShaderStage.VERTEX,
                buffer: { type: 'uniform' }
            }, {
                binding: 4,
                visibility: GPUShaderStage.FRAGMENT | GPUShaderStage.VERTEX,
                buffer: { type: 'uniform' }
            }, {
                binding: 5,
                visibility: GPUShaderStage.FRAGMENT | GPUShaderStage.VERTEX,
                buffer: { type: 'read-only-storage' }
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

        const stageEntries: GPUBindGroupLayoutEntry[] = [{
            binding: 0,
            visibility: GPUShaderStage.FRAGMENT,
            texture: { sampleType: 'float', viewDimension: '2d' },
        }, {
            binding: 1,
            visibility: GPUShaderStage.FRAGMENT,
            sampler: { type: 'filtering' },
        }, {
            binding: 2,
            visibility: GPUShaderStage.FRAGMENT,
            buffer: { type: 'uniform' },
        }];
        this._stageLayout = this.device.createBindGroupLayout({ entries: stageEntries });

        // 声明持久缓冲的层使用额外的 group(3) 布局；未声明层的布局与管线保持原样。
        // 一份缓冲占 binding 3。两份同时存在时 binding 3 是像素缓冲，binding 4 是内存缓冲。
        // ping-pong 的半区由 stage uniform 选择，不再占第二条绑定。
        const persistStorageEntry: GPUBindGroupLayoutEntry = {
            binding: 3, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'storage' },
        };
        const persistMemoryEntry: GPUBindGroupLayoutEntry = {
            binding: 4, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'storage' },
        };
        this._persistStageLayouts = {
            single: this.device.createBindGroupLayout({ entries: [...stageEntries, persistStorageEntry] }),
            dual: this.device.createBindGroupLayout({ entries: [...stageEntries, persistStorageEntry, persistMemoryEntry] }),
        };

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
            }, {
                binding: 3,
                visibility: GPUShaderStage.FRAGMENT | GPUShaderStage.VERTEX,
                buffer: { type: 'uniform' }
            }]
        });

        this._sceneUniBuf = this.device.createBuffer({
            label: 'rendererSceneUniform',
            size: SCENE_UNIFORM_SIZE,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        // Positive initial CSS size covers canvases whose first resize is skipped by a collapsed layout.
        this._uploadCssResolution(this.canvas.width, this.canvas.height);
        // Shared by every Layer bind group; contents are refreshed once per rendered frame.
        this._pointerUniBuf = this.device.createBuffer({
            label: 'rendererPointerUniform',
            size: POINTER_UNIFORM_SIZE,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });

        this._sampler = this.device.createSampler({
            addressModeU: 'clamp-to-edge',
            addressModeV: 'clamp-to-edge',
            magFilter: 'linear',
            minFilter: 'linear',
        });
        this._baseTexture = this.device.createTexture({
            label: 'rendererBaseTexture',
            size: { width: 1, height: 1, depthOrArrayLayers: 1 },
            format,
            usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
        });
        // 1x1 all-zero pixel in the format's own bytes-per-pixel: transparent black.
        this.device.queue.writeTexture(
            { texture: this._baseTexture },
            new Uint8Array(bytesPerPixel(format)),
            { bytesPerRow: bytesPerPixel(format), rowsPerImage: 1 },
            { width: 1, height: 1, depthOrArrayLayers: 1 },
        );
        this._defaultStageIndexBuffer = this.device.createBuffer({
            label: 'rendererDefaultStageIndex',
            size: SHADER_STAGE_UNIFORM_SIZE,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        this.device.queue.writeBuffer(this._defaultStageIndexBuffer, 0, encodeShaderStageUniform(0, 0, DEFAULT_SHADER_PARAMETERS, true));
        this._defaultStageBindGroup = this._createStageBindGroup(this._baseTexture, this._defaultStageIndexBuffer);

        const pipelineLayout = this.device.createPipelineLayout({
            bindGroupLayouts: [this._strokeLayout, this._uniformLayout, this._spatialLayout, this._stageLayout]
        });

        this._strokePipelineLayout = pipelineLayout;
        this._persistPipelineLayouts = {
            single: this.device.createPipelineLayout({
                bindGroupLayouts: [this._strokeLayout, this._uniformLayout, this._spatialLayout, this._persistStageLayouts.single],
            }),
            dual: this.device.createPipelineLayout({
                bindGroupLayouts: [this._strokeLayout, this._uniformLayout, this._spatialLayout, this._persistStageLayouts.dual],
            }),
        };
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

        if (defaultCompilation.messages.length > 0) {
            console.warn(DEFAULT_SHADER_COMPILATION_REPORT_TITLE);
            defaultCompilation.messages.forEach((msg: GPUCompilationMessage) => {
                console.log(formatDefaultShaderCompilationMessage(msg));
            });
        }
    }

    private _createStrokePipeline(shaderModule: GPUShaderModule, format = this._strokeFormat): GPURenderPipeline {
        return this.device.createRenderPipeline({
            layout: this._strokePipelineLayout,
            vertex: {
                module: shaderModule,
                entryPoint: 'n1_internal_fullscreen_vertex_main',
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
    async getStrokePipeline(shaderSource: string, shaderApiVersion: number = SHADER_API_VERSION): Promise<GPURenderPipeline> {
        this._assertReady();
        if (typeof shaderSource !== 'string') {
            throw new TypeError('shaderSource must be a string');
        }
        const cacheKey = shaderPipelineKey(shaderSource, shaderApiVersion);
        const cachedPipeline = this._strokePipelines.get(cacheKey);
        if (cachedPipeline) return cachedPipeline;

        const pendingCandidate = this._strokePipelineCandidates.get(cacheKey);
        if (pendingCandidate) return pendingCandidate;

        // 一份缓冲占一条 group(3) storage 绑定，两份同时存在占两条。像素缓冲原地，内存缓冲的半区在 uniform 里。
        const scanned = scanShaderParameters(shaderSource);
        const declared = scanned.parameters;
        const hasPixel = declared.n1_persist_pixel !== null;
        const hasMemory = declared.n1_persist_memory !== null;
        const pipelineLayout = !hasPixel && !hasMemory
            ? this._strokePipelineLayout
            : hasPixel && hasMemory
                ? this._persistPipelineLayouts.dual
                : this._persistPipelineLayouts.single;

        const candidate = (async () => {
            for (const diagnostic of scanned.warnings) {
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
                    layout: pipelineLayout,
                    vertex: {
                        module: shaderModule,
                        entryPoint: 'n1_internal_fullscreen_vertex_main',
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
        this.cancelCaptures(new Error('WebGPURenderer has been destroyed'));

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
                attempt(() => this._pointerUniBuf.destroy());
                if (this._defaultStageIndexBuffer) attempt(() => this._defaultStageIndexBuffer?.destroy());
                if (this._baseTexture) attempt(() => this._baseTexture?.destroy());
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
        // Sampled after the backing size is set, so a canvas without CSS size reports the new size.
        this._uploadCssResolution(width, height);
    }

    /** Uploads the canvas CSS display size; layout changes arrive through resize(). */
    private _uploadCssResolution(backingWidth: number, backingHeight: number): void {
        const css = cssDisplayResolution(this.canvas, backingWidth, backingHeight);
        this.device.queue.writeBuffer(this._sceneUniBuf, SCENE_UNIFORM_CSS_RESOLUTION_OFFSET, new Float32Array(css));
    }

    private cancelCaptures(error: Error): void {
        for (const cancel of [...this.captures]) cancel(error);
    }

    /** Copies a borrowed, already submitted output before asynchronous readback. */
    captureImage(texture: GPUTexture | null, width: number, height: number): Promise<ImageBitmap> {
        return new Promise((resolve, reject) => {
            let buffer: GPUBuffer | null = null;
            let settled = false;
            const finish = (error?: unknown, bitmap?: ImageBitmap): void => {
                if (settled) { bitmap?.close(); return; }
                settled = true;
                this.captures.delete(cancel);
                buffer?.destroy();
                buffer = null;
                if (bitmap) resolve(bitmap);
                else reject(error);
            };
            const cancel = (error: Error): void => finish(error);
            try {
                this._assertReady();
                if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
                    throw new Error('No valid frame dimensions are available');
                }
                this.captures.add(cancel);
                const pixels = new Uint8ClampedArray(width * height * 4);
                let readback: Promise<void> = Promise.resolve();
                if (texture) {
                    const pixelSize = bytesPerPixel(texture.format);
                    const bytesPerRow = Math.ceil(width * pixelSize / 256) * 256;
                    buffer = this.device.createBuffer({
                        size: bytesPerRow * height,
                        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
                    });
                    const readBuffer = buffer;
                    this.device.pushErrorScope('validation');
                    let validation: Promise<GPUError | null>;
                    try {
                        const encoder = this.device.createCommandEncoder();
                        encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow }, { width, height });
                        this.device.queue.submit([encoder.finish()]);
                    } finally {
                        validation = this.device.popErrorScope();
                        // Consume the scope even if command encoding throws.
                        void validation.catch(() => undefined);
                    }
                    // Both operations start now; no shared texture is read after an await.
                    readback = Promise.all([readBuffer.mapAsync(GPUMapMode.READ), validation]).then(([, error]) => {
                        if (settled) return;
                        if (error) throw new Error(error.message);
                        const mapped = new Uint8Array(readBuffer.getMappedRange());
                        const format = texture.format;
                        const bgra = format === 'bgra8unorm';
                        for (let y = 0; y < height; y += 1) {
                            for (let x = 0; x < width; x += 1) {
                                const source = y * bytesPerRow + x * pixelSize;
                                const target = (y * width + x) * 4;
                                if (format === 'rgba16float') {
                                    // Stored premultiplied; ImageData expects straight alpha in 8 bits.
                                    const r = decodeFloat16(mapped[source] | (mapped[source + 1] << 8));
                                    const g = decodeFloat16(mapped[source + 2] | (mapped[source + 3] << 8));
                                    const b = decodeFloat16(mapped[source + 4] | (mapped[source + 5] << 8));
                                    const alpha = decodeFloat16(mapped[source + 6] | (mapped[source + 7] << 8));
                                    pixels[target] = alpha > 0 ? r * 255 / alpha : 0;
                                    pixels[target + 1] = alpha > 0 ? g * 255 / alpha : 0;
                                    pixels[target + 2] = alpha > 0 ? b * 255 / alpha : 0;
                                    pixels[target + 3] = alpha * 255;
                                    continue;
                                }
                                const alpha = mapped[source + 3];
                                pixels[target] = alpha ? mapped[source + (bgra ? 2 : 0)] * 255 / alpha : 0;
                                pixels[target + 1] = alpha ? mapped[source + 1] * 255 / alpha : 0;
                                pixels[target + 2] = alpha ? mapped[source + (bgra ? 0 : 2)] * 255 / alpha : 0;
                                pixels[target + 3] = alpha;
                            }
                        }
                        readBuffer.unmap();
                    });
                }
                void readback.then(async () => {
                    if (settled) return;
                    const bitmap = await createImageBitmap(new ImageData(pixels, width, height));
                    finish(undefined, bitmap);
                }).catch((error) => finish(error));
            } catch (error) { finish(error); }
        });
    }

    beginFrame(realTime: readonly [low: number, high: number] = [0, 0], animationTime: readonly [low: number, high: number] = [0, 0], animationRate = 0, pointerState: Readonly<N1PointerState> = DEFAULT_POINTER_STATE): void {
        this._assertReady();
        if (this.currentEncoder) {
            throw new Error('A render frame is already active');
        }
        const encoder = this.device.createCommandEncoder();
        this.device.queue.writeBuffer(this._sceneUniBuf, 16, new Uint32Array([...realTime, ...animationTime]));
        const playback = new ArrayBuffer(8);
        const playbackView = new DataView(playback);
        playbackView.setFloat32(0, animationRate, true);
        playbackView.setUint32(4, 0, true);
        this.device.queue.writeBuffer(this._sceneUniBuf, 32, playback);
        // One upload per frame; x/y are f32, device/action/tool type stay exact u32.
        const pointer = new ArrayBuffer(POINTER_UNIFORM_SIZE);
        const pointerView = new DataView(pointer);
        pointerView.setFloat32(0, pointerState.x, true);
        pointerView.setFloat32(4, pointerState.y, true);
        pointerView.setUint32(8, pointerState.device, true);
        pointerView.setUint32(12, pointerState.action, true);
        pointerView.setUint32(16, pointerState.toolType, true);
        pointerView.setFloat32(20, pointerState.toolSize, true);
        this.device.queue.writeBuffer(this._pointerUniBuf, 0, pointer);
        this.currentEncoder = encoder;
    }

    /** Explicitly clear the full canvas; the 1×1 base texture cannot be copied to it. */
    clearCanvasTransparent(): void {
        const encoder = this._requireEncoder();
        if (this.currentPass) throw new Error('Cannot clear canvas while a render pass is active');
        const pass = encoder.beginRenderPass({
            colorAttachments: [{
                view: this.context.getCurrentTexture().createView(),
                loadOp: 'clear',
                storeOp: 'store',
                clearValue: { r: 0, g: 0, b: 0, a: 0 },
            }],
        });
        pass.end();
    }

    endFrame(activeTex: GPUTexture | null = null): void {
        const encoder = this._requireEncoder();
        if (this.currentPass) {
            throw new Error('Cannot end render frame while a render pass is active');
        }

        try {
            if (activeTex) {
                if (this._quantizedPresent) {
                    this._quantizedPresent.draw(encoder, activeTex, this.context.getCurrentTexture());
                } else {
                    encoder.copyTextureToTexture(
                        { texture: activeTex },
                        { texture: this.context.getCurrentTexture() },
                        {
                            width: this.canvas.width,
                            height: this.canvas.height,
                        }
                    );
                }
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
        stageBindGroup?: GPUBindGroup,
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
        pass.setBindGroup(3, stageBindGroup ?? this._defaultStageBindGroup!);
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

}
