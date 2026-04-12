// 资源管理器
// 维护 resource_id -> GPU 资源的映射

export class ResourceManager {
    constructor(device, wasmMemoryGetter) {
        /**
         * @type GPUDevice
         */
        this.device = device;
        this.wasmMemoryGetter = wasmMemoryGetter;  // 函数: () => HEAPU8
        this.resources = new Map();    // id -> { buffer, type, size, version }
    }

    // 获取当前 WASM 内存（自动处理内存增长）
    getWasmMemory() {
        return this.wasmMemoryGetter();
    }

    registerStroke(id, view, layout) {
        let buffer = this.device.createBuffer({
            size: view.byteLength, // webgpu规定16字节对齐
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        this.device.queue.writeBuffer(buffer, 0, view);
        console.log(`create storage buffer, size=${view.byteLength}`)

        const bindGroup = this.device.createBindGroup({
            layout: layout,
            entries: [{
                binding: 0,
                resource: { buffer: buffer }
            }]
        })

        this.resources.set(id, {
            type: 'bindGroup',
            bindGroup: bindGroup,
        });
    }

    // 获取资源
    getResource(id) {
        return this.resources.get(id);
    }

    // 获取 GPU 缓冲区
    getBuffer(id) {
        return this.resources.get(id)?.buffer;
    }

    // 清理所有资源
    cleanup() {
        for (const [id, resource] of this.resources) {
            resource.buffer.destroy();
        }
        this.resources.clear();
    }
}
