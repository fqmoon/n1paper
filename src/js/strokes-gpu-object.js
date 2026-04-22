/**
 * Handle strokes gpu data
 */
export class StrokesGpuObject {
    /**
     * @param {GPUDevice} device 
     */
    constructor(device) {
        console.assert(device, "Devi")

        this._device = device;
        this._layout = this._device.createBindGroupLayout({
            entries: [{
                binding: 0,
                visibility: GPUShaderStage.FRAGMENT,
                buffer: { type: "read-only-storage" }
            }, {
                binding: 1,
                visibility: GPUShaderStage.FRAGMENT,
                buffer: { type: "read-only-storage" }
            }, {
                binding: 2,
                visibility: GPUShaderStage.FRAGMENT,
                buffer: { type: "uniform" }
            }]
        })

        this._pointsBuffer = null;
        this._strokesBuffer = null;
        this._strokeCntBuffer = this._device.createBuffer({
            size: 4,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        })
        this._bindGroup = null;

        let points = new Uint8Array(1000 * 10);
        let strokes = new Uint8Array(1000);
        this.uploadWholeData(points, strokes)
    }

    _recreateBindGroup() {
        this._bindGroup = this._device.createBindGroup({
            layout: this._layout,
            entries: [{
                binding: 0,
                resource: { buffer: this._pointsBuffer }
            }, {
                binding: 1,
                resource: { buffer: this._strokesBuffer }
            }, {
                binding: 2,
                resource: { buffer: this._strokeCntBuffer }
            }]
        })
    }

    /**
     * Updates an existing stroke's GPU buffer with new data.
     * If the new data view is larger than the current buffer, the buffer is recreated.
     * @param {Uint8Array} pointsView The new data view for the stroke points.
     * @param {Uint8Array} strokesView The new data view for the strokes info.
     */
    uploadWholeData(pointsView, strokesView) {
        let pointsRecreated, strokesRecreated;
        ({ buffer: this._pointsBuffer, recreated: pointsRecreated } = this._overriteData(this._pointsBuffer, pointsView));
        ({ buffer: this._strokesBuffer, recreated: strokesRecreated } = this._overriteData(this._strokesBuffer, strokesView));

        // TODO 24硬编码
        this._device.queue.writeBuffer(this._strokeCntBuffer, 0, new Uint32Array([strokesView.byteLength / 24]));
        console.debug(`write uniform stroke_cnt = ${strokesView.byteLength / 24}`)

        if (pointsRecreated || strokesRecreated) {
            this._recreateBindGroup()
        }
    }

    /**
     * @param {GPUBuffer?} oldBuffer 
     * @param {Uint8Array} view 
     */
    _overriteData(oldBuffer, view) {
        if (!oldBuffer || oldBuffer.size < view.byteLength) {
            if (oldBuffer) oldBuffer.destroy()

            // 4字节对齐
            let bufferSize = Math.ceil(view.byteLength / 4) * 4;
            const buffer = this._device.createBuffer({
                size: bufferSize,
                usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
                mappedAtCreation: true,
            });
            new Uint8Array(buffer.getMappedRange()).set(view);
            buffer.unmap();
            console.debug(`recreated buffer with size ${bufferSize}`)

            return { buffer: buffer, recreated: true }
        } else {
            if (view.byteLength > 0) {
                this._device.queue.writeBuffer(oldBuffer, 0, view);
            }
            return { buffer: oldBuffer, recreated: false };
        }
    }

    getBindGroup() {
        return this._bindGroup
    }
}
