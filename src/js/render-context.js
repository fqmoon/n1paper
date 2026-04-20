// 渲染上下文
// 含有一切渲染相关资源，包括：渲染器、场景资源管理器

import { ResourceManager } from './resource-manager.js';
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
        this._resourceManager = new ResourceManager(device);
        this._wasmModule = wasmModule;
    }

    getWasmMem() { return this._wasmModule.instance.exports.HEAPU8 }
    getDevice() { return this._device; }
    getContext() { return this._context; }
    getRenderer() { return this._renderer }
    // TOOD 写许该实现成不同内容的对象不共用？比如stroke专用啥的
    getSrcMgr() { return this._resourceManager }
}
