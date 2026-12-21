// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/** Browser signals that choose the canvas present path. Absent fields are not WebKit. */
export interface CanvasPresentSignals {
    userAgent?: string;
    platform?: string;
    maxTouchPoints?: number;
}

const NON_WEBKIT_ENGINE = /Chrome|Chromium|Edg|OPR|CriOS|FxiOS|EdgiOS/;
const GECKO_ENGINE = /Gecko\/\d/;

/** Compatibility facts observed for presenting the half-float layer on the canvas. */
export interface CanvasPresentCapabilities {
    /** Whether a canvas context can be configured with rgba16float. */
    readonly halfFloatCanvasSupported: boolean;
    /** Whether presenting a premultiplied rgba16float canvas preserves alpha. */
    readonly halfFloatCanvasPreservesAlpha: boolean;
}

/**
 * WebKit drops premultiplied alpha when presenting an rgba16float canvas, so transparent
 * paper becomes black. iOS browsers are WebKit even when their name is not Safari.
 * A desktop-mode iPad reports a Mac platform with touch points.
 */
function isWebKit(signals: CanvasPresentSignals | null | undefined): boolean {
    const userAgent = signals?.userAgent ?? '';
    if (/iPhone|iPad|iPod/.test(userAgent)) return true;
    if (signals?.platform === 'MacIntel' && (signals.maxTouchPoints ?? 0) > 1) return true;
    return /AppleWebKit/.test(userAgent) && !NON_WEBKIT_ENGINE.test(userAgent);
}

/** Firefox (desktop and Android) rejects rgba16float canvas configuration. */
function isGecko(signals: CanvasPresentSignals | null | undefined): boolean {
    if (isWebKit(signals)) return false;
    return GECKO_ENGINE.test(signals?.userAgent ?? '');
}

/** Detects canvas presentation compatibility without touching the GPU. */
export function detectCanvasPresentCapabilities(
    signals: CanvasPresentSignals | null | undefined,
): CanvasPresentCapabilities {
    if (isWebKit(signals)) {
        return {
            halfFloatCanvasSupported: true,
            halfFloatCanvasPreservesAlpha: false,
        };
    }
    if (isGecko(signals)) {
        return {
            halfFloatCanvasSupported: false,
            halfFloatCanvasPreservesAlpha: false,
        };
    }
    return {
        halfFloatCanvasSupported: true,
        halfFloatCanvasPreservesAlpha: true,
    };
}

export interface CanvasPresentChoice {
    readonly quantize: boolean;
    readonly format: GPUTextureFormat;
    readonly usage: GPUTextureUsageFlags;
}

/** Half-float copy when both capabilities hold; incompatible canvases get the platform's 8-bit format. */
export function selectCanvasPresent(
    layerFormat: GPUTextureFormat,
    gpu: { getPreferredCanvasFormat(): GPUTextureFormat },
    capabilities: CanvasPresentCapabilities,
): CanvasPresentChoice {
    if (capabilities.halfFloatCanvasSupported && capabilities.halfFloatCanvasPreservesAlpha) {
        return {
            quantize: false,
            format: layerFormat,
            usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_DST,
        };
    }
    return {
        quantize: true,
        format: gpu.getPreferredCanvasFormat(),
        usage: GPUTextureUsage.RENDER_ATTACHMENT,
    };
}

const CANVAS_PRESENT_WGSL = `
@group(0) @binding(0) var source: texture_2d<f32>;

@vertex
fn vertexMain(@builtin(vertex_index) vertex_index: u32) -> @builtin(position) vec4f {
    if (vertex_index == 0u) { return vec4f(-1.0, -1.0, 0.0, 1.0); }
    if (vertex_index == 1u) { return vec4f(1.0, -1.0, 0.0, 1.0); }
    if (vertex_index == 2u) { return vec4f(-1.0, 1.0, 0.0, 1.0); }
    return vec4f(1.0, 1.0, 0.0, 1.0);
}

@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
    return textureLoad(source, vec2i(position.xy), 0);
}
`;

/** Draws premultiplied half-float texels into an 8-bit canvas with no color transform. */
export class QuantizedCanvasPresent {
    private constructor(
        private readonly device: GPUDevice,
        private readonly layout: GPUBindGroupLayout,
        private readonly pipeline: GPURenderPipeline,
    ) {}

    static async create(device: GPUDevice, format: GPUTextureFormat): Promise<QuantizedCanvasPresent> {
        const shaderModule = device.createShaderModule({
            label: 'rendererCanvasPresent',
            code: CANVAS_PRESENT_WGSL,
        });
        const compilation = await shaderModule.getCompilationInfo();
        const errors = compilation.messages.filter((message) => message.type === 'error');
        if (errors.length > 0) {
            throw new Error(errors.map((message) => `Canvas present WGSL line ${message.lineNum}:${message.linePos}: ${message.message}`).join('\n'));
        }
        const layout = device.createBindGroupLayout({
            label: 'rendererCanvasPresent',
            entries: [{
                binding: 0,
                visibility: GPUShaderStage.FRAGMENT,
                texture: { sampleType: 'float', viewDimension: '2d' },
            }],
        });
        const pipeline = device.createRenderPipeline({
            label: 'rendererCanvasPresent',
            layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
            vertex: { module: shaderModule, entryPoint: 'vertexMain' },
            fragment: {
                module: shaderModule,
                entryPoint: 'fragmentMain',
                targets: [{ format }],
            },
            primitive: { topology: 'triangle-strip' },
        });
        return new QuantizedCanvasPresent(device, layout, pipeline);
    }

    draw(encoder: GPUCommandEncoder, source: GPUTexture, destination: GPUTexture): void {
        const pass = encoder.beginRenderPass({
            colorAttachments: [{
                view: destination.createView(),
                loadOp: 'clear',
                storeOp: 'store',
                clearValue: { r: 0, g: 0, b: 0, a: 0 },
            }],
        });
        pass.setPipeline(this.pipeline);
        pass.setBindGroup(0, this.device.createBindGroup({
            layout: this.layout,
            entries: [{ binding: 0, resource: source.createView() }],
        }));
        pass.draw(4);
        pass.end();
    }
}
