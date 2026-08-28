// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Viewer } from './viewer.js';
import { RenderContext } from './render-context.js';
import { WebGPURenderer } from './webgpu-renderer.js';
import { decodeLayerFile, encodeLayerFile, LAYER_FILE_LAYOUT } from './paper-file/layer-file.js';
import type { WasmModule } from './runtime-types.js';
import type { Brush } from './brush.js';

interface TouchPoint {
    viewX: number;
    viewY: number;
    x: number;
    y: number;
    pressure: number;
    tilt: number;
    ori: number;
    time: number;
    width: number;
    color: number;
}

export class Layer {
    readonly renderer: WebGPURenderer;
    readonly device: GPUDevice;
    readonly wasmModule: WasmModule;
    baseWidth: number;
    renderContext: RenderContext = null!;
    private _viewUniBuf: GPUBuffer = null!;
    private _uniformBindGroup: GPUBindGroup = null!;
    private _opacityBuf: GPUBuffer = null!;
    private _compositeBindGroup: GPUBindGroup = null!;
    private _wasmCtx: number = 0;
    private _wasmDrawingCtx: number = 0;
    private _wasmSegmentCtx: number = 0;
    persistTex: GPUTexture | null = null;
    private _viewer!: Viewer;
    private _lastViewer!: Viewer;
    private _curRenderType: 'history' | 'drawing' = 'history';
    private _currentDrawingStrokeId: number | null = null;
    private _lastTouchPoint: TouchPoint | null = null;
    private _lastEraserPoint: { x: number; y: number } | null = null;
    private _opacity = 1;
    private _sizeofStroke!: number;
    private _sizeofPoint!: number;
    private _needsRedraw = false;
    inited = false;

    constructor(renderer: WebGPURenderer, device: GPUDevice, context: GPUCanvasContext, wasmModule: WasmModule) {
        this.renderer = renderer;
        this.device = device;
        this.wasmModule = wasmModule;
        this.baseWidth = 0.01;


        try {
            this._viewer = new Viewer();
            this._lastViewer = new Viewer();

            // 为该图层创建独立的 RenderContext
            this.renderContext = new RenderContext(renderer, device, context, wasmModule);

            this._curRenderType = 'history';
            this._currentDrawingStrokeId = null;
            this._lastTouchPoint = null;
            this._lastEraserPoint = null;

            this._opacity = 1.0;

            // 创建图层专属的 Uniform 资源
            this._viewUniBuf = this.device.createBuffer({
                size: 16, // GPU规范16字节对齐
                usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
            });
            this._uniformBindGroup = this.renderer.createLayerUniformBindGroup(this._viewUniBuf);

            this._opacityBuf = this.device.createBuffer({
                size: 4,
                usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
            });
            this.setOpacity(1.0);

            this._compositeBindGroup = null!;

            const exports = this.wasmModule.instance.exports;

            this._wasmCtx = exports.sd_new_strokecontext();
            if (this._wasmCtx === 0) {
                throw new Error('Failed to initialize WASM context');
            }

            this._wasmDrawingCtx = exports.sd_new_strokecontext();
            if (this._wasmDrawingCtx === 0) {
                throw new Error('Failed to initialize WASM drawing context');
            }

            this._wasmSegmentCtx = exports.sd_new_strokecontext();
            if (this._wasmSegmentCtx === 0) {
                throw new Error('Failed to initialize WASM segment context');
            }

            this._sizeofStroke = exports.sd_sizeof_stroke();
            this._sizeofPoint = exports.sd_sizeof_point();

            const width = (renderer && renderer.canvas) ? renderer.canvas.width : 800;
            const height = (renderer && renderer.canvas) ? renderer.canvas.height : 600;
            this.resize(width, height);
            this._needsRedraw = false;

            this.inited = true;
        } catch (error) {
            this.cleanup();
            throw error;
        }
    }

    get viewer() {
        return this._viewer;
    }

    get lastViewer() {
        return this._lastViewer;
    }

    getOpacity() {
        return this._opacity;
    }

    setOpacity(opacity: number): void {
        this._opacity = opacity;
        if (this.device && this._opacityBuf) {
            this.device.queue.writeBuffer(this._opacityBuf, 0, new Float32Array([opacity]));
        }
    }

    getNeedsRedraw() {
        return this._needsRedraw;
    }

    setNeedsRedraw(value: boolean): void {
        this._needsRedraw = value;
    }

    getCompositeBindGroup(layout: GPUBindGroupLayout, sampler: GPUSampler): GPUBindGroup | null {
        if (!this.persistTex) return null;

        if (!this._compositeBindGroup) {
            this._compositeBindGroup = this.device.createBindGroup({
                layout: layout,
                entries: [{
                    binding: 0,
                    resource: this.persistTex.createView()
                }, {
                    binding: 1,
                    resource: sampler
                }, {
                    binding: 2,
                    resource: { buffer: this._opacityBuf }
                }]
            });
        }
        return this._compositeBindGroup;
    }

    _getCurStrokesGpuObj() {
        return this.renderContext.getStrokesGpuObj(this._curRenderType);
    }

    _syncTimelinePos() {
        const exports = this.wasmModule.instance.exports;
        const pos = exports.sd_timeline_get_visible_pos(this._wasmCtx);
        this.renderContext.getStrokesGpuObj('history').setTimelinePos(pos);
    }

    _getTimelinePosition() {
        return this.wasmModule.instance.exports.sd_timeline_get_pos(this._wasmCtx);
    }

    undo() {
        const exports = this.wasmModule.instance.exports;
        const before = this._getTimelinePosition();
        if (!exports.sd_timeline_can_undo(this._wasmCtx)) return false;
        exports.sd_timeline_undo(this._wasmCtx);

        this._syncTimelinePos();
        this._syncAABB();
        this.setNeedsRedraw(true);
        return this._getTimelinePosition() !== before;
    }

    redo() {
        const exports = this.wasmModule.instance.exports;
        const before = this._getTimelinePosition();
        if (!exports.sd_timeline_can_redo(this._wasmCtx)) return false;
        exports.sd_timeline_redo(this._wasmCtx);

        this._syncTimelinePos();
        this._syncAABB();
        this.setNeedsRedraw(true);
        return this._getTimelinePosition() !== before;
    }

    _syncAABB() {
        const exports = this.wasmModule.instance.exports;
        const aabbPtr = exports.sd_get_aabb(this._wasmCtx);
        const aabbView = new Float32Array(exports.HEAPU8.buffer, aabbPtr, 4);
        this.renderContext.getStrokesGpuObj('history').writeAabb(aabbView);
    }

    _uploadHistoryFromContext(wasmCtx: number, renderContext: RenderContext): void {
        const exports = this.wasmModule.instance.exports;
        const pointCount = exports.sd_get_point_count(wasmCtx);
        const strokeCount = exports.sd_get_stroke_count(wasmCtx);
        const pointsData = pointCount > 0
            ? new Uint8Array(exports.HEAPU8.buffer, exports.sd_get_points(wasmCtx), pointCount * this._sizeofPoint)
            : new Uint8Array(4);
        const strokesData = strokeCount > 0
            ? new Uint8Array(exports.HEAPU8.buffer, exports.sd_get_strokes(wasmCtx), strokeCount * this._sizeofStroke)
            : new Uint8Array(4);
        const aabbData = new Float32Array(exports.HEAPU8.buffer, exports.sd_get_aabb(wasmCtx), 4);
        const history = renderContext.getStrokesGpuObj('history');
        history.writeAllData({
            pointsData,
            pointBufferOffset: 0,
            strokesData,
            strokeBufferOffset: 0,
            strokeCount,
            strokeAabbData: aabbData,
        });
        history.setTimelinePos(exports.sd_timeline_get_visible_pos(wasmCtx));
    }

    _checkCodecResult(result: number, operation: string): void {
        if (result !== 0) {
            throw new Error(`${operation} failed with stroke codec error ${result}`);
        }
    }

    exportLayerFile() {
        this.commitInteraction();

        const exports = this.wasmModule.instance.exports;
        let lengthPtr = 0;
        let pointsPtr = 0;
        let strokesPtr = 0;
        try {
            lengthPtr = exports.malloc(4);
            if (!lengthPtr) throw new Error('Failed to allocate WASM length buffer');
            this._checkCodecResult(exports.sd_stroke_measure_points(this._wasmCtx, lengthPtr), 'PNTS measure');
            const pointsLength = new DataView(exports.HEAPU8.buffer).getUint32(lengthPtr, true);
            this._checkCodecResult(exports.sd_stroke_measure_strokes(this._wasmCtx, lengthPtr), 'STRK measure');
            const strokesLength = new DataView(exports.HEAPU8.buffer).getUint32(lengthPtr, true);
            if (pointsLength > 0) {
                pointsPtr = exports.malloc(pointsLength);
                if (!pointsPtr) throw new Error('Failed to allocate WASM PNTS buffer');
            }
            if (strokesLength > 0) {
                strokesPtr = exports.malloc(strokesLength);
                if (!strokesPtr) throw new Error('Failed to allocate WASM STRK buffer');
            }
            this._checkCodecResult(
                exports.sd_stroke_encode(this._wasmCtx, pointsPtr, pointsLength, strokesPtr, strokesLength),
                'stroke encode',
            );
            const pointsData = pointsLength > 0
                ? new Uint8Array(exports.HEAPU8.buffer, pointsPtr, pointsLength).slice()
                : new Uint8Array();
            const strokesData = strokesLength > 0
                ? new Uint8Array(exports.HEAPU8.buffer, strokesPtr, strokesLength).slice()
                : new Uint8Array();
            return encodeLayerFile({
                view: { left: this._viewer.left, top: this._viewer.top, zoom: this._viewer.zoom },
                timeline: {
                    pos: exports.sd_timeline_get_pos(this._wasmCtx),
                    end: exports.sd_timeline_get_end(this._wasmCtx),
                },
                pointsData,
                strokesData,
            });
        } finally {
            if (strokesPtr) exports.free(strokesPtr);
            if (pointsPtr) exports.free(pointsPtr);
            if (lengthPtr) exports.free(lengthPtr);
        }
    }

    importLayerFile(input: unknown): void {
        if (this._currentDrawingStrokeId !== null || this._lastEraserPoint !== null) {
            throw new Error('Cannot import a layer while a gesture is active');
        }

        const decoded = decodeLayerFile(input);
        const exports = this.wasmModule.instance.exports;
        let candidateCtx = 0;
        let candidateRenderContext: RenderContext | null = null;
        let pointsPtr = 0;
        let strokesPtr = 0;
        try {
            candidateCtx = exports.sd_new_strokecontext();
            if (!candidateCtx) throw new Error('Failed to allocate candidate WASM context');
            if (decoded.pointsData.byteLength > 0) {
                pointsPtr = exports.malloc(decoded.pointsData.byteLength);
                if (!pointsPtr) throw new Error('Failed to allocate WASM PNTS input buffer');
                exports.HEAPU8.set(decoded.pointsData, pointsPtr);
            }
            if (decoded.strokesData.byteLength > 0) {
                strokesPtr = exports.malloc(decoded.strokesData.byteLength);
                if (!strokesPtr) throw new Error('Failed to allocate WASM STRK input buffer');
                exports.HEAPU8.set(decoded.strokesData, strokesPtr);
            }
            this._checkCodecResult(exports.sd_stroke_decode(
                candidateCtx,
                decoded.timeline.pos,
                decoded.timeline.end,
                pointsPtr,
                decoded.pointsData.byteLength,
                decoded.pointsData.byteLength / LAYER_FILE_LAYOUT.pointsStride,
                LAYER_FILE_LAYOUT.pointsStride,
                strokesPtr,
                decoded.strokesData.byteLength,
                decoded.strokesData.byteLength / LAYER_FILE_LAYOUT.strokesStride,
                LAYER_FILE_LAYOUT.strokesStride,
            ), 'stroke decode');

            candidateRenderContext = new RenderContext(this.renderer, this.device, this.renderContext.getContext(), this.wasmModule);
            this._uploadHistoryFromContext(candidateCtx, candidateRenderContext);

            const oldCtx = this._wasmCtx;
            const oldRenderContext = this.renderContext;
            this._wasmCtx = candidateCtx;
            this.renderContext = candidateRenderContext;
            candidateCtx = 0;
            candidateRenderContext = null;
            this._viewer.left = decoded.view.left;
            this._viewer.top = decoded.view.top;
            this._viewer.zoom = decoded.view.zoom;
            this._curRenderType = 'history';
            this._currentDrawingStrokeId = null;
            this._lastTouchPoint = null;
            this._lastEraserPoint = null;
            exports.sd_clear_strokecontext(this._wasmDrawingCtx);
            exports.sd_clear_strokecontext(this._wasmSegmentCtx);
            this.setNeedsRedraw(true);
            exports.sd_delete_strokecontext(oldCtx);
            oldRenderContext.cleanup();
        } finally {
            if (strokesPtr) exports.free(strokesPtr);
            if (pointsPtr) exports.free(pointsPtr);
            if (candidateRenderContext) candidateRenderContext.cleanup();
            if (candidateCtx) exports.sd_delete_strokecontext(candidateCtx);
        }
    }

    strokeStart(x: number, y: number, pressure: number | null | undefined, tilt: number | null | undefined, ori: number | null | undefined, time: number | undefined, brush: Brush): void {
        if (!brush) {
            throw new Error('Brush is required for strokeStart');
        }
        if (brush.type === 'eraser') {
            this.eraseStrokes(x, y, brush.baseWidth);
            return;
        }

        const exports = this.wasmModule.instance.exports;

        // Sanitize input attributes
        if (pressure === undefined || pressure === null || pressure < 0) {
            pressure = -1.0;
        }
        if (tilt === undefined || tilt === null) {
            tilt = -1.0;
        }
        if (ori === undefined || ori === null) {
            ori = -1.0;
        }
        const actualTime = (time !== undefined) ? time : 0;

        const viewX = x;
        const viewY = y;

        let pos: [number, number] = [x, y];
        this._viewer.viewToWorld(pos);
        x = pos[0];
        y = pos[1];

        // Compute dynamic width for start point (speed = 0) using brush
        const width = brush.calculateWidth(pressure, 0, 0);
        const color = brush.color;

        // drawing stroke
        {
            // 1. Initialize _wasmDrawingCtx to accumulate all points of the stroke
            const ctx = this._wasmDrawingCtx;
            exports.sd_clear_strokecontext(ctx);
            const strokeId = exports.sd_create_stroke(ctx);
            exports.sd_set_stroke_always_visible(ctx, strokeId);
            this._currentDrawingStrokeId = strokeId;
            exports.sd_add_point(ctx, x, y, 0.0, width, color, pressure, tilt, ori, actualTime);
        }
        {
            // 2. Initialize _wasmSegmentCtx to accumulate points since last render
            const ctx = this._wasmSegmentCtx;
            exports.sd_clear_strokecontext(ctx);
            const strokeId = exports.sd_create_stroke(ctx);
            exports.sd_set_stroke_always_visible(ctx, strokeId);
            exports.sd_add_point(ctx, x, y, 0.0, width, color, pressure, tilt, ori, actualTime);

            this._curRenderType = 'drawing';
        }

        this._lastTouchPoint = { viewX, viewY, x, y, pressure, tilt, ori, time: actualTime, width, color };
    }

    strokeDrawing(x: number, y: number, pressure: number | null | undefined, tilt: number | null | undefined, ori: number | null | undefined, time: number | undefined, brush: Brush): void {
        if (!brush) {
            throw new Error('Brush is required for strokeDrawing');
        }
        if (brush.type === 'eraser') {
            this.eraseStrokes(x, y, brush.baseWidth);
            return;
        }

        if (this._currentDrawingStrokeId === null) {
            console.warn('No stroke is currently being drawn.');
            return;
        }

        const exports = this.wasmModule.instance.exports;

        // Sanitize input attributes
        if (pressure === undefined || pressure === null || pressure < 0) {
            pressure = -1.0;
        }
        if (tilt === undefined || tilt === null) {
            tilt = -1.0;
        }
        if (ori === undefined || ori === null) {
            ori = -1.0;
        }
        const actualTime = (time !== undefined) ? time : 0;

        const viewX = x;
        const viewY = y;

        let pos: [number, number] = [x, y];
        this._viewer.viewToWorld(pos);
        x = pos[0];
        y = pos[1];

        // Compute distance and time delta in view space
        const lst = this._lastTouchPoint;
        let dist = 0;
        let dt = 0;
        if (lst) {
            const dx = viewX - lst.viewX;
            const dy = viewY - lst.viewY;
            dist = Math.sqrt(dx * dx + dy * dy);
            dt = actualTime - lst.time;
        }

        // Compute dynamic width using brush
        if (!brush) {
            throw new Error('Brush is required for strokeDrawing');
        }
        const width = brush.calculateWidth(pressure, dist, dt);
        const color = brush.color;

        // drawing stroke
        {
            // 1. Accumulate point into _wasmDrawingCtx
            const ctx = this._wasmDrawingCtx;
            exports.sd_add_point(ctx, x, y, 0.0, width, color, pressure, tilt, ori, actualTime);
        }
        {
            // 2. Accumulate point into _wasmSegmentCtx for frame-rate rendering
            const ctx = this._wasmSegmentCtx;
            exports.sd_add_point(ctx, x, y, 0.0, width, color, pressure, tilt, ori, actualTime);
        }

        this._lastTouchPoint = { viewX, viewY, x, y, pressure, tilt, ori, time: actualTime, width, color };
    }

    strokeEnd(brush?: Brush): boolean {
        if (brush && brush.type === 'eraser') {
            return this.eraseEnd();
        }

        if (this._currentDrawingStrokeId === null) return false;

        const exports = this.wasmModule.instance.exports;
        const before = this._getTimelinePosition();

        // 1. Concat/append the drawing stroke to the history context
        exports.sd_concat_strokecontext(this._wasmCtx, this._wasmDrawingCtx);
        this._syncTimelinePos();

        // 2. Get the index of the newly added stroke in history context
        const strokeCount = exports.sd_get_stroke_count(this._wasmCtx);
        const newStrokeId = strokeCount - 1;

        // 4. Get point data from history context (new points only)
        const stroke = exports.sd_get_stroke_at(this._wasmCtx, newStrokeId);
        const pointIdx = exports.sd_stroke_get_point_idx(stroke);
        const pointCnt = exports.sd_stroke_get_point_count(stroke);
        const point = exports.sd_get_point_at(this._wasmCtx, pointIdx);
        const pointsData = new Uint8Array(exports.HEAPU8.buffer, point, pointCnt * this._sizeofPoint);

        // 5. Upload ALL strokes from offset 0 (timeline_commit_stroke may have
        //    modified old strokes' created_at/erased_at via stale cleanup)
        const strokesPtr = exports.sd_get_strokes(this._wasmCtx);
        const strokesData = new Uint8Array(exports.HEAPU8.buffer, strokesPtr, strokeCount * this._sizeofStroke);

        const strokeAABB = exports.sd_get_aabb(this._wasmCtx);
        const aabbView = new Float32Array(exports.HEAPU8.buffer, strokeAABB, 4);

        // 6. Update the history render state and GPU buffers
        this._curRenderType = 'history';
        this._getCurStrokesGpuObj().writeAllData({
            pointsData: pointsData,
            pointBufferOffset: pointIdx * this._sizeofPoint,
            strokesData: strokesData,
            strokeBufferOffset: 0,
            strokeCount: strokeCount,
            strokeAabbData: aabbView,
        });

        // 5. Clean up
        this._currentDrawingStrokeId = null;
        exports.sd_clear_strokecontext(this._wasmDrawingCtx);
        exports.sd_clear_strokecontext(this._wasmSegmentCtx);
        this._lastTouchPoint = null;
        return this._getTimelinePosition() !== before;
    }

    strokeCancel(brush?: Brush): boolean {
        if (brush && brush.type === 'eraser') {
            return this.eraseEnd();
        }

        if (this._currentDrawingStrokeId === null) return false;

        const exports = this.wasmModule.instance.exports;

        // Reset drawing state
        this._currentDrawingStrokeId = null;
        this._curRenderType = 'history';
        this._lastTouchPoint = null;

        // Clear drawing WASM contexts
        exports.sd_clear_strokecontext(this._wasmDrawingCtx);
        exports.sd_clear_strokecontext(this._wasmSegmentCtx);
        return false;
    }

    eraseStrokes(x: number, y: number, radius: number): boolean {
        const exports = this.wasmModule.instance.exports;

        // Convert coordinates from view space to world space
        let pos: [number, number] = [x, y];
        this._viewer.viewToWorld(pos);
        const worldX = pos[0];
        const worldY = pos[1];

        let erased = false;
        if (this._lastEraserPoint) {
            const x1 = this._lastEraserPoint.x;
            const y1 = this._lastEraserPoint.y;
            if (exports.sd_erase_mark(this._wasmCtx, x1, y1, worldX, worldY, radius)) {
                erased = true;
            }
        } else {
            // First point
            if (exports.sd_erase_mark(this._wasmCtx, worldX, worldY, worldX, worldY, radius)) {
                erased = true;
            }
        }

        this._lastEraserPoint = { x: worldX, y: worldY };

        if (erased) {
            this.setNeedsRedraw(true);
            this._syncTimelinePos();
            // Full GPU buffer update with modified stroke erased_at
            const strokeCount = exports.sd_get_stroke_count(this._wasmCtx);

            if (strokeCount > 0) {
                const strokesPtr = exports.sd_get_strokes(this._wasmCtx);
                const strokesData = new Uint8Array(exports.HEAPU8.buffer, strokesPtr, strokeCount * this._sizeofStroke);

                const strokeAABB = exports.sd_get_aabb(this._wasmCtx);
                const aabbView = new Float32Array(exports.HEAPU8.buffer, strokeAABB, 4);

                this._getCurStrokesGpuObj().writeStrokesOnlyData({
                    strokesData: strokesData,
                    strokeBufferOffset: 0,
                    strokeCount: strokeCount,
                    strokeAabbData: aabbView,
                });
            } else {
                this._getCurStrokesGpuObj().clear();
            }
        }
        return erased;
    }

    eraseEnd() {
        const before = this._getTimelinePosition();
        this._lastEraserPoint = null;
        const exports = this.wasmModule.instance.exports;
        if (exports.sd_erase_flush(this._wasmCtx)) {
            // erase_flush 中执行了 clean_stale_range, 可能修改了 stale 笔画的
            // created_at/erased_at, 需要重新上传完整 strokes 数组到 GPU
            const strokeCount = exports.sd_get_stroke_count(this._wasmCtx);
            if (strokeCount > 0) {
                const strokesPtr = exports.sd_get_strokes(this._wasmCtx);
                const strokesData = new Uint8Array(exports.HEAPU8.buffer, strokesPtr, strokeCount * this._sizeofStroke);
                const aabbPtr = exports.sd_get_aabb(this._wasmCtx);
                const aabbView = new Float32Array(exports.HEAPU8.buffer, aabbPtr, 4);
                this._getCurStrokesGpuObj().writeStrokesOnlyData({
                    strokesData,
                    strokeBufferOffset: 0,
                    strokeCount,
                    strokeAabbData: aabbView,
                });
            }
            this._syncTimelinePos();
            this.setNeedsRedraw(true);
        }
        return this._getTimelinePosition() !== before;
    }

    /** Commits any in-progress gesture and reports whether history changed. */
    commitInteraction() {
        const before = this._getTimelinePosition();
        if (this._currentDrawingStrokeId !== null) this.strokeEnd();
        if (this._lastEraserPoint !== null) this.eraseEnd();
        return this._getTimelinePosition() !== before;
    }

    clear() {
        const exports = this.wasmModule.instance.exports;
        const changed = exports.sd_get_stroke_count(this._wasmCtx) > 0;
        if (this._wasmCtx) exports.sd_clear_strokecontext(this._wasmCtx);
        if (this._wasmDrawingCtx) exports.sd_clear_strokecontext(this._wasmDrawingCtx);
        if (this._wasmSegmentCtx) exports.sd_clear_strokecontext(this._wasmSegmentCtx);

        this._currentDrawingStrokeId = null;
        this._lastTouchPoint = null;
        this._lastEraserPoint = null;

        this.renderContext.getStrokesGpuObj('history').clear();
        this.renderContext.getStrokesGpuObj('drawing').clear();

        this._syncTimelinePos();
        this.setNeedsRedraw(true);
        return changed;
    }

    resize(width: number, height: number): void {
        if (this.persistTex
            && this.persistTex.width === width
            && this.persistTex.height === height) {
            return;
        }

        if (this.persistTex) {
            this.persistTex.destroy();
            // 一并清除绑定
            this._compositeBindGroup = null!;
        }

        const canvasFormat = navigator.gpu.getPreferredCanvasFormat();
        this.persistTex = this.device.createTexture({
            label: 'layerPersistTexture',
            size: { width: width, height: height },
            format: canvasFormat,
            usage: GPUTextureUsage.RENDER_ATTACHMENT
                | GPUTextureUsage.COPY_SRC
                | GPUTextureUsage.COPY_DST
                | GPUTextureUsage.TEXTURE_BINDING,
        });
    }

    render(clear = false): void {
        if (!this.inited || !this.persistTex) return;

        this.device.queue.writeBuffer(this._viewUniBuf, 0, this._viewer.array as GPUAllowSharedBufferSource);

        // If currently drawing, write the accumulated drawing segment data to GPU
        // and clear/seed it for the next frame
        if (this._curRenderType === 'drawing' && this._currentDrawingStrokeId !== null) {
            const exports = this.wasmModule.instance.exports;
            const ctx = this._wasmSegmentCtx;
            const pointCount = exports.sd_get_point_count(ctx);
            if (pointCount > 0) {
                const pointsPtr = exports.sd_get_points(ctx);
                const pointsView = new Uint8Array(exports.HEAPU8.buffer, pointsPtr, pointCount * this._sizeofPoint);

                const strokesPtr = exports.sd_get_strokes(ctx);
                const strokesCount = exports.sd_get_stroke_count(ctx);
                const strokesView = new Uint8Array(exports.HEAPU8.buffer, strokesPtr, strokesCount * this._sizeofStroke);

                const strokeAABB = exports.sd_get_aabb(ctx);
                const aabbView = new Float32Array(exports.HEAPU8.buffer, strokeAABB, 4);

                this._getCurStrokesGpuObj().writeAllData({
                    pointsData: pointsView,
                    pointBufferOffset: 0,
                    strokesData: strokesView,
                    strokeBufferOffset: 0,
                    strokeCount: strokesCount,
                    strokeAabbData: aabbView,
                });

                // Reset segment context and seed it with the last point for the next frame
                exports.sd_clear_strokecontext(ctx);
                const reseedStrokeId = exports.sd_create_stroke(ctx);
                exports.sd_set_stroke_always_visible(ctx, reseedStrokeId);
                const lst = this._lastTouchPoint;
                if (lst) {
                    exports.sd_add_point(ctx, lst.x, lst.y, 0.0, lst.width, lst.color, lst.pressure, lst.tilt, lst.ori, lst.time);
                }
            }
        }

        let bindGroup = this._getCurStrokesGpuObj().getBindGroup();
        if (bindGroup) {
            this.renderer.beginRenderPass(this.persistTex, this._uniformBindGroup, clear);
            this.renderer.drawStrokes(bindGroup);
            this.renderer.endRenderPass();
        } else {
            console.warn(`bindGroup is null!`);
        }
    }

    cleanup() {
        const exports = this.wasmModule.instance.exports;
        if (this._wasmCtx) {
            exports.sd_delete_strokecontext(this._wasmCtx);
            this._wasmCtx = 0;
        }
        if (this._wasmDrawingCtx) {
            exports.sd_delete_strokecontext(this._wasmDrawingCtx);
            this._wasmDrawingCtx = 0;
        }
        if (this._wasmSegmentCtx) {
            exports.sd_delete_strokecontext(this._wasmSegmentCtx);
            this._wasmSegmentCtx = 0;
        }
        if (this.renderContext) {
            this.renderContext.cleanup();
            this.renderContext = null!;
        }
        if (this.persistTex) {
            this.persistTex.destroy();
            this.persistTex = null;
        }
        if (this._viewUniBuf) {
            this._viewUniBuf.destroy();
            this._viewUniBuf = null!;
        }
        if (this._opacityBuf) {
            this._opacityBuf.destroy();
            this._opacityBuf = null!;
        }
    }
}
