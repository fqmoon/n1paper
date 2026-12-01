// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { N1PaperRuntimeExports } from './runtime-types.js';

const INVALID_NODE = 0xFFFFFFFF;

/**
 * WebGPU statically validates every storage binding against one element of its
 * WGSL runtime array type, so even empty placeholder buffers must be at least
 * that stride: segments are vec2u (8), BVH nodes are 48-byte structs (48), and
 * u32 arrays need 4.
 */
const STORAGE_MIN_SIZE = {
    _segments: 8,
    _strokeNodes: 48,
    _segmentNodes: 48,
    _strokeLeafIndices: 4,
    _strokeSegmentRoots: 4,
} as const;

export class SpatialGpuObject {
    private readonly _device: GPUDevice;
    private readonly _layout: GPUBindGroupLayout;
    private _segments: GPUBuffer;
    private _strokeNodes: GPUBuffer;
    private _segmentNodes: GPUBuffer;
    private _strokeLeafIndices: GPUBuffer;
    private _strokeSegmentRoots: GPUBuffer;
    private _metadata: GPUBuffer;
    private _bindGroup: GPUBindGroup;
    private _generation = -1;
    private _queryStrokeCount = -1;
    private _metadataAvailable = false;
    private _metadataRoot = INVALID_NODE;
    private _queryRoot = INVALID_NODE;
    private _available = false;
    private _useBvhForDebug = true;

    constructor(device: GPUDevice, layout: GPUBindGroupLayout) {
        this._device = device;
        this._layout = layout;
        this._segments = this._createStorageBuffer(new Uint8Array(0), STORAGE_MIN_SIZE._segments);
        this._strokeNodes = this._createStorageBuffer(new Uint8Array(0), STORAGE_MIN_SIZE._strokeNodes);
        this._segmentNodes = this._createStorageBuffer(new Uint8Array(0), STORAGE_MIN_SIZE._segmentNodes);
        this._strokeLeafIndices = this._createStorageBuffer(new Uint8Array(0), STORAGE_MIN_SIZE._strokeLeafIndices);
        this._strokeSegmentRoots = this._createStorageBuffer(new Uint8Array(0), STORAGE_MIN_SIZE._strokeSegmentRoots);
        this._metadata = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
        this._bindGroup = this._createBindGroup();
        this._writeMetadata(0, false, 0);
    }

    sync(exports: N1PaperRuntimeExports, context: number): void {
        if (typeof exports.sd_spatial_get_generation !== 'function'
            || typeof exports.sd_spatial_get_stroke_segment_root_count !== 'function') {
            this.disableQuery();
            return;
        }
        const generation = exports.sd_spatial_get_generation(context);
        const available = Boolean(exports.sd_spatial_is_available(context));
        if (generation === this._generation && available === this._available) return;

        let replaced = this._uploadStorage('_segments', readWasmData(exports, exports.sd_spatial_get_segments(context), exports.sd_spatial_get_segment_count(context) * exports.sd_sizeof_spatial_segment()));
        replaced = this._uploadStorage('_strokeNodes', readWasmData(exports, exports.sd_spatial_get_stroke_bvh_nodes(context), exports.sd_spatial_get_stroke_bvh_node_count(context) * exports.sd_sizeof_spatial_bvh_node())) || replaced;
        replaced = this._uploadStorage('_segmentNodes', readWasmData(exports, exports.sd_spatial_get_segment_bvh_nodes(context), exports.sd_spatial_get_segment_bvh_node_count(context) * exports.sd_sizeof_spatial_bvh_node())) || replaced;
        replaced = this._uploadStorage('_strokeLeafIndices', readWasmData(exports, exports.sd_spatial_get_stroke_leaf_indices(context), exports.sd_spatial_get_stroke_leaf_index_count(context) * 4)) || replaced;
        replaced = this._uploadStorage('_strokeSegmentRoots', readWasmData(exports, exports.sd_spatial_get_stroke_segment_roots(context), exports.sd_spatial_get_stroke_segment_root_count(context) * 4)) || replaced;
        this._generation = generation;
        this._available = available;
        if (replaced) this._recreateBindGroup();
    }

    setQueryStrokeCount(exports: N1PaperRuntimeExports, historyContext: number): void {
        if (typeof exports.sd_spatial_get_stroke_bvh_root !== 'function'
            || typeof exports.sd_spatial_get_indexed_stroke_count !== 'function') {
            this.disableQuery();
            return;
        }
        this._queryRoot = exports.sd_spatial_get_stroke_bvh_root(historyContext);
        const enabled = this._available && this._useBvhForDebug;
        this._writeMetadata(exports.sd_spatial_get_indexed_stroke_count(historyContext), enabled, this._queryRoot);
    }

    /** Internal test/debug switch for brute-force versus BVH comparisons. */
    setUseBvhForDebug(enabled: boolean): void {
        this._useBvhForDebug = enabled;
        this._writeMetadata(this._queryStrokeCount < 0 ? 0 : this._queryStrokeCount,
            this._available && enabled, this._queryRoot);
    }

    disableQuery(): void { this._writeMetadata(0, false, INVALID_NODE); }
    getBindGroup(): GPUBindGroup { return this._bindGroup; }

    destroy(): void {
        this._segments.destroy();
        this._strokeNodes.destroy();
        this._segmentNodes.destroy();
        this._strokeLeafIndices.destroy();
        this._strokeSegmentRoots.destroy();
        this._metadata.destroy();
    }

    private _createStorageBuffer(data: Uint8Array, minSize: number): GPUBuffer {
        const size = Math.max(minSize, (data.byteLength + 3) & ~3);
        // Read the flags here, not in a module constant: this module is evaluated
        // before the renderer checks for WebGPU, and a browser without WebGPU has
        // no `GPUBufferUsage` at all. Hoisting the read kills the whole bundle on
        // import, so startup failures never reach the page that explains them.
        const buffer = this._device.createBuffer({
            size,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        if (data.byteLength > 0) this._device.queue.writeBuffer(buffer, 0, data as GPUAllowSharedBufferSource);
        return buffer;
    }

    private _uploadStorage(name: '_segments' | '_strokeNodes' | '_segmentNodes' | '_strokeLeafIndices' | '_strokeSegmentRoots', data: Uint8Array): boolean {
        const previous = this[name];
        if (data.byteLength <= previous.size) {
            // Only the current index is reachable; retained tail bytes need no clearing.
            if (data.byteLength > 0) this._device.queue.writeBuffer(previous, 0, data as GPUAllowSharedBufferSource);
            return false;
        }
        this[name] = this._createStorageBuffer(data, STORAGE_MIN_SIZE[name]);
        previous.destroy();
        return true;
    }

    private _createBindGroup(): GPUBindGroup {
        return this._device.createBindGroup({
            layout: this._layout,
            entries: [
                { binding: 0, resource: { buffer: this._segments } },
                { binding: 1, resource: { buffer: this._strokeNodes } },
                { binding: 2, resource: { buffer: this._segmentNodes } },
                { binding: 3, resource: { buffer: this._strokeLeafIndices } },
                { binding: 4, resource: { buffer: this._strokeSegmentRoots } },
                { binding: 5, resource: { buffer: this._metadata } },
            ],
        });
    }

    private _recreateBindGroup(): void { this._bindGroup = this._createBindGroup(); }

    private _writeMetadata(queryStrokeCount: number, available: boolean, root: number): void {
        if (queryStrokeCount === this._queryStrokeCount && available === this._metadataAvailable && root === this._metadataRoot) return;
        this._queryStrokeCount = queryStrokeCount;
        this._metadataAvailable = available;
        this._metadataRoot = root;
        this._device.queue.writeBuffer(this._metadata, 0, new Uint32Array([
            available ? root : INVALID_NODE,
            available ? queryStrokeCount : 0,
            available ? 1 : 0,
            this._generation >>> 0,
        ]));
    }
}

function readWasmData(exports: N1PaperRuntimeExports, pointer: number, byteLength: number): Uint8Array {
    if (byteLength === 0) return new Uint8Array();
    return new Uint8Array(exports.HEAPU8.buffer, exports.HEAPU8.byteOffset + pointer, byteLength).slice();
}
