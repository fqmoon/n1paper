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

    // TODO 应该不叫stroke这个名字的
    registerStroke(id, pointsView, strokeView, layout) {
        const createBuffer = (view) => {
            // 最少4字节
            let bufferSize = Math.max(view.byteLength, 4);
            // 4字节对齐
            bufferSize = Math.ceil(bufferSize / 4) * 4;
            let buffer = this.device.createBuffer({
                size: bufferSize, // webgpu规定16字节对齐
                usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
                mappedAtCreation: true,
            });
            new Uint8Array(buffer.getMappedRange()).set(view);
            buffer.unmap();
            console.log(`create storage buffer, size=${bufferSize}`)

            return buffer;
        }

        let pointsBuffer = createBuffer(pointsView)
        let strokesBuffer = createBuffer(strokeView)

        const bindGroup = this.device.createBindGroup({
            layout: layout,
            entries: [{
                binding: 0,
                resource: { buffer: pointsBuffer }
            }, {
                binding: 1,
                resource: { buffer: strokesBuffer }
            }]
        })

        this.resources.set(id, {
            type: 'bindGroup',
            bindGroup: bindGroup,
            pointsBuffer: pointsBuffer,
            strokesBuffer: strokesBuffer,
            layout: layout,
        });
    }

    /**
     * Updates an existing stroke's GPU buffer with new data.
     * If the new data view is larger than the current buffer, the buffer is recreated.
     * @param {number} id The ID of the stroke to update.
     * @param {Uint8Array} pointsView The new data view for the stroke points.
     * @param {Uint8Array} strokesView The new data view for the strokes info.
     */
    updateStroke(id, pointsView, strokesView) {
        const resource = this.resources.get(id);
        if (!resource || resource.type !== 'bindGroup') { // Check type 'bindGroup' as it's what's stored
            console.warn(`Cannot update stroke ${id}: resource not found or not a stroke.`);
            return;
        }

        let bufferRecreated = false;
        const tryRecreateBuffer = (oldBuffer, view) => {
            if (oldBuffer.size < view.byteLength) {
                oldBuffer.destroy();
                // 4字节对齐
                let bufferSize = Math.ceil(view.byteLength / 4) * 4;
                const buffer = this.device.createBuffer({
                    size: bufferSize,
                    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
                    mappedAtCreation: true,
                });
                new Uint8Array(buffer.getMappedRange()).set(view);
                buffer.unmap();

                bufferRecreated = true;
                return buffer;
            } else {
                if (view.byteLength > 0) {
                    this.device.queue.writeBuffer(oldBuffer, 0, view);
                }
                return oldBuffer;
            }
        };
        resource.pointsBuffer = tryRecreateBuffer(resource.pointsBuffer, pointsView);
        resource.strokesBuffer = tryRecreateBuffer(resource.strokesBuffer, strokesView);

        if (bufferRecreated) {
            resource.bindGroup = this.device.createBindGroup({
                layout: resource.layout,
                entries: [{
                    binding: 0,
                    resource: { buffer: resource.pointsBuffer }
                }, {
                    binding: 1,
                    resource: { buffer: resource.strokesBuffer }
                }]
            });
        }
    }

    // 获取资源
    getResource(id) {
        return this.resources.get(id);
    }

    // 清理所有资源
    cleanup() {
        for (const resource of this.resources.values()) {
            let pointsBuffer = resource.pointsBuffer;
            let strokesBuffer = resource.strokesBuffer;

            if (pointsBuffer && typeof pointsBuffer.destroy === 'function') {
                pointsBuffer.destroy();
            }
            if (strokesBuffer && typeof strokesBuffer.destroy === 'function') {
                strokesBuffer.destroy();
            }
        }
        this.resources.clear();
    }
}
