// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect } from 'vitest';
import { createHarness, renderLayers, rgbaAt } from './render-harness.mjs';
import { detectCanvasPresentCapabilities, selectCanvasPresent } from '../canvas-present.ts';
import { LAYER_TEXTURE_FORMAT } from '../webgpu-renderer.ts';

// WebGPU 能力探查以 browser session 为粒度，分两层：
//
//   1. 读环境状态，排除明显不合格的环境；
//   2. 用项目真实 renderer、绑定布局和 WGSL 走一遍最短渲染路径。
//
// 两层都必须在承载本轮测试的同一个浏览器 session 内完成。同一 session 只需
// 一次，session 改变（换浏览器、换 provider、重启 runner）后结论作废。

// 纯色探针：既证明管线真的执行，也便于与透明清屏的读回结果区分。
const PROBE_STAGE = `
@fragment
fn n1_fragment_main() -> @location(0) vec4f {
    return vec4f(1.0, 0.0, 0.0, 1.0);
}`;

const EXPECTED_PROBE_PIXEL = [255, 0, 0, 255];

const REPORTED_LIMITS = [
    'maxTextureDimension2D',
    'maxBufferSize',
    'maxStorageBufferBindingSize',
    'maxComputeWorkgroupStorageSize',
];

function describeAdapter(adapter) {
    const info = adapter.info ?? {};
    return {
        vendor: info.vendor ?? 'unknown',
        architecture: info.architecture ?? 'unknown',
        device: info.device ?? 'unknown',
        description: info.description ?? '',
    };
}

function describeLimits(limits) {
    const reported = {};
    for (const name of REPORTED_LIMITS) {
        if (limits?.[name] !== undefined) reported[name] = limits[name];
    }
    return reported;
}

export async function probeWebGpuCapability() {
    const report = {
        userAgent: navigator.userAgent,
        preferredFormat: navigator.gpu?.getPreferredCanvasFormat?.() ?? null,
        secureContext: window.isSecureContext,
        navigatorGpu: Boolean(navigator.gpu),
    };

    // 第一层：读环境状态。
    expect(report.secureContext, '页面必须处于安全上下文').toBe(true);
    expect(report.navigatorGpu, '必须存在 navigator.gpu').toBe(true);

    const adapter = await navigator.gpu.requestAdapter();
    expect(adapter, '必须能取得 WebGPU adapter').toBeTruthy();
    report.adapter = describeAdapter(adapter);
    expect(adapter.isFallbackAdapter, '能力探查不接受 fallback adapter').not.toBe(true);

    const device = await adapter.requestDevice();
    report.limits = describeLimits(device.limits);

    const capabilities = detectCanvasPresentCapabilities(navigator);
    const present = selectCanvasPresent(LAYER_TEXTURE_FORMAT, navigator.gpu, capabilities);
    report.canvasPresent = {
        capabilities,
        quantize: present.quantize,
        format: present.format,
        usage: present.usage,
    };

    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext('webgpu');
    expect(context, '必须能取得 WebGPU canvas context').toBeTruthy();
    context.configure({
        device,
        // The probe must configure the same canvas format the renderer selects.
        format: present.format,
        usage: present.usage,
        alphaMode: 'premultiplied',
    });

    // 第二层：用项目真实 renderer 走最短渲染路径并读回。
    const harness = await createHarness();
    try {
        const rendered = await renderLayers(harness, [PROBE_STAGE], 2, 2);
        report.validationError = rendered.validationError ?? null;
        expect(report.validationError, '渲染不得产生 validation error').toBeNull();
        report.probePixel = rgbaAt(rendered.images[0], 2, 0);
        expect(report.probePixel, '读回像素必须符合预期').toEqual(EXPECTED_PROBE_PIXEL);
    } finally {
        harness.destroy();
        context.unconfigure();
        device.destroy();
    }

    console.info('[webgpu-capability]', JSON.stringify(report));
    return report;
}
