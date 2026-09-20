// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { test, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import { Layer } from './layer.ts';
import { decodeContainer, decodeJsonPayload, encodeContainer, encodeJsonPayload } from './paper-file/container.ts';
import { decodeLayerFile, encodeLayerFile } from './paper-file/layer-file.ts';
import { scanShaderAnimationDirective, ShaderCompilationError } from './shader-abi.ts';

let device;
let mockWasmModule;
let mockRenderer;
let mockContext;
let pipelineRequests;
let renderPasses;

const mockBrush = {
    calculateWidth: () => 0.01,
    color: 0xFFFFFFFF
};


beforeAll(async () => {
    if (!navigator.gpu) {
        throw new Error('当前环境不支持 WebGPU');
    }

    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) {
        throw new Error('无法请求到 GPU 适配器');
    }

    device = await adapter.requestDevice();

    // 模拟 WASM 模块
    const heap = new Uint8Array(4096);
    let nextContext = 1;
    let nextAllocation = 256;
    const writeLength = (ptr, value) => new DataView(heap.buffer).setUint32(ptr, value, true);
    mockWasmModule = {
        instance: {
            exports: {
                sd_new_strokecontext: () => nextContext++,
                sd_sizeof_stroke: () => 32,
                sd_sizeof_point: () => 48,
                sd_create_stroke: () => 0,
                sd_set_stroke_always_visible: () => {},
                sd_add_point: (_ctx, _x, _y, _width, _color, _pressure, _tilt, _ori, _timeLow, _timeHigh, _viewportSpeed) => {},
                sd_get_points: () => 0,
                sd_get_point_count: () => 1,
                sd_get_strokes: () => 0,
                sd_get_stroke_count: () => 1,
                sd_get_aabb: () => 0,
                sd_clear_strokecontext: () => {},
                sd_get_stroke_at: () => 0,
                sd_stroke_get_point_idx: () => 0,
                sd_stroke_get_point_count: () => 1,
                sd_get_point_at: () => 0,
                sd_delete_strokecontext: () => {},
                sd_concat_strokecontext: () => {},
                sd_erase_mark: () => true,
                sd_erase_flush: () => false,
                sd_timeline_get_visible_pos: () => 0,
                sd_timeline_get_pos: () => 1,
                sd_timeline_get_end: () => 1,
                sd_timeline_can_undo: () => false,
                sd_timeline_can_redo: () => false,
                sd_timeline_undo: () => {},
                sd_timeline_redo: () => {},
                sd_stroke_measure_points: (_ctx, ptr) => { writeLength(ptr, 48); return 0; },
                sd_stroke_measure_strokes: (_ctx, ptr) => { writeLength(ptr, 16); return 0; },
                sd_stroke_encode: (_ctx, pointsPtr, _pointsLength, strokesPtr, _strokesLength) => {
                    heap.fill(0, pointsPtr, pointsPtr + 48);
                    heap.fill(0, strokesPtr, strokesPtr + 16);
                    return 0;
                },
                sd_stroke_decode: () => 0,
                malloc: (length) => {
                    const ptr = nextAllocation;
                    nextAllocation += length;
                    return ptr;
                },
                free: () => {},
                HEAPU8: heap
            }
        }
    };

    mockRenderer = {
        updateViewer: () => {},
        sdfPipeline: { shaderSource: 'default' },
        getStrokePipeline: (shaderSource, shaderApiVersion) => {
            pipelineRequests.push({ shaderSource, shaderApiVersion });
            return { shaderSource };
        },
        drawStrokes: () => {},
        beginRenderPass: (...args) => { renderPasses.push(args); },
        endRenderPass: () => {},
        createLayerUniformBindGroup: () => ({})
    };

    pipelineRequests = [];
    renderPasses = [];
});

beforeEach(() => {
    pipelineRequests.length = 0;
    renderPasses.length = 0;

    mockContext = {};
});

afterAll(() => {
    if (device) {
        try {
            device.destroy();
        } catch (e) {
            console.warn('Device destroy failed:', e);
        }
    }
});

test('Layer 应该能够被初始化并正确处理 WebGPU 资源', () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    expect(layer.destroyed).toBe(false);
    const brush = { type: 'brush', baseWidth: 0.02, color: 0x112233FF };
    layer.setBrush(brush);
    expect(layer.getBrush()).toBe(brush);
    expect(layer._curRenderType).toBe('history');
    
    // 开始绘制一笔
    layer.strokeStart(0.5, 0.5, 0.5, 0.0, 0.0, 0, mockBrush, 0);
    expect(layer._curRenderType).toBe('drawing');
    expect(layer._lastTouchPoint).toBeDefined();
    expect(layer._lastTouchPoint.x).toBe(0.5);

    // 绘制中
    layer.strokeDrawing(0.6, 0.6, 0.5, 0.0, 0.0, 0, mockBrush, 0);
    expect(layer._curRenderType).toBe('drawing');
    expect(layer._lastTouchPoint.x).toBe(0.6);

    // 结束绘制
    layer.strokeEnd();
    expect(layer._curRenderType).toBe('history');
    expect(layer._currentDrawingStrokeId).toBeNull();
    expect(layer._lastTouchPoint).toBeNull();

    // 测试渲染方法不抛出异常
    expect(() => {
        layer.render();
    }).not.toThrow();
    expect(renderPasses.at(-1)[3]).toBe(layer._strokePipeline);

    // 测试清理
    layer.destroy();
    expect(layer._wasmCtx).toBe(0);
    expect(layer._wasmDrawingCtx).toBe(0);
});

test('文件头 animation directive 只扫描连续精确的 n1paper 行', () => {
    const cases = [
        ['// @n1paper animation on', true, 0],
        ['// @n1paper animation off', false, 0],
        ['fn main() {}', false, 0],
        ['// @n1paper animation on\n\n// @n1paper animation off', true, 0],
        ['// @n1paper animation on\n// ordinary comment\n// @n1paper animation off', true, 0],
        ['// @n1paper animation on\nenable f16\n// @n1paper animation off', true, 0],
        ['// @n1paper animation ON', false, 1],
        ['// @n1paper animation maybe', false, 1],
        ['// @n1paper animation on\n// @n1paper animation off', false, 1],
    ];

    for (const [source, animationEnabled, diagnosticCount] of cases) {
        const result = scanShaderAnimationDirective(source);
        expect(result.animationEnabled).toBe(animationEnabled);
        expect(result.diagnostics).toHaveLength(diagnosticCount);
    }

    expect(scanShaderAnimationDirective('// @n1paper animation on\n// @n1paper animation off').diagnostics[0].message)
        .toContain('Duplicate');
});

test('Layer BrushMaterial 更新以 pipeline 编译成功为提交条件', async () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const material = layer.getBrushMaterial();
    const oldSource = material.getShaderSource();
    const nextSource = 'custom layer shader';

    await material.setShaderSource(nextSource);
    expect(material.getShaderSource()).toBe(nextSource);
    expect(layer._strokePipeline).toEqual({ shaderSource: nextSource });
    expect(layer.getNeedsRedraw()).toBe(true);

    const committedPipeline = layer._strokePipeline;
    mockRenderer.getStrokePipeline = () => {
        throw new Error('pipeline failed');
    };
    await expect(material.setShaderSource('rejected shader')).rejects.toThrow('pipeline failed');
    expect(material.getShaderSource()).toBe(nextSource);
    expect(layer._strokePipeline).toBe(committedPipeline);
    expect(layer.getNeedsRedraw()).toBe(true);

    mockRenderer.getStrokePipeline = (shaderSource) => ({ shaderSource });
    layer.destroy();
    expect(oldSource).toContain('@vertex');
});

test('Layer 只在 candidate 提交时更新 animation marker，fallback 始终关闭', async () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const material = layer.getBrushMaterial();

    await material.setShaderSource('// @n1paper animation on\nvalid shader');
    expect(layer._isAnimationEnabled()).toBe(true);

    let releaseCandidate;
    mockRenderer.getStrokePipeline = () => new Promise((resolve) => { releaseCandidate = resolve; });
    const pending = material.setShaderSource('// @n1paper animation off\npending shader');
    await Promise.resolve();
    expect(layer._isAnimationEnabled()).toBe(true);
    releaseCandidate({ shaderSource: 'pending shader' });
    await pending;
    expect(layer._isAnimationEnabled()).toBe(false);

    const gpuDiagnostics = [{ line: null, column: null, message: 'pipeline rejected' }];
    mockRenderer.getStrokePipeline = () => { throw new ShaderCompilationError(gpuDiagnostics); };
    await expect(material.setShaderSource('// @n1paper animation on\ngpu fallback')).resolves.toBeUndefined();
    expect(layer._isAnimationEnabled()).toBe(false);
    expect(material.isUsingFallbackPipeline()).toBe(true);
    expect(material.getShaderCompilationDiagnostics()).toEqual(gpuDiagnostics);

    layer.destroy();
});

test('Layer 将无效 animation directive 作为可恢复 fallback，并保留诊断', async () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const material = layer.getBrushMaterial();
    const invalidSource = '// @n1paper animation on\n// @n1paper animation off\nshader';

    await expect(material.setShaderSource(invalidSource)).resolves.toBeUndefined();
    expect(material.getShaderSource()).toBe(invalidSource);
    expect(material.isUsingFallbackPipeline()).toBe(true);
    expect(material.getShaderCompilationDiagnostics()[0].message).toContain('Duplicate');
    expect(layer._isAnimationEnabled()).toBe(false);
    expect(layer._strokePipeline).toBe(mockRenderer.sdfPipeline);

    layer.destroy();
});

test('Layer 将可恢复 shader 编译失败提交为默认 pipeline fallback', async () => {
    const onMaterialChange = vi.fn();
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule, undefined, onMaterialChange);
    const material = layer.getBrushMaterial();
    const diagnostics = [{ line: 4, column: 7, message: 'expected expression' }];

    mockRenderer.getStrokePipeline = () => { throw new ShaderCompilationError(diagnostics); };
    await expect(material.setShaderSource('invalid shader')).resolves.toBeUndefined();

    expect(material.getShaderSource()).toBe('invalid shader');
    expect(material.isUsingFallbackPipeline()).toBe(true);
    expect(material.getShaderCompilationDiagnostics()).toEqual(diagnostics);
    expect(decodeLayerFile(layer.exportLayerFile()).brushMaterial.shaderSource).toBe('invalid shader');
    expect(layer._strokePipeline).toBe(mockRenderer.sdfPipeline);
    expect(layer.getNeedsRedraw()).toBe(true);
    expect(onMaterialChange).toHaveBeenCalledOnce();

    mockRenderer.getStrokePipeline = (shaderSource) => ({ shaderSource });
    await material.setShaderSource('recovered shader');
    expect(material.isUsingFallbackPipeline()).toBe(false);
    expect(material.getShaderCompilationDiagnostics()).toEqual([]);
    expect(layer._strokePipeline).toEqual({ shaderSource: 'recovered shader' });

    layer.destroy();
});

test('Layer strokeCancel 应该正确放弃当前正在绘制的笔画', () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    
    // 开始绘制一笔
    layer.strokeStart(0.3, 0.3, 0.5, 0.0, 0.0, 0, mockBrush, 0);
    expect(layer._curRenderType).toBe('drawing');
    expect(layer._currentDrawingStrokeId).not.toBeNull();
    expect(layer._lastTouchPoint).toBeDefined();

    // 绘制中
    layer.strokeDrawing(0.4, 0.4, 0.5, 0.0, 0.0, 0, mockBrush, 0);
    expect(layer._curRenderType).toBe('drawing');

    // 触发取消
    layer.strokeCancel();
    expect(layer._curRenderType).toBe('history');
    expect(layer._currentDrawingStrokeId).toBeNull();
    expect(layer._lastTouchPoint).toBeNull();

    // 清理
    layer.destroy();
});

test('Layer eraseStrokes 应该能正确处理橡皮擦滑动和状态清理', () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    expect(layer.destroyed).toBe(false);

    // 开始擦除
    const erased = layer.eraseStrokes(0.5, 0.5, 0.02);
    expect(erased).toBe(true);
    expect(layer._lastEraserPoint).toEqual({ x: 0.5, y: 0.5 });

    // 结束擦除，重置状态
    layer.eraseEnd();
    expect(layer._lastEraserPoint).toBeNull();

    layer.destroy();
});

test('Layer 将 epoch microsecond timestamp 拆为 low/high u32', () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const exports = mockWasmModule.instance.exports;
    const originalAddPoint = exports.sd_add_point;
    const calls = [];
    exports.sd_add_point = (...args) => calls.push(args);
    try {
        layer.strokeStart(0.5, 0.5, 0.5, 0, 0, 0x1_0000_0000, mockBrush, 0);
        expect(calls).toHaveLength(2);
        for (const call of calls) expect(call.slice(8, 10)).toEqual([0, 1]);
    } finally {
        exports.sd_add_point = originalAddPoint;
        layer.destroy();
    }
});

test('Layer clear 应该能够成功清空 WASM 上下文和 GPU 缓存状态', () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    expect(layer.destroyed).toBe(false);

    expect(layer.clear()).toBe(true);
    expect(layer._currentDrawingStrokeId).toBeNull();
    expect(layer._lastTouchPoint).toBeNull();
    expect(layer._lastEraserPoint).toBeNull();
    expect(layer.getNeedsRedraw()).toBe(true);

    layer.destroy();
});

test('Layer clear 在没有 stroke 时不报告内容变化', () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const exports = mockWasmModule.instance.exports;
    const getStrokeCount = exports.sd_get_stroke_count;
    exports.sd_get_stroke_count = () => 0;

    expect(layer.clear()).toBe(false);

    exports.sd_get_stroke_count = getStrokeCount;
    layer.destroy();
});

test('Layer 能够独立导出并事务性导入 LAYER 文件及 BrushMaterial', async () => {
    const source = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    source.viewer.left = 3;
    source.viewer.top = -4;
    source.viewer.zoom = 2;
    await source.getBrushMaterial().setShaderSource('persisted layer shader');
    const file = source.exportLayerFile();
    expect(decodeLayerFile(file).brushMaterial).toEqual({
        type: 'wgsl', version: 3, shaderApiVersion: 4, shaderSource: 'persisted layer shader',
    });

    const target = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    target.setOpacity(0.4);
    const viewerRef = target.viewer;
    await target.importLayerFile(file);
    expect(target.viewer).toBe(viewerRef);
    expect(target.viewer.left).toBe(3);
    expect(target.viewer.top).toBe(-4);
    expect(target.viewer.zoom).toBe(2);
    expect(target.getBrushMaterial().getShaderSource()).toBe('persisted layer shader');
    expect(target.getOpacity()).toBe(0.4);
    expect(target.getNeedsRedraw()).toBe(true);

    source.destroy();
    target.destroy();
});

test('Layer legacy 文件因缺少 BrushMaterial 被拒绝', async () => {
    const validFile = encodeLayerFile({
        view: { left: 0, top: 0, zoom: 1 },
        timeline: { pos: 0, end: 0 },
        brushMaterial: {
            type: 'wgsl',
            version: 3,
            shaderApiVersion: 4,
            shaderSource: '@vertex fn vertex() {}',
        },
        pointsData: new Uint8Array(),
        strokesData: new Uint8Array(),
    });
    const container = decodeContainer(validFile);
    const descriptor = decodeJsonPayload(container.payloads[0]);
    delete descriptor.brushMaterial;
    const legacyFile = encodeContainer({
        payloads: [encodeJsonPayload(descriptor), ...container.payloads.slice(1)],
    });
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    await expect(layer.importLayerFile(legacyFile)).rejects.toThrow(/required/);
    layer.destroy();
});

test('Layer 导入 shader pipeline 失败时保持原状态', async () => {
    const source = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    await source.getBrushMaterial().setShaderSource('persisted shader that fails');
    const file = source.exportLayerFile();
    const target = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    target.viewer.left = 7;
    const oldContext = target._wasmCtx;
    const oldPipeline = target._strokePipeline;
    mockRenderer.getStrokePipeline = () => { throw new Error('import pipeline failed'); };
    try {
        await expect(target.importLayerFile(file)).rejects.toThrow('import pipeline failed');
        expect(target._wasmCtx).toBe(oldContext);
        expect(target._strokePipeline).toBe(oldPipeline);
        expect(target.viewer.left).toBe(7);
        expect(target.getBrushMaterial().getShaderSource()).toContain('@vertex');
    } finally {
        mockRenderer.getStrokePipeline = (shaderSource) => ({ shaderSource });
        source.destroy();
        target.destroy();
    }
});

test('Layer 导入旧 Shader API 版本时按当前 Material ABI 编译并返回 warning', async () => {
    const source = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const container = decodeContainer(source.exportLayerFile());
    const descriptor = decodeJsonPayload(container.payloads[0]);
    descriptor.brushMaterial.shaderApiVersion = 2;
    const file = encodeContainer({
        payloads: [encodeJsonPayload(descriptor), ...container.payloads.slice(1)],
    });
    const target = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const previousPipelineFactory = mockRenderer.getStrokePipeline;
    mockRenderer.getStrokePipeline = (shaderSource, shaderApiVersion) => {
        pipelineRequests.push({ shaderSource, shaderApiVersion });
        return { shaderSource };
    };
    try {
        const result = await target.importLayerFile(file);
        expect(result).toEqual({
            shaderVersionWarning: { fileShaderApiVersion: 2, materialShaderApiVersion: 4 },
        });
        expect(Object.isFrozen(result)).toBe(true);
        expect(Object.isFrozen(result.shaderVersionWarning)).toBe(true);
        expect(pipelineRequests).toHaveLength(1);
        expect(pipelineRequests[0].shaderApiVersion).toBe(4);
        expect(target.getBrushMaterial().getShaderApiVersion()).toBe(4);
        expect(decodeLayerFile(target.exportLayerFile()).brushMaterial.shaderApiVersion).toBe(4);
    } finally {
        mockRenderer.getStrokePipeline = previousPipelineFactory;
        source.destroy();
        target.destroy();
    }
});

test('Layer 导入可恢复 shader 错误时保留源码并使用默认 pipeline', async () => {
    const source = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    await source.getBrushMaterial().setShaderSource('persisted invalid shader');
    const file = source.exportLayerFile();
    const target = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const diagnostics = [{ line: 6, column: 2, message: 'invalid import shader' }];
    mockRenderer.getStrokePipeline = () => { throw new ShaderCompilationError(diagnostics); };
    try {
        await expect(target.importLayerFile(file)).resolves.toEqual({ shaderVersionWarning: null });
        expect(target.getBrushMaterial().getShaderSource()).toBe('persisted invalid shader');
        expect(target.getBrushMaterial().isUsingFallbackPipeline()).toBe(true);
        expect(target.getBrushMaterial().getShaderCompilationDiagnostics()).toEqual(diagnostics);
        expect(target._strokePipeline).toBe(mockRenderer.sdfPipeline);
        expect(decodeLayerFile(target.exportLayerFile()).brushMaterial.shaderSource).toBe('persisted invalid shader');
    } finally {
        mockRenderer.getStrokePipeline = (shaderSource) => ({ shaderSource });
        source.destroy();
        target.destroy();
    }
});

test('Layer 在活动手势期间拒绝导入', async () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    layer.strokeStart(0.5, 0.5, 0.5, 0.0, 0.0, 0, mockBrush, 0);
    await expect(layer.importLayerFile(new Uint8Array())).rejects.toThrow(/gesture/);
    layer.strokeCancel();
    layer.destroy();
});

test('Layer 在 WASM decode 失败时保持原状态', async () => {
    const source = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const file = source.exportLayerFile();
    const target = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    target.viewer.left = 7;
    target.setOpacity(0.3);
    const oldContext = target._wasmCtx;
    const originalDecode = mockWasmModule.instance.exports.sd_stroke_decode;
    mockWasmModule.instance.exports.sd_stroke_decode = () => 4;
    try {
        await expect(target.importLayerFile(file)).rejects.toThrow(/stroke decode/);
        expect(target._wasmCtx).toBe(oldContext);
        expect(target.viewer.left).toBe(7);
        expect(target.getOpacity()).toBe(0.3);
    } finally {
        mockWasmModule.instance.exports.sd_stroke_decode = originalDecode;
        source.destroy();
        target.destroy();
    }
});

test('Layer 在 LAYER version 不兼容时保持原状态', async () => {
    const source = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const container = decodeContainer(source.exportLayerFile());
    const descriptor = decodeJsonPayload(container.payloads[0]);
    descriptor.points.version = 1;
    const file = encodeContainer({
        payloads: [encodeJsonPayload(descriptor), ...container.payloads.slice(1)],
    });

    const target = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    target.viewer.left = 7;
    target.setOpacity(0.3);
    const oldContext = target._wasmCtx;
    await expect(target.importLayerFile(file)).rejects.toThrow(/Incompatible layer file/);
    expect(target._wasmCtx).toBe(oldContext);
    expect(target.viewer.left).toBe(7);
    expect(target.getOpacity()).toBe(0.3);

    source.destroy();
    target.destroy();
});

test('Layer destroy 幂等且禁止后续使用', () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    layer.destroy();

    expect(() => layer.destroy()).not.toThrow();
    expect(() => layer.render()).toThrow('Layer has been destroyed');
    expect(() => layer.undo()).toThrow('Layer has been destroyed');
    expect(() => layer.setOpacity(0.5)).toThrow('Layer has been destroyed');
    expect(() => layer.eraseStrokes(0.5, 0.5, 0.01)).toThrow('Layer has been destroyed');
    expect(layer._wasmCtx).toBe(0);
    expect(layer._wasmDrawingCtx).toBe(0);
    expect(layer._wasmSegmentCtx).toBe(0);
});

test('Layer constructor 在 WASM 部分初始化失败时回滚已取得的 context', () => {
    const exports = mockWasmModule.instance.exports;
    const originalNewContext = exports.sd_new_strokecontext;
    const originalDeleteContext = exports.sd_delete_strokecontext;
    const deleted = [];
    let calls = 0;
    exports.sd_new_strokecontext = () => (++calls === 2 ? 0 : 123);
    exports.sd_delete_strokecontext = (ctx) => deleted.push(ctx);

    try {
        expect(() => new Layer(mockRenderer, device, mockContext, mockWasmModule))
            .toThrow('Failed to initialize WASM drawing context');
        expect(deleted).toEqual([123]);
    } finally {
        exports.sd_new_strokecontext = originalNewContext;
        exports.sd_delete_strokecontext = originalDeleteContext;
    }
});

test('Layer constructor 在 GPU buffer 创建失败时回滚 RenderContext 资源', () => {
    const buffers = [];
    let bufferCalls = 0;
    const failingDevice = {
        queue: { writeBuffer: () => {} },
        createBindGroupLayout: () => ({}),
        createBindGroup: () => ({}),
        createBuffer: () => {
            bufferCalls += 1;
            if (bufferCalls === 11) throw new Error('buffer failed');
            const buffer = { destroy: () => { buffers.push(buffer); } };
            return buffer;
        },
    };

    expect(() => new Layer(mockRenderer, failingDevice, mockContext, mockWasmModule))
        .toThrow('buffer failed');
    expect(buffers).toHaveLength(10);
});

test('Layer destroy 在资源释放失败后仍释放其余资源', () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const released = [];
    layer.renderContext = { cleanup: () => { throw new Error('resource failed'); } };
    layer.persistTex = { destroy: () => released.push('texture') };
    layer._viewUniBuf = { destroy: () => released.push('view') };
    layer._opacityBuf = { destroy: () => released.push('opacity') };

    expect(() => layer.destroy()).toThrow('resource failed');
    expect(released).toEqual(['texture', 'view', 'opacity']);
    expect(layer.destroyed).toBe(true);
    expect(layer._wasmCtx).toBe(0);
    expect(layer._wasmDrawingCtx).toBe(0);
    expect(layer._wasmSegmentCtx).toBe(0);
});
