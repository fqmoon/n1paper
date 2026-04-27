// 渲染上下文
// 含有一切渲染相关资源，包括：渲染器、场景资源管理器

import { StrokesGpuObject } from './strokes-gpu-object.js';
import { WebGPURenderer } from './webgpu-renderer.js';

export class RenderContext {
    constructor(renderer, device, context, wasmModule) {
        /**
         * @type WebGPURenderer
         */
        this._renderer = renderer;
        /**
         * @type GPUDevice
         */
        this._device = device;
        /**
         * @type GPUContext
         */
        this._context = context;

        const sizeofPoint = wasmModule.instance.exports.sd_sizeof_point();
        const sizeofStroke = wasmModule.instance.exports.sd_sizeof_stroke();
        const pointIncStep = 10000 * sizeofPoint;
        const strokeIncStep = 1000 * sizeofStroke;
        this._historyStrokesGpuObj = new StrokesGpuObject(device, pointIncStep, strokeIncStep);
        // TODO 这个要小一些
        this._drawingStrokesGpuObj = new StrokesGpuObject(device, pointIncStep, strokeIncStep);
        this._wasmModule = wasmModule;
    }

    getWasmMem() { return this._wasmModule.instance.exports.HEAPU8 }
    getDevice() { return this._device; }
    getContext() { return this._context; }
    getRenderer() { return this._renderer }
    getStrokesGpuObj(type) {
        if (type === 'history') return this._historyStrokesGpuObj;
        else if (type === 'drawing') return this._drawingStrokesGpuObj;
        else throw new Error(`Unknown StrokesGpuObject type: ${type}`);
    }
}
