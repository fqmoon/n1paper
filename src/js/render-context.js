// 渲染上下文
// 管理渲染所需的 GPU 资源和状态

export class RenderContext {
    constructor(device, context) {
        this.device = device;
        this.context = context;
        this.pipelines = new Map();
        this.vertexBuffers = new Map();
        this.colorBuffers = new Map();
        this.currentPipeline = null;
    }

    // 注册渲染管线
    registerPipeline(id, pipeline) {
        this.pipelines.set(id, pipeline);
        // 第一个注册的管线设为默认
        if (this.pipelines.size === 1) {
            this.currentPipeline = pipeline;
        }
    }

    // 获取渲染管线
    getPipeline(id) {
        return this.pipelines.get(id);
    }

    // 获取默认管线
    getDefaultPipeline() {
        return this.currentPipeline;
    }

    // 设置当前使用的管线
    setCurrentPipeline(pipeline) {
        this.currentPipeline = pipeline;
    }

    // 注册顶点缓冲区
    registerVertexBuffer(id, buffer) {
        this.vertexBuffers.set(id, buffer);
    }

    // 获取顶点缓冲区
    getVertexBuffer(id) {
        return this.vertexBuffers.get(id);
    }

    // 注册颜色缓冲区
    registerColorBuffer(id, buffer) {
        this.colorBuffers.set(id, buffer);
    }

    // 获取颜色缓冲区
    getColorBuffer(id) {
        return this.colorBuffers.get(id);
    }

    // 获取 WebGPU 设备
    getDevice() {
        return this.device;
    }

    // 获取 WebGPU 上下文
    getContext() {
        return this.context;
    }

    // 清理所有资源
    cleanup() {
        this.pipelines.clear();
        this.vertexBuffers.clear();
        this.colorBuffers.clear();
        this.currentPipeline = null;
    }
}
