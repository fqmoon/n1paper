// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect } from 'vitest';
import { scanShaderParameters } from '../shader-abi.ts';
import { encodeShaderStageUniform, SHADER_STAGE_UNIFORM_SIZE } from '../shader-stage-uniform.ts';
import { SpatialGpuObject } from '../spatial-gpu-object.ts';
import { LAYER_TEXTURE_FORMAT, WebGPURenderer, bytesPerPixel, decodeFloat16 } from '../webgpu-renderer.ts';

export async function createHarness() {
    const canvas = document.createElement('canvas');
    const renderer = new WebGPURenderer(canvas);
    await renderer.init();
    const device = renderer.device;

    // Real buffers and bind groups are used for every draw, including ABI groups
    // which these custom fragment shaders intentionally do not read.
    const strokeBuffers = [
        device.createBuffer({ size: 12, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }),
        // Count, alignment padding, and one Stroke.
        device.createBuffer({ size: 40, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }),
        device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }),
        device.createBuffer({ size: 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }),
    ];
    // Preview count plus one packed flags word; count starts at zero.
    strokeBuffers.push(device.createBuffer({ size: 8, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }));
    const strokeBindGroup = device.createBindGroup({
        layout: renderer.getStrokeLayout(),
        entries: strokeBuffers.map((buffer, index) => ({
            binding: [0, 1, 3, 4, 5][index],
            resource: { buffer },
        })),
    });
    const spatial = new SpatialGpuObject(device, renderer.getSpatialLayout());
    const viewBuffer = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const parameterBuffer = device.createBuffer({ size: 16 * 256, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(viewBuffer, 0, new Float32Array([0, 0, 1, 0]));
    device.queue.writeBuffer(parameterBuffer, 0, new Uint32Array([0xffffffff]));
    const uniforms = renderer.createLayerUniformBindGroup(viewBuffer, parameterBuffer);

    return {
        renderer,
        device,
        strokeBuffers,
        viewBuffer,
        parameterBuffer,
        strokeBindGroup,
        spatial,
        uniforms,
        destroy() {
            spatial.destroy();
            for (const buffer of [...strokeBuffers, viewBuffer, parameterBuffer]) buffer.destroy();
            renderer.destroy();
        },
    };
}

export function createLayerTexture(device, width, height, format = LAYER_TEXTURE_FORMAT) {
    return device.createTexture({
        size: { width, height, depthOrArrayLayers: 1 },
        format,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
    });
}

async function copyTextureToBytes(device, texture, width, height) {
    const pixelSize = bytesPerPixel(texture.format);
    const bytesPerRow = Math.ceil(width * pixelSize / 256) * 256;
    const buffer = device.createBuffer({
        size: bytesPerRow * height,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    try {
        const encoder = device.createCommandEncoder();
        encoder.copyTextureToBuffer(
            { texture },
            { buffer, bytesPerRow, rowsPerImage: height },
            { width, height, depthOrArrayLayers: 1 },
        );
        device.queue.submit([encoder.finish()]);
        await buffer.mapAsync(GPUMapMode.READ);
        const padded = new Uint8Array(buffer.getMappedRange()).slice();
        buffer.unmap();
        return { padded, bytesPerRow, pixelSize };
    } finally {
        buffer.destroy();
    }
}

/** Rounds a stored channel value to its 8-bit unorm equivalent. */
function toByte(value) {
    return Math.round(Math.min(1, Math.max(0, value)) * 255);
}

/** Reads a color texture back as premultiplied RGBA bytes, decoding half floats when present. */
export async function readTexture(device, texture, width, height) {
    const { padded, bytesPerRow, pixelSize } = await copyTextureToBytes(device, texture, width, height);
    const pixels = new Uint8Array(width * height * 4);
    const halfFloat = texture.format === 'rgba16float';
    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            const source = y * bytesPerRow + x * pixelSize;
            const target = (y * width + x) * 4;
            if (halfFloat) {
                for (let channel = 0; channel < 4; channel += 1) {
                    pixels[target + channel] = toByte(decodeFloat16(padded[source + channel * 2] | (padded[source + channel * 2 + 1] << 8)));
                }
                continue;
            }
            pixels.set(padded.subarray(source, source + 4), target);
        }
    }
    return pixels;
}

/** Reads a color texture back as premultiplied RGBA floats, without quantising to bytes. */
export async function readTextureFloats(device, texture, width, height) {
    const { padded, bytesPerRow, pixelSize } = await copyTextureToBytes(device, texture, width, height);
    const pixels = new Float32Array(width * height * 4);
    const halfFloat = texture.format === 'rgba16float';
    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            const source = y * bytesPerRow + x * pixelSize;
            const target = (y * width + x) * 4;
            for (let channel = 0; channel < 4; channel += 1) {
                pixels[target + channel] = halfFloat
                    ? decodeFloat16(padded[source + channel * 2] | (padded[source + channel * 2 + 1] << 8))
                    : padded[source + channel] / 255;
            }
        }
    }
    return pixels;
}

/** Copies a storage/vertex buffer back to host memory as raw bytes. */
export async function readBuffer(device, buffer, byteLength) {
    const readback = device.createBuffer({
        size: byteLength,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    try {
        const encoder = device.createCommandEncoder();
        encoder.copyBufferToBuffer(buffer, 0, readback, 0, byteLength);
        device.queue.submit([encoder.finish()]);
        await readback.mapAsync(GPUMapMode.READ);
        const bytes = new Uint8Array(readback.getMappedRange()).slice();
        readback.unmap();
        return bytes;
    } finally {
        readback.destroy();
    }
}

export async function renderLayers(harness, shaderSources, width, height, activeLayerIndex = shaderSources.length - 1,
    { stateChangedAtUs = 0, realTime = [0, 0], animationRate = 0, floatPixels = false } = {}) {
    const { renderer, device } = harness;
    const format = LAYER_TEXTURE_FORMAT;
    renderer.resize(width, height);

    const textures = [];
    const indexBuffers = [];
    let validationScopeOpen = false;
    try {
        const stages = [];
        for (let index = 0; index < shaderSources.length; index += 1) {
            const output = createLayerTexture(device, width, height, format);
            const indexBuffer = device.createBuffer({ size: SHADER_STAGE_UNIFORM_SIZE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
            device.queue.writeBuffer(indexBuffer, 0, encodeShaderStageUniform(index, stateChangedAtUs, scanShaderParameters(shaderSources[index]).parameters, index === activeLayerIndex));
            const input = index === 0 ? renderer.getBaseTexture() : textures[index - 1];
            const stageBindGroup = renderer.createStageBindGroup(input, indexBuffer);
            const pipeline = await renderer.getStrokePipeline(shaderSources[index]);
            textures.push(output);
            indexBuffers.push(indexBuffer);
            stages.push({ output, stageBindGroup, pipeline });
        }

        device.pushErrorScope('validation');
        validationScopeOpen = true;
        renderer.beginFrame(realTime, [0, 0], animationRate);
        for (const stage of stages) {
            renderer.beginRenderPass(stage.output, harness.uniforms, true, stage.pipeline, stage.stageBindGroup);
            renderer.drawStrokes(harness.strokeBindGroup, harness.spatial.getBindGroup());
            renderer.endRenderPass();
        }
        renderer.endFrame(textures.at(-1));
        const validationError = await device.popErrorScope();
        validationScopeOpen = false;
        // Float readback keeps the values the shader wrote, for probes that must not be quantised.
        const read = floatPixels ? readTextureFloats : readTexture;
        const images = await Promise.all(textures.map((texture) => read(device, texture, width, height)));
        return { images, validationError };
    } finally {
        if (validationScopeOpen) await device.popErrorScope();
        for (const texture of textures) texture.destroy();
        for (const buffer of indexBuffers) buffer.destroy();
    }
}

export function pixelAt(pixels, width, x, y = 0) {
    return pixels[(y * width + x) * 4];
}

export function rgbaAt(pixels, width, x, y = 0) {
    const bytes = [...pixels.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)];
    return bytes;
}

export function expectNearByte(actual, expected, tolerance = 2) {
    expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
}
