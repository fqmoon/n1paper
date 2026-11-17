// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { test, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import { Layer } from './layer.ts';
import { Brush } from './brush.ts';
import { WebGPURenderer } from './webgpu-renderer.ts';
import { decodeContainer, decodeJsonPayload, encodeContainer, encodeJsonPayload } from './paper-file/container.ts';
import { LAYER_FILE_LAYOUT, decodeLayerFile, encodeLayerFile } from './paper-file/layer-file.ts';
import { SHADER_API_VERSION, COMPATIBLE_SHADER_API_VERSION, scanShaderParameters, ShaderCompilationError } from './shader-abi.ts';

let device;
let mockWasmModule;
let mockRenderer;
let mockContext;
let pipelineRequests;
let renderPasses;
let stageBindGroupRequests;
let baseTexture;

// Deliberately test-only: this Layer-wide shader consumes host fullscreen position
// directly instead of relying on vertex varyings the host vertex stage cannot provide.
const TEST_ONLY_LAYER_WIDE_WGSL = `/* @n1paper meta\nn1_param_ink color #123456FF\n*/
@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let resolution = n1_resolution();
    let uv = vec2f(position.x / resolution.x, 1.0 - position.y / resolution.y);
    var color = vec3f(0.05 + uv.x * 0.2, 0.08 + uv.y * 0.2, 0.12);
    let stroke_count = n1_stroke_count();
    if (stroke_count > 0u) {
        let stroke = n1_stroke(stroke_count - 1u);
        let point_count = n1_stroke_point_count(stroke);
        if (point_count > 0u) {
            let point = n1_point(n1_stroke_point_begin(stroke));
            let viewer = n1_viewer();
            let point_clip = (point.position - vec2f(viewer.x, viewer.y)) * viewer.zoom
                * vec2f(2.0, 2.0 * n1_resolution().x / n1_resolution().y) + vec2f(-1.0, 1.0);
            let fragment_clip = uv * 2.0 - vec2f(1.0);
            let coverage = 1.0 - smoothstep(0.025, 0.035, length(fragment_clip - point_clip));
            color = mix(color, n1_param_ink().rgb, coverage);
        }
    }
    return vec4f(color, 1.0);
}
`;

// Legacy-schema source: the current parser must not read its block, so importing it
// keeps the text untouched instead of recovering the declared parameters.
const STORED_ANIMATED_SHADER = `/* @n1paper params
n1_animation_continuous bool true
*/
@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let previous = n1_previous_color(position.xy);
    let opacity = 0.65 + 0.35 * sin(n1_resolution().x);
    return vec4f(previous.rgb * opacity, previous.a);
}`;

let realRenderer;

beforeAll(async () => {
    if (!navigator.gpu) {
        throw new Error('当前环境不支持 WebGPU');
    }

    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) {
        throw new Error('无法请求到 GPU 适配器');
    }

    // 持久缓冲测试需要额外的 fragment storage buffer 槽位；按 SDK 的方式请求 min(adapter, 10)。
    const requiredLimits = {
        maxStorageBuffersPerShaderStage: Math.min(adapter.limits.maxStorageBuffersPerShaderStage, 10),
    };
    if (typeof adapter.limits.maxStorageBuffersInFragmentStage === 'number') {
        requiredLimits.maxStorageBuffersInFragmentStage = Math.min(adapter.limits.maxStorageBuffersInFragmentStage, 10);
    }
    device = await adapter.requestDevice({ requiredLimits });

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
                sd_sizeof_point: () => 12,
                sd_create_stroke: () => 0,
                sd_set_stroke_always_visible: () => {},
                sd_add_point: (_ctx, _x, _y, _radius) => {},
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
                sd_spatial_rebuild: () => 1,
                sd_spatial_is_available: () => 1,
                sd_spatial_get_indexed_stroke_count: () => 0,
                sd_erase_mark: () => true,
                sd_erase_flush: () => false,
                sd_erase_cancel: () => false,
                sd_get_erase_flags: () => 0,
                sd_timeline_get_visible_pos: () => 0,
                sd_timeline_get_pos: () => 1,
                sd_timeline_get_end: () => 1,
                sd_timeline_can_undo: () => false,
                sd_timeline_can_redo: () => false,
                sd_timeline_undo: () => {},
                sd_timeline_redo: () => {},
                sd_stroke_measure_points: (_ctx, ptr) => { writeLength(ptr, 12); return 0; },
                sd_stroke_measure_strokes: (_ctx, ptr) => { writeLength(ptr, 16); return 0; },
                sd_stroke_encode: (_ctx, pointsPtr, _pointsLength, strokesPtr, _strokesLength) => {
                    heap.fill(0, pointsPtr, pointsPtr + 12);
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

    const realCanvas = document.createElement('canvas');
    realCanvas.width = 64;
    realCanvas.height = 64;
    realRenderer = new WebGPURenderer(realCanvas);
    await realRenderer.init();
    realRenderer.resize(64, 64);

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
        createLayerUniformBindGroup: () => ({}),
        getBaseTexture: () => baseTexture,
        createStageBindGroup: (texture, indexBuffer) => {
            const bindGroup = { texture, indexBuffer };
            stageBindGroupRequests.push({ texture, indexBuffer, bindGroup });
            return bindGroup;
        },
        clearBuffer: () => {},
        createPersistStageBindGroup: (texture, indexBuffer, buffer, randomAccess) => ({
            texture, indexBuffer, buffer, randomAccess,
        }),
        getSpatialLayout: () => realRenderer.getSpatialLayout()
    };

    pipelineRequests = [];
    renderPasses = [];
    stageBindGroupRequests = [];
    baseTexture = {};
});

beforeEach(() => {
    pipelineRequests.length = 0;
    renderPasses.length = 0;
    stageBindGroupRequests.length = 0;
    baseTexture = {};

    mockContext = {};
});

afterAll(() => {
    realRenderer?.destroy();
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
    expect(layer.setOpacity).toBeUndefined();
    expect(layer.getOpacity).toBeUndefined();
    expect(layer.getCompositeBindGroup).toBeUndefined();
    expect(layer._wasmCtx).not.toBe(layer._wasmDrawingCtx);
    expect(layer._renderFullRebuild()).toBe(true);
    expect(stageBindGroupRequests[0].texture).toBe(baseTexture);
    expect(renderPasses.at(-1)[4]).toBe(stageBindGroupRequests[0].bindGroup);
    const brush = { baseWidth: 0.02 };
    layer.setBrush(brush);
    expect(layer.getBrush()).toBe(brush);
    expect(layer._currentDrawingStrokeId).toBeNull();

    // 开始绘制一笔
    layer.strokeStart(0.5, 0.5, 0.005);
    expect(layer._currentDrawingStrokeId).not.toBeNull();

    // 绘制中
    layer.strokeDrawing(0.6, 0.6, 0.006);
    expect(layer._currentDrawingStrokeId).not.toBeNull();

    // 结束绘制
    layer.strokeEnd();
    expect(layer._currentDrawingStrokeId).toBeNull();

    // 测试唯一 Layer 渲染入口不抛出异常
    expect(() => {
        layer._renderFullRebuild();
    }).not.toThrow();
    expect(renderPasses.at(-1)[3]).toBe(layer._strokePipeline);

    // 测试清理
    layer.destroy();
    expect(layer._wasmCtx).toBe(0);
    expect(layer._wasmDrawingCtx).toBe(0);
});

test('Layer Draw 只将输入半径写入 active drawing Point，不依赖 Brush 或擦除', () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const exports = mockWasmModule.instance.exports;
    const addPoint = vi.spyOn(exports, 'sd_add_point');
    const eraseMark = vi.spyOn(exports, 'sd_erase_mark');
    const eraseFlush = vi.spyOn(exports, 'sd_erase_flush');
    const brush = new Brush({ baseWidth: 0.01 });
    layer.setBrush(brush);
    try {
        expect(layer.strokeStart(0.5, 0.5, 0.004)).toBeUndefined();
        brush.baseWidth = 0.02;
        expect(addPoint.mock.calls).toEqual([[layer._wasmDrawingCtx, 0.5, 0.5, 0.004]]);

        expect(layer.strokeDrawing(0.6, 0.7, 0.012)).toBeUndefined();
        expect(addPoint.mock.calls.slice(1)).toEqual([[layer._wasmDrawingCtx, 0.6, 0.7, 0.012]]);
        layer.strokeEnd();
        expect(eraseMark).not.toHaveBeenCalled();
        expect(eraseFlush).not.toHaveBeenCalled();
    } finally {
        addPoint.mockRestore();
        eraseMark.mockRestore();
        eraseFlush.mockRestore();
        layer.destroy();
    }
});

test('Layer Erase 转换 world 坐标，逐点使用输入半径并在结束后重置 segment', () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const exports = mockWasmModule.instance.exports;
    const mark = vi.spyOn(exports, 'sd_erase_mark').mockReturnValueOnce(false).mockReturnValue(true);
    const flush = vi.spyOn(exports, 'sd_erase_flush');
    layer.viewer.left = 2;
    layer.viewer.top = -3;
    layer.viewer.zoom = 2;
    try {
        expect(layer.eraseStrokes(0, 0, 0.025)).toBe(false);
        layer.getBrush().baseWidth = 0.9;
        expect(layer.eraseStrokes(2, 4, 0.1)).toBe(true);
        expect(mark.mock.calls).toEqual([
            [layer._wasmCtx, 2, -3, 2, -3, 0.025],
            [layer._wasmCtx, 2, -3, 3, -1, 0.1],
        ]);
        expect(layer._currentDrawingStrokeId).toBeNull();
        layer.eraseEnd();
        expect(flush).toHaveBeenCalledExactlyOnceWith(layer._wasmCtx);
        expect(layer._lastEraserPoint).toBeNull();
        layer.eraseStrokes(4, 2, 0.02);
        expect(mark.mock.calls.at(-1)).toEqual([layer._wasmCtx, 4, -2, 4, -2, 0.02]);
        layer.eraseEnd();
    } finally {
        mark.mockRestore();
        flush.mockRestore();
        layer.destroy();
    }
});

test('Layer 在 Draw 边界拒绝非有限坐标及非正 f32 半径', () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const addPoint = vi.spyOn(mockWasmModule.instance.exports, 'sd_add_point');
    const invalidRadii = [undefined, null, '0.01', NaN, Infinity, -Infinity, 0, -0.01, Number.MAX_VALUE, Number.MIN_VALUE];
    try {
        for (const radius of invalidRadii) {
            expect(() => layer.strokeStart(0.5, 0.5, radius)).toThrow(/radius/);
        }
        for (const value of [undefined, null, '0.5', NaN, Infinity, -Infinity]) {
            expect(() => layer.strokeStart(value, 0.5, 0.005)).toThrow(/x and y/);
            expect(() => layer.strokeStart(0.5, value, 0.005)).toThrow(/x and y/);
        }
        expect(addPoint).not.toHaveBeenCalled();
        expect(layer._currentDrawingStrokeId).toBeNull();
        layer.strokeStart(0.5, 0.5, 0.005);
        addPoint.mockClear();
        for (const radius of invalidRadii) {
            expect(() => layer.strokeDrawing(0.6, 0.6, radius)).toThrow(/radius/);
        }
        expect(addPoint).not.toHaveBeenCalled();
    } finally {
        addPoint.mockRestore();
        layer.destroy();
    }
});

test('Layer 非法 Erase 输入不 mark、不更新 GPU，也不改变已有 segment', () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const mark = vi.spyOn(mockWasmModule.instance.exports, 'sd_erase_mark');
    const upload = vi.spyOn(layer.renderContext.getStrokesGpuObj(), 'writeAllStrokes');
    const invalidPoints = [
        ...[undefined, null, '0.01', NaN, Infinity, -Infinity, 0, -0.01, Number.MAX_VALUE, Number.MIN_VALUE]
            .map((radius) => [0.5, 0.5, radius]),
        ...[undefined, null, '0.5', NaN, Infinity, -Infinity]
            .flatMap((value) => [[value, 0.5, 0.01], [0.5, value, 0.01]]),
    ];
    try {
        for (const args of invalidPoints) expect(() => layer.eraseStrokes(...args)).toThrow(TypeError);
        expect(mark).not.toHaveBeenCalled();
        expect(upload).not.toHaveBeenCalled();
        expect(layer._lastEraserPoint).toBeNull();
        layer.eraseStrokes(0.2, 0.3, 0.01);
        const previous = layer._lastEraserPoint;
        mark.mockClear();
        upload.mockClear();
        for (const args of invalidPoints) expect(() => layer.eraseStrokes(...args)).toThrow(TypeError);
        expect(mark).not.toHaveBeenCalled();
        expect(upload).not.toHaveBeenCalled();
        expect(layer._lastEraserPoint).toBe(previous);
        layer.eraseEnd();
    } finally {
        mark.mockRestore();
        upload.mockRestore();
        layer.destroy();
    }
});

test('Layer BrushMaterial 修改权限遵守 Layer 替换保护', async () => {
    let allowed = true;
    const assertCanModify = vi.fn(() => {
        if (!allowed) throw new Error('Layer is being replaced');
    });
    const protectedLayer = new Layer(
        mockRenderer, device, mockContext, mockWasmModule,
        undefined, undefined, undefined, assertCanModify,
    );
    const standaloneLayer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const source = '/* @n1paper meta\nn1_param_ink color #12345678\n*/\nshader';
    try {
        const protectedMaterial = protectedLayer.getBrushMaterial();
        await protectedMaterial.setShaderSource(source);
        protectedMaterial.setParameter('n1_param_ink', '#abcdef01');
        allowed = false;
        expect(() => protectedMaterial.setParameter('n1_param_ink', '#87654321')).toThrow('Layer is being replaced');
        expect(protectedMaterial.getParameterValues().n1_param_ink).toBe('#ABCDEF01');
        const standaloneMaterial = standaloneLayer.getBrushMaterial();
        await standaloneMaterial.setShaderSource(source);
        expect(() => standaloneMaterial.setParameter('n1_param_ink', '#abcdef01')).not.toThrow();
        allowed = true;
        protectedMaterial.setParameter('n1_param_ink', '#87654321');
        expect(protectedMaterial.getParameterValues().n1_param_ink).toBe('#87654321');
    } finally {
        protectedLayer.destroy();
        standaloneLayer.destroy();
    }
});

test('Layer BrushMaterial 更新以 pipeline 编译成功为提交条件', async () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    expect(layer._renderFullRebuild()).toBe(true);
    const material = layer.getBrushMaterial();
    const oldSource = material.getShaderSource();
    const nextSource = 'custom layer shader';

    await material.setShaderSource(nextSource);
    expect(material.getShaderSource()).toBe(nextSource);
    expect(layer._strokePipeline).toEqual({ shaderSource: nextSource });

    const committedPipeline = layer._strokePipeline;
    mockRenderer.getStrokePipeline = () => {
        throw new Error('pipeline failed');
    };
    await expect(material.setShaderSource('rejected shader')).rejects.toThrow('pipeline failed');
    expect(material.getShaderSource()).toBe(nextSource);
    expect(layer._strokePipeline).toBe(committedPipeline);

    mockRenderer.getStrokePipeline = (shaderSource) => ({ shaderSource });
    layer.destroy();
    expect(oldSource).toContain('@fragment');
});

test('Layer 只在 candidate 提交时更新 animation marker，fallback 使用默认 Shader 配置', async () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const material = layer.getBrushMaterial();

    await material.setShaderSource('/* @n1paper meta\nn1_animation_continuous bool true\n*/\nvalid shader');
    expect(layer._isAnimationEnabled()).toBe(true);

    let releaseCandidate;
    mockRenderer.getStrokePipeline = () => new Promise((resolve) => { releaseCandidate = resolve; });
    const pending = material.setShaderSource('/* @n1paper meta\nn1_animation_continuous bool false\n*/\npending shader');
    await Promise.resolve();
    expect(layer._isAnimationEnabled()).toBe(true);
    releaseCandidate({ shaderSource: 'pending shader' });
    await pending;
    expect(layer._isAnimationEnabled()).toBe(false);

    const gpuDiagnostics = [{ line: null, column: null, message: 'pipeline rejected' }];
    mockRenderer.getStrokePipeline = () => { throw new ShaderCompilationError(gpuDiagnostics); };
    await expect(material.setShaderSource('/* @n1paper meta\nn1_animation_continuous bool true\n*/\ngpu fallback')).resolves.toBeUndefined();
    expect(layer._isAnimationEnabled()).toBe(false);
    expect(material.isUsingFallbackPipeline()).toBe(true);
    expect(material.getShaderCompilationDiagnostics()).toEqual(gpuDiagnostics);

    layer.destroy();
});

test('Layer 将无效已知参数 作为可恢复 fallback，并保留诊断', async () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const material = layer.getBrushMaterial();
    const invalidSource = '/* @n1paper meta\nn1_animation_continuous bool true\nn1_animation_continuous bool false\n*/\nshader';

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
    const diagnostics = [{ line: 7, column: 7, message: 'expected expression' }];
    const source = '/* @n1paper meta\nn1_animation_continuous bool true\nn1_param_gain f32 0.75 min=0 max=1\nn1_param_color color #12345678\n*/\ninvalid shader';
    const writeBuffer = vi.spyOn(device.queue, 'writeBuffer');
    try {
        mockRenderer.getStrokePipeline = () => { throw new ShaderCompilationError(diagnostics); };
        await expect(material.setShaderSource(source)).resolves.toBeUndefined();

        expect(material.getShaderSource()).toBe(source);
        expect(material.isUsingFallbackPipeline()).toBe(true);
        expect(material.getShaderCompilationDiagnostics()).toEqual(diagnostics);
        expect(material.getShaderParameterWarnings()).toEqual(scanShaderParameters(source).warnings);
        expect(material.getParameterDefinitions()).toEqual([]);
        expect(material.getParameterValues()).toEqual({});
        expect(decodeLayerFile(layer.exportLayerFile()).brushMaterial.shaderSource).toBe(source);
        expect(layer._strokePipeline).toBe(mockRenderer.sdfPipeline);
        expect(layer._isAnimationEnabled()).toBe(false);
        expect(onMaterialChange).toHaveBeenCalledOnce();
        const parameterWrite = writeBuffer.mock.calls.filter(([buffer]) => buffer === layer._parameterBuf).at(-1);
        expect(parameterWrite).toBeDefined();
        const slots = parameterWrite[2];
        expect(slots[0]).toBe(0x000000FF);
        expect(new Float32Array(slots.buffer, slots.byteOffset)[4]).toBe(Math.fround(0.4));
        expect(slots.every((value, index) => index === 0 || index === 4 || value === 0)).toBe(true);

        mockRenderer.getStrokePipeline = (shaderSource) => ({ shaderSource });
        await material.setShaderSource('recovered shader');
        expect(material.isUsingFallbackPipeline()).toBe(false);
        expect(material.getShaderCompilationDiagnostics()).toEqual([]);
        expect(layer._strokePipeline).toEqual({ shaderSource: 'recovered shader' });
    } finally {
        writeBuffer.mockRestore();
        mockRenderer.getStrokePipeline = (shaderSource) => ({ shaderSource });
        layer.destroy();
    }
});

test('Layer strokeCancel 应该正确放弃当前正在绘制的笔画', () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    
    // 开始绘制一笔
    layer.strokeStart(0.3, 0.3, 0.005);
    expect(layer._currentDrawingStrokeId).not.toBeNull();

    // 绘制中
    layer.strokeDrawing(0.4, 0.4, 0.006);

    // 触发取消
    expect(layer._renderFullRebuild()).toBe(true);
    layer.strokeCancel();
    expect(layer._currentDrawingStrokeId).toBeNull();

    // 清理
    layer.destroy();
});

test('Layer eraseStrokes 应该能正确处理橡皮擦滑动和状态清理', () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    expect(layer.destroyed).toBe(false);
    expect(layer._renderFullRebuild()).toBe(true);

    // 开始擦除
    const erased = layer.eraseStrokes(0.5, 0.5, 0.02);
    expect(erased).toBe(true);
    expect(layer._lastEraserPoint).toEqual({ x: 0.5, y: 0.5 });

    // 结束擦除，重置状态
    layer.eraseEnd();
    expect(layer._lastEraserPoint).toBeNull();

    layer.destroy();
});

test('Layer 活动 Erase 阻止 standalone Material 更新，结束后恢复', async () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const material = layer.getBrushMaterial();
    const originalSource = material.getShaderSource();
    try {
        layer.eraseStrokes(0.5, 0.5, 0.02);
        await expect(material.setShaderSource('blocked shader')).rejects.toThrow(/stroke is active/);
        expect(material.getShaderSource()).toBe(originalSource);
        layer.eraseEnd();
        await material.setShaderSource('allowed shader');
        expect(material.getShaderSource()).toBe('allowed shader');
    } finally {
        layer.destroy();
    }
});

test('Layer clear 应该能够成功清空 WASM 上下文和 GPU 缓存状态', () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    expect(layer.destroyed).toBe(false);
    expect(layer._renderFullRebuild()).toBe(true);

    expect(layer.clear()).toBe(true);
    expect(layer._currentDrawingStrokeId).toBeNull();
    expect(layer._lastEraserPoint).toBeNull();

    layer.destroy();
});

test('Layer resize 替换持久纹理并丢弃旧 stage binding', () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    expect(layer._renderFullRebuild()).toBe(true);
    layer._stageBindGroup = {};
    layer._stageInputTexture = baseTexture;

    layer.resize(32, 16);

    expect(layer.persistTex.width).toBe(32);
    expect(layer.persistTex.height).toBe(16);
    expect(layer._stageBindGroup).toBeNull();
    expect(layer._stageInputTexture).toBeNull();
    layer.destroy();
});

test('Layer 将 stage input/index 传入 RenderPass，并按 input texture 缓存 bind group', () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const input = {};
    const replacementInput = {};
    const writeBuffer = vi.spyOn(device.queue, 'writeBuffer');
    try {
        expect(layer._renderFullRebuild(input, 3, 0x1_0000_0000 + 17, true)).toBe(true);
        expect(stageBindGroupRequests).toHaveLength(1);
        expect(stageBindGroupRequests[0]).toMatchObject({ texture: input, indexBuffer: layer._stageIndexBuf });
        expect(renderPasses.at(-1)[4]).toBe(stageBindGroupRequests[0].bindGroup);
        const indexWrite = writeBuffer.mock.calls.find(([buffer]) => buffer === layer._stageIndexBuf);
        expect(new Uint32Array(indexWrite[2].buffer).slice(0, 5)).toEqual(new Uint32Array([3, 1, 17, 1, 0]));
        expect(new Float32Array(indexWrite[2].buffer)[5]).toBe(Math.fround(0.3));
        expect(indexWrite[2].byteLength).toBe(48);
        expect(new Uint32Array(indexWrite[2].buffer).slice(6)).toEqual(new Uint32Array(6));

        expect(layer._renderFullRebuild(input, 4, 0, false)).toBe(true);
        expect(stageBindGroupRequests).toHaveLength(1);
        expect(renderPasses.at(-1)[4]).toBe(stageBindGroupRequests[0].bindGroup);
        const latestIndexWrite = writeBuffer.mock.calls.filter(([buffer]) => buffer === layer._stageIndexBuf).at(-1);
        expect(new Uint32Array(latestIndexWrite[2].buffer).slice(0, 4)).toEqual(new Uint32Array([4, 0, 0, 0]));

        expect(layer._renderFullRebuild(replacementInput, 5)).toBe(true);
        expect(stageBindGroupRequests).toHaveLength(2);
        expect(stageBindGroupRequests[1].texture).toBe(replacementInput);
        expect(renderPasses.at(-1)[4]).toBe(stageBindGroupRequests[1].bindGroup);
    } finally {
        writeBuffer.mockRestore();
        layer.destroy();
    }
});

test('Layer undo/redo 报告历史位置是否真实变化', () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const exports = mockWasmModule.instance.exports;
    const originals = {
        getPos: exports.sd_timeline_get_pos,
        getVisiblePos: exports.sd_timeline_get_visible_pos,
        canUndo: exports.sd_timeline_can_undo,
        canRedo: exports.sd_timeline_can_redo,
        undo: exports.sd_timeline_undo,
        redo: exports.sd_timeline_redo,
    };
    let position = 2;
    exports.sd_timeline_get_pos = () => position;
    exports.sd_timeline_get_visible_pos = () => position;
    exports.sd_timeline_can_undo = () => position > 1;
    exports.sd_timeline_can_redo = () => position < 2;
    exports.sd_timeline_undo = () => { position = 1; };
    exports.sd_timeline_redo = () => { position = 2; };
    try {
        expect(layer._renderFullRebuild()).toBe(true);
        expect(layer.canUndo).toBe(true);
        expect(layer.canRedo).toBe(false);
        expect(layer.undo()).toBe(true);
        expect(layer.canUndo).toBe(false);
        expect(layer.canRedo).toBe(true);
        expect(layer.undo()).toBe(false);
        expect(layer._renderFullRebuild()).toBe(true);
        expect(layer.redo()).toBe(true);
        expect(layer.canUndo).toBe(true);
        expect(layer.canRedo).toBe(false);
        expect(layer.redo()).toBe(false);
    } finally {
        exports.sd_timeline_get_pos = originals.getPos;
        exports.sd_timeline_get_visible_pos = originals.getVisiblePos;
        exports.sd_timeline_can_undo = originals.canUndo;
        exports.sd_timeline_can_redo = originals.canRedo;
        exports.sd_timeline_undo = originals.undo;
        exports.sd_timeline_redo = originals.redo;
        layer.destroy();
    }
});

test('Layer clear 在没有 stroke 时不报告内容变化', () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    expect(layer._renderFullRebuild()).toBe(true);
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
    const sourceBrush = new Brush({ baseWidth: 0.025 });
    source.setBrush(sourceBrush);
    const parameterSource = '/* @n1paper meta\nn1_param_gain f32 0.25 min=0 max=1\nn1_param_count i32 1 min=-100 max=100\nn1_param_enabled bool false\nn1_param_ink color #000000FF\n*/\npersisted layer shader';
    await source.getBrushMaterial().setShaderSource(parameterSource);
    source.getBrushMaterial().setParameter('n1_param_gain', 0.75);
    source.getBrushMaterial().setParameter('n1_param_count', -12);
    source.getBrushMaterial().setParameter('n1_param_enabled', true);
    source.getBrushMaterial().setParameter('n1_param_ink', '#123456ff');
    const file = source.exportLayerFile();
    expect(decodeLayerFile(file).pointsData).toHaveLength(12);
    expect(decodeJsonPayload(decodeContainer(file).payloads[0]).points).toEqual({ chunk: 1, version: 4 });
    expect(decodeJsonPayload(decodeContainer(file).payloads[0]).brush).toEqual({ version: 2, baseWidth: 0.025 });
    expect(decodeLayerFile(file).brushMaterial).toEqual({
        type: 'wgsl', version: 4, shaderApiVersion: SHADER_API_VERSION, shaderSource: parameterSource,
        parameterValues: {
            n1_param_gain: 0.75,
            n1_param_count: -12,
            n1_param_enabled: true,
            n1_param_ink: '#123456FF',
        },
    });

    const target = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    expect(target._renderFullRebuild()).toBe(true);
    const viewerRef = target.viewer;
    await target.importLayerFile(file);
    expect(target.viewer).toBe(viewerRef);
    expect(target.viewer.left).toBe(3);
    expect(target.viewer.top).toBe(-4);
    expect(target.viewer.zoom).toBe(2);
    expect(target.getBrushMaterial().getShaderSource()).toBe(parameterSource);
    expect(target.getBrushMaterial().getParameterValues()).toEqual({
        n1_param_gain: 0.75,
        n1_param_count: -12,
        n1_param_enabled: true,
        n1_param_ink: '#123456FF',
    });
    expect(target.getBrush()).toEqual(new Brush({ baseWidth: 0.025 }));
    expect(source.getBrush()).toBe(sourceBrush);
    expect(source.getBrush()).toEqual(new Brush({ baseWidth: 0.025 }));
    expect(target._wasmCtx).not.toBe(source._wasmCtx);
    expect(target._wasmDrawingCtx).not.toBe(source._wasmDrawingCtx);
    expect(target.renderContext).not.toBe(source.renderContext);
    expect(target.persistTex).not.toBe(source.persistTex);
    expect(target.viewer).not.toBe(source.viewer);
    expect(decodeLayerFile(target.exportLayerFile())).toEqual(decodeLayerFile(file));

    source.destroy();
    expect(target.exportLayerFile()).toBeInstanceOf(Uint8Array);
    target.destroy();
});

test('层描述与层文件对同一 Shader 源产生相同的 Material 状态', async () => {
    mockRenderer.getStrokePipeline = (shaderSource) => ({ shaderSource });
    const described = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    await described.getBrushMaterial().setShaderSource('grid shader');

    const source = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    await source.getBrushMaterial().setShaderSource('grid shader');
    const file = source.exportLayerFile();
    const imported = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    await imported.importLayerFile(file);

    for (const layer of [described, imported]) {
        expect(layer.getBrushMaterial().getShaderSource()).toBe('grid shader');
        expect(layer.getBrushMaterial().isUsingFallbackPipeline()).toBe(false);
        expect(layer.getBrushMaterial().getShaderCompilationDiagnostics()).toEqual([]);
        expect(layer._strokePipeline).toEqual({ shaderSource: 'grid shader' });
    }
    const describedFile = decodeLayerFile(described.exportLayerFile());
    const importedFile = decodeLayerFile(imported.exportLayerFile());
    expect(describedFile.brushMaterial).toEqual(importedFile.brushMaterial);

    const diagnostics = [{ line: 1, column: 2, message: 'expected expression' }];
    mockRenderer.getStrokePipeline = () => { throw new ShaderCompilationError(diagnostics); };
    const fallbackDescribed = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    await fallbackDescribed.getBrushMaterial().setShaderSource('broken grid shader');
    const fallbackImport = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const brokenFile = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    mockRenderer.getStrokePipeline = (shaderSource) => ({ shaderSource });
    await brokenFile.getBrushMaterial().setShaderSource('broken grid shader');
    const failedFile = brokenFile.exportLayerFile();
    mockRenderer.getStrokePipeline = () => { throw new ShaderCompilationError(diagnostics); };
    await fallbackImport.importLayerFile(failedFile);

    for (const layer of [fallbackDescribed, fallbackImport]) {
        expect(layer.getBrushMaterial().getShaderSource()).toBe('broken grid shader');
        expect(layer.getBrushMaterial().isUsingFallbackPipeline()).toBe(true);
        expect(layer.getBrushMaterial().getShaderCompilationDiagnostics()).toEqual(diagnostics);
        expect(layer._strokePipeline).toBe(mockRenderer.sdfPipeline);
    }
    mockRenderer.getStrokePipeline = (shaderSource) => ({ shaderSource });

    described.destroy();
    imported.destroy();
    source.destroy();
    fallbackDescribed.destroy();
    fallbackImport.destroy();
    brokenFile.destroy();
});

test.each(['draw', 'erase'])('LAYER 导出沿用 commitInteraction：未完成的 %s 手势先提交再编码', (type) => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const commit = vi.spyOn(layer, 'commitInteraction');
    const flush = vi.spyOn(mockWasmModule.instance.exports, 'sd_erase_flush');
    try {
        if (type === 'draw') layer.strokeStart(0.5, 0.5, 0.005);
        else layer.eraseStrokes(0.5, 0.5, 0.005);
        expect(decodeLayerFile(layer.exportLayerFile()).pointsData).toHaveLength(12);
        expect(commit).toHaveBeenCalledOnce();
        expect(layer._currentDrawingStrokeId).toBeNull();
        expect(layer._lastEraserPoint).toBeNull();
        if (type === 'erase') expect(flush).toHaveBeenCalledExactlyOnceWith(layer._wasmCtx);
        else expect(flush).not.toHaveBeenCalled();
    } finally {
        flush.mockRestore();
        layer.destroy();
    }
});

test('Layer 导入 v2 Brush 中额外的 name/type/color 不恢复且不改变 source Brush', async () => {
    const source = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const sourceBrush = new Brush({ baseWidth: 0.02 });
    source.setBrush(sourceBrush);
    const file = source.exportLayerFile();
    const container = decodeContainer(file);
    const descriptor = decodeJsonPayload(container.payloads[0]);
    expect(descriptor.brush).toEqual({ version: 2, baseWidth: 0.02 });
    descriptor.brush.name = 'Ink';
    descriptor.brush.type = 'eraser';
    descriptor.brush.color = 0x123456ff;
    const extendedFile = encodeContainer({
        payloads: [encodeJsonPayload(descriptor), ...container.payloads.slice(1)],
    });

    const target = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    await target.importLayerFile(extendedFile);
    expect(target.getBrush()).toEqual(new Brush({ baseWidth: 0.02 }));
    expect(source.getBrush()).toBe(sourceBrush);
    expect(source.getBrush()).toEqual(new Brush({ baseWidth: 0.02 }));
    expect(decodeJsonPayload(decodeContainer(target.exportLayerFile()).payloads[0]).brush)
        .toEqual({ version: 2, baseWidth: 0.02 });
    source.destroy();
    target.destroy();
});

test('Layer 文件没有 Brush 时导入默认 Brush', async () => {
    const file = encodeLayerFile({
        view: { left: 0, top: 0, zoom: 1 },
        timeline: { pos: 0, end: 0 },
        brushMaterial: {
            type: 'wgsl', version: 4, shaderApiVersion: SHADER_API_VERSION, shaderSource: '@fragment fn main() {}',
        },
        pointsData: new Uint8Array(),
        strokesData: new Uint8Array(),
    });
    const target = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    await target.importLayerFile(file);
    expect(target.getBrush()).toEqual(new Brush());
    target.destroy();
});

test('Layer legacy 文件因缺少 BrushMaterial 被拒绝', async () => {
    const validFile = encodeLayerFile({
        view: { left: 0, top: 0, zoom: 1 },
        timeline: { pos: 0, end: 0 },
        brushMaterial: {
            type: 'wgsl',
            version: 4,
            shaderApiVersion: SHADER_API_VERSION,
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
        expect(target.getBrushMaterial().getShaderSource()).toContain('@fragment');
    } finally {
        mockRenderer.getStrokePipeline = (shaderSource) => ({ shaderSource });
        source.destroy();
        target.destroy();
    }
});

test('Layer import parameter upload failure leaves imported state uncommitted', async () => {
    const source = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    await source.getBrushMaterial().setShaderSource('@fragment fn n1_fragment_main() -> @location(0) vec4f { return vec4f(1.0); }');
    const file = source.exportLayerFile();
    const target = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    target.viewer.left = 7;
    const oldContext = target._wasmCtx;
    const oldRenderContext = target.renderContext;
    const oldMaterialSource = target.getBrushMaterial().getShaderSource();
    const originalWriteBuffer = device.queue.writeBuffer.bind(device.queue);
    const writeBuffer = vi.spyOn(device.queue, 'writeBuffer').mockImplementation((buffer, ...args) => {
        if (buffer === target._parameterBuf) throw new Error('Layer parameter uniform failed');
        return originalWriteBuffer(buffer, ...args);
    });
    try {
        await expect(target.importLayerFile(file)).rejects.toThrow('Layer parameter uniform failed');
        expect(target._wasmCtx).toBe(oldContext);
        expect(target.renderContext).toBe(oldRenderContext);
        expect(target.viewer.left).toBe(7);
        expect(target.getBrushMaterial().getShaderSource()).toBe(oldMaterialSource);
    } finally {
        writeBuffer.mockRestore();
        source.destroy();
        target.destroy();
    }
});

// Recovery fixtures describe the persisted side of an import. Encoding stays strict, so the
// saved values are written straight into the descriptor JSON after a valid encode.
const RECOVERY_SHADER = '/* @n1paper meta\nn1_param_gain f32 0.5 min=0 max=1\nn1_param_count i32 1 min=-100 max=100\nn1_param_enabled bool false\nn1_param_ink color #000000FF\n*/\n@fragment fn n1_fragment_main() -> @location(0) vec4f { return vec4f(1.0); }';
const RECOVERY_DEFAULTS = Object.freeze({
    n1_param_gain: 0.5,
    n1_param_count: 1,
    n1_param_enabled: false,
    n1_param_ink: '#000000FF',
});
const EMPTY_SHADER = '@fragment fn n1_fragment_main() -> @location(0) vec4f { return vec4f(1.0); }';

function recoveryFile(parameterValues, { shaderSource = RECOVERY_SHADER, shaderApiVersion = SHADER_API_VERSION } = {}) {
    const encoded = encodeLayerFile({
        view: { left: 0, top: 0, zoom: 1 },
        timeline: { pos: 0, end: 0 },
        brushMaterial: {
            type: 'wgsl', version: 4, shaderApiVersion: SHADER_API_VERSION, shaderSource,
        },
        pointsData: new Uint8Array(),
        strokesData: new Uint8Array(),
    });
    const container = decodeContainer(encoded);
    const descriptor = decodeJsonPayload(container.payloads[0]);
    descriptor.brushMaterial.shaderApiVersion = shaderApiVersion;
    if (parameterValues !== undefined) descriptor.brushMaterial.parameterValues = parameterValues;
    return encodeContainer({ payloads: [encodeJsonPayload(descriptor), ...container.payloads.slice(1)] });
}

function warningSummary(result) {
    return result.shaderParameterWarnings.map(({ code, parameterName }) => [code, parameterName]);
}

test('Layer 导入逐项恢复参数：合法值保留，未知与非法名称被忽略', async () => {
    const file = recoveryFile({
        n1_param_gain: 0.75,
        n1_param_ghost: 1,
        'not a param': true,
        n1_param_count: -12,
        n1_param_enabled: true,
        n1_param_ink: '#abcdef80',
    });
    const target = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    try {
        const result = await target.importLayerFile(file);
        expect(result.shaderVersionWarning).toBeNull();
        expect(warningSummary(result)).toEqual([
            ['unknown-parameter', 'n1_param_ghost'],
            ['invalid-name', 'not a param'],
        ]);
        // A recovery item names the action and the parameter; the wording may evolve.
        expect(result.shaderParameterWarnings.every((warning) => typeof warning.message === 'string' && warning.message.length > 0)).toBe(true);
        expect(Object.isFrozen(result)).toBe(true);
        expect(Object.isFrozen(result.shaderParameterWarnings)).toBe(true);
        expect(result.shaderParameterWarnings.every((warning) => Object.isFrozen(warning))).toBe(true);

        const material = target.getBrushMaterial();
        expect(material.isUsingFallbackPipeline()).toBe(false);
        expect(material.getShaderSource()).toBe(RECOVERY_SHADER);
        expect(material.getParameterDefinitions()).toHaveLength(4);
        expect(material.getParameterValues()).toEqual({
            n1_param_gain: 0.75,
            n1_param_count: -12,
            n1_param_enabled: true,
            n1_param_ink: '#ABCDEF80',
        });
    } finally { target.destroy(); }
});

test.each([
    ['f32 overflow', 'n1_param_gain', 3.5e38, 0.5],
    ['f32 non-zero underflow', 'n1_param_gain', 1e-50, 0.5],
    ['declared min/max overflow', 'n1_param_gain', 10, 0.5],
    ['i32 overflow', 'n1_param_count', 2147483648, 1],
    ['i32 fractional value', 'n1_param_count', 1.5, 1],
    ['bool type mismatch', 'n1_param_enabled', 'true', false],
    ['color format mismatch', 'n1_param_ink', '#123456', '#000000FF'],
    ['null value', 'n1_param_ink', null, '#000000FF'],
    ['object value', 'n1_param_ink', { color: '#123456FF' }, '#000000FF'],
])('Layer 导入把 %s 恢复为声明默认值，不做转换或夹取', async (_name, parameterName, invalidValue, expected) => {
    const file = recoveryFile({ ...RECOVERY_DEFAULTS, [parameterName]: invalidValue });
    const target = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    try {
        const result = await target.importLayerFile(file);
        expect(warningSummary(result)).toEqual([['invalid-value', parameterName]]);
        // Only the broken parameter falls back; the value is the declared default, not a
        // guessed conversion nor a clamped neighbour.
        expect(target.getBrushMaterial().getParameterValues()).toEqual({
            ...RECOVERY_DEFAULTS,
            [parameterName]: expected,
        });
    } finally { target.destroy(); }
});

test.each([
    ['null', null],
    ['array', []],
    ['string', 'garbage'],
    ['number', 42],
    ['boolean', true],
])('Layer 导入在参数集合为 %s 时整组使用声明默认值并只报告一次', async (_name, parameterValues) => {
    const file = recoveryFile(parameterValues);
    const target = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    try {
        const result = await target.importLayerFile(file);
        expect(warningSummary(result)).toEqual([['invalid-values', null]]);
        expect(result.shaderParameterWarnings[0].message.length).toBeGreaterThan(0);
        expect(target.getBrushMaterial().getParameterDefinitions()).toHaveLength(4);
        expect(target.getBrushMaterial().getParameterValues()).toEqual({ ...RECOVERY_DEFAULTS });
    } finally { target.destroy(); }
});

test('Layer 导入在缺少保存参数集合时使用默认值且不产生 warning', async () => {
    const target = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    try {
        const result = await target.importLayerFile(recoveryFile(undefined));
        expect(result.shaderParameterWarnings).toEqual([]);
        expect(target.getBrushMaterial().getParameterValues()).toEqual({ ...RECOVERY_DEFAULTS });
    } finally { target.destroy(); }
});

test('Layer 导入空集合与无参数 Shader 的等价空集合都不产生 warning', async () => {
    const declared = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const undeclared = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    try {
        expect((await declared.importLayerFile(recoveryFile({}))).shaderParameterWarnings).toEqual([]);
        expect(declared.getBrushMaterial().getParameterValues()).toEqual({ ...RECOVERY_DEFAULTS });

        const emptyFile = recoveryFile({}, { shaderSource: EMPTY_SHADER });
        const result = await undeclared.importLayerFile(emptyFile);
        expect(result.shaderParameterWarnings).toEqual([]);
        expect(undeclared.getBrushMaterial().getParameterDefinitions()).toEqual([]);
        expect(undeclared.getBrushMaterial().getParameterValues()).toEqual({});
    } finally { declared.destroy(); undeclared.destroy(); }
});

test('Layer 导入无参数 Shader 的额外保存值按未声明参数忽略且只报告一次', async () => {
    const target = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    try {
        // The value itself is also unusable, but an undeclared name is ignored by name
        // alone and must not add a second, value-level warning.
        const file = recoveryFile({ n1_param_ghost: 3.5e38 }, { shaderSource: EMPTY_SHADER });
        const result = await target.importLayerFile(file);
        expect(warningSummary(result)).toEqual([['unknown-parameter', 'n1_param_ghost']]);
        expect(target.getBrushMaterial().getParameterDefinitions()).toEqual([]);
        expect(target.getBrushMaterial().getParameterValues()).toEqual({});
    } finally { target.destroy(); }
});

test('Layer 导入恢复后的参数在重新导出中只保留当前合法值', async () => {
    const file = recoveryFile({
        n1_param_gain: 0.75,
        n1_param_ghost: 1,
        'not a param': true,
        n1_param_ink: '#123456',
    });
    const target = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    try {
        const first = await target.importLayerFile(file);
        expect(warningSummary(first)).toEqual([
            ['unknown-parameter', 'n1_param_ghost'],
            ['invalid-name', 'not a param'],
            ['invalid-value', 'n1_param_ink'],
        ]);

        // The export writes the values that actually took effect: undeclared names are gone
        // and the broken value was replaced by its declared default.
        const exported = decodeLayerFile(target.exportLayerFile());
        expect(exported.brushMaterial.shaderSource).toBe(RECOVERY_SHADER);
        expect(exported.brushMaterial.parameterValues).toEqual({
            n1_param_gain: 0.75,
            n1_param_count: 1,
            n1_param_enabled: false,
            n1_param_ink: '#000000FF',
        });

        const reimported = new Layer(mockRenderer, device, mockContext, mockWasmModule);
        try {
            const second = await reimported.importLayerFile(target.exportLayerFile());
            expect(second.shaderParameterWarnings).toEqual([]);
            expect(reimported.getBrushMaterial().getParameterValues()).toEqual(exported.brushMaterial.parameterValues);
        } finally { reimported.destroy(); }
    } finally { target.destroy(); }
});

test('Layer 导入保留主动 setParameter 的严格校验', async () => {
    const file = recoveryFile({ n1_param_ghost: 1, n1_param_gain: 10 });
    const target = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    try {
        await target.importLayerFile(file);
        const material = target.getBrushMaterial();
        expect(() => material.setParameter('n1_param_ghost', 1)).toThrow(/Unknown shader parameter/);
        expect(() => material.setParameter('n1_param_gain', 10)).toThrow(/within \[0, 1\]/);
        expect(() => material.setParameter('n1_param_ink', '#123456')).toThrow(/#RRGGBBAA/);
    } finally { target.destroy(); }
});

test('Layer 导入编译失败时忽略保存参数且不产生参数恢复 warning', async () => {
    const diagnostics = [{ line: 3, column: 4, message: 'expected expression' }];
    const file = recoveryFile({ n1_param_ink: '#123456FF', n1_param_ghost: 1, n1_param_gain: 3.5e38 });
    mockRenderer.getStrokePipeline = () => { throw new ShaderCompilationError(diagnostics); };
    const target = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    try {
        const result = await target.importLayerFile(file);
        expect(result).toEqual({ shaderVersionWarning: null, shaderParameterWarnings: [] });
        const material = target.getBrushMaterial();
        expect(material.getShaderSource()).toBe(RECOVERY_SHADER);
        expect(material.isUsingFallbackPipeline()).toBe(true);
        expect(material.getShaderCompilationDiagnostics()).toEqual(diagnostics);
        expect(material.getParameterDefinitions()).toEqual([]);
        expect(material.getParameterValues()).toEqual({});
        // The fallback source owns no editable parameters, so re-export writes none.
        expect(decodeLayerFile(target.exportLayerFile()).brushMaterial.parameterValues).toEqual({});
    } finally {
        mockRenderer.getStrokePipeline = (shaderSource) => ({ shaderSource });
        target.destroy();
    }
});

test('Layer 导入声明错误时坏参数不产生次生未知参数错误', async () => {
    const legacySource = '/* @n1paper params\nn1_param_ink color #000000FF\n*/\n@fragment fn n1_fragment_main() -> @location(0) vec4f { return vec4f(1.0); }';
    const file = recoveryFile({ n1_param_ink: '#123456FF', n1_param_ghost: 1 }, { shaderSource: legacySource });
    const target = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const compile = vi.spyOn(mockRenderer, 'getStrokePipeline');
    try {
        const result = await target.importLayerFile(file);
        expect(result).toEqual({ shaderVersionWarning: null, shaderParameterWarnings: [] });
        const material = target.getBrushMaterial();
        expect(material.getShaderSource()).toBe(legacySource);
        expect(material.isUsingFallbackPipeline()).toBe(true);
        expect(material.getShaderCompilationDiagnostics()).toEqual([
            expect.objectContaining({ message: expect.stringContaining('metadata block marker') }),
        ]);
        expect(material.getParameterDefinitions()).toEqual([]);
        expect(material.getParameterValues()).toEqual({});
        // A declared-but-unparseable source is never compiled as the current schema.
        expect(compile).not.toHaveBeenCalled();
    } finally { compile.mockRestore(); target.destroy(); }
});

test('Layer 导入旧 Shader API 时坏参数不产生参数恢复 warning，仅报告版本差异', async () => {
    const file = recoveryFile(
        { n1_param_ink: '#123456', 'not a param': true, n1_param_ghost: 1 },
        { shaderSource: RECOVERY_SHADER, shaderApiVersion: COMPATIBLE_SHADER_API_VERSION - 1 },
    );
    const target = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const compile = vi.spyOn(mockRenderer, 'getStrokePipeline');
    try {
        const result = await target.importLayerFile(file);
        expect(result.shaderVersionWarning).toEqual({
            fileShaderApiVersion: COMPATIBLE_SHADER_API_VERSION - 1,
            materialShaderApiVersion: SHADER_API_VERSION,
        });
        expect(result.shaderParameterWarnings).toEqual([]);
        expect(compile).not.toHaveBeenCalled();
        expect(target.getBrushMaterial().getParameterDefinitions()).toEqual([]);
        expect(target.getBrushMaterial().getParameterValues()).toEqual({});
    } finally { compile.mockRestore(); target.destroy(); }
});

test('Layer 导入恢复参数后遇到不可恢复错误仍保留旧状态', async () => {
    const file = recoveryFile({ n1_param_gain: 0.75, n1_param_ghost: 1, n1_param_ink: '#123456' });
    const target = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    target.viewer.left = 7;
    const oldContext = target._wasmCtx;
    const oldRenderContext = target.renderContext;
    const oldSource = target.getBrushMaterial().getShaderSource();
    const oldParameterValues = target.getBrushMaterial().getParameterValues();
    const originalWriteBuffer = device.queue.writeBuffer.bind(device.queue);
    const writeBuffer = vi.spyOn(device.queue, 'writeBuffer').mockImplementation((buffer, ...args) => {
        if (buffer === target._parameterBuf) throw new Error('Layer parameter uniform failed');
        return originalWriteBuffer(buffer, ...args);
    });
    try {
        await expect(target.importLayerFile(file)).rejects.toThrow('Layer parameter uniform failed');
        expect(target._wasmCtx).toBe(oldContext);
        expect(target.renderContext).toBe(oldRenderContext);
        expect(target.viewer.left).toBe(7);
        expect(target.getBrushMaterial().getShaderSource()).toBe(oldSource);
        expect(target.getBrushMaterial().getParameterValues()).toBe(oldParameterValues);
    } finally {
        writeBuffer.mockRestore();
        target.destroy();
    }
});

test.each([SHADER_API_VERSION, SHADER_API_VERSION - 1])('Layer 拒绝 Shader API v%s 的 Material v3 并保留旧状态', async (shaderApiVersion) => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    layer.viewer.left = 7;
    const oldContext = layer._wasmCtx;
    const oldRenderContext = layer.renderContext;
    const oldPipeline = layer._strokePipeline;
    const oldSource = layer.getBrushMaterial().getShaderSource();
    const oldValues = layer.getBrushMaterial().getParameterValues();
    const container = decodeContainer(layer.exportLayerFile());
    const descriptor = decodeJsonPayload(container.payloads[0]);
    descriptor.brushMaterial.version = 3;
    descriptor.brushMaterial.shaderApiVersion = shaderApiVersion;
    descriptor.view.left = 99;
    const file = encodeContainer({ payloads: [encodeJsonPayload(descriptor), ...container.payloads.slice(1)] });
    const allocateContext = vi.spyOn(mockWasmModule.instance.exports, 'sd_new_strokecontext');
    const compile = vi.spyOn(mockRenderer, 'getStrokePipeline');
    try {
        await expect(layer.importLayerFile(file)).rejects.toThrow(/Incompatible layer file: brushMaterial\.version 3/);
        expect(allocateContext).not.toHaveBeenCalled();
        expect(compile).not.toHaveBeenCalled();
        expect(layer._wasmCtx).toBe(oldContext);
        expect(layer.renderContext).toBe(oldRenderContext);
        expect(layer._strokePipeline).toBe(oldPipeline);
        expect(layer.viewer.left).toBe(7);
        expect(layer.getBrushMaterial().getShaderSource()).toBe(oldSource);
        expect(layer.getBrushMaterial().getParameterValues()).toBe(oldValues);
    } finally {
        allocateContext.mockRestore();
        compile.mockRestore();
        layer.destroy();
    }
});

test('Material v4 with mismatched Shader API preserves source but falls back without restoring saved parameter values', async () => {
    const source = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const target = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const legacySource = '/* @n1paper params\nn1_param_ink color #000000FF\n*/\n@fragment fn n1_fragment_main() -> @location(0) vec4f { return vec4f(1.0); }';
    const container = decodeContainer(source.exportLayerFile());
    const descriptor = decodeJsonPayload(container.payloads[0]);
    descriptor.brushMaterial.version = 4;
    descriptor.brushMaterial.shaderApiVersion = 2;
    descriptor.brushMaterial.shaderSource = legacySource;
    descriptor.brushMaterial.parameterValues = { n1_param_ink: '#123456FF' };
    const file = encodeContainer({ payloads: [encodeJsonPayload(descriptor), ...container.payloads.slice(1)] });
    try {
        const result = await target.importLayerFile(file);
        const material = target.getBrushMaterial();
        expect(result.shaderVersionWarning).toEqual({ fileShaderApiVersion: 2, materialShaderApiVersion: SHADER_API_VERSION });
        expect(material.getShaderSource()).toBe(legacySource);
        expect(material.isUsingFallbackPipeline()).toBe(true);
        expect(material.getParameterDefinitions()).toEqual([]);
        expect(material.getParameterValues()).toEqual({});
    } finally { source.destroy(); target.destroy(); }
});

test('Material v4 with the current Shader API compiles and restores non-default parameter values', async () => {
    const shaderSource = `/* @n1paper meta
n1_param_gain f32 0.25 min=0 max=1
n1_param_ink color #000000FF
*/
@fragment fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let color = n1_param_ink();
    let gain = n1_param_gain();
    return vec4f(color.rgb * gain, color.a);
}`;
    const source = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    await source.getBrushMaterial().setShaderSource(shaderSource);
    const container = decodeContainer(source.exportLayerFile());
    const descriptor = decodeJsonPayload(container.payloads[0]);
    descriptor.brushMaterial.shaderApiVersion = SHADER_API_VERSION;
    descriptor.brushMaterial.shaderSource = shaderSource;
    descriptor.brushMaterial.parameterValues = { n1_param_gain: 0.75, n1_param_ink: '#123456FF' };
    const file = encodeContainer({ payloads: [encodeJsonPayload(descriptor), ...container.payloads.slice(1)] });
    const target = new Layer(realRenderer, realRenderer.device, realRenderer.context, mockWasmModule);
    const pipelineFactory = vi.spyOn(realRenderer, 'getStrokePipeline');
    try {
        const result = await target.importLayerFile(file);
        expect(result.shaderVersionWarning).toBeNull();
        expect(Object.isFrozen(result)).toBe(true);
        // The persisted source is compiled against the current runtime, not the default pipeline.
        expect(pipelineFactory).toHaveBeenCalledWith(shaderSource, SHADER_API_VERSION);
        const material = target.getBrushMaterial();
        expect(material.getShaderApiVersion()).toBe(SHADER_API_VERSION);
        expect(material.getShaderSource()).toBe(shaderSource);
        expect(material.isUsingFallbackPipeline()).toBe(false);
        expect(material.getShaderCompilationDiagnostics()).toEqual([]);
        expect(material.getShaderMetadata()).toEqual({ acceptStrokes: true });
        expect(material.getParameterDefinitions()).toHaveLength(2);
        expect(material.getParameterValues()).toEqual({ n1_param_gain: 0.75, n1_param_ink: '#123456FF' });
        expect(target._strokePipeline).not.toBe(realRenderer.sdfPipeline);
        // Re-export keeps the source and non-default values but writes the current version.
        const exported = decodeLayerFile(target.exportLayerFile()).brushMaterial;
        expect(exported.shaderApiVersion).toBe(SHADER_API_VERSION);
        expect(exported.shaderSource).toBe(shaderSource);
        expect(exported.parameterValues).toEqual({ n1_param_gain: 0.75, n1_param_ink: '#123456FF' });
    } finally { pipelineFactory.mockRestore(); source.destroy(); target.destroy(); }
});

test('声明不使用本层笔画的 Layer 仍可写入、擦除并随 LAYER 文件往返', async () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const exports = mockWasmModule.instance.exports;
    const addPoint = vi.spyOn(exports, 'sd_add_point');
    const eraseMark = vi.spyOn(exports, 'sd_erase_mark');
    const declared = '/* @n1paper meta\nn1_layer_accept_strokes bool false\n*/\n@fragment fn n1_fragment_main() -> @location(0) vec4f { return vec4f(1.0); }';
    try {
        expect(layer.getBrushMaterial().getShaderMetadata()).toEqual({ acceptStrokes: true, name: '水性笔', description: '绘制本层笔画，并在图层切换时平滑调整不透明度。' });
        await layer.getBrushMaterial().setShaderSource(declared);
        expect(layer.getBrushMaterial().getShaderMetadata()).toEqual({ acceptStrokes: false });
        expect(layer.getBrushMaterial().getParameterDefinitions()).toEqual([]);
        expect(layer.getBrushMaterial().getParameterValues()).toEqual({});

        // The SDK does not interpret the declaration: writing and erasing stay legal.
        expect(() => {
            layer.strokeStart(0.5, 0.5, 0.004);
            layer.strokeDrawing(0.6, 0.6, 0.004);
            layer.strokeEnd();
        }).not.toThrow();
        expect(addPoint.mock.calls.slice(0, 2)).toEqual([
            [layer._wasmDrawingCtx, 0.5, 0.5, 0.004],
            [layer._wasmDrawingCtx, 0.6, 0.6, 0.004],
        ]);
        expect(() => layer.eraseStrokes(0.5, 0.5, 0.02)).not.toThrow();
        expect(eraseMark).toHaveBeenCalled();
        layer.eraseEnd();

        // The source stays the only persisted form of the declaration.
        const file = layer.exportLayerFile();
        const descriptor = decodeJsonPayload(decodeContainer(file).payloads[0]);
        expect(descriptor.brushMaterial.shaderSource).toBe(declared);
        expect(descriptor.brushMaterial).not.toHaveProperty('metadata');
        expect(descriptor.brushMaterial).not.toHaveProperty('acceptStrokes');
        const imported = new Layer(mockRenderer, device, mockContext, mockWasmModule);
        try {
            await imported.importLayerFile(file);
            expect(imported.getBrushMaterial().getShaderSource()).toBe(declared);
            expect(imported.getBrushMaterial().getShaderMetadata()).toEqual({ acceptStrokes: false });
        } finally { imported.destroy(); }
    } finally {
        addPoint.mockRestore();
        eraseMark.mockRestore();
        layer.destroy();
    }
});

test('旧 Shader API 文件不按当前 ABI 重编译，保留源码并进入 fallback', async () => {
    const source = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    await source.getBrushMaterial().setShaderSource(STORED_ANIMATED_SHADER);
    const container = decodeContainer(source.exportLayerFile());
    const descriptor = decodeJsonPayload(container.payloads[0]);
    descriptor.brushMaterial.shaderApiVersion = 2;
    const file = encodeContainer({
        payloads: [encodeJsonPayload(descriptor), ...container.payloads.slice(1)],
    });
    const target = new Layer(realRenderer, realRenderer.device, realRenderer.context, mockWasmModule);
    const pipelineFactory = vi.spyOn(realRenderer, 'getStrokePipeline');
    try {
        const result = await target.importLayerFile(file);
        expect(result).toEqual({
            shaderVersionWarning: { fileShaderApiVersion: 2, materialShaderApiVersion: SHADER_API_VERSION },
            shaderParameterWarnings: [],
        });
        expect(Object.isFrozen(result)).toBe(true);
        expect(Object.isFrozen(result.shaderVersionWarning)).toBe(true);
        expect(pipelineFactory).not.toHaveBeenCalled();
        expect(target.getBrushMaterial().getShaderApiVersion()).toBe(SHADER_API_VERSION);
        expect(target.getBrushMaterial().getShaderSource()).toBe(STORED_ANIMATED_SHADER);
        expect(target.getBrushMaterial().isUsingFallbackPipeline()).toBe(true);
        expect(target.getBrushMaterial().getParameterDefinitions()).toEqual([]);
        expect(target.getBrushMaterial().getParameterValues()).toEqual({});
        expect(target._strokePipeline).toBe(realRenderer.sdfPipeline);
        expect(decodeLayerFile(target.exportLayerFile()).brushMaterial.shaderApiVersion).toBe(SHADER_API_VERSION);
    } finally {
        pipelineFactory.mockRestore();
        source.destroy();
        target.destroy();
    }
});

// The compatibility mechanism survives, but the current range starts at v16, so sources
// written for earlier versions become diagnostic source in fallback.
test.each([13, 14, 15])('v%s 的 Material v4 保留源码与笔画，fallback 到默认渲染且不恢复旧参数', async (shaderApiVersion) => {
    const legacySource = '/* @n1paper params\nn1_animation_continuous bool true\nn1_param_gain f32 0.75 min=0 max=1\n*/\nlegacy schema source';
    const source = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    source.strokeStart(0.5, 0.5, 0.005);
    source.strokeDrawing(0.6, 0.6, 0.005);
    source.strokeEnd();
    const exported = decodeContainer(source.exportLayerFile());
    const descriptor = decodeJsonPayload(exported.payloads[0]);
    descriptor.brushMaterial.shaderApiVersion = shaderApiVersion;
    descriptor.brushMaterial.shaderSource = legacySource;
    descriptor.brushMaterial.parameterValues = { n1_param_gain: 0.5 };
    const file = encodeContainer({ payloads: [encodeJsonPayload(descriptor), ...exported.payloads.slice(1)] });
    const decodedFile = decodeLayerFile(file);
    const target = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const compile = vi.spyOn(mockRenderer, 'getStrokePipeline');
    const decodeStrokes = vi.spyOn(mockWasmModule.instance.exports, 'sd_stroke_decode');
    try {
        const result = await target.importLayerFile(file);
        expect(result).toEqual({
            shaderVersionWarning: { fileShaderApiVersion: shaderApiVersion, materialShaderApiVersion: SHADER_API_VERSION },
            // A legacy schema is never parsed, so its saved values are not recovered
            // and must not produce unknown-parameter noise.
            shaderParameterWarnings: [],
        });
        expect(Object.isFrozen(result)).toBe(true);
        expect(Object.isFrozen(result.shaderVersionWarning)).toBe(true);
        expect(compile).not.toHaveBeenCalled();
        const material = target.getBrushMaterial();
        expect(material.getShaderApiVersion()).toBe(SHADER_API_VERSION);
        expect(material.getShaderSource()).toBe(legacySource);
        expect(material.isUsingFallbackPipeline()).toBe(true);
        expect(material.getShaderCompilationDiagnostics()).toEqual([
            expect.objectContaining({ line: null, column: null, message: expect.stringContaining('incompatible') }),
        ]);
        // The legacy block is never parsed, so neither its parameters nor its animation flag return.
        expect(material.getShaderParameterWarnings()).toEqual([]);
        expect(material.getParameterDefinitions()).toEqual([]);
        expect(material.getParameterValues()).toEqual({});
        expect(target._isAnimationEnabled()).toBe(false);
        expect(target._strokePipeline).toBe(mockRenderer.sdfPipeline);
        // Coverage boundary: the mock WASM codec writes zero bytes, so this only proves the
        // file's points and strokes payloads are handed to the decoder instead of being dropped.
        // Real stroke retention and re-import after export are covered by the API v13–v15
        // cases in n1paper-capture.test.mjs, using the built SDK and real WASM.
        expect(decodeStrokes).toHaveBeenCalledTimes(1);
        const decodeCall = decodeStrokes.mock.calls[0];
        expect(decodeCall[4]).toBe(decodedFile.pointsData.byteLength);
        expect(decodeCall[5]).toBe(decodedFile.pointsData.byteLength / LAYER_FILE_LAYOUT.pointsStride);
        expect(decodeCall[8]).toBe(decodedFile.strokesData.byteLength);
        expect(decodeCall[9]).toBe(decodedFile.strokesData.byteLength / LAYER_FILE_LAYOUT.strokesStride);
        expect(decodedFile.strokesData.byteLength).toBeGreaterThan(0);
        const reExported = decodeLayerFile(target.exportLayerFile());
        expect(reExported.brushMaterial.shaderApiVersion).toBe(SHADER_API_VERSION);
        expect(reExported.brushMaterial.shaderSource).toBe(legacySource);
    } finally {
        compile.mockRestore();
        decodeStrokes.mockRestore();
        source.destroy();
        target.destroy();
    }
});

test('旧 API 的 n1_time 来源不重编译，保留源码并返回兼容性诊断', async () => {
    const shader = `/* @n1paper params
n1_animation_continuous bool true
*/
@fragment fn n1_fragment_main() -> @location(0) vec4f {
    return vec4f(f32(n1_time().x % 256u) / 255.0, 0.0, 0.0, 1.0);
}`;
    const source = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    await source.getBrushMaterial().setShaderSource(shader);
    const container = decodeContainer(source.exportLayerFile());
    const descriptor = decodeJsonPayload(container.payloads[0]);
    descriptor.brushMaterial.shaderApiVersion = 7;
    const file = encodeContainer({ payloads: [encodeJsonPayload(descriptor), ...container.payloads.slice(1)] });
    const target = new Layer(realRenderer, realRenderer.device, realRenderer.context, mockWasmModule);
    const pipelineFactory = vi.spyOn(realRenderer, 'getStrokePipeline');
    try {
        const result = await target.importLayerFile(file);
        expect(result.shaderVersionWarning).toEqual({ fileShaderApiVersion: 7, materialShaderApiVersion: SHADER_API_VERSION });
        expect(pipelineFactory).not.toHaveBeenCalled();
        const material = target.getBrushMaterial();
        expect(material.getShaderSource()).toBe(shader);
        expect(material.isUsingFallbackPipeline()).toBe(true);
        expect(material.getShaderCompilationDiagnostics()).toEqual([
            expect.objectContaining({ line: null, column: null, message: expect.stringContaining('incompatible') }),
        ]);
        expect(material.getParameterDefinitions()).toEqual([]);
        expect(material.getParameterValues()).toEqual({});
        expect(target._isAnimationEnabled()).toBe(false);
    } finally { pipelineFactory.mockRestore(); source.destroy(); target.destroy(); }
});

test('旧 API 的 n1_active_layer_index 来源不重编译，保留源码并返回兼容性诊断', async () => {
    const shader = `/* @n1paper params
n1_animation_continuous bool true
*/
@fragment fn n1_fragment_main() -> @location(0) vec4f {
    return vec4f(f32(n1_active_layer_index() % 256u) / 255.0, 0.0, 0.0, 1.0);
}`;
    const source = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    await source.getBrushMaterial().setShaderSource(shader);
    const container = decodeContainer(source.exportLayerFile());
    const descriptor = decodeJsonPayload(container.payloads[0]);
    descriptor.brushMaterial.shaderApiVersion = 9;
    const file = encodeContainer({ payloads: [encodeJsonPayload(descriptor), ...container.payloads.slice(1)] });
    const target = new Layer(realRenderer, realRenderer.device, realRenderer.context, mockWasmModule);
    const pipelineFactory = vi.spyOn(realRenderer, 'getStrokePipeline');
    try {
        const result = await target.importLayerFile(file);
        expect(result.shaderVersionWarning).toEqual({ fileShaderApiVersion: 9, materialShaderApiVersion: SHADER_API_VERSION });
        expect(pipelineFactory).not.toHaveBeenCalled();
        const material = target.getBrushMaterial();
        expect(material.getShaderSource()).toBe(shader);
        expect(material.isUsingFallbackPipeline()).toBe(true);
        expect(material.getShaderCompilationDiagnostics()).toEqual([
            expect.objectContaining({ line: null, column: null, message: expect.stringContaining('incompatible') }),
        ]);
        expect(material.getParameterDefinitions()).toEqual([]);
        expect(material.getParameterValues()).toEqual({});
        expect(target._isAnimationEnabled()).toBe(false);
    } finally { pipelineFactory.mockRestore(); source.destroy(); target.destroy(); }
});

test('旧 Shader API 文件不尝试编译，保留源码并记录 incompatibility fallback', async () => {
    const source = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const shaderSource = '/* @n1paper params\nn1_animation_continuous bool true\nn1_param_gain f32 0.75 min=0 max=1\nn1_param_color color #12345678\n*/\npersisted invalid shader';
    await source.getBrushMaterial().setShaderSource(shaderSource);
    const container = decodeContainer(source.exportLayerFile());
    const descriptor = decodeJsonPayload(container.payloads[0]);
    descriptor.brushMaterial.shaderApiVersion = 2;
    const file = encodeContainer({
        payloads: [encodeJsonPayload(descriptor), ...container.payloads.slice(1)],
    });
    const target = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    await target.getBrushMaterial().setShaderSource(shaderSource);
    const compile = vi.fn(() => { throw new Error('old API source must not be compiled'); });
    const writeBuffer = vi.spyOn(device.queue, 'writeBuffer');
    mockRenderer.getStrokePipeline = compile;
    try {
        await expect(target.importLayerFile(file)).resolves.toEqual({
            shaderVersionWarning: { fileShaderApiVersion: 2, materialShaderApiVersion: SHADER_API_VERSION },
            shaderParameterWarnings: [],
        });
        const material = target.getBrushMaterial();
        expect(compile).not.toHaveBeenCalled();
        expect(material.getShaderSource()).toBe(shaderSource);
        expect(material.isUsingFallbackPipeline()).toBe(true);
        expect(material.getShaderCompilationDiagnostics()).toEqual([
            expect.objectContaining({ line: null, column: null, message: expect.stringContaining('incompatible') }),
        ]);
        expect(material.getShaderParameterWarnings()).toEqual([]);
        expect(material.getParameterDefinitions()).toEqual([]);
        expect(material.getParameterValues()).toEqual({});
        expect(target._strokePipeline).toBe(mockRenderer.sdfPipeline);
        expect(target._isAnimationEnabled()).toBe(false);
        expect(decodeLayerFile(target.exportLayerFile()).brushMaterial.shaderSource).toBe(shaderSource);
        const parameterWrite = writeBuffer.mock.calls.filter(([buffer]) => buffer === target._parameterBuf).at(-1);
        expect(parameterWrite).toBeDefined();
        const slots = parameterWrite[2];
        expect(slots[0]).toBe(0x000000FF);
        expect(new Float32Array(slots.buffer, slots.byteOffset)[4]).toBe(Math.fround(0.4));
        expect(slots.every((value, index) => index === 0 || index === 4 || value === 0)).toBe(true);
    } finally {
        writeBuffer.mockRestore();
        mockRenderer.getStrokePipeline = (shaderSource) => ({ shaderSource });
        source.destroy();
        target.destroy();
    }
});

test.each(['draw', 'erase'])('Layer 在活动 %s 手势期间拒绝导入', async (type) => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    try {
        if (type === 'draw') layer.strokeStart(0.5, 0.5, 0.005);
        else layer.eraseStrokes(0.5, 0.5, 0.005);
        await expect(layer.importLayerFile(new Uint8Array())).rejects.toThrow(/gesture/);
        if (type === 'draw') layer.strokeCancel();
        else layer.eraseEnd();
    } finally {
        layer.destroy();
    }
});

test('Layer 在 WASM decode 失败时保持原状态', async () => {
    const source = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const file = source.exportLayerFile();
    const target = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    target.viewer.left = 7;
    const oldContext = target._wasmCtx;
    const originalDecode = mockWasmModule.instance.exports.sd_stroke_decode;
    mockWasmModule.instance.exports.sd_stroke_decode = () => 4;
    try {
        await expect(target.importLayerFile(file)).rejects.toThrow(/stroke decode/);
        expect(target._wasmCtx).toBe(oldContext);
        expect(target.viewer.left).toBe(7);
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
    const oldContext = target._wasmCtx;
    await expect(target.importLayerFile(file)).rejects.toThrow(/Incompatible layer file/);
    expect(target._wasmCtx).toBe(oldContext);
    expect(target.viewer.left).toBe(7);

    source.destroy();
    target.destroy();
});

test('Layer 在 Brush v1 不兼容时事务性保持旧状态', async () => {
    const source = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const fileContainer = decodeContainer(source.exportLayerFile());
    const descriptor = decodeJsonPayload(fileContainer.payloads[0]);
    descriptor.brush.version = 1;
    const file = encodeContainer({
        payloads: [encodeJsonPayload(descriptor), ...fileContainer.payloads.slice(1)],
    });

    const target = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const oldBrush = new Brush({ baseWidth: 0.04 });
    target.setBrush(oldBrush);
    target.viewer.left = 7;
    const oldContext = target._wasmCtx;
    const oldDrawingContext = target._wasmDrawingCtx;
    const oldRenderContext = target.renderContext;
    const oldPipeline = target._strokePipeline;
    const oldMaterialSource = target.getBrushMaterial().getShaderSource();

    await expect(target.importLayerFile(file)).rejects.toThrow(/Incompatible layer file/);
    expect(target._wasmCtx).toBe(oldContext);
    expect(target._wasmDrawingCtx).toBe(oldDrawingContext);
    expect(target.renderContext).toBe(oldRenderContext);
    expect(target._strokePipeline).toBe(oldPipeline);
    expect(target.viewer.left).toBe(7);
    expect(target.getBrush()).toBe(oldBrush);
    expect(target.getBrushMaterial().getShaderSource()).toBe(oldMaterialSource);

    source.destroy();
    target.destroy();
});

test('Layer destroy 幂等且禁止后续使用', () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    layer.destroy();

    expect(() => layer.destroy()).not.toThrow();
    expect(() => layer._renderFullRebuild()).toThrow('Layer has been destroyed');
    expect(() => layer.undo()).toThrow('Layer has been destroyed');
    expect(() => layer.eraseStrokes(0.5, 0.5, 0.01)).toThrow('Layer has been destroyed');
    expect(layer._wasmCtx).toBe(0);
    expect(layer._wasmDrawingCtx).toBe(0);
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
            if (bufferCalls === 14) throw new Error('buffer failed');
            const buffer = { destroy: () => { buffers.push(buffer); } };
            return buffer;
        },
    };

    expect(() => new Layer(mockRenderer, failingDevice, mockContext, mockWasmModule))
        .toThrow('buffer failed');
    expect(buffers).toHaveLength(13);
});

test('Layer destroy 在资源释放失败后仍释放其余资源', () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const released = [];
    layer.renderContext = { cleanup: () => { throw new Error('resource failed'); } };
    layer.persistTex = { destroy: () => released.push('texture') };
    layer._viewUniBuf = { destroy: () => released.push('view') };

    expect(() => layer.destroy()).toThrow('resource failed');
    expect(released).toEqual(['texture', 'view']);
    expect(layer.destroyed).toBe(true);
    expect(layer._wasmCtx).toBe(0);
    expect(layer._wasmDrawingCtx).toBe(0);
});

test('提交累计达到 512 points 才 rebuild；失败保留计数，cancel 与 clear 不计入', () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const exports = mockWasmModule.instance.exports;
    const originalGetCount = exports.sd_get_point_count;
    let drawingPoints = 256;
    exports.sd_get_point_count = (ctx) => ctx === layer._wasmDrawingCtx ? drawingPoints : 1;
    const rebuild = vi.spyOn(exports, 'sd_spatial_rebuild').mockReturnValueOnce(0).mockReturnValue(1);
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const spatial = layer.renderContext.getSpatialGpuObj();
    const sync = vi.spyOn(spatial, 'sync');
    const commit = () => { layer.strokeStart(0.2, 0.2, 0.02); layer.strokeEnd(); };
    try {
        commit();
        expect(layer._unindexedPointCount).toBe(256);
        expect(rebuild).not.toHaveBeenCalled();
        expect(info).not.toHaveBeenCalled();
        expect(warn).not.toHaveBeenCalled();
        expect(sync).not.toHaveBeenCalled();
        commit();
        expect(rebuild).toHaveBeenCalledTimes(1);
        expect(warn).toHaveBeenCalledWith('[SpatialIndex] rebuild failed (strokeEnd): strokes=1');
        expect(layer._unindexedPointCount).toBe(512);
        expect(sync).toHaveBeenCalledTimes(1); // failure: update GPU fallback
        drawingPoints = 1;
        layer.strokeStart(0.2, 0.2, 0.02);
        layer.strokeCancel();
        expect(layer._unindexedPointCount).toBe(512);
        commit();
        expect(rebuild).toHaveBeenCalledTimes(2);
        expect(info).toHaveBeenCalledWith('[SpatialIndex] rebuild completed (strokeEnd): strokes=1');
        expect(layer._unindexedPointCount).toBe(0);
        commit();
        expect(rebuild).toHaveBeenCalledTimes(2);
        expect(sync).toHaveBeenCalledTimes(2);
        expect(layer._unindexedPointCount).toBe(1);
        layer.clear();
        expect(layer._unindexedPointCount).toBe(0);
    } finally {
        exports.sd_get_point_count = originalGetCount;
        rebuild.mockRestore();
        info.mockRestore();
        warn.mockRestore();
        layer.destroy();
    }
});

test('增量 GPU stroke 同步覆盖 start、多点 frame/end 补传、cancel 尾复用与 undo/redo metadata', () => {
    const exports = mockWasmModule.instance.exports;
    const original = {};
    const state = new Map();
    const pointBases = new Map();
    const strokeBases = new Map();
    const aabbBases = new Map();
    let base = 512;
    const save = (name, fn) => { original[name] = exports[name]; exports[name] = fn; };
    const sync = (ctx) => {
        const value = state.get(ctx);
        const points = new Uint8Array(value.points.length * 12);
        value.points.forEach((point, index) => points.set(point, index * 12));
        exports.HEAPU8.set(points, pointBases.get(ctx));
        const strokes = new Uint8Array(Math.max(1, value.strokes.length) * 32);
        value.strokes.forEach((stroke, index) => {
            const view = new DataView(strokes.buffer, index * 32, 32);
            view.setUint32(0, stroke.pointIndex, true);
            view.setUint32(4, stroke.pointCount, true);
            view.setFloat32(8, stroke.bounds[0], true);
            view.setFloat32(12, stroke.bounds[1], true);
            view.setFloat32(16, stroke.bounds[2], true);
            view.setFloat32(20, stroke.bounds[3], true);
            view.setUint32(24, stroke.marker, true);
        });
        exports.HEAPU8.set(strokes, strokeBases.get(ctx));
        exports.HEAPU8.set(new Uint8Array(new Float32Array(value.aabb).buffer), aabbBases.get(ctx));
    };
    const pointBytes = (x, y, r) => {
        const bytes = new Uint8Array(12);
        const view = new DataView(bytes.buffer);
        view.setFloat32(0, x, true); view.setFloat32(4, y, true); view.setFloat32(8, r, true);
        return bytes;
    };
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const historyCtx = layer._wasmCtx;
    const drawingCtx = layer._wasmDrawingCtx;
    for (const ctx of [historyCtx, drawingCtx]) {
        pointBases.set(ctx, base); base += 256;
        strokeBases.set(ctx, base); base += 256;
        aabbBases.set(ctx, base); base += 16;
        state.set(ctx, { points: [], strokes: [], aabb: [Infinity, Infinity, -Infinity, -Infinity], timeline: 7, pos: 7, end: 7 });
    }
    const history = state.get(historyCtx);
    history.points.push(pointBytes(0.1, 0.2, 0.01), pointBytes(0.2, 0.3, 0.02));
    history.strokes.push({ pointIndex: 0, pointCount: 2, bounds: [0.09, 0.19, 0.21, 0.31], marker: 3 });
    history.aabb = [0.09, 0.19, 0.21, 0.31];
    const drawing = state.get(drawingCtx);
    sync(historyCtx); sync(drawingCtx);

    save('sd_get_point_count', (ctx) => state.get(ctx).points.length);
    save('sd_get_stroke_count', (ctx) => state.get(ctx).strokes.length);
    save('sd_get_points', (ctx) => pointBases.get(ctx));
    save('sd_get_strokes', (ctx) => strokeBases.get(ctx));
    save('sd_get_aabb', (ctx) => aabbBases.get(ctx));
    save('sd_get_point_at', (ctx, index) => pointBases.get(ctx) + index * 12);
    save('sd_create_stroke', (ctx) => {
        const value = state.get(ctx);
        value.strokes.push({ pointIndex: 0, pointCount: 0, bounds: [Infinity, Infinity, -Infinity, -Infinity], marker: 0 });
        sync(ctx);
        return value.strokes.length - 1;
    });
    save('sd_set_stroke_always_visible', () => {});
    save('sd_add_point', (ctx, x, y, radius) => {
        const value = state.get(ctx);
        const point = pointBytes(x, y, radius);
        value.points.push(point);
        const stroke = value.strokes.at(-1);
        const index = value.points.length - 1;
        if (stroke.pointCount === 0) stroke.pointIndex = index;
        stroke.pointCount++;
        stroke.bounds = [Math.min(stroke.bounds[0], x - radius), Math.min(stroke.bounds[1], y - radius), Math.max(stroke.bounds[2], x + radius), Math.max(stroke.bounds[3], y + radius)];
        value.aabb = [Math.min(value.aabb[0], x - radius), Math.min(value.aabb[1], y - radius), Math.max(value.aabb[2], x + radius), Math.max(value.aabb[3], y + radius)];
        sync(ctx);
    });
    save('sd_clear_strokecontext', (ctx) => {
        const value = state.get(ctx);
        value.points = []; value.strokes = []; value.aabb = [Infinity, Infinity, -Infinity, -Infinity];
        sync(ctx);
    });
    save('sd_concat_strokecontext', (to, from) => {
        const dst = state.get(to), src = state.get(from), pointOffset = dst.points.length;
        dst.points.push(...src.points.map((point) => point.slice()));
        dst.strokes.push(...src.strokes.map((stroke) => ({ ...stroke, pointIndex: stroke.pointIndex + pointOffset, marker: 9 })));
        dst.aabb = [Math.min(dst.aabb[0], src.aabb[0]), Math.min(dst.aabb[1], src.aabb[1]), Math.max(dst.aabb[2], src.aabb[2]), Math.max(dst.aabb[3], src.aabb[3])];
        dst.pos++; dst.timeline++; dst.end++;
        sync(to);
    });
    save('sd_timeline_get_visible_pos', (ctx) => state.get(ctx).timeline);
    save('sd_timeline_get_pos', (ctx) => state.get(ctx).pos);
    save('sd_timeline_can_undo', (ctx) => state.get(ctx).pos > 1);
    save('sd_timeline_can_redo', (ctx) => state.get(ctx).pos < state.get(ctx).end);
    save('sd_timeline_undo', (ctx) => { const value = state.get(ctx); value.pos--; value.timeline--; if (value.strokes.length) value.strokes[0].marker = 11; sync(ctx); });
    save('sd_timeline_redo', (ctx) => { const value = state.get(ctx); value.pos++; value.timeline++; if (value.strokes.length) value.strokes[0].marker = 22; sync(ctx); });

    const gpu = layer.renderContext.getStrokesGpuObj();
    const pointUploads = [];
    const strokeUploads = [];
    const aabbUploads = [];
    const timelineUploads = [];
    const writeAabb = gpu.writeAabb.bind(gpu);
    const setTimelinePos = gpu.setTimelinePos.bind(gpu);
    vi.spyOn(gpu, 'writeAabb').mockImplementation((aabb) => { aabbUploads.push(aabb.slice()); writeAabb(aabb); });
    vi.spyOn(gpu, 'setTimelinePos').mockImplementation((pos) => { timelineUploads.push(pos); setTimelinePos(pos); });
    const writePointRange = gpu.writePointRange.bind(gpu);
    const writeAllStrokes = gpu.writeAllStrokes.bind(gpu);
    const pointSpy = vi.spyOn(gpu, 'writePointRange').mockImplementation((bytes, offset) => {
        pointUploads.push({ bytes: bytes.slice(), offset }); writePointRange(bytes, offset);
    });
    const strokeSpy = vi.spyOn(gpu, 'writeAllStrokes').mockImplementation((bytes, count) => {
        strokeUploads.push({ bytes: bytes.slice(), count }); writeAllStrokes(bytes, count);
    });
    try {
        layer._uploadHistoryFromContext(historyCtx, layer.renderContext);
        pointUploads.length = 0; strokeUploads.length = 0;
        layer.strokeStart(0.4, 0.4, 0.01);
        expect(pointUploads).toHaveLength(1);
        expect(pointUploads[0]).toEqual({ bytes: pointBytes(0.4, 0.4, 0.01), offset: 24 });
        expect(strokeUploads[0].count).toBe(2);
        const firstMetadata = new DataView(strokeUploads[0].bytes.buffer);
        expect(firstMetadata.getUint32(0, true)).toBe(0); // history stays untouched
        expect(firstMetadata.getUint32(32, true)).toBe(2); // active point_idx relocated
        expect(strokeUploads[0].bytes.byteLength).toBe(64); // full history + active table
        expect(aabbUploads.at(-1)).toEqual(new Float32Array([0.09, 0.19, 0.41, 0.41]));
        expect(timelineUploads.at(-1)).toBe(7);
        expect(gpu).toBe(layer.renderContext.getStrokesGpuObj());

        layer.strokeDrawing(0.5, 0.5, 0.02);
        layer.strokeDrawing(0.6, 0.6, 0.03);
        layer._renderFullRebuild();
        expect(pointUploads).toHaveLength(2);
        expect(pointUploads[1].offset).toBe(36);
        expect(pointUploads[1].bytes).toEqual(new Uint8Array([...pointBytes(0.5, 0.5, 0.02), ...pointBytes(0.6, 0.6, 0.03)]));
        expect(strokeUploads.at(-1).count).toBe(2);

        layer.strokeDrawing(0.7, 0.7, 0.04);
        layer.strokeEnd(); // no frame after latest input: upload exactly the remaining tail
        expect(pointUploads).toHaveLength(3);
        expect(pointUploads[2].offset).toBe(60);
        expect(pointUploads[2].bytes).toEqual(pointBytes(0.7, 0.7, 0.04));
        expect(strokeUploads.at(-1).count).toBe(2);
        expect(new DataView(strokeUploads.at(-1).bytes.buffer).getUint32(32, true)).toBe(2);
        expect(history.points).toHaveLength(6);

        layer.undo(); layer.redo();
        layer.strokeStart(0.3, 0.3, 0.01);
        expect(pointUploads.at(-1).offset).toBe(72);
        expect(new DataView(strokeUploads.at(-1).bytes.buffer).getUint32(24, true)).toBe(22);
        layer._renderFullRebuild();
        layer.strokeCancel();
        expect(strokeUploads.at(-1).count).toBe(2); // cancellation excludes active stroke
        expect(new DataView(strokeUploads.at(-1).bytes.buffer).getUint32(24, true)).toBe(22);

        const tailOffset = pointUploads.at(-1).offset;
        layer.strokeStart(0.25, 0.25, 0.01);
        expect(pointUploads.at(-1).offset).toBe(tailOffset); // cancelled GPU tail is safely reused
        layer.strokeCancel();
    } finally {
        for (const [name, fn] of Object.entries(original)) exports[name] = fn;
        layer.destroy();
    }
});

test('Layer full-rebuild active drawing 编译并使用 test-only Layer-wide shader，只有一个 Material pass/drawStrokes', async () => {
    expect(TEST_ONLY_LAYER_WIDE_WGSL).not.toContain('n1_draw_bounds');
    expect(TEST_ONLY_LAYER_WIDE_WGSL).not.toContain('@location(0) uv');
    expect(TEST_ONLY_LAYER_WIDE_WGSL).toContain('@builtin(position) position');
    expect(TEST_ONLY_LAYER_WIDE_WGSL).toContain('n1_stroke_count');
    expect(TEST_ONLY_LAYER_WIDE_WGSL).toContain('n1_point');

    const layer = new Layer(realRenderer, realRenderer.device, realRenderer.context, mockWasmModule);
    const material = layer.getBrushMaterial();
    const strokesGpuObj = layer.renderContext.getStrokesGpuObj();
    const writeAllStrokes = vi.spyOn(strokesGpuObj, 'writeAllStrokes');
    const writePointRange = vi.spyOn(strokesGpuObj, 'writePointRange');
    const setTimelinePos = vi.spyOn(strokesGpuObj, 'setTimelinePos');

    await material.setShaderSource(TEST_ONLY_LAYER_WIDE_WGSL);
    expect(material.isUsingFallbackPipeline()).toBe(false);
    expect(material.getShaderCompilationDiagnostics()).toEqual([]);
    const compiledPipeline = layer._strokePipeline;
    expect(compiledPipeline).not.toBe(realRenderer.sdfPipeline);

    const beginRenderPass = vi.spyOn(realRenderer, 'beginRenderPass');
    const drawStrokes = vi.spyOn(realRenderer, 'drawStrokes');
    const endRenderPass = vi.spyOn(realRenderer, 'endRenderPass');
    layer._currentDrawingStrokeId = 1;
    layer._strokeStartHistoryPointCount = 1;
    layer._strokeStartHistoryStrokeCount = 1;

    realRenderer.beginFrame([0, 0]);
    try {
        expect(layer._renderFullRebuild()).toBe(true);
    } finally {
        realRenderer.endFrame();
        layer.destroy();
    }

    expect(writePointRange).toHaveBeenCalledOnce();
    expect(writePointRange.mock.calls[0][1]).toBe(12);
    expect(writeAllStrokes).toHaveBeenCalledOnce();
    expect(writeAllStrokes.mock.calls[0][1]).toBe(2);
    expect(setTimelinePos).toHaveBeenCalledWith(0);
    expect(beginRenderPass).toHaveBeenCalledOnce();
    expect(beginRenderPass.mock.calls[0][2]).toBe(true);
    expect(beginRenderPass.mock.calls[0][3]).toBe(compiledPipeline);
    expect(drawStrokes).toHaveBeenCalledOnce();
    expect(endRenderPass).toHaveBeenCalledOnce();
});

test('Layer full-rebuild 无 active drawing 时使用 history，失败后仍可重试', () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const history = layer.renderContext.getStrokesGpuObj();
    const historyWrite = vi.spyOn(history, 'writeAllStrokes');
    const getBindGroup = vi.spyOn(history, 'getBindGroup').mockReturnValue(null);

    expect(layer._renderFullRebuild()).toBe(false);
    expect(renderPasses).toHaveLength(0);

    getBindGroup.mockRestore();
    expect(layer._renderFullRebuild()).toBe(true);

    expect(historyWrite).not.toHaveBeenCalled();
    expect(renderPasses).toHaveLength(1);
    expect(renderPasses[0][2]).toBe(true);
    layer.destroy();
});


test('默认笔画 Material 只声明有限切层动画', () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    try {
        expect(layer._getShaderParameters()).toEqual({ n1_animation_continuous: false, n1_animation_layer_switch_time: Math.fround(0.3), n1_animation_pointer: false, n1_persist_pixel: null, n1_persist_memory: null, n1_persist_random_access: false });
        expect(layer._isAnimationEnabled()).toBe(false);
    } finally { layer.destroy(); }
});

test('未知参数产生诊断，提交和导入保留源码并使用默认配置', async () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const copy = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const material = layer.getBrushMaterial();
    const source = '/* @n1paper meta\nn1_future f32 42\nn1_animation_layer_switch_time f32 0.75\n*/\nvalid shader';
    try {
        await material.setShaderSource(source);
        expect(material.isUsingFallbackPipeline()).toBe(true);
        expect(material.getShaderCompilationDiagnostics()).toMatchObject([{ line: 2 }]);
        expect(material.getShaderParameterWarnings()).toEqual([]);
        expect(layer._getShaderParameters()).toEqual({ n1_animation_continuous: false, n1_animation_layer_switch_time: Math.fround(0.3), n1_animation_pointer: false, n1_persist_pixel: null, n1_persist_memory: null, n1_persist_random_access: false });
        await copy.importLayerFile(layer.exportLayerFile());
        expect(copy.getBrushMaterial().getShaderSource()).toBe(source);
        expect(copy.getBrushMaterial().getShaderCompilationDiagnostics()).toEqual(material.getShaderCompilationDiagnostics());
        expect(copy._getShaderParameters()).toEqual(layer._getShaderParameters());

        const oldParameters = layer._getShaderParameters();
        const oldDiagnostics = material.getShaderCompilationDiagnostics();
        mockRenderer.getStrokePipeline = () => { throw new Error('device failure'); };
        await expect(material.setShaderSource('rejected shader')).rejects.toThrow('device failure');
        expect(layer._getShaderParameters()).toBe(oldParameters);
        expect(material.getShaderCompilationDiagnostics()).toBe(oldDiagnostics);

        mockRenderer.getStrokePipeline = (shaderSource) => ({ shaderSource });
        await material.setShaderSource('/* @n1paper meta\nn1_param_ink color #000000FF\n*/\nrecovered shader');
        expect(material.getShaderCompilationDiagnostics()).toEqual([]);
        expect(material.getShaderParameterWarnings()).toEqual([]);
        expect(material.isUsingFallbackPipeline()).toBe(false);
    } finally { layer.destroy(); copy.destroy(); }
});


test('API v10 参数块导入保留源码并 fallback，产生诊断并以当前 API 重新导出', async () => {
    const source = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const target = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const compilePipeline = vi.spyOn(mockRenderer, 'getStrokePipeline');
    const legacy = '// @n1paper param begin\n// n1_animation_continuous 1\n// @n1paper param end\nvalid shader';
    try {
        const container = decodeContainer(source.exportLayerFile());
        const descriptor = decodeJsonPayload(container.payloads[0]);
        descriptor.brushMaterial.shaderApiVersion = 10;
        descriptor.brushMaterial.shaderSource = legacy;
        const file = encodeContainer({ payloads: [encodeJsonPayload(descriptor), ...container.payloads.slice(1)] });
        const result = await target.importLayerFile(file);
        const material = target.getBrushMaterial();
        expect(result.shaderVersionWarning).toEqual({ fileShaderApiVersion: 10, materialShaderApiVersion: SHADER_API_VERSION });
        expect(material.getShaderSource()).toBe(legacy);
        expect(compilePipeline).not.toHaveBeenCalled();
        expect(material.isUsingFallbackPipeline()).toBe(true);
        expect(material.getShaderCompilationDiagnostics()).toEqual([
            expect.objectContaining({ line: null, column: null, message: expect.stringContaining('incompatible') }),
        ]);
        expect(target._getShaderParameters().n1_animation_continuous).toBe(false);
        expect(decodeLayerFile(target.exportLayerFile()).brushMaterial).toMatchObject({ shaderApiVersion: SHADER_API_VERSION, shaderSource: legacy });
    } finally { compilePipeline.mockRestore(); source.destroy(); target.destroy(); }
});

test('Material 自定义颜色参数提供 WGSL accessor，定义变更恢复默认值', async () => {
    const layer = new Layer(realRenderer, realRenderer.device, realRenderer.context, mockWasmModule);
    const material = layer.getBrushMaterial();
    const declaration = '/* @n1paper meta\nn1_param_ink color #12345678\n*/\n';
    try {
        await material.setShaderSource(declaration + '@fragment fn n1_fragment_main() -> @location(0) vec4f { return vec4f(1.0); }');
        expect(material.isUsingFallbackPipeline()).toBe(false);
        expect(material.getParameterValues()).toEqual({ n1_param_ink: '#12345678'.toUpperCase() });
        material.setParameter('n1_param_ink', '#abcdef80');
        expect(material.getParameterValues().n1_param_ink).toBe('#ABCDEF80');
        const accessorShader = declaration + '@fragment fn n1_fragment_main() -> @location(0) vec4f { return n1_param_ink(); }';
        await material.setShaderSource(accessorShader);
        expect(material.getShaderSource()).toBe(accessorShader);
        expect(material.isUsingFallbackPipeline()).toBe(false);
        expect(material.getShaderCompilationDiagnostics()).toEqual([]);
        expect(material.getParameterDefinitions()).toHaveLength(1);
        expect(material.getParameterValues()).toEqual({ n1_param_ink: '#12345678' });
    } finally { layer.destroy(); }
});

test('Material 多个颜色参数保留各自默认值，切换源码恢复默认且无颜色源码不产生颜色参数', async () => {
    const layer = new Layer(realRenderer, realRenderer.device, realRenderer.context, mockWasmModule);
    const material = layer.getBrushMaterial();
    const multipleColors = '/* @n1paper meta\nn1_param_ink color #11223344\nn1_param_glow color #AABBCCDD\n*/\n'
        + '@fragment fn n1_fragment_main() -> @location(0) vec4f { return n1_param_ink() + n1_param_glow(); }';
    const noColor = '/* @n1paper meta\nn1_param_gain f32 0.25 min=0 max=1\n*/\n'
        + '@fragment fn n1_fragment_main() -> @location(0) vec4f { return vec4f(n1_param_gain()); }';
    const noParameters = '@fragment fn n1_fragment_main() -> @location(0) vec4f { return vec4f(1.0); }';
    try {
        await material.setShaderSource(multipleColors);
        expect(material.isUsingFallbackPipeline()).toBe(false);
        expect(material.getShaderCompilationDiagnostics()).toEqual([]);
        expect(material.getParameterDefinitions()).toMatchObject([
            { name: 'n1_param_ink', type: 'color', defaultValue: '#11223344' },
            { name: 'n1_param_glow', type: 'color', defaultValue: '#AABBCCDD' },
        ]);
        expect(material.getParameterValues()).toEqual({ n1_param_ink: '#11223344', n1_param_glow: '#AABBCCDD' });

        material.setParameter('n1_param_ink', '#0a0b0c0d');
        material.setParameter('n1_param_glow', '#05060708');
        expect(material.getParameterValues()).toEqual({ n1_param_ink: '#0A0B0C0D', n1_param_glow: '#05060708' });

        // 相同源码应保持用户值
        await material.setShaderSource(multipleColors);
        expect(material.getParameterValues()).toEqual({ n1_param_ink: '#0A0B0C0D', n1_param_glow: '#05060708' });

        // 切换为无颜色源码：不产生颜色参数，普通非颜色参数照常出现
        await material.setShaderSource(noColor);
        expect(material.isUsingFallbackPipeline()).toBe(false);
        expect(material.getParameterDefinitions().some(definition => definition.type === 'color')).toBe(false);
        expect(material.getParameterValues()).toEqual({ n1_param_gain: 0.25 });

        // 切回原源码：恢复声明默认值，而不是上一次的用户值
        await material.setShaderSource(multipleColors);
        expect(material.getParameterValues()).toEqual({ n1_param_ink: '#11223344', n1_param_glow: '#AABBCCDD' });

        // 完全无参数源码同样不产生颜色参数
        await material.setShaderSource(noParameters);
        expect(material.getParameterDefinitions()).toEqual([]);
        expect(material.getParameterValues()).toEqual({});
    } finally { layer.destroy(); }
});

const persistShader = (declaration) => `/* @n1paper meta\n${declaration}\n*/\n@fragment\nfn n1_fragment_main() -> @location(0) vec4f { return vec4f(0.0); }`;

test('未声明的 Layer 不分配持久缓冲', () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    try {
        const empty = { kind: null, bufferCount: 0, frame: 0, byteLength: 0, readIndex: 0, randomAccess: false, buffer: null, pixel: null, memory: null };
        expect(layer._getPersistState()).toEqual(empty);
        layer._syncPersistBuffers();
        expect(layer._getPersistState()).toEqual(empty);
        expect(() => layer._advancePersist()).not.toThrow();
        expect(() => layer._resetPersist()).not.toThrow();
        expect(() => layer._handlePersistFailure()).not.toThrow();
        expect(layer._getPersistState()).toEqual(empty);
    } finally { layer.destroy(); }
});

test('原地内存缓冲按元素类型分配单个 buffer，历史重置不清它，原地失败才清', async () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    try {
        await layer.getBrushMaterial().setShaderSource(persistShader('n1_persist_elements f32 64'));
        layer._syncPersistBuffers();
        expect(layer._getPersistState()).toMatchObject({ kind: 'memory', bufferCount: 1, frame: 0, byteLength: 64 * 4, readIndex: 0, randomAccess: false });
        layer._advancePersist();
        expect(layer._getPersistState()).toMatchObject({ frame: 1, readIndex: 0 });
        const buffer = layer._getPersistState().buffer;
        layer._resetPersist();
        expect(layer._getPersistState()).toMatchObject({ kind: 'memory', frame: 1, readIndex: 0 });
        expect(layer._getPersistState().buffer).toBe(buffer);
        layer._handlePersistFailure();
        expect(layer._getPersistState()).toMatchObject({ kind: 'memory', frame: 0, bufferCount: 1 });
        expect(layer._getPersistState().buffer).toBe(buffer);
    } finally { layer.destroy(); }
});

test('随机访问持久缓冲分配一块双倍缓冲，推进时翻转半区，失败不交换', async () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    try {
        await layer.getBrushMaterial().setShaderSource(persistShader('n1_persist_elements vec4f 32\nn1_persist_random_access bool true'));
        layer._syncPersistBuffers();
        expect(layer._getPersistState()).toMatchObject({ kind: 'memory', bufferCount: 1, frame: 0, byteLength: 32 * 16 * 2, readIndex: 0, randomAccess: true });
        layer._advancePersist();
        expect(layer._getPersistState()).toMatchObject({ frame: 1, readIndex: 1 });
        layer._advancePersist();
        expect(layer._getPersistState()).toMatchObject({ frame: 2, readIndex: 0 });
        const buffer = layer._getPersistState().buffer;
        layer._handlePersistFailure();
        expect(layer._getPersistState()).toMatchObject({ frame: 2, readIndex: 0, bufferCount: 1 });
        layer._resetPersist();
        expect(layer._getPersistState()).toMatchObject({ kind: 'memory', frame: 2, readIndex: 0 });
        expect(layer._getPersistState().buffer).toBe(buffer);
    } finally { layer.destroy(); }
});

test('canvas 长度的持久缓冲跟随渲染尺寸，尺寸变化重新分配并重置', async () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    try {
        await layer.getBrushMaterial().setShaderSource(persistShader('n1_persist_elements f32 canvas'));
        layer._syncPersistBuffers();
        expect(layer._getPersistState()).toMatchObject({ kind: 'pixel', bufferCount: 1, byteLength: 800 * 600 * 4, frame: 0, randomAccess: false });
        layer._advancePersist();
        const buffer = layer._getPersistState().buffer;
        layer._resetPersist();
        expect(layer._getPersistState()).toMatchObject({ kind: 'pixel', frame: 0 });
        expect(layer._getPersistState().buffer).toBe(buffer);
        layer._advancePersist();
        layer._handlePersistFailure();
        expect(layer._getPersistState()).toMatchObject({ kind: 'pixel', frame: 0, bufferCount: 1 });
        expect(layer._getPersistState().buffer).toBe(buffer);
        layer.resize(64, 64);
        expect(layer._getPersistState()).toMatchObject({ kind: 'pixel', bufferCount: 1, byteLength: 64 * 64 * 4, frame: 0 });
        expect(layer._getPersistState().buffer).not.toBe(buffer);
    } finally { layer.destroy(); }
});

test('画布 resize 保留固定长度缓冲，只重置画布长度缓冲', async () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    try {
        // 内存缓冲：与画布尺寸无关，resize 不重分配也不清零，帧号保留。
        await layer.getBrushMaterial().setShaderSource(persistShader('n1_persist_elements f32 64'));
        layer._syncPersistBuffers();
        const fixed = layer._getPersistState().buffer;
        layer._advancePersist();
        expect(layer._getPersistState()).toMatchObject({ kind: 'memory', bufferCount: 1, byteLength: 64 * 4, frame: 1 });
        layer.resize(32, 32);
        expect(layer._getPersistState()).toMatchObject({ kind: 'memory', bufferCount: 1, byteLength: 64 * 4, frame: 1, readIndex: 0 });
        expect(layer._getPersistState().buffer).toBe(fixed);

        // 画布长度：resize 重分配并清零，帧号归零。
        await layer.getBrushMaterial().setShaderSource(persistShader('n1_persist_elements f32 canvas'));
        layer._syncPersistBuffers();
        layer._advancePersist();
        expect(layer._getPersistState()).toMatchObject({ byteLength: 32 * 32 * 4, frame: 1 });
        layer.resize(16, 16);
        expect(layer._getPersistState()).toMatchObject({ bufferCount: 1, byteLength: 16 * 16 * 4, frame: 0, readIndex: 0 });
    } finally { layer.destroy(); }
});

test('超过 maxStorageBufferBindingSize 的持久缓冲声明报错，不静默', async () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const count = Math.ceil(device.limits.maxStorageBufferBindingSize / 16) + 1;
    try {
        await layer.getBrushMaterial().setShaderSource(persistShader(`n1_persist_elements vec4f ${count}`));
        expect(() => layer._syncPersistBuffers()).toThrow(/maxStorageBufferBindingSize/);
        expect(layer._getPersistState().bufferCount).toBe(0);
        // 失败分配不缓存声明，重试仍然报错而不是静默跳过。
        expect(() => layer._syncPersistBuffers()).toThrow(/maxStorageBufferBindingSize/);
    } finally { layer.destroy(); }
});

test('设备 storage buffer 槽位不足时声明持久缓冲的层得到可读错误并回退，原地模式仍可用', async () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const hadOwnLimits = Object.prototype.hasOwnProperty.call(device, 'limits');
    const originalLimits = device.limits;
    try {
        Object.defineProperty(device, 'limits', {
            value: { maxStorageBuffersPerShaderStage: 8, maxStorageBuffersInFragmentStage: 8 },
            configurable: true,
        });
        // 两种模式都只再占 1 个槽：8 槽设备上随机访问回退，并报告所需的 9 个槽。
        await layer.getBrushMaterial().setShaderSource(persistShader('n1_persist_elements f32 64\nn1_persist_random_access bool true'));
        const material = layer.getBrushMaterial();
        expect(material.isUsingFallbackPipeline()).toBe(true);
        expect(material.getShaderCompilationDiagnostics()).toEqual([
            expect.objectContaining({ message: expect.stringContaining('requires 9 storage buffers') }),
        ]);
        expect(layer._getShaderParameters().n1_persist_pixel).toBeNull();
        expect(layer._getShaderParameters().n1_persist_memory).toBeNull();
        expect(layer._getPersistState().bufferCount).toBe(0);
        // 9 槽设备上原地模式仍可用。
        Object.defineProperty(device, 'limits', {
            value: { maxStorageBuffersPerShaderStage: 9, maxStorageBuffersInFragmentStage: 9 },
            configurable: true,
        });
        await layer.getBrushMaterial().setShaderSource(persistShader('n1_persist_elements f32 64'));
        expect(layer.getBrushMaterial().isUsingFallbackPipeline()).toBe(false);
        layer._syncPersistBuffers();
        expect(layer._getPersistState()).toMatchObject({ bufferCount: 1, byteLength: 64 * 4 });
    } finally {
        if (hadOwnLimits) Object.defineProperty(device, 'limits', { value: originalLimits, configurable: true });
        else delete device.limits;
        layer.destroy();
    }
});

test('ping-pong 层只绑定一块双倍缓冲，半区翻转不重建绑定组', async () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const created = [];
    const original = mockRenderer.createPersistStageBindGroup;
    mockRenderer.createPersistStageBindGroup = (...args) => { created.push(args); return original(...args); };
    try {
        await layer.getBrushMaterial().setShaderSource(persistShader('n1_persist_elements f32 16\nn1_persist_random_access bool true'));
        layer._renderFullRebuild();
        expect(created.length).toBe(1);
        const buffer = layer._getPersistState().buffer;
        expect(buffer.size).toBe(16 * 4 * 2);
        expect(created[0][2]).toBe(buffer);
        expect(created[0][3]).toBe(true);
        layer._advancePersist();
        layer._renderFullRebuild();
        expect(created.length).toBe(1);
        expect(layer._getPersistState()).toMatchObject({ frame: 1, readIndex: 1, bufferCount: 1 });
        layer._advancePersist();
        layer._renderFullRebuild();
        expect(created.length).toBe(1);
    } finally {
        mockRenderer.createPersistStageBindGroup = original;
        layer.destroy();
    }
});

test('固定长度声明变化（元素类型、个数、访问模式）重新分配并重置', async () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    try {
        await layer.getBrushMaterial().setShaderSource(persistShader('n1_persist_elements f32 64'));
        layer._syncPersistBuffers();
        const first = layer._getPersistState().buffer;
        layer._advancePersist();
        expect(layer._getPersistState()).toMatchObject({ kind: 'memory', bufferCount: 1, byteLength: 64 * 4, frame: 1 });

        // 元素个数变化：重新分配、清零并重置帧号。
        await layer.getBrushMaterial().setShaderSource(persistShader('n1_persist_elements f32 128'));
        layer._syncPersistBuffers();
        expect(layer._getPersistState()).toMatchObject({ kind: 'memory', bufferCount: 1, byteLength: 128 * 4, frame: 0, readIndex: 0 });
        expect(layer._getPersistState().buffer).not.toBe(first);

        // 元素类型变化：步长随之改变，仍只有一个 buffer。
        await layer.getBrushMaterial().setShaderSource(persistShader('n1_persist_elements vec4f 8'));
        layer._syncPersistBuffers();
        expect(layer._getPersistState()).toMatchObject({ kind: 'memory', bufferCount: 1, byteLength: 8 * 16, frame: 0 });

        // 访问模式变化：原地 → ping-pong，换成一块双倍长度的 buffer。
        await layer.getBrushMaterial().setShaderSource(persistShader('n1_persist_elements vec4f 8\nn1_persist_random_access bool true'));
        layer._syncPersistBuffers();
        expect(layer._getPersistState()).toMatchObject({ kind: 'memory', bufferCount: 1, byteLength: 8 * 16 * 2, frame: 0, readIndex: 0, randomAccess: true });

        // 重复同步同一声明不重建。源码相同、声明不变时帧号和缓冲都留着。
        const stable = layer._getPersistState().buffer;
        layer._advancePersist();
        await layer.getBrushMaterial().setShaderSource(persistShader('n1_persist_elements vec4f 8\nn1_persist_random_access bool true'));
        layer._syncPersistBuffers();
        expect(layer._getPersistState().buffer).toBe(stable);
        expect(layer._getPersistState()).toMatchObject({ frame: 1, readIndex: 1 });
    } finally { layer.destroy(); }
});

test('超过 maxBufferSize 的持久缓冲声明报错，不静默', async () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const hadOwnLimits = Object.prototype.hasOwnProperty.call(device, 'limits');
    const originalLimits = device.limits;
    try {
        // 上限设置得比 maxStorageBufferBindingSize 更小，单独触发 maxBufferSize 分支。
        Object.defineProperty(device, 'limits', {
            value: {
                maxStorageBuffersPerShaderStage: 10,
                maxStorageBuffersInFragmentStage: 10,
                maxStorageBufferBindingSize: 1 << 30,
                maxBufferSize: 64,
            },
            configurable: true,
        });
        await layer.getBrushMaterial().setShaderSource(persistShader('n1_persist_elements vec4f 8'));
        expect(() => layer._syncPersistBuffers()).toThrow(/maxBufferSize/);
        expect(layer._getPersistState().bufferCount).toBe(0);
        // 失败分配不缓存声明，重试仍然报错而不是静默跳过。
        expect(() => layer._syncPersistBuffers()).toThrow(/maxBufferSize/);
    } finally {
        if (hadOwnLimits) Object.defineProperty(device, 'limits', { value: originalLimits, configurable: true });
        else delete device.limits;
        layer.destroy();
    }
});

test('历史作废只清像素缓冲，换成另一种声明时替换整份缓冲', async () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const cleared = [];
    const originalClear = mockRenderer.clearBuffer;
    mockRenderer.clearBuffer = (buffer) => { cleared.push(buffer); };
    try {
        await layer.getBrushMaterial().setShaderSource(persistShader('n1_persist_elements f32 64\nn1_persist_random_access bool true'));
        layer._syncPersistBuffers();
        cleared.length = 0;
        const memory = layer._getPersistState().buffer;
        layer._advancePersist();
        layer._resetPersist();
        expect(cleared).toEqual([]);
        expect(layer._getPersistState()).toMatchObject({ kind: 'memory', frame: 1, readIndex: 1 });
        expect(layer._getPersistState().buffer).toBe(memory);

        await layer.getBrushMaterial().setShaderSource(persistShader('n1_persist_elements f32 canvas'));
        layer._syncPersistBuffers();
        expect(layer._getPersistState()).toMatchObject({ kind: 'pixel', frame: 0, randomAccess: false });
        expect(layer._getPersistState().buffer).not.toBe(memory);
        cleared.length = 0;
        layer._advancePersist();
        const pixel = layer._getPersistState().buffer;
        layer._resetPersist();
        expect(cleared).toEqual([pixel]);
        expect(layer._getPersistState()).toMatchObject({ kind: 'pixel', frame: 0, readIndex: 0 });
        expect(layer._getPersistState().buffer).toBe(pixel);

        await layer.getBrushMaterial().setShaderSource(persistShader('n1_persist_elements f32 64'));
        layer._syncPersistBuffers();
        expect(layer._getPersistState()).toMatchObject({ kind: 'memory', frame: 0, byteLength: 64 * 4 });
        expect(layer._getPersistState().buffer).not.toBe(pixel);
    } finally {
        mockRenderer.clearBuffer = originalClear;
        layer.destroy();
    }
});

test('像素缓冲声明读取其他格子时回退，不分配缓冲', async () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    try {
        await layer.getBrushMaterial().setShaderSource(persistShader('n1_persist_elements f32 canvas\nn1_persist_random_access bool true'));
        const material = layer.getBrushMaterial();
        expect(material.isUsingFallbackPipeline()).toBe(true);
        expect(material.getShaderCompilationDiagnostics()).toEqual([
            expect.objectContaining({ message: expect.stringContaining('does not support n1_persist_random_access') }),
        ]);
        expect(layer._getShaderParameters().n1_persist_pixel).toBeNull();
        expect(layer._getShaderParameters().n1_persist_memory).toBeNull();
        layer._syncPersistBuffers();
        expect(layer._getPersistState()).toMatchObject({ kind: null, bufferCount: 0, frame: 0, buffer: null });
    } finally { layer.destroy(); }
});

test('持久缓冲的 fragment storage 槽位需求为原地和 ping-pong 都是 9', async () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const hadOwnLimits = Object.prototype.hasOwnProperty.call(device, 'limits');
    const originalLimits = device.limits;
    const setLimit = (limit) => Object.defineProperty(device, 'limits', {
        value: { maxStorageBuffersPerShaderStage: limit, maxStorageBuffersInFragmentStage: limit },
        configurable: true,
    });
    try {
        // 上限 8：原地（9）也拒绝，报告所需槽位。
        setLimit(8);
        await layer.getBrushMaterial().setShaderSource(persistShader('n1_persist_elements f32 16'));
        expect(layer.getBrushMaterial().isUsingFallbackPipeline()).toBe(true);
        expect(layer.getBrushMaterial().getShaderCompilationDiagnostics()[0].message).toContain('requires 9 storage buffers');

        // 上限 9：原地和 ping-pong 都可用，后者不再要求 10 个槽。
        setLimit(9);
        await layer.getBrushMaterial().setShaderSource(persistShader('n1_persist_elements f32 32'));
        expect(layer.getBrushMaterial().isUsingFallbackPipeline()).toBe(false);
        await layer.getBrushMaterial().setShaderSource(persistShader('n1_persist_elements f32 32\nn1_persist_random_access bool true'));
        expect(layer.getBrushMaterial().isUsingFallbackPipeline()).toBe(false);

        // 上限 10：ping-pong 仍是一块双倍缓冲。
        setLimit(10);
        await layer.getBrushMaterial().setShaderSource(persistShader('n1_persist_elements f32 64\nn1_persist_random_access bool true'));
        expect(layer.getBrushMaterial().isUsingFallbackPipeline()).toBe(false);
        layer._syncPersistBuffers();
        expect(layer._getPersistState()).toMatchObject({ bufferCount: 1, byteLength: 64 * 4 * 2 });
    } finally {
        if (hadOwnLimits) Object.defineProperty(device, 'limits', { value: originalLimits, configurable: true });
        else delete device.limits;
        layer.destroy();
    }
});

const dualPersist = 'n1_persist_elements vec4f canvas\nn1_persist_elements vec4f 3\nn1_persist_random_access bool true';

test('两份同时声明时内容变化不清任何一份，画布尺寸只重分配像素缓冲', async () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const cleared = [];
    const originalClear = mockRenderer.clearBuffer;
    mockRenderer.clearBuffer = (buffer) => { cleared.push(buffer); };
    try {
        await layer.getBrushMaterial().setShaderSource(persistShader('n1_persist_elements vec4f canvas'));
        layer._syncPersistBuffers();
        layer._advancePersist();
        const pixelOnly = layer._getPersistState().buffer;

        await layer.getBrushMaterial().setShaderSource(persistShader(dualPersist));
        layer._syncPersistBuffers();
        const added = layer._getPersistState();
        expect(added).toMatchObject({ kind: 'both', bufferCount: 2 });
        expect(added.pixel.buffer).toBe(pixelOnly);
        expect(added.pixel.frame).toBe(1);
        expect(added.memory).toMatchObject({ frame: 0, readIndex: 0, randomAccess: true, byteLength: 3 * 16 * 2 });

        layer._advancePersist();
        cleared.length = 0;
        const pixel = layer._getPersistState().pixel.buffer;
        const memory = layer._getPersistState().memory.buffer;
        layer._resetPersist();
        expect(cleared).toEqual([]);
        expect(layer._getPersistState().pixel).toMatchObject({ frame: 2, buffer: pixel });
        expect(layer._getPersistState().memory).toMatchObject({ frame: 1, readIndex: 1, buffer: memory });

        layer.resize(16, 16);
        const resized = layer._getPersistState();
        expect(resized.pixel.buffer).not.toBe(pixel);
        expect(resized.pixel).toMatchObject({ frame: 0, byteLength: 16 * 16 * 16 });
        expect(resized.memory).toMatchObject({ frame: 1, readIndex: 1, buffer: memory });

        layer._advancePersist();
        cleared.length = 0;
        const pixelAfter = layer._getPersistState().pixel.buffer;
        layer._handlePersistFailure();
        expect(cleared).toEqual([pixelAfter]);
        expect(layer._getPersistState().pixel).toMatchObject({ frame: 0, buffer: pixelAfter });
        expect(layer._getPersistState().memory).toMatchObject({ frame: 2, readIndex: 0, buffer: memory });
    } finally {
        mockRenderer.clearBuffer = originalClear;
        layer.destroy();
    }
});

test('两份同时声明需要 10 个 fragment storage 槽', async () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    const hadOwnLimits = Object.prototype.hasOwnProperty.call(device, 'limits');
    const originalLimits = device.limits;
    const setLimit = (limit) => Object.defineProperty(device, 'limits', {
        value: { maxStorageBuffersPerShaderStage: limit, maxStorageBuffersInFragmentStage: limit },
        configurable: true,
    });
    try {
        setLimit(9);
        await layer.getBrushMaterial().setShaderSource(persistShader(dualPersist));
        expect(layer.getBrushMaterial().isUsingFallbackPipeline()).toBe(true);
        expect(layer.getBrushMaterial().getShaderCompilationDiagnostics()[0].message).toContain('requires 10 storage buffers');

        setLimit(10);
        // 同一份源码不会重新准备管线，所以这里换一个仍然是两份缓冲的声明。
        await layer.getBrushMaterial().setShaderSource(persistShader('n1_persist_elements vec4f canvas\nn1_persist_elements vec4f 4\nn1_persist_random_access bool true'));
        expect(layer.getBrushMaterial().isUsingFallbackPipeline()).toBe(false);
        layer._syncPersistBuffers();
        expect(layer._getPersistState()).toMatchObject({ kind: 'both', bufferCount: 2 });
    } finally {
        if (hadOwnLimits) Object.defineProperty(device, 'limits', { value: originalLimits, configurable: true });
        else delete device.limits;
        layer.destroy();
    }
});
