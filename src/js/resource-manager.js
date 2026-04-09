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

    // 注册资源（从 WASM 内存读取并创建 GPU 缓冲区）
    // 对应命令：RESOURCE_TYPE_VERTEX
    registerResource(id, type, ptr, size) {
        const wasmMemory = this.getWasmMemory();
        if (!wasmMemory) {
            console.error('WASM 内存未设置');
            return null;
        }

        // 从 WASM 内存读取数据（使用当前内存，处理内存增长）
        const data = new Uint8Array(wasmMemory.buffer, ptr, size);

        // 创建 GPU 缓冲区
        const buffer = this.device.createBuffer({
            size: size,
            // TODO type apply
            usage: GPUBufferUsage.VERTEX,  // 简化处理，实际应根据 type 决定
            mappedAtCreation: true,
        });

        // 复制数据
        new Uint8Array(buffer.getMappedRange()).set(data);
        buffer.unmap();

        // 缓存
        this.resources.set(id, {
            buffer,
            type,
            size,
            version: 1
        });

        console.log(`资源注册成功: id=${id}, type=${type}, size=${size}`);
        return buffer;
    }

    // 更新资源（重新上传数据）
    updateResource(id, ptr, size, version) {
        const resource = this.resources.get(id);
        if (!resource) {
            console.warn(`更新失败: 资源 ${id} 不存在`);
            return null;
        }

        const wasmMemory = this.getWasmMemory();

        // 如果大小变化，需要重新创建缓冲区
        if (resource.size !== size) {
            resource.buffer.destroy();
            return this.registerResource(id, resource.type, ptr, size);
        }

        // 大小不变，直接写入
        const data = new Uint8Array(wasmMemory.buffer, ptr, size);
        this.device.queue.writeBuffer(resource.buffer, 0, data);
        resource.version = version;

        console.log(`资源更新成功: id=${id}, version=${version}`);
        return resource.buffer;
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
