// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Viewer } from './viewer.js';
import { RenderContext } from './render-context.js';

export class Layer {
    constructor(renderer, device, context, wasmModule) {
        this.renderer = renderer;
        this.device = device;
        this.wasmModule = wasmModule;
        this.baseWidth = 0.01;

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

        this._compositeBindGroup = null;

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
        this.persistTex = null;
        this.resize(width, height);
        this._needsRedraw = false;

        this.inited = true;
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

    setOpacity(opacity) {
        this._opacity = opacity;
        if (this.device && this._opacityBuf) {
            this.device.queue.writeBuffer(this._opacityBuf, 0, new Float32Array([opacity]));
        }
    }

    getNeedsRedraw() {
        return this._needsRedraw;
    }

    setNeedsRedraw(value) {
        this._needsRedraw = value;
    }

    getCompositeBindGroup(layout, sampler) {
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

    undo() {
        const exports = this.wasmModule.instance.exports;
        if (!exports.sd_timeline_can_undo(this._wasmCtx)) return;
        exports.sd_timeline_undo(this._wasmCtx);
        exports.sd_recompute_aabb(this._wasmCtx);

        this._syncTimelinePos();
        this._syncAABB();
        this.setNeedsRedraw(true);
    }

    redo() {
        const exports = this.wasmModule.instance.exports;
        if (!exports.sd_timeline_can_redo(this._wasmCtx)) return;
        exports.sd_timeline_redo(this._wasmCtx);
        exports.sd_recompute_aabb(this._wasmCtx);

        this._syncTimelinePos();
        this._syncAABB();
        this.setNeedsRedraw(true);
    }

    _syncAABB() {
        const exports = this.wasmModule.instance.exports;
        const aabbPtr = exports.sd_get_aabb(this._wasmCtx);
        const aabbView = new Float32Array(exports.HEAPU8.buffer, aabbPtr, 4);
        this.renderContext.getStrokesGpuObj('history').writeAabb(aabbView);
    }

    strokeStart(x, y, pressure, tilt, ori, time, brush) {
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

        let pos = [x, y];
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

    strokeDrawing(x, y, pressure, tilt, ori, time, brush) {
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

        let pos = [x, y];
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

    strokeEnd(brush) {
        if (brush && brush.type === 'eraser') {
            this.eraseEnd();
            return;
        }

        if (this._currentDrawingStrokeId === null) return;

        const exports = this.wasmModule.instance.exports;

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
    }

    strokeCancel(brush) {
        if (brush && brush.type === 'eraser') {
            this.eraseEnd();
            return;
        }

        if (this._currentDrawingStrokeId === null) return;

        const exports = this.wasmModule.instance.exports;

        // Reset drawing state
        this._currentDrawingStrokeId = null;
        this._curRenderType = 'history';
        this._lastTouchPoint = null;

        // Clear drawing WASM contexts
        exports.sd_clear_strokecontext(this._wasmDrawingCtx);
        exports.sd_clear_strokecontext(this._wasmSegmentCtx);
    }

    eraseStrokes(x, y, radius) {
        const exports = this.wasmModule.instance.exports;

        // Convert coordinates from view space to world space
        let pos = [x, y];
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
    }

    clear() {
        const exports = this.wasmModule.instance.exports;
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
    }

    resize(width, height) {
        if (this.persistTex
            && this.persistTex.width === width
            && this.persistTex.height === height) {
            return;
        }

        if (this.persistTex) {
            this.persistTex.destroy();
            // 一并清除绑定
            this._compositeBindGroup = null;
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

    render(clear = false) {
        if (!this.inited) return;

        this.device.queue.writeBuffer(this._viewUniBuf, 0, this._viewer.array);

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
            this._wasmCtx = null;
        }
        if (this._wasmDrawingCtx) {
            exports.sd_delete_strokecontext(this._wasmDrawingCtx);
            this._wasmDrawingCtx = null;
        }
        if (this._wasmSegmentCtx) {
            exports.sd_delete_strokecontext(this._wasmSegmentCtx);
            this._wasmSegmentCtx = null;
        }
        if (this.renderContext) {
            this.renderContext.cleanup();
            this.renderContext = null;
        }
        if (this.persistTex) {
            this.persistTex.destroy();
            this.persistTex = null;
        }
        if (this._viewUniBuf) {
            this._viewUniBuf.destroy();
            this._viewUniBuf = null;
        }
        if (this._opacityBuf) {
            this._opacityBuf.destroy();
            this._opacityBuf = null;
        }
    }
}
