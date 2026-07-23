// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { test, expect, beforeAll, afterAll } from 'vitest';
import { Layer } from './layer.js';

let device;
let mockWasmModule;
let mockRenderer;
let mockContext;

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
    mockWasmModule = {
        instance: {
            exports: {
                sd_new_strokecontext: () => 1,
                sd_sizeof_stroke: () => 32,
                sd_sizeof_point: () => 16,
                sd_create_stroke: () => 0,
                sd_set_stroke_always_visible: () => {},
                sd_add_point: () => {},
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
                HEAPU8: new Uint8Array(1024)
            }
        }
    };

    mockRenderer = {
        updateViewer: () => {},
        drawStrokes: () => {},
        beginRenderPass: () => {},
        endRenderPass: () => {},
        createLayerUniformBindGroup: () => ({})
    };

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
    expect(layer.inited).toBe(true);
    expect(layer._curRenderType).toBe('history');
    
    // 开始绘制一笔
    layer.strokeStart(0.5, 0.5, 0.5, 0.0, 0.0, 0, mockBrush);
    expect(layer._curRenderType).toBe('drawing');
    expect(layer._lastTouchPoint).toBeDefined();
    expect(layer._lastTouchPoint.x).toBe(0.5);

    // 绘制中
    layer.strokeDrawing(0.6, 0.6, 0.5, 0.0, 0.0, 0, mockBrush);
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

    // 测试清理
    layer.cleanup();
    expect(layer._wasmCtx).toBeNull();
    expect(layer._wasmDrawingCtx).toBeNull();
});

test('Layer strokeCancel 应该正确放弃当前正在绘制的笔画', () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    
    // 开始绘制一笔
    layer.strokeStart(0.3, 0.3, 0.5, 0.0, 0.0, 0, mockBrush);
    expect(layer._curRenderType).toBe('drawing');
    expect(layer._currentDrawingStrokeId).not.toBeNull();
    expect(layer._lastTouchPoint).toBeDefined();

    // 绘制中
    layer.strokeDrawing(0.4, 0.4, 0.5, 0.0, 0.0, 0, mockBrush);
    expect(layer._curRenderType).toBe('drawing');

    // 触发取消
    layer.strokeCancel();
    expect(layer._curRenderType).toBe('history');
    expect(layer._currentDrawingStrokeId).toBeNull();
    expect(layer._lastTouchPoint).toBeNull();

    // 清理
    layer.cleanup();
});

test('Layer eraseStrokes 应该能正确处理橡皮擦滑动和状态清理', () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    expect(layer.inited).toBe(true);

    // 开始擦除
    const erased = layer.eraseStrokes(0.5, 0.5, 0.02);
    expect(erased).toBe(true);
    expect(layer._lastEraserPoint).toEqual({ x: 0.5, y: 0.5 });

    // 结束擦除，重置状态
    layer.eraseEnd();
    expect(layer._lastEraserPoint).toBeNull();

    layer.cleanup();
});

test('Layer clear 应该能够成功清空 WASM 上下文和 GPU 缓存状态', () => {
    const layer = new Layer(mockRenderer, device, mockContext, mockWasmModule);
    expect(layer.inited).toBe(true);

    layer.clear();
    expect(layer._currentDrawingStrokeId).toBeNull();
    expect(layer._lastTouchPoint).toBeNull();
    expect(layer._lastEraserPoint).toBeNull();
    expect(layer.getNeedsRedraw()).toBe(true);

    layer.cleanup();
});
