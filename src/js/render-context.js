// 渲染上下文
// 含有一切渲染相关资源，包括：渲染器、场景资源管理器

import { ResourceManager } from './resource-manager.js';
import { WebGPURenderer } from './webgpu-renderer.js';

export class RenderContext {
    constructor(renderer, device, context, wasmMemoryGetter) {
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
        // 使用 ResourceManager 管理资源（传入 getter 函数处理内存增长）
        this._resourceManager = new ResourceManager(device, wasmMemoryGetter);
    }

    getDevice() { return this._device; }
    getContext() { return this._context; }
    getRenderer() { return this._renderer }
    getSrcMgr() { return this._resourceManager }
}
