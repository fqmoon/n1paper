import { Viewer } from './viewer.js';
import { RenderContext } from './render-context.js';

export class Layer {
    constructor(renderer, device, context, wasmModule) {
        this.renderer = renderer;
        this.device = device;
        this.wasmModule = wasmModule;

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
        this._lastPersistTex = null;

        const exports = this.wasmModule.instance.exports;

        this._wasmCtx = exports.sd_new_strokecontext();
        if (this._wasmCtx === 0) {
            throw new Error('Failed to initialize WASM context');
        }

        this._wasmDrawingCtx = exports.sd_new_strokecontext();
        if (this._wasmDrawingCtx === 0) {
            throw new Error('Failed to initialize WASM drawing context');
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

        if (!this._compositeBindGroup || this._lastPersistTex !== this.persistTex) {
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
            this._lastPersistTex = this.persistTex;
        }
        return this._compositeBindGroup;
    }

    _getCurStrokesGpuObj() {
        return this.renderContext.getStrokesGpuObj(this._curRenderType);
    }

    strokeStart(x, y, pressure, tilt, ori) {
        const exports = this.wasmModule.instance.exports;

        let pos = [x, y];
        this._viewer.viewToWorld(pos);
        x = pos[0];
        y = pos[1];

        // history strokes
        {
            const ctx = this._wasmCtx;
            const strokeId = exports.sd_create_stroke(ctx);
            this._currentDrawingStrokeId = strokeId;
            exports.sd_add_point(ctx, x, y, 0.0, 0.01, 0xFFFFFFFF, pressure, tilt, ori, 0);
        }
        // drawing stroke
        {
            const ctx = this._wasmDrawingCtx;
            const strokeId = exports.sd_create_stroke(ctx);
            exports.sd_add_point(ctx, x, y, 0.0, 0.01, 0xFFFFFFFF, pressure, tilt, ori, 0);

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

        this._lastTouchPoint = { x, y, pressure, tilt, ori };
    }

    strokeDrawing(x, y, pressure, tilt, ori) {
        if (this._currentDrawingStrokeId === null) {
            console.warn('No stroke is currently being drawn.');
            return;
        }

        const exports = this.wasmModule.instance.exports;

        let pos = [x, y];
        this._viewer.viewToWorld(pos);
        x = pos[0];
        y = pos[1];

        // history strokes
        {
            const ctx = this._wasmCtx;
            exports.sd_add_point(ctx, x, y, 0.0, 0.01, 0xFFFFFFFF, pressure, tilt, ori, 0);
        }
        // drawing stroke
        {
            const ctx = this._wasmDrawingCtx;
            exports.sd_clear_strokecontext(ctx);
            exports.sd_create_stroke(ctx);
            const lst = this._lastTouchPoint;
            exports.sd_add_point(ctx, lst.x, lst.y, 0.0, 0.01, 0xFFFFFFFF, lst.pressure, lst.tilt, lst.ori, 0);
            exports.sd_add_point(ctx, x, y, 0.0, 0.01, 0xFFFFFFFF, pressure, tilt, ori, 0);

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

        this._lastTouchPoint = { x, y, pressure, tilt, ori };
    }

    strokeEnd() {
        if (this._currentDrawingStrokeId === null) return;

        const exports = this.wasmModule.instance.exports;
        // cpu data -> gpu data
        {
            const ctx = this._wasmCtx;

            const pointCount = exports.sd_get_point_count(ctx);
            const strokeCount = exports.sd_get_stroke_count(ctx);

            const stroke = exports.sd_get_stroke_at(ctx, this._currentDrawingStrokeId);
            const strokeCnt = 1;

            const pointIdx = exports.sd_stroke_get_point_idx(stroke);
            const pointCnt = exports.sd_stroke_get_point_count(stroke);
            const point = exports.sd_get_point_at(ctx, pointIdx);

            const pointsData = new Uint8Array(exports.HEAPU8.buffer, point, pointCnt * this._sizeofPoint);
            const strokesData = new Uint8Array(exports.HEAPU8.buffer, stroke, strokeCnt * this._sizeofStroke);

            const strokeAABB = exports.sd_get_aabb(ctx);
            const aabbView = new Float32Array(exports.HEAPU8.buffer, strokeAABB, 4);

            this._curRenderType = 'history';
            this._getCurStrokesGpuObj().writeData({
                pointsData: pointsData,
                pointBufferOffset: pointIdx * this._sizeofPoint,
                strokesData: strokesData,
                strokeBufferOffset: this._currentDrawingStrokeId * this._sizeofStroke,
                strokeCount: strokeCount,
                strokeAabbData: aabbView,
            });
        }

        this._currentDrawingStrokeId = null;
        exports.sd_clear_strokecontext(this._wasmDrawingCtx);

        this._lastTouchPoint = null;
    }

    resize(width, height) {
        if (this.persistTex
            && this.persistTex.width === width
            && this.persistTex.height === height) {
            return;
        }

        if (this.persistTex) {
            this.persistTex.destroy();
        }

        this._compositeBindGroup = null;
        this._lastPersistTex = null;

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
