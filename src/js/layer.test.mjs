import assert from 'assert';

// WebGPU mock globals
global.GPUShaderStage = { VERTEX: 1, FRAGMENT: 2, COMPUTE: 4 };
global.GPUBufferUsage = { UNIFORM: 1, COPY_DST: 2, STORAGE: 4, COPY_SRC: 8 };

import { Layer } from './layer.js';

// 模拟依赖环境
const mockWasmModule = {
    instance: {
        exports: {
            sd_new_strokecontext: () => 1,
            sd_sizeof_stroke: () => 32,
            sd_sizeof_point: () => 16,
            sd_create_stroke: () => 0,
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
            HEAPU8: new Uint8Array(1024)
        }
    }
};

const mockRenderer = {
    updateViewer: () => {},
    drawStrokes: () => {}
};

const mockDevice = {
    createBuffer: () => ({ destroy: () => {} }),
    createBindGroupLayout: () => ({}),
    createBindGroup: () => ({}),
    queue: { writeBuffer: () => {} }
};

const mockContext = {};

export function runTests() {
    console.log('Running Layer tests...');
    
    // 初始化测试
    const layer = new Layer(mockRenderer, mockDevice, mockContext, mockWasmModule);
    assert.ok(layer.inited, "Layer should be initialized");
    assert.strictEqual(layer._curRenderType, 'history');
    
    // 开始绘制一笔
    layer.strokeStart(0.5, 0.5, 0.5, 0.0, 0.0);
    assert.strictEqual(layer._curRenderType, 'drawing');
    assert.ok(layer._lastTouchPoint);
    assert.strictEqual(layer._lastTouchPoint.x, 0.5);

    // 绘制中
    layer.strokeDrawing(0.6, 0.6, 0.5, 0.0, 0.0);
    assert.strictEqual(layer._curRenderType, 'drawing');
    assert.strictEqual(layer._lastTouchPoint.x, 0.6);

    // 结束绘制
    layer.strokeEnd();
    assert.strictEqual(layer._curRenderType, 'history');
    assert.strictEqual(layer._currentDrawingStrokeId, null);
    assert.strictEqual(layer._lastTouchPoint, null);

    // 测试渲染方法不抛出异常
    layer.render();

    // 测试清理
    layer.cleanup();
    assert.strictEqual(layer._wasmCtx, null);
    assert.strictEqual(layer._wasmDrawingCtx, null);

    console.log('Layer tests passed!');
}

runTests();
