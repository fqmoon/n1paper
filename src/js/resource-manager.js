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
            buffer: buffer, 
            layout: layout,
        });
    }

    /**
     * Updates an existing stroke's GPU buffer with new data.
     * If the new data view is larger than the current buffer, the buffer is recreated.
     * @param {number} id The ID of the stroke to update.
     * @param {Uint8Array} view The new data view for the stroke points.
     */
    updateStroke(id, view) {
        const resource = this.resources.get(id);
        if (!resource || resource.type !== 'bindGroup') { // Check type 'bindGroup' as it's what's stored
            console.warn(`Cannot update stroke ${id}: resource not found or not a stroke.`);
            return;
        }

        const oldBuffer = resource.buffer;
        if (oldBuffer.size < view.byteLength) {
            console.warn(`Stroke buffer for ID ${id} needs to be resized from ${oldBuffer.size} to ${view.byteLength}. Recreating buffer.`);
            oldBuffer.destroy(); // Destroy old buffer

            // 重复代码
            const newBuffer = this.device.createBuffer({
                size: view.byteLength,
                usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
            });
            this.device.queue.writeBuffer(newBuffer, 0, view);

            // Update the resource object with the new buffer and bindGroup
            resource.buffer = newBuffer;
            resource.bindGroup = this.device.createBindGroup({
                layout: resource.layout,
                entries: [{
                    binding: 0,
                    resource: { buffer: newBuffer }
                }]
            });
        } else {
            this.device.queue.writeBuffer(oldBuffer, 0, view);
        }
    }

    // 获取资源
    getResource(id) {
        return this.resources.get(id);
    }

    // 清理所有资源
    cleanup() {
        for (const resource of this.resources.values()) {
            if (resource.buffer && typeof resource.buffer.destroy === 'function') {
                resource.buffer.destroy();
            }
        }
        this.resources.clear();
    }
}
