// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/**
 * Handle strokes gpu data
 */
export class StrokesGpuObject {
    /**
     * @param {GPUDevice} device 
     */
    constructor(device, pointIncStep, strokeIncStep) {
        console.assert(device, "device is null")
        console.assert(pointIncStep > 0, "pointIncStep wrong")
        console.assert(strokeIncStep > 0, "strokeIncStep wrong")

        this._pointIncStep = pointIncStep;
        this._strokeIncStep = strokeIncStep;

        this._device = device;
        this._layout = null;
        this._pointsBuffer = null;
        this._strokesBuffer = null;
        this._strokeCntBuffer = null;
        this._strokeAabbBuffer = null;
        this._timelinePosBuf = null;
        this._bindGroup = null;

        try {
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
                }, {
                    binding: 3,
                    visibility: GPUShaderStage.VERTEX,
                    buffer: { type: "uniform" }
                }, {
                    binding: 4,
                    visibility: GPUShaderStage.FRAGMENT,
                    buffer: { type: "uniform" }
                }]
            });

            this._strokeCntBuffer = this._device.createBuffer({
                size: 4,
                usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
            });
            this._strokeAabbBuffer = this._device.createBuffer({
                size: 16,
                usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
            });
            this._timelinePosBuf = this._device.createBuffer({
                size: 4,
                usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
            });
            this._device.queue.writeBuffer(this._timelinePosBuf, 0, new Uint32Array([0]));

            const points = new Uint8Array(this._pointIncStep);
            points.fill(0);
            const strokes = new Uint8Array(this._strokeIncStep);
            strokes.fill(0);
            this.writeAllData({
                pointsData: points, pointBufferOffset: 0,
                strokesData: strokes, strokeBufferOffset: 0, strokeCount: 0,
                strokeAabbData: new Float32Array([0, 0, 0, 0]),
            });
        } catch (error) {
            this.destroy();
            throw error;
        }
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
            }, {
                binding: 3,
                resource: { buffer: this._strokeAabbBuffer }
            }, {
                binding: 4,
                resource: { buffer: this._timelinePosBuf }
            }]
        })
    }

    /**
     * @param {Object} opts 
     * @param {Uint8Array} opts.pointsData 
     * @param {number} opts.pointBufferOffset 
     * @param {Uint8Array} opts.strokesData 
     * @param {number} opts.strokeBufferOffset 
     * @param {number} opts.strokeCount 
     * @param {Float32Array} opts.strokeAabbData 
     */
    writeAllData({ pointsData, pointBufferOffset,
        strokesData, strokeBufferOffset, strokeCount,
        strokeAabbData,
    }) {
        console.assert(pointsData, "pointsData is null")
        console.assert(pointBufferOffset >= 0, "pointBufferOffset wrong")
        this._writeData({
            pointsData, pointBufferOffset,
            strokesData, strokeBufferOffset, strokeCount,
            strokeAabbData
        });
    }

    /**
     * @param {Object} opts 
     * @param {Uint8Array} opts.strokesData 
     * @param {number} opts.strokeBufferOffset 
     * @param {number} opts.strokeCount 
     * @param {Float32Array} opts.strokeAabbData 
     */
    writeStrokesOnlyData({
        strokesData, strokeBufferOffset, strokeCount,
        strokeAabbData,
    }) {
        this._writeData({
            strokesData, strokeBufferOffset, strokeCount,
            strokeAabbData
        });
    }

    setTimelinePos(pos) {
        this._device.queue.writeBuffer(this._timelinePosBuf, 0, new Uint32Array([pos]));
    }

    writeAabb(aabbData) {
        this._device.queue.writeBuffer(this._strokeAabbBuffer, 0, aabbData);
    }

    clear() {
        const emptyData = new Uint8Array(4);
        this.writeAllData({
            pointsData: emptyData,
            pointBufferOffset: 0,
            strokesData: emptyData,
            strokeBufferOffset: 0,
            strokeCount: 0,
            strokeAabbData: new Float32Array([0, 0, 0, 0]),
        });
        this.setTimelinePos(0);
    }

    _writeData({ pointsData, pointBufferOffset,
        strokesData, strokeBufferOffset, strokeCount,
        strokeAabbData,
    }) {
        if (pointsData !== undefined && pointsData !== null) {
            console.assert(pointBufferOffset >= 0, "pointBufferOffset wrong")
        }
        console.assert(strokesData, "strokesData is null")
        console.assert(strokeBufferOffset >= 0, "strokeBufferOffset wrong")
        console.assert(strokeCount >= 0, "strokeCount wrong")

        let pointsRecreated = false;
        let strokesRecreated = false;
        if (pointsData !== undefined && pointsData !== null) {
            ({ buffer: this._pointsBuffer, recreated: pointsRecreated } =
                uploadGpuData({
                    device: this._device, buffer: this._pointsBuffer, bufferOffset: pointBufferOffset,
                    data: pointsData,
                    incStep: this._pointIncStep
                }));
        }
        ({ buffer: this._strokesBuffer, recreated: strokesRecreated } =
            uploadGpuData({
                device: this._device, buffer: this._strokesBuffer, bufferOffset: strokeBufferOffset,
                data: strokesData,
                incStep: this._strokeIncStep
            }));

        this._device.queue.writeBuffer(this._strokeCntBuffer, 0, new Uint32Array([strokeCount]));
        console.assert(strokeAabbData, "strokeAabbData is null")
        console.assert(strokeAabbData.byteLength == 16, "strokeAabbData wrong size")
        this._device.queue.writeBuffer(this._strokeAabbBuffer, 0, strokeAabbData);

        if (pointsRecreated || strokesRecreated) {
            this._recreateBindGroup()
        }
    }

    getBindGroup() {
        return this._bindGroup
    }

    destroy() {
        if (this._pointsBuffer) {
            this._pointsBuffer.destroy();
            this._pointsBuffer = null;
        }
        if (this._strokesBuffer) {
            this._strokesBuffer.destroy();
            this._strokesBuffer = null;
        }
        if (this._strokeCntBuffer) {
            this._strokeCntBuffer.destroy();
            this._strokeCntBuffer = null;
        }
        if (this._strokeAabbBuffer) {
            this._strokeAabbBuffer.destroy();
            this._strokeAabbBuffer = null;
        }
        if (this._timelinePosBuf) {
            this._timelinePosBuf.destroy();
            this._timelinePosBuf = null;
        }
    }
}

/**
 * @param {Object} opts 
 * @param {GPUDevice} opts.device 
 * @param {GPUBuffer} opts.buffer 
 */
function expandGpuBuffer(device, buffer, size) {
    console.assert(device, "device is null")
    console.assert(buffer, "buffer is null")
    console.assert(size > 0 && size % 4 === 0, "size wrong")
    console.assert(buffer.size < size, "no need to expand")

    const newBuffer = device.createBuffer({
        size: size,
        usage: getStorageBufferUsage(),
    });

    const cmdEnc = device.createCommandEncoder();
    cmdEnc.copyBufferToBuffer(buffer, 0, newBuffer, 0, buffer.size);
    device.queue.submit([cmdEnc.finish()]);

    buffer.destroy();
    return newBuffer;
}

/**
 * @param {Object} opts 
 * @param {GPUDevice} opts.device 
 * @param {GPUBuffer?} opts.buffer 
 * @param {Uint8Array} opts.data
 */
function uploadGpuData({
    device,
    buffer, bufferOffset, data,
    incStep,
}) {
    console.assert(device, "device is null")
    console.assert(data, "view is null")
    console.assert(incStep > 0, "incStep wrong", incStep)

    const dstByteRange = [
        bufferOffset,
        bufferOffset + data.byteLength,
    ]
    if (!buffer || dstByteRange[1] > buffer.size) {
        let bufferSize = Math.ceil(dstByteRange[1] / incStep) * incStep;
        bufferSize = Math.ceil(bufferSize / 4) * 4;
        const newBuffer = buffer ?
            expandGpuBuffer(device, buffer, bufferSize)
            : createGpuBuffer(device, bufferSize);
        console.log(`recreated buffer with size ${bufferSize}`)

        device.queue.writeBuffer(newBuffer, bufferOffset, data);
        return { buffer: newBuffer, recreated: true }
    } else {
        device.queue.writeBuffer(buffer, bufferOffset, data);
        return { buffer: buffer, recreated: false };
    }
}

function createGpuBuffer(device, size = 4) {
    console.assert(device, "device is null")
    console.assert(size > 0 && size % 4 === 0, "size wrong")

    return device.createBuffer({
        size: size,
        usage: getStorageBufferUsage(),
    });
}

function getStorageBufferUsage() {
    // COPY_SRC for expanding
    return GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
}
