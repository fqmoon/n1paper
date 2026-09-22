// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// 渲染上下文
// 含有一切渲染相关资源，包括：渲染器、场景资源管理器

import { StrokesGpuObject } from './strokes-gpu-object.js';
import { SpatialGpuObject } from './spatial-gpu-object.js';
import { WebGPURenderer } from './webgpu-renderer.js';
import type { WasmModule } from './runtime-types.js';

export class RenderContext {
    private readonly _renderer: WebGPURenderer;
    private readonly _device: GPUDevice;
    private readonly _context: GPUCanvasContext;
    private readonly _wasmModule: WasmModule;
    private _historyStrokesGpuObj: StrokesGpuObject | null;
    private _drawingStrokesGpuObj: StrokesGpuObject | null;
    private _spatialGpuObj: SpatialGpuObject | null;

    constructor(renderer: WebGPURenderer, device: GPUDevice, context: GPUCanvasContext, wasmModule: WasmModule) {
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
        this._spatialGpuObj = null;

        try {
            const sizeofPoint = wasmModule.instance.exports.sd_sizeof_point();
            const sizeofStroke = wasmModule.instance.exports.sd_sizeof_stroke();
            this._historyStrokesGpuObj = new StrokesGpuObject(device, 10000 * sizeofPoint, 1000 * sizeofStroke);
            this._drawingStrokesGpuObj = new StrokesGpuObject(device, 2 * sizeofPoint, sizeofStroke);
            this._spatialGpuObj = new SpatialGpuObject(device, renderer.getSpatialLayout());
        } catch (error) {
            this.cleanup();
            throw error;
        }
    }

    getWasmMem(): Uint8Array { return this._wasmModule.instance.exports.HEAPU8; }
    getDevice(): GPUDevice { return this._device; }
    getContext(): GPUCanvasContext { return this._context; }
    getRenderer(): WebGPURenderer { return this._renderer; }
    getSpatialGpuObj(): SpatialGpuObject { return this._spatialGpuObj!; }
    getStrokesGpuObj(type: 'history' | 'drawing'): StrokesGpuObject {
        if (type === 'history') return this._historyStrokesGpuObj!;
        else if (type === 'drawing') return this._drawingStrokesGpuObj!;
        throw new Error(`Unknown StrokesGpuObject type: ${type}`);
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
        if (this._spatialGpuObj) {
            this._spatialGpuObj.destroy();
            this._spatialGpuObj = null;
        }
    }
}
