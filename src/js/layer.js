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

    calculateDynamicWidth(pressure, dist, dt) {
        // 1. Determine pressure factor
        let pressureFactor = 1.0;
        if (pressure !== undefined && pressure !== null && pressure >= 0.0) {
            // Map pressure from [0, 1] to [0.4, 1.6]
            pressureFactor = 0.4 + 1.2 * pressure;
        }

        // 2. Determine speed factor
        let speedFactor = 1.0;
        if (dt > 0 && dist > 0) {
            const speed = dist / dt; // screen coordinate units per millisecond
            // Map speed to factor from 1.0 (slow) to 0.3 (fast)
            speedFactor = Math.max(0.3, 1.0 - speed * 100.0);
        }

        return this.baseWidth * pressureFactor * speedFactor;
    }

    strokeStart(x, y, pressure, tilt, ori, time) {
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

        // Compute dynamic width for start point (speed = 0)
        const width = this.calculateDynamicWidth(pressure, 0, 0);

        // drawing stroke
        {
            // 1. Initialize _wasmDrawingCtx to accumulate all points of the stroke
            const ctx = this._wasmDrawingCtx;
            exports.sd_clear_strokecontext(ctx);
            const strokeId = exports.sd_create_stroke(ctx);
            this._currentDrawingStrokeId = strokeId;
            exports.sd_add_point(ctx, x, y, 0.0, width, 0xFFFFFFFF, pressure, tilt, ori, actualTime);
        }
        {
            // 2. Initialize _wasmSegmentCtx to hold only the current drawing segment for GPU update
            const ctx = this._wasmSegmentCtx;
            exports.sd_clear_strokecontext(ctx);
            const strokeId = exports.sd_create_stroke(ctx);
            exports.sd_add_point(ctx, x, y, 0.0, width, 0xFFFFFFFF, pressure, tilt, ori, actualTime);

            const pointsPtr = exports.sd_get_points(ctx);
            const pointCount = exports.sd_get_point_count(ctx);
            const pointsView = new Uint8Array(exports.HEAPU8.buffer, pointsPtr, pointCount * this._sizeofPoint);

            const strokesPtr = exports.sd_get_strokes(ctx);
            const strokesCount = exports.sd_get_stroke_count(ctx);
            const strokesView = new Uint8Array(exports.HEAPU8.buffer, strokesPtr, strokesCount * this._sizeofStroke);

            const strokeAABB = exports.sd_get_aabb(ctx);
            const aabbView = new Float32Array(exports.HEAPU8.buffer, strokeAABB, 4);

            this._curRenderType = 'drawing';
            this._getCurStrokesGpuObj().writeData({
                pointsData: pointsView,
                pointBufferOffset: 0,
                strokesData: strokesView,
                strokeBufferOffset: 0,
                strokeCount: strokesCount,
                strokeAabbData: aabbView,
            });
        }

        this._lastTouchPoint = { viewX, viewY, x, y, pressure, tilt, ori, time: actualTime, width };
    }

    strokeDrawing(x, y, pressure, tilt, ori, time) {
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

        // Compute dynamic width
        const width = this.calculateDynamicWidth(pressure, dist, dt);

        // drawing stroke
        {
            // 1. Accumulate point into _wasmDrawingCtx
            const ctx = this._wasmDrawingCtx;
            exports.sd_add_point(ctx, x, y, 0.0, width, 0xFFFFFFFF, pressure, tilt, ori, actualTime);
        }
        {
            // 2. Write only the single latest segment into _wasmSegmentCtx for ultra-fast GPU updates
            const ctx = this._wasmSegmentCtx;
            exports.sd_clear_strokecontext(ctx);
            exports.sd_create_stroke(ctx);
            const lst = this._lastTouchPoint;
            if (lst) {
                exports.sd_add_point(ctx, lst.x, lst.y, 0.0, lst.width, 0xFFFFFFFF, lst.pressure, lst.tilt, lst.ori, lst.time);
            }
            exports.sd_add_point(ctx, x, y, 0.0, width, 0xFFFFFFFF, pressure, tilt, ori, actualTime);

            const pointsPtr = exports.sd_get_points(ctx);
            const pointCount = exports.sd_get_point_count(ctx);
            const pointsView = new Uint8Array(exports.HEAPU8.buffer, pointsPtr, pointCount * this._sizeofPoint);

            const strokesPtr = exports.sd_get_strokes(ctx);
            const strokesCount = exports.sd_get_stroke_count(ctx);
            const strokesView = new Uint8Array(exports.HEAPU8.buffer, strokesPtr, strokesCount * this._sizeofStroke);

            const strokeAABB = exports.sd_get_aabb(ctx);
            const aabbView = new Float32Array(exports.HEAPU8.buffer, strokeAABB, 4);

            this._getCurStrokesGpuObj().writeData({
                pointsData: pointsView,
                pointBufferOffset: 0,
                strokesData: strokesView,
                strokeBufferOffset: 0,
                strokeCount: strokesCount,
                strokeAabbData: aabbView,
            });
        }

        this._lastTouchPoint = { viewX, viewY, x, y, pressure, tilt, ori, time: actualTime, width };
    }

    strokeEnd() {
        if (this._currentDrawingStrokeId === null) return;

        const exports = this.wasmModule.instance.exports;

        // 1. Concat/append the drawing stroke to the history context
        exports.sd_concat_strokecontext(this._wasmCtx, this._wasmDrawingCtx);

        // 2. Get the index of the newly added stroke in history context
        const strokeCount = exports.sd_get_stroke_count(this._wasmCtx);
        const newStrokeId = strokeCount - 1;

        // 3. Get the stroke and point data from history context to upload to GPU
        const stroke = exports.sd_get_stroke_at(this._wasmCtx, newStrokeId);
        const strokeCnt = 1;

        const pointIdx = exports.sd_stroke_get_point_idx(stroke);
        const pointCnt = exports.sd_stroke_get_point_count(stroke);
        const point = exports.sd_get_point_at(this._wasmCtx, pointIdx);

        const pointsData = new Uint8Array(exports.HEAPU8.buffer, point, pointCnt * this._sizeofPoint);
        const strokesData = new Uint8Array(exports.HEAPU8.buffer, stroke, strokeCnt * this._sizeofStroke);

        const strokeAABB = exports.sd_get_aabb(this._wasmCtx);
        const aabbView = new Float32Array(exports.HEAPU8.buffer, strokeAABB, 4);

        // 4. Update the history render state and GPU buffers
        this._curRenderType = 'history';
        this._getCurStrokesGpuObj().writeData({
            pointsData: pointsData,
            pointBufferOffset: pointIdx * this._sizeofPoint,
            strokesData: strokesData,
            strokeBufferOffset: newStrokeId * this._sizeofStroke,
            strokeCount: strokeCount,
            strokeAabbData: aabbView,
        });

        // 5. Clean up
        this._currentDrawingStrokeId = null;
        exports.sd_clear_strokecontext(this._wasmDrawingCtx);
        exports.sd_clear_strokecontext(this._wasmSegmentCtx);
        this._lastTouchPoint = null;
    }

    strokeCancel() {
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
