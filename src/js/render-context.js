// 渲染上下文
// 管理渲染所需的 GPU 资源和状态

import { ResourceManager } from './resource-manager.js';

// TODO 这个上下文真的需要么？还是说抽象不对
export class RenderContext {
    constructor(renderer, device, context, wasmMemoryGetter) {
        this.renderer = renderer;
        this.device = device;
        this.context = context;
        this.pipelines = new Map();
        this.currentPipeline = null;

        // 使用 ResourceManager 管理资源（传入 getter 函数处理内存增长）
        this.resourceManager = new ResourceManager(device, wasmMemoryGetter);
    }

    // 渲染管线管理
    registerPipeline(id, pipeline) {
        this.pipelines.set(id, pipeline);
        if (this.pipelines.size === 1) {
            this.currentPipeline = pipeline;
        }
    }

    getPipeline(id) {
        return this.pipelines.get(id);
    }

    getDefaultPipeline() {
        return this.currentPipeline;
    }

    // 资源管理委托给 ResourceManager
    registerResource(id, type, ptr, size) {
        return this.resourceManager.registerResource(id, type, ptr, size);
    }

    updateResource(id, ptr, size, version) {
        return this.resourceManager.updateResource(id, ptr, size, version);
    }

    getResourceBuffer(id) {
        return this.resourceManager.getBuffer(id);
    }

    // 获取 WebGPU 对象
    getDevice() { return this.device; }
    getContext() { return this.context; }

    getSrcMgr() { return this.resourceManager }

    cleanup() {
        this.resourceManager.cleanup();
        this.pipelines.clear();
        this.currentPipeline = null;
    }
}
