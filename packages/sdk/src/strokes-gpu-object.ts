// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/** Handle strokes GPU data. */
export class StrokesGpuObject {
    private readonly _pointIncStep: number;
    private readonly _strokeIncStep: number;
    private readonly _device: GPUDevice;
    private _layout: GPUBindGroupLayout | null;
    private _pointsBuffer: GPUBuffer | null;
    private _strokesBuffer: GPUBuffer | null;
    private _strokeCntBuffer: GPUBuffer | null;
    private _strokeAabbBuffer: GPUBuffer | null;
    private _eraseFlagsBuffer: GPUBuffer | null;
    private _timelinePosBuf: GPUBuffer | null;
    private _bindGroup: GPUBindGroup | null;

    /**
     * @param {GPUDevice} device 
     */
    constructor(device: GPUDevice, pointIncStep: number, strokeIncStep: number) {
        assert(device, "device is null")
        assert(pointIncStep > 0, "pointIncStep wrong")
        assert(strokeIncStep > 0, "strokeIncStep wrong")

        this._pointIncStep = pointIncStep;
        this._strokeIncStep = strokeIncStep;

        this._device = device;
        this._layout = null;
        this._pointsBuffer = null;
        this._strokesBuffer = null;
        this._strokeCntBuffer = null;
        this._strokeAabbBuffer = null;
        this._eraseFlagsBuffer = null;
        this._timelinePosBuf = null;
        this._bindGroup = null;

        try {
            this._layout = this._device.createBindGroupLayout({
                entries: [{
                    binding: 0,
                    visibility: GPUShaderStage.FRAGMENT | GPUShaderStage.VERTEX,
                    buffer: { type: "read-only-storage" }
                }, {
                    binding: 1,
                    visibility: GPUShaderStage.FRAGMENT | GPUShaderStage.VERTEX,
                    buffer: { type: "read-only-storage" }
                }, {
                    binding: 2,
                    visibility: GPUShaderStage.FRAGMENT | GPUShaderStage.VERTEX,
                    buffer: { type: "uniform" }
                }, {
                    binding: 3,
                    visibility: GPUShaderStage.FRAGMENT | GPUShaderStage.VERTEX,
                    buffer: { type: "uniform" }
                }, {
                    binding: 4,
                    visibility: GPUShaderStage.FRAGMENT | GPUShaderStage.VERTEX,
                    buffer: { type: "uniform" }
                }, {
                    binding: 5,
                    visibility: GPUShaderStage.FRAGMENT | GPUShaderStage.VERTEX,
                    buffer: { type: "read-only-storage" }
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

            this.writeEraseFlags(new Uint8Array(4), 0);
            const points = new Uint8Array(this._pointIncStep);
            points.fill(0);
            const strokes = new Uint8Array(this._strokeIncStep);
            strokes.fill(0);
            this.writePointRange(points, 0);
            this.writeAllStrokes(strokes, 0);
            this.writeAabb(new Float32Array([0, 0, 0, 0]));
        } catch (error) {
            this.destroy();
            throw error;
        }
    }

    _recreateBindGroup(): void {
        if (!this._layout || !this._pointsBuffer || !this._strokesBuffer || !this._strokeCntBuffer || !this._strokeAabbBuffer || !this._timelinePosBuf || !this._eraseFlagsBuffer) {
            throw new Error('Cannot create a bind group before GPU resources are initialized');
        }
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
            }, {
                binding: 5,
                resource: { buffer: this._eraseFlagsBuffer }
            }]
        })
    }

    /** Upload a point range without changing strokes, AABB, or timeline state. */
    writePointRange(pointsData: Uint8Array, pointBufferOffset: number): void {
        assert(pointsData, "pointsData is null");
        assert(pointBufferOffset >= 0, "pointBufferOffset wrong");
        const { buffer, recreated } = uploadGpuData({
            device: this._device,
            buffer: this._pointsBuffer,
            bufferOffset: pointBufferOffset,
            data: pointsData,
            incStep: this._pointIncStep,
        });
        this._pointsBuffer = buffer;
        if (recreated && this._strokesBuffer) this._recreateBindGroup();
    }

    /** Replace the complete stroke table at byte offset zero, preserving erase preview. */
    writeAllStrokes(strokesData: Uint8Array, strokeCount: number): void {
        assert(strokesData, "strokesData is null");
        assert(strokeCount >= 0, "strokeCount wrong");
        const { buffer, recreated } = uploadGpuData({
            device: this._device,
            buffer: this._strokesBuffer,
            bufferOffset: 0,
            data: strokesData,
            incStep: this._strokeIncStep,
        });
        this._strokesBuffer = buffer;
        if (!this._strokeCntBuffer) throw new Error('Stroke count buffer has been destroyed');
        this._device.queue.writeBuffer(this._strokeCntBuffer, 0, new Uint32Array([strokeCount]));
        if (recreated && this._pointsBuffer) this._recreateBindGroup();
    }

    /** Upload an effective count followed by packed uint8 flags, padded to four bytes. */
    writeEraseFlags(flags: Uint8Array, count: number): void {
        if (flags.byteLength < 4 || flags.byteLength % 4 !== 0) {
            throw new RangeError('Erase flags must be padded to a nonzero multiple of four bytes');
        }
        if (!Number.isInteger(count) || count < 0 || count > 0xffffffff || count > flags.byteLength) {
            throw new RangeError('Erase preview count must fit within the flags payload');
        }
        const data = new Uint8Array(4 + flags.byteLength);
        new DataView(data.buffer).setUint32(0, count, true);
        data.set(flags, 4);
        const { buffer, recreated } = uploadGpuData({
            device: this._device,
            buffer: this._eraseFlagsBuffer,
            bufferOffset: 0,
            data,
            incStep: 1024,
        });
        this._eraseFlagsBuffer = buffer;
        if (recreated && this._pointsBuffer && this._strokesBuffer) this._recreateBindGroup();
    }

    /** Disable preview without clearing its retained payload. */
    disableErasePreview(): void {
        if (!this._eraseFlagsBuffer) throw new Error('Erase flags buffer has been destroyed');
        this._device.queue.writeBuffer(this._eraseFlagsBuffer, 0, new Uint32Array([0]));
    }

    setTimelinePos(pos: number): void {
        if (!this._timelinePosBuf) throw new Error('Timeline buffer has been destroyed');
        this._device.queue.writeBuffer(this._timelinePosBuf, 0, new Uint32Array([pos]));
    }

    writeAabb(aabbData: Float32Array): void {
        if (!this._strokeAabbBuffer) throw new Error('Stroke AABB buffer has been destroyed');
        assert(aabbData, "strokeAabbData is null");
        assert(aabbData.byteLength === 16, "strokeAabbData wrong size");
        this._device.queue.writeBuffer(this._strokeAabbBuffer, 0, aabbData as GPUAllowSharedBufferSource);
    }

    clear() {
        this.disableErasePreview();
        const emptyData = new Uint8Array(4);
        this.writePointRange(emptyData, 0);
        this.writeAllStrokes(emptyData, 0);
        this.writeAabb(new Float32Array([0, 0, 0, 0]));
        this.setTimelinePos(0);
    }

    getBindGroup(): GPUBindGroup | null {
        return this._bindGroup;
    }

    destroy() {
        if (this._eraseFlagsBuffer) {
            this._eraseFlagsBuffer.destroy();
            this._eraseFlagsBuffer = null;
        }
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
function assert(condition: unknown, ...data: unknown[]): asserts condition {
    console.assert(Boolean(condition), ...data);
}

function expandGpuBuffer(device: GPUDevice, buffer: GPUBuffer, size: number): GPUBuffer {
    assert(device, "device is null")
    assert(buffer, "buffer is null")
    assert(size > 0 && size % 4 === 0, "size wrong")
    assert(buffer.size < size, "no need to expand")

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
}: {
    device: GPUDevice;
    buffer: GPUBuffer | null;
    bufferOffset: number;
    data: Uint8Array;
    incStep: number;
}): { buffer: GPUBuffer; recreated: boolean } {
    assert(device, "device is null")
    assert(data, "view is null")
    assert(incStep > 0, "incStep wrong", incStep)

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

        device.queue.writeBuffer(newBuffer, bufferOffset, data as GPUAllowSharedBufferSource);
        return { buffer: newBuffer, recreated: true }
    } else {
        device.queue.writeBuffer(buffer, bufferOffset, data as GPUAllowSharedBufferSource);
        return { buffer: buffer, recreated: false };
    }
}

function createGpuBuffer(device: GPUDevice, size = 4): GPUBuffer {
    assert(device, "device is null")
    assert(size > 0 && size % 4 === 0, "size wrong")

    return device.createBuffer({
        size: size,
        usage: getStorageBufferUsage(),
    });
}

function getStorageBufferUsage(): GPUBufferUsageFlags {
    // COPY_SRC for expanding
    return GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
}
