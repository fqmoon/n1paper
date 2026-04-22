// 有没有更好的方法来设置字节长
const BYTESIZE_STROKE_POINT = 40;
const BYTESIZE_STROKE = 24;

const STEP_BYTESIZE_STROKE_POINT = 10000 * BYTESIZE_STROKE_POINT;
const STEP_BYTESIZE_STROKE = 1000 * BYTESIZE_STROKE;

/**
 * Handle strokes gpu data
 */
export class StrokesGpuObject {
    /**
     * @param {GPUDevice} device 
     */
    constructor(device) {
        console.assert(device, "device is null")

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

        let points = new Uint8Array(STEP_BYTESIZE_STROKE_POINT);
        let strokes = new Uint8Array(STEP_BYTESIZE_STROKE);
        this.rewriteWholeData(points, strokes)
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
     * @param {Uint8Array} pointsView The new data view for the stroke points.
     * @param {Uint8Array} strokesView The new data view for the strokes info.
     */
    rewriteWholeData(pointsView, strokesView) {
        let pointsRecreated, strokesRecreated;
        ({ buffer: this._pointsBuffer, recreated: pointsRecreated } =
            overriteData(this._device, this._pointsBuffer, pointsView, STEP_BYTESIZE_STROKE_POINT));
        ({ buffer: this._strokesBuffer, recreated: strokesRecreated } =
            overriteData(this._device, this._strokesBuffer, strokesView, STEP_BYTESIZE_STROKE));

        this._device.queue.writeBuffer(this._strokeCntBuffer, 0, new Uint32Array([strokesView.byteLength / BYTESIZE_STROKE]));
        console.debug(`write uniform stroke_cnt = ${strokesView.byteLength / BYTESIZE_STROKE}`)

        if (pointsRecreated || strokesRecreated) {
            this._recreateBindGroup()
        }
    }

    getBindGroup() {
        return this._bindGroup
    }
}

/**
 * @param {GPUDevice} device 
 * @param {GPUBuffer?} oldBuffer 
 * @param {Uint8Array} view 
 */
function overriteData(device, oldBuffer, view, expandStep) {
    console.assert(device, "device is null")
    console.assert(view, "view is null")
    console.assert(expandStep > 0, "expandStep wrong", expandStep)

    if (!oldBuffer || oldBuffer.size < view.byteLength) {
        if (oldBuffer) oldBuffer.destroy()

        let bufferSize = Math.ceil(view.byteLength / expandStep) * expandStep;
        // 4字节对齐
        bufferSize = Math.ceil(bufferSize / 4) * 4;
        const buffer = device.createBuffer({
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
            device.queue.writeBuffer(oldBuffer, 0, view);
        }
        return { buffer: oldBuffer, recreated: false };
    }
}