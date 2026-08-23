// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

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
        this._wasmModule = wasmModule;
        this._historyStrokesGpuObj = null;
        this._drawingStrokesGpuObj = null;

        try {
            const sizeofPoint = wasmModule.instance.exports.sd_sizeof_point();
            const sizeofStroke = wasmModule.instance.exports.sd_sizeof_stroke();
            this._historyStrokesGpuObj = new StrokesGpuObject(device, 10000 * sizeofPoint, 1000 * sizeofStroke);
            this._drawingStrokesGpuObj = new StrokesGpuObject(device, 2 * sizeofPoint, sizeofStroke);
        } catch (error) {
            this.cleanup();
            throw error;
        }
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

    cleanup() {
        if (this._historyStrokesGpuObj) {
            this._historyStrokesGpuObj.destroy();
            this._historyStrokesGpuObj = null;
        }
        if (this._drawingStrokesGpuObj) {
            this._drawingStrokesGpuObj.destroy();
            this._drawingStrokesGpuObj = null;
        }
    }
}
