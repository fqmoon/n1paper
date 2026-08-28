// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import strokeShaderCode from './stroke.wgsl?raw';
import textureShaderCode from './texture.wgsl?raw';

export interface CompositeLayer {
    persistTex: GPUTexture | null;
    getCompositeBindGroup(layout: GPUBindGroupLayout, sampler: GPUSampler): GPUBindGroup | null;
}

export class WebGPURenderer {
    canvas: HTMLCanvasElement;
    device: GPUDevice = null!;
    context: GPUCanvasContext = null!;
    sdfPipeline: GPURenderPipeline = null!;
    resources: Set<{ destroy?: () => void }>;
    private _strokeLayout: GPUBindGroupLayout = null!;
    private _uniformLayout: GPUBindGroupLayout = null!;
    private _sceneUniBuf: GPUBuffer = null!;
    private _compositeLayout: GPUBindGroupLayout = null!;
    private _compositePipeline: GPURenderPipeline = null!;
    private _sampler: GPUSampler = null!;
    private currentEncoder: GPUCommandEncoder = null!;
    private currentPass: GPURenderPassEncoder = null!;
    inited: boolean;

    constructor(canvas: HTMLCanvasElement) {
        /**
         * @type HTMLCanvasElement
         */
        this.canvas = canvas;
        /**
         * @type GPUDevice
         */
        this.device = null!;
        /**
         * @type GPUCanvasContext
         */
        this.context = null!;
        /**
         * @type GPURenderPipeline
         */
        this.sdfPipeline = null!;
        // TODO 与ResourceMgr存在重复？现在没有使用
        // 此处只是当前类自己追踪以反注册，与object id相关的在ResourceManager中
        this.resources = new Set(); // 跟踪所有GPU资源

        /**
         * @type GPUBindGroupLayout
         */
        this._strokeLayout = null!;
        /**
         * @type GPUBindGroupLayout
         */
        this._uniformLayout = null!;

        /**
         * @type GPUBuffer
         */
        this._sceneUniBuf = null!;

        this.inited = false
    }

    getStrokeLayout(): GPUBindGroupLayout {
        return this._strokeLayout;
    }

    async init() {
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
        this.device = await adapter.requestDevice();

        // 配置canvas上下文
        const context = this.canvas.getContext('webgpu');
        if (!context) throw new Error('Failed to get WebGPU canvas context');
        this.context = context;
        const canvasFormat = navigator.gpu.getPreferredCanvasFormat();

        this.context.configure({
            device: this.device,
            format: canvasFormat,
            usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_DST,
        });

        await this.createSdfPipeline(canvasFormat);

        this.inited = true
    }

    createLayerUniformBindGroup(viewBuffer: GPUBuffer): GPUBindGroup {
        return this.device.createBindGroup({
            layout: this._uniformLayout,
            entries: [{
                binding: 0,
                resource: { buffer: this._sceneUniBuf }
            }, {
                binding: 1,
                resource: { buffer: viewBuffer }
            }]
        });
    }

    async createSdfPipeline(format: GPUTextureFormat): Promise<void> {
        // TODO 删除，借用别处
        this._strokeLayout = this.device.createBindGroupLayout({
            entries: [{
                binding: 0,
                visibility: GPUShaderStage.FRAGMENT,
                buffer: { type: "read-only-storage" }
            }, {
                binding: 1,
                visibility: GPUShaderStage.FRAGMENT,
                buffer: { type: "read-only-storage" }
            }, {
                binding: 2,
                visibility: GPUShaderStage.FRAGMENT,
                buffer: { type: "uniform" }
            }, {
                binding: 3,
                visibility: GPUShaderStage.VERTEX,
                buffer: { type: "uniform" }
            }, {
                binding: 4,
                visibility: GPUShaderStage.FRAGMENT,
                buffer: { type: "uniform" }
            }]
        })

        this._uniformLayout = this.device.createBindGroupLayout({
            entries: [{
                binding: 0,
                visibility: GPUShaderStage.FRAGMENT | GPUShaderStage.VERTEX,
                buffer: { type: "uniform" }
            }, {
                binding: 1,
                visibility: GPUShaderStage.FRAGMENT | GPUShaderStage.VERTEX,
                buffer: { type: "uniform" }
            }]
        })

        this._sceneUniBuf = this.device.createBuffer({
            size: 8,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        })

        const pipelineLayout = this.device.createPipelineLayout({
            bindGroupLayouts: [this._strokeLayout, this._uniformLayout]
        })

        // TODO 路径后期需要提取
        const shaderCode = strokeShaderCode;

        const shaderModule = this.device.createShaderModule({
            code: shaderCode
        });

        // 创建渲染管线
        this.sdfPipeline = this.device.createRenderPipeline({
            layout: pipelineLayout,
            vertex: {
                module: shaderModule,
                entryPoint: 'vs_main',
            },
            fragment: {
                module: shaderModule,
                entryPoint: 'fs_main',
                targets: [{
                    format: format
                }]
            },
            primitive: {
                topology: 'triangle-strip'
            }
        });

        // 从外部文件加载图层混合/合成着色器
        const compositeShaderCode = textureShaderCode;

        const compositeShaderModule = this.device.createShaderModule({
            code: compositeShaderCode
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
                buffer: { type: "uniform" }
            }]
        });

        this._compositePipeline = this.device.createRenderPipeline({
            layout: this.device.createPipelineLayout({
                bindGroupLayouts: [this._compositeLayout]
            }),
            vertex: {
                module: compositeShaderModule,
                entryPoint: 'vs_main',
            },
            fragment: {
                module: compositeShaderModule,
                entryPoint: 'fs_main',
                targets: [{
                    format: format,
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
            primitive: {
                topology: 'triangle-strip'
            }
        });

        this._sampler = this.device.createSampler({
            magFilter: 'linear',
            minFilter: 'linear',
        });

        // 让gpu报告错误
        const compInfo = await shaderModule.getCompilationInfo();
        if (compInfo.messages.length > 0) {
            console.warn("WGSL 编译报告:");
            compInfo.messages.forEach((msg: GPUCompilationMessage) => {
                const type = msg.type; // 'error', 'warning', or 'info'
                console.log(`[${type}] 行 ${msg.lineNum}:${msg.linePos} - ${msg.message}`);

                // 如果你想在控制台精确定位出错的代码行
                if (type === 'error') {
                    const lines = shaderCode.split('\n');
                    console.log("%c 出错行内容: " + lines[msg.lineNum - 1], "color: red; font-weight: bold;");
                }
            });
        }
    }

    // 清理所有资源
    cleanup() {
        // 销毁所有GPU资源
        this.resources.forEach((resource: { destroy?: () => void }) => {
            if (resource && typeof resource.destroy === 'function') {
                resource.destroy();
            }
        });
        this.resources.clear();
        this._sampler = null!;
    }

    resize(width: number, height: number): void {
        this.canvas.width = width;
        this.canvas.height = height;

        console.log(`set uniform resolution=${width},${height}`)
        const resolution = new Float32Array([width, height])

        if (!this.device) {
            console.warn("device未初始化")
            return
        }

        this.device.queue.writeBuffer(this._sceneUniBuf, 0, resolution)
    }

    // 开始渲染帧（创建编码器和渲染通道）
    beginFrame(clear = false): void {
        if (!this.inited) return

        this.currentEncoder = this.device.createCommandEncoder();
    }

    // 结束渲染帧（提交命令）
    endFrame(activeTex: GPUTexture | null = null): void {
        if (!this.inited) return

        if (this.currentPass) {
            this.currentPass.end();
            console.warn("Render pass was not ended explicitly before endFrame.");
            this.currentPass = null!;
        }

        if (activeTex) {
            this.currentEncoder.copyTextureToTexture(
                { texture: activeTex },
                { texture: this.context.getCurrentTexture() },
                {
                    width: this.canvas.width,
                    height: this.canvas.height,
                });
        }

        if (this.currentEncoder) {
            const commandBuffer = this.currentEncoder.finish();
            this.device.queue.submit([commandBuffer]);
        }

        this.currentEncoder = null!;
        this.currentPass = null!;
    }

    // 开始渲染通道
    beginRenderPass(texture: GPUTexture, uniformBindGroup: GPUBindGroup, clear = false): void {
        this.currentPass = this.currentEncoder.beginRenderPass({
            colorAttachments: [{
                view: texture.createView(),
                loadOp: clear ? 'clear' : 'load',
                storeOp: 'store',
                clearValue: { r: 0.0, g: 0.0, b: 0.0, a: 0.0 }
            }]
        });

        this.currentPass.setPipeline(this.sdfPipeline);
        this.currentPass.setBindGroup(1, uniformBindGroup)
    }

    endRenderPass() {
        if (this.currentPass) {
            this.currentPass.end();
            this.currentPass = null!;
        }
    }

    drawStrokes(bindGroup: GPUBindGroup): void {
        this.currentPass.setBindGroup(0, bindGroup);
        // vertex在shader内是硬编码的，对应4个顶点
        this.currentPass.draw(4);
    }

    compositeLayers(layers: Iterable<CompositeLayer>): void {
        if (!this.inited) return;

        const canvasTexture = this.context.getCurrentTexture();
        const passEncoder = this.currentEncoder.beginRenderPass({
            colorAttachments: [{
                view: canvasTexture.createView(),
                loadOp: 'clear',
                storeOp: 'store',
                clearValue: { r: 1.0, g: 1.0, b: 1.0, a: 1.0 }
            }]
        });

        passEncoder.setPipeline(this._compositePipeline);

        for (const layer of layers) {
            if (!layer.persistTex) continue;

            const bindGroup = layer.getCompositeBindGroup(this._compositeLayout, this._sampler);
            if (bindGroup) {
                passEncoder.setBindGroup(0, bindGroup);
                passEncoder.draw(4);
            }
        }

        passEncoder.end();
    }
}
