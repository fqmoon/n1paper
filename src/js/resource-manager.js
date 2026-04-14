// 资源管理器
// 维护 resource_id -> GPU 资源的映射

export class ResourceManager {
    constructor(device) {
        /**
         * @type GPUDevice
         */
        this.device = device;
        this.resources = new Map();    // id -> { buffer, type, size, version }
    }

    registerStroke(id, view, layout) {
        let buffer = this.device.createBuffer({
            size: view.byteLength, // webgpu规定16字节对齐
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        // TODO 可用map优化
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

    // 清理所有资源
    cleanup() {
        for (const [id, resource] of this.resources) {
            resource.buffer.destroy();
        }
        this.resources.clear();
    }
}
