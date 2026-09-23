// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Viewer } from './viewer.js';
import { buildTransientStrokeGpuInput } from './drawing-render-input.js';
import { RenderContext } from './render-context.js';
import { WebGPURenderer } from './webgpu-renderer.js';
import { decodeLayerFile, encodeLayerFile, LAYER_FILE_LAYOUT } from './paper-file/layer-file.js';
import type { BrushFileInput } from './paper-file/layer-file.js';
import type { WasmModule } from './runtime-types.js';
import { Brush, normalizeStrokePressure } from './brush.js';
import { createBrushMaterial } from './brush-material.js';
import type { BrushMaterial } from './brush-material.js';
import { scanShaderAnimationDirective, ShaderCompilationError } from './shader-abi.js';
import type { ShaderCompilationDiagnostic } from './shader-abi.js';

interface BrushMaterialWithCommit extends BrushMaterial {
    _commitShaderSource(
        source: string,
        diagnostics?: readonly ShaderCompilationDiagnostic[],
        animationEnabled?: boolean,
    ): void;
    _isAnimationEnabled(): boolean;
}

interface PreparedStrokePipeline {
    pipeline: GPURenderPipeline;
    diagnostics: readonly ShaderCompilationDiagnostic[];
    animationEnabled: boolean;
}

interface PreparedStrokePipelineCandidate {
    pipeline: GPURenderPipeline;
    animationEnabled: boolean;
}

export interface LayerShaderVersionWarning {
    readonly fileShaderApiVersion: number;
    readonly materialShaderApiVersion: number;
}

export interface LayerImportResult {
    readonly shaderVersionWarning: LayerShaderVersionWarning | null;
}

interface StrokePipelineRenderer {
    getStrokePipeline(shaderSource: string, shaderApiVersion: number): Promise<GPURenderPipeline>;
    beginRenderPass(
        texture: GPUTexture,
        uniformBindGroup: GPUBindGroup,
        clear?: boolean,
        pipeline?: GPURenderPipeline,
    ): void;
}

function splitTimestampUs(timestampUs: number): [low: number, high: number] {
    return [timestampUs >>> 0, Math.floor(timestampUs / 0x1_0000_0000) >>> 0];
}

interface TouchPoint {
    x: number;
    y: number;
    pressure: number;
    tilt: number;
    ori: number;
    timestampUs: number;
    viewportSpeed: number;
    referenceRadius: number;
    color: number;
}

export class Layer {
    readonly renderer: WebGPURenderer;
    readonly device: GPUDevice;
    readonly wasmModule: WasmModule;
    renderContext!: RenderContext;
    private _viewUniBuf!: GPUBuffer;
    private _layerColorBuf!: GPUBuffer;
    private _uniformBindGroup!: GPUBindGroup;
    private _opacityBuf!: GPUBuffer;
    private _compositeBindGroup: GPUBindGroup | null = null;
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
    private _strokeBrush: Brush | null = null;
    private _brush: Brush;
    private _opacity = 1;
    private _color = 0x000000ff;
    private _colorRebuildDirty = false;
    private _sizeofStroke!: number;
    private _sizeofPoint!: number;
    private _needsRedraw = false;
    /** Full-rebuild presentation cache is independent from incremental dirty state. */
    private _fullRebuildDirty = true;
    private destroyed = false;
    private readonly _isPaperStrokeActive: () => boolean;
    private readonly _onMaterialChange?: () => void;
    private readonly _onBrushChange?: () => void;
    private readonly _onLayerColorChange?: () => void;
    private readonly _brushMaterial: BrushMaterialWithCommit;
    private _strokePipeline!: GPURenderPipeline;

    constructor(
        renderer: WebGPURenderer,
        device: GPUDevice,
        context: GPUCanvasContext,
        wasmModule: WasmModule,
        isPaperStrokeActive?: () => boolean,
        onMaterialChange?: () => void,
        onBrushChange?: () => void,
        onLayerColorChange?: () => void,
    ) {
        this.renderer = renderer;
        this.device = device;
        this.wasmModule = wasmModule;
        this._brush = new Brush();
        this._onMaterialChange = onMaterialChange;
        this._onBrushChange = onBrushChange;
        this._onLayerColorChange = onLayerColorChange;
        this._isPaperStrokeActive = isPaperStrokeActive ?? (() => (
            this._currentDrawingStrokeId !== null || this._lastEraserPoint !== null
        ));
        this._brushMaterial = createBrushMaterial({
            assertAlive: () => this._assertAlive(),
            isStrokeActive: () => this._isPaperStrokeActive(),
            prepareShaderSource: async (source) => {
                const prepared = await this._prepareStrokePipeline(source);
                return {
                    candidate: {
                        pipeline: prepared.pipeline,
                        animationEnabled: prepared.animationEnabled,
                    } satisfies PreparedStrokePipelineCandidate,
                    diagnostics: prepared.diagnostics,
                    animationEnabled: prepared.animationEnabled,
                };
            },
            commitShaderSource: (_source, candidate) => {
                const prepared = candidate as PreparedStrokePipelineCandidate;
                this._strokePipeline = prepared.pipeline;
            },
            onMaterialChange: () => {
                this._markFullRebuildDirty();
                this.setNeedsRedraw(true);
                this._onMaterialChange?.();
            },
        });

        let renderContext: RenderContext | null = null;
        let viewUniBuf: GPUBuffer | null = null;
        let layerColorBuf: GPUBuffer | null = null;
        let opacityBuf: GPUBuffer | null = null;
        let persistTex: GPUTexture | null = null;
        let wasmCtx = 0;
        let wasmDrawingCtx = 0;
        let wasmSegmentCtx = 0;
        const exports = this.wasmModule.instance.exports;

        try {
            this._viewer = new Viewer();
            this._lastViewer = new Viewer();

            this._strokePipeline = this.renderer.sdfPipeline;

            renderContext = new RenderContext(renderer, device, context, wasmModule);
            this.renderContext = renderContext;

            viewUniBuf = this.device.createBuffer({
                size: 16,
                usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
            });
            this._viewUniBuf = viewUniBuf;

            layerColorBuf = this.device.createBuffer({
                size: 16,
                usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
            });
            this._layerColorBuf = layerColorBuf;
            this._writeLayerColorUniform();
            this._uniformBindGroup = this.renderer.createLayerUniformBindGroup(viewUniBuf, layerColorBuf);

            opacityBuf = this.device.createBuffer({
                size: 4,
                usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
            });
            this._opacityBuf = opacityBuf;
            this.setOpacity(1.0);

            wasmCtx = exports.sd_new_strokecontext();
            if (!wasmCtx) throw new Error('Failed to initialize WASM context');
            this._wasmCtx = wasmCtx;

            wasmDrawingCtx = exports.sd_new_strokecontext();
            if (!wasmDrawingCtx) throw new Error('Failed to initialize WASM drawing context');
            this._wasmDrawingCtx = wasmDrawingCtx;

            wasmSegmentCtx = exports.sd_new_strokecontext();
            if (!wasmSegmentCtx) throw new Error('Failed to initialize WASM segment context');
            this._wasmSegmentCtx = wasmSegmentCtx;

            this._sizeofStroke = exports.sd_sizeof_stroke();
            this._sizeofPoint = exports.sd_sizeof_point();

            const width = (renderer && renderer.canvas) ? renderer.canvas.width : 800;
            const height = (renderer && renderer.canvas) ? renderer.canvas.height : 600;
            const canvasFormat = navigator.gpu.getPreferredCanvasFormat();
            persistTex = this.device.createTexture({
                label: 'layerPersistTexture',
                size: { width, height },
                format: canvasFormat,
                usage: GPUTextureUsage.RENDER_ATTACHMENT
                    | GPUTextureUsage.COPY_SRC
                    | GPUTextureUsage.COPY_DST
                    | GPUTextureUsage.TEXTURE_BINDING,
            });
            this.persistTex = persistTex;
        } catch (error) {
            try { renderContext?.cleanup(); } catch {}
            try { viewUniBuf?.destroy(); } catch {}
            try { layerColorBuf?.destroy(); } catch {}
            try { opacityBuf?.destroy(); } catch {}
            try { persistTex?.destroy(); } catch {}
            try { if (wasmCtx) exports.sd_delete_strokecontext(wasmCtx); } catch {}
            try { if (wasmDrawingCtx) exports.sd_delete_strokecontext(wasmDrawingCtx); } catch {}
            try { if (wasmSegmentCtx) exports.sd_delete_strokecontext(wasmSegmentCtx); } catch {}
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

    getColor(): number {
        this._assertAlive();
        return this._color;
    }

    setColor(color: number): void {
        this._assertAlive();
        if (!Number.isSafeInteger(color) || color < 0 || color > 0xffffffff) {
            throw new TypeError('Layer color must be a u32');
        }
        if (color === this._color) return;
        this._writeLayerColorUniform(color);
        this._color = color;
        this._markFullRebuildDirty();
        this._colorRebuildDirty = true;
        this.setNeedsRedraw(true);
        this._onLayerColorChange?.();
    }

    /** Internal Paper hook for recoloring the complete cached Layer output. */
    _isColorRebuildDirty(): boolean {
        this._assertAlive();
        return this._colorRebuildDirty;
    }

    _clearColorRebuildDirty(): void {
        this._assertAlive();
        this._colorRebuildDirty = false;
    }

    /** Internal Paper hook: incremental drawing buffers contain only the active Stroke. */
    _hasActiveDrawing(): boolean {
        this._assertAlive();
        return this._currentDrawingStrokeId !== null;
    }

    getBrushMaterial(): BrushMaterial {
        this._assertAlive();
        return this._brushMaterial;
    }

    /** Internal Paper hook; animation is derived from the committed Material only. */
    _isAnimationEnabled(): boolean {
        this._assertAlive();
        return this._brushMaterial._isAnimationEnabled();
    }

    getBrush(): Brush {
        this._assertAlive();
        return this._brush;
    }

    setBrush(brush: Brush): void {
        this._assertAlive();
        if (!brush) throw new TypeError('Brush is required');
        this._brush = brush;
        this._onBrushChange?.();
    }

    setOpacity(opacity: number): void {
        this._assertAlive();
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

    /** Internal Paper hook for full-rebuild frame work-set selection. */
    _isFullRebuildDirty(): boolean {
        this._assertAlive();
        return this._fullRebuildDirty;
    }

    getCompositeBindGroup(layout: GPUBindGroupLayout, sampler: GPUSampler): GPUBindGroup | null {
        this._assertAlive();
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

    /** Build the complete transient Layer input without changing either WASM context. */
    _buildTransientStrokeGpuInput() {
        return buildTransientStrokeGpuInput({
            exports: this.wasmModule.instance.exports,
            historyContext: this._wasmCtx,
            activeDrawingContext: this._currentDrawingStrokeId === null ? null : this._wasmDrawingCtx,
            sizeofPoint: this._sizeofPoint,
            sizeofStroke: this._sizeofStroke,
        });
    }

    _syncTimelinePos() {
        const exports = this.wasmModule.instance.exports;
        const pos = exports.sd_timeline_get_visible_pos(this._wasmCtx);
        this.renderContext.getStrokesGpuObj('history').setTimelinePos(pos);
    }

    _syncSpatialIndex(wasmCtx = this._wasmCtx, renderContext = this.renderContext): void {
        const exports = this.wasmModule.instance.exports;
        const spatial = renderContext.getSpatialGpuObj();
        spatial.sync(exports, wasmCtx);
        spatial.setQueryStrokeCount(exports, wasmCtx);
    }

    _getTimelinePosition() {
        return this.wasmModule.instance.exports.sd_timeline_get_pos(this._wasmCtx);
    }

    undo() {
        this._assertAlive();
        const exports = this.wasmModule.instance.exports;
        const before = this._getTimelinePosition();
        if (!exports.sd_timeline_can_undo(this._wasmCtx)) return false;
        exports.sd_timeline_undo(this._wasmCtx);

        this._syncTimelinePos();
        this._syncAABB();
        const changed = this._getTimelinePosition() !== before;
        if (changed) this._markFullRebuildDirty();
        this.setNeedsRedraw(true);
        return changed;
    }

    redo() {
        this._assertAlive();
        const exports = this.wasmModule.instance.exports;
        const before = this._getTimelinePosition();
        if (!exports.sd_timeline_can_redo(this._wasmCtx)) return false;
        exports.sd_timeline_redo(this._wasmCtx);

        this._syncTimelinePos();
        this._syncAABB();
        const changed = this._getTimelinePosition() !== before;
        if (changed) this._markFullRebuildDirty();
        this.setNeedsRedraw(true);
        return changed;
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
        this._syncSpatialIndex(wasmCtx, renderContext);
    }

    _checkCodecResult(result: number, operation: string): void {
        if (result !== 0) {
            throw new Error(`${operation} failed with stroke codec error ${result}`);
        }
    }

    exportLayerFile() {
        this._assertAlive();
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
            const layerFileInput: Parameters<typeof encodeLayerFile>[0] = {
                view: { left: this._viewer.left, top: this._viewer.top, zoom: this._viewer.zoom },
                timeline: {
                    pos: exports.sd_timeline_get_pos(this._wasmCtx),
                    end: exports.sd_timeline_get_end(this._wasmCtx),
                },
                color: this._color,
                brush: {
                    name: this._brush.name,
                    type: this._brush.type,
                    version: 1,
                    baseWidth: this._brush.baseWidth,
                    color: this._brush.color,
                } satisfies BrushFileInput,
                pointsData,
                strokesData,
                brushMaterial: {
                    type: this._brushMaterial.getType(),
                    version: this._brushMaterial.getVersion(),
                    shaderApiVersion: this._brushMaterial.getShaderApiVersion(),
                    shaderSource: this._brushMaterial.getShaderSource(),
                },
            };
            return encodeLayerFile(layerFileInput);
        } finally {
            if (strokesPtr) exports.free(strokesPtr);
            if (pointsPtr) exports.free(pointsPtr);
            if (lengthPtr) exports.free(lengthPtr);
        }
    }

    async importLayerFile(input: unknown): Promise<LayerImportResult> {
        this._assertAlive();
        if (this._currentDrawingStrokeId !== null || this._lastEraserPoint !== null) {
            throw new Error('Cannot import a layer while a gesture is active');
        }

        const decoded = decodeLayerFile(input);
        const importedBrush = decoded.brush == null
            ? new Brush()
            : new Brush(decoded.brush);
        const { shaderSource, shaderApiVersion } = decoded.brushMaterial;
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

            // Shader compilation is recoverable: preserve its source and render this
            // candidate Layer with the default pipeline. Other import failures remain
            // transactional and only tear down these candidates.
            const materialShaderApiVersion = this._brushMaterial.getShaderApiVersion();
            // A file's Shader API version is compatibility metadata. Compile
            // against this runtime Material's ABI rather than forwarding a
            // legacy file version to composeShaderModule().
            const preparedPipeline = await this._prepareStrokePipeline(shaderSource, materialShaderApiVersion);
            this._assertAlive();
            if (this._currentDrawingStrokeId !== null || this._lastEraserPoint !== null) {
                throw new Error('Cannot import a layer while a gesture is active');
            }

            const oldCtx = this._wasmCtx;
            const oldRenderContext = this.renderContext;
            // Perform the only fallible GPU state update before committing candidate state.
            this._writeLayerColorUniform(decoded.color);
            this._wasmCtx = candidateCtx;
            this.renderContext = candidateRenderContext;
            this._strokePipeline = preparedPipeline.pipeline;
            this._brushMaterial._commitShaderSource(
                shaderSource,
                preparedPipeline.diagnostics,
                preparedPipeline.animationEnabled,
            );
            this._brush = importedBrush;
            this._color = decoded.color;
            this._colorRebuildDirty = false;
            candidateCtx = 0;
            candidateRenderContext = null;
            this._viewer.left = decoded.view.left;
            this._viewer.top = decoded.view.top;
            this._viewer.zoom = decoded.view.zoom;
            this._curRenderType = 'history';
            this._currentDrawingStrokeId = null;
            this._strokeBrush = null;
            this._lastTouchPoint = null;
            this._lastEraserPoint = null;
            this._markFullRebuildDirty();
            exports.sd_clear_strokecontext(this._wasmDrawingCtx);
            exports.sd_clear_strokecontext(this._wasmSegmentCtx);
            this.setNeedsRedraw(true);
            exports.sd_delete_strokecontext(oldCtx);
            oldRenderContext.cleanup();
            const shaderVersionWarning = shaderApiVersion === materialShaderApiVersion
                ? null
                : Object.freeze({ fileShaderApiVersion: shaderApiVersion, materialShaderApiVersion });
            return Object.freeze({ shaderVersionWarning });
        } finally {
            if (strokesPtr) exports.free(strokesPtr);
            if (pointsPtr) exports.free(pointsPtr);
            if (candidateRenderContext) candidateRenderContext.cleanup();
            if (candidateCtx) exports.sd_delete_strokecontext(candidateCtx);
        }
    }

    strokeStart(x: number, y: number, pressure: number | null | undefined, tilt: number | null | undefined, ori: number | null | undefined, timestampUs: number, brush: Brush, viewportSpeed: number): void {
        this._assertAlive();
        if (!brush) {
            throw new Error('Brush is required for strokeStart');
        }
        pressure = normalizeStrokePressure(pressure);
        // Lock values, not the mutable Brush object, for the whole gesture.
        const strokeBrush = new Brush({
            name: brush.name,
            baseWidth: brush.baseWidth,
            color: brush.color,
            type: brush.type,
        });
        if (strokeBrush.type !== 'eraser' && typeof viewportSpeed !== 'number') {
            throw new TypeError('Stroke points require numeric viewportSpeed');
        }
        this._strokeBrush = strokeBrush;
        if (strokeBrush.type === 'eraser') {
            this.eraseStrokes(x, y, strokeBrush.baseWidth);
            return;
        }

        const exports = this.wasmModule.instance.exports;

        if (tilt === undefined || tilt === null) {
            tilt = -1.0;
        }
        if (ori === undefined || ori === null) {
            ori = -1.0;
        }
        const [timeLow, timeHigh] = splitTimestampUs(timestampUs);

        let pos: [number, number] = [x, y];
        this._viewer.viewToWorld(pos);
        x = pos[0];
        y = pos[1];

        // Store the final default-geometry radius; raw input attributes remain
        // available to custom Materials through the unchanged Point ABI.
        const referenceRadius = strokeBrush.calculateWidth(pressure, viewportSpeed);
        const color = strokeBrush.color;

        // drawing stroke
        {
            // 1. Initialize _wasmDrawingCtx to accumulate all points of the stroke
            const ctx = this._wasmDrawingCtx;
            exports.sd_clear_strokecontext(ctx);
            const strokeId = exports.sd_create_stroke(ctx);
            exports.sd_set_stroke_always_visible(ctx, strokeId);
            this._currentDrawingStrokeId = strokeId;
            exports.sd_add_point(ctx, x, y, referenceRadius, color, pressure, tilt, ori, timeLow, timeHigh, viewportSpeed);
        }
        {
            // 2. Initialize _wasmSegmentCtx to accumulate points since last render
            const ctx = this._wasmSegmentCtx;
            exports.sd_clear_strokecontext(ctx);
            const strokeId = exports.sd_create_stroke(ctx);
            exports.sd_set_stroke_always_visible(ctx, strokeId);
            exports.sd_add_point(ctx, x, y, referenceRadius, color, pressure, tilt, ori, timeLow, timeHigh, viewportSpeed);

            this._curRenderType = 'drawing';
        }

        this._lastTouchPoint = { x, y, pressure, tilt, ori, timestampUs, viewportSpeed, referenceRadius, color };
        this._markFullRebuildDirty();
    }

    strokeDrawing(x: number, y: number, pressure: number | null | undefined, tilt: number | null | undefined, ori: number | null | undefined, timestampUs: number, brush: Brush, viewportSpeed: number): void {
        this._assertAlive();
        if (!brush) {
            throw new Error('Brush is required for strokeDrawing');
        }
        pressure = normalizeStrokePressure(pressure);
        const strokeBrush = this._strokeBrush ?? brush;
        if (strokeBrush.type === 'eraser') {
            this.eraseStrokes(x, y, strokeBrush.baseWidth);
            return;
        }
        if (this._currentDrawingStrokeId === null) {
            console.warn('No stroke is currently being drawn.');
            return;
        }

        const exports = this.wasmModule.instance.exports;

        if (tilt === undefined || tilt === null) {
            tilt = -1.0;
        }
        if (ori === undefined || ori === null) {
            ori = -1.0;
        }
        const [timeLow, timeHigh] = splitTimestampUs(timestampUs);
        if (typeof viewportSpeed !== 'number') throw new TypeError('Stroke points require numeric viewportSpeed');

        let pos: [number, number] = [x, y];
        this._viewer.viewToWorld(pos);
        x = pos[0];
        y = pos[1];

        // Each Point stores its final default-geometry radius. The Material
        // still receives raw pressure/speed/etc. separately through the ABI.
        const referenceRadius = strokeBrush.calculateWidth(pressure, viewportSpeed);
        const color = strokeBrush.color;

        // drawing stroke
        {
            // 1. Accumulate point into _wasmDrawingCtx
            const ctx = this._wasmDrawingCtx;
            exports.sd_add_point(ctx, x, y, referenceRadius, color, pressure, tilt, ori, timeLow, timeHigh, viewportSpeed);
        }
        {
            // 2. Accumulate point into _wasmSegmentCtx for frame-rate rendering
            const ctx = this._wasmSegmentCtx;
            exports.sd_add_point(ctx, x, y, referenceRadius, color, pressure, tilt, ori, timeLow, timeHigh, viewportSpeed);
        }

        this._lastTouchPoint = { x, y, pressure, tilt, ori, timestampUs, viewportSpeed, referenceRadius, color };
        this._markFullRebuildDirty();
    }

    strokeEnd(brush?: Brush): boolean {
        this._assertAlive();
        const strokeBrush = this._strokeBrush ?? brush;
        if (strokeBrush?.type === 'eraser') {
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

        this._syncSpatialIndex();

        // 5. Clean up
        this._currentDrawingStrokeId = null;
        this._strokeBrush = null;
        exports.sd_clear_strokecontext(this._wasmDrawingCtx);
        exports.sd_clear_strokecontext(this._wasmSegmentCtx);
        this._lastTouchPoint = null;
        this._markFullRebuildDirty();
        return this._getTimelinePosition() !== before;
    }

    strokeCancel(brush?: Brush): boolean {
        this._assertAlive();
        const strokeBrush = this._strokeBrush ?? brush;
        if (strokeBrush?.type === 'eraser') {
            return this.eraseEnd();
        }

        if (this._currentDrawingStrokeId === null) return false;

        const exports = this.wasmModule.instance.exports;

        // Reset drawing state
        this._currentDrawingStrokeId = null;
        this._strokeBrush = null;
        this._curRenderType = 'history';
        this._lastTouchPoint = null;

        // Clear drawing WASM contexts
        exports.sd_clear_strokecontext(this._wasmDrawingCtx);
        exports.sd_clear_strokecontext(this._wasmSegmentCtx);
        this._markFullRebuildDirty();
        return false;
    }

    eraseStrokes(x: number, y: number, radius: number): boolean {
        this._assertAlive();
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
            this._markFullRebuildDirty();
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
        this._assertAlive();
        const before = this._getTimelinePosition();
        this._lastEraserPoint = null;
        this._strokeBrush = null;
        const exports = this.wasmModule.instance.exports;
        if (exports.sd_erase_flush(this._wasmCtx)) {
            this._markFullRebuildDirty();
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
        this._assertAlive();
        const before = this._getTimelinePosition();
        if (this._currentDrawingStrokeId !== null) this.strokeEnd();
        if (this._lastEraserPoint !== null) this.eraseEnd();
        return this._getTimelinePosition() !== before;
    }

    clear() {
        this._assertAlive();
        const exports = this.wasmModule.instance.exports;
        const changed = exports.sd_get_stroke_count(this._wasmCtx) > 0;
        if (this._wasmCtx) exports.sd_clear_strokecontext(this._wasmCtx);
        if (this._wasmDrawingCtx) exports.sd_clear_strokecontext(this._wasmDrawingCtx);
        if (this._wasmSegmentCtx) exports.sd_clear_strokecontext(this._wasmSegmentCtx);

        this._currentDrawingStrokeId = null;
        this._strokeBrush = null;
        this._lastTouchPoint = null;
        this._lastEraserPoint = null;

        this.renderContext.getStrokesGpuObj('history').clear();
        this.renderContext.getStrokesGpuObj('drawing').clear();
        this._syncSpatialIndex();

        this._markFullRebuildDirty();
        this._syncTimelinePos();
        this.setNeedsRedraw(true);
        return changed;
    }

    resize(width: number, height: number): void {
        this._assertAlive();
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
        this._markFullRebuildDirty();
    }

    /** Encode one complete Layer result into persistTex for full-rebuild frames. */
    _renderFullRebuild(): boolean {
        this._assertAlive();
        if (!this.persistTex) return false;

        this.device.queue.writeBuffer(this._viewUniBuf, 0, this._viewer.array as GPUAllowSharedBufferSource);

        let strokesGpuObj;
        if (this._currentDrawingStrokeId !== null) {
            const input = this._buildTransientStrokeGpuInput();
            const transient = this.renderContext.getStrokesGpuObj('drawing');
            transient.writeAllData(input);
            // The visible timeline belongs to the object bound for this pass,
            // not only to the history object used by incremental rendering.
            transient.setTimelinePos(input.timelineVisiblePosition);
            strokesGpuObj = transient;
        } else {
            strokesGpuObj = this.renderContext.getStrokesGpuObj('history');
        }

        const spatialGpuObj = this.renderContext.getSpatialGpuObj();
        spatialGpuObj.setQueryStrokeCount(this.wasmModule.instance.exports, this._wasmCtx);
        const bindGroup = strokesGpuObj.getBindGroup();
        if (!bindGroup) return false;

        const renderer = this.renderer as WebGPURenderer & StrokePipelineRenderer;
        renderer.beginRenderPass(this.persistTex, this._uniformBindGroup, true, this._strokePipeline);
        this.renderer.drawStrokes(bindGroup, spatialGpuObj.getBindGroup());
        this.renderer.endRenderPass();
        this._fullRebuildDirty = false;
        return true;
    }

    render(clear = false): void {
        this._assertAlive();
        if (!this.persistTex) return;

        this.device.queue.writeBuffer(this._viewUniBuf, 0, this._viewer.array as GPUAllowSharedBufferSource);

        // While drawing, evaluate the complete active stroke only within the
        // newly appended segment's dirty AABB, then clear/seed that segment for
        // the next frame.
        if (this._curRenderType === 'drawing' && this._currentDrawingStrokeId !== null) {
            const exports = this.wasmModule.instance.exports;
            const segmentCtx = this._wasmSegmentCtx;
            const segmentPointCount = exports.sd_get_point_count(segmentCtx);
            if (segmentPointCount > 0) {
                const strokeAABB = exports.sd_get_aabb(segmentCtx);
                const aabbView = new Float32Array(exports.HEAPU8.buffer, strokeAABB, 4);
                // The GPU input contains history followed by the active Stroke. This
                // lets group 2 traverse history's BVH and linearly scan only the
                // active suffix while the dirty segment AABB keeps this incremental
                // pass local to the newest segment.
                const input = this._buildTransientStrokeGpuInput();
                this._getCurStrokesGpuObj().writeAllData({
                    ...input,
                    strokeAabbData: aabbView,
                });
                this._getCurStrokesGpuObj().setTimelinePos(input.timelineVisiblePosition);

                // Reset segment context and seed it with the last point for the next frame
                exports.sd_clear_strokecontext(segmentCtx);
                const reseedStrokeId = exports.sd_create_stroke(segmentCtx);
                exports.sd_set_stroke_always_visible(segmentCtx, reseedStrokeId);
                const lst = this._lastTouchPoint;
                if (lst) {
                    const [timeLow, timeHigh] = splitTimestampUs(lst.timestampUs);
                    exports.sd_add_point(segmentCtx, lst.x, lst.y, lst.referenceRadius, lst.color, lst.pressure, lst.tilt, lst.ori, timeLow, timeHigh, lst.viewportSpeed);
                }
            }
        }

        const spatialGpuObj = this.renderContext.getSpatialGpuObj();
        spatialGpuObj.setQueryStrokeCount(this.wasmModule.instance.exports, this._wasmCtx);
        let bindGroup = this._getCurStrokesGpuObj().getBindGroup();
        if (bindGroup) {
            (this.renderer as WebGPURenderer & StrokePipelineRenderer).beginRenderPass(
                this.persistTex,
                this._uniformBindGroup,
                clear,
                this._strokePipeline,
            );
            this.renderer.drawStrokes(bindGroup, spatialGpuObj.getBindGroup());
            this.renderer.endRenderPass();
        } else {
            console.warn('bindGroup is null');
        }
    }

    destroy(): void {
        if (this.destroyed) return;
        this.destroyed = true;

        let destroyError: unknown;
        let hasDestroyError = false;
        const attempt = (operation: () => void): void => {
            try {
                operation();
            } catch (error) {
                if (!hasDestroyError) {
                    destroyError = error;
                    hasDestroyError = true;
                }
            }
        };
        const exports = this.wasmModule.instance.exports;

        if (this._wasmCtx) {
            const wasmCtx = this._wasmCtx;
            this._wasmCtx = 0;
            attempt(() => exports.sd_delete_strokecontext(wasmCtx));
        }
        if (this._wasmDrawingCtx) {
            const wasmDrawingCtx = this._wasmDrawingCtx;
            this._wasmDrawingCtx = 0;
            attempt(() => exports.sd_delete_strokecontext(wasmDrawingCtx));
        }
        if (this._wasmSegmentCtx) {
            const wasmSegmentCtx = this._wasmSegmentCtx;
            this._wasmSegmentCtx = 0;
            attempt(() => exports.sd_delete_strokecontext(wasmSegmentCtx));
        }

        attempt(() => this.renderContext.cleanup());
        if (this.persistTex) {
            const persistTex = this.persistTex;
            this.persistTex = null;
            attempt(() => persistTex.destroy());
        }
        this._compositeBindGroup = null;
        attempt(() => this._viewUniBuf.destroy());
        attempt(() => this._layerColorBuf.destroy());
        attempt(() => this._opacityBuf.destroy());

        if (hasDestroyError) throw destroyError;
    }

    private _getStrokePipeline(shaderSource: string, shaderApiVersion = this._brushMaterial.getShaderApiVersion()): Promise<GPURenderPipeline> {
        return (this.renderer as WebGPURenderer & StrokePipelineRenderer)
            .getStrokePipeline(shaderSource, shaderApiVersion);
    }

    private async _prepareStrokePipeline(shaderSource: string, shaderApiVersion = this._brushMaterial.getShaderApiVersion()): Promise<PreparedStrokePipeline> {
        const animation = scanShaderAnimationDirective(shaderSource);
        try {
            if (animation.diagnostics.length > 0) throw new ShaderCompilationError(animation.diagnostics);
            return {
                pipeline: await this._getStrokePipeline(shaderSource, shaderApiVersion),
                diagnostics: [],
                animationEnabled: animation.animationEnabled,
            };
        } catch (error) {
            if (!(error instanceof ShaderCompilationError)) throw error;
            return {
                pipeline: this.renderer.sdfPipeline,
                diagnostics: error.diagnostics,
                animationEnabled: false,
            };
        }
    }

    private _writeLayerColorUniform(color = this._color): void {
        this.device.queue.writeBuffer(this._layerColorBuf, 0, new Float32Array([
            ((color >>> 24) & 0xff) / 255,
            ((color >>> 16) & 0xff) / 255,
            ((color >>> 8) & 0xff) / 255,
            (color & 0xff) / 255,
        ]));
    }

    private _markFullRebuildDirty(): void {
        this._fullRebuildDirty = true;
    }

    private _assertAlive(): void {
        if (this.destroyed) {
            throw new Error('Layer has been destroyed');
        }
    }
}
