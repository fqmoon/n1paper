// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { StrokeSample } from './n1paper.js';
import { Viewer } from './viewer.js';
import { RenderContext } from './render-context.js';
import { LAYER_TEXTURE_FORMAT, WebGPURenderer, EXISTING_FRAGMENT_STORAGE_BUFFERS } from './webgpu-renderer.js';
import { decodeLayerFile, encodeLayerFile, LAYER_FILE_LAYOUT } from './paper-file/layer-file.js';
import type { BrushFileInput } from './paper-file/layer-file.js';
import type { WasmModule } from './runtime-types.js';
import { Brush } from './brush.js';
import { createBrushMaterial, DEFAULT_SHADER_PARAMETERS, DEFAULT_WGSL_SOURCE } from './brush-material.js';
import { recoverShaderParameters } from './shader-parameter-recovery.js';
import type { ShaderParameterRecoveryWarning } from './shader-parameter-recovery.js';
import type { BrushMaterial } from './brush-material.js';
import { scanShaderParameters, ShaderCompilationError, SHADER_PARAMETER_UNIFORM_CAPACITY, isCompatibleShaderApiVersion, persistBufferByteLength, persistStorageBufferCount } from './shader-abi.js';
import type { PersistBufferDeclaration, PersistBufferKind, ShaderCompilationDiagnostic, ShaderDiagnostic, ShaderParameters } from './shader-abi.js';
import { encodeShaderStageUniform, SHADER_STAGE_UNIFORM_SIZE } from './shader-stage-uniform.js';

const BVH_REBUILD_POINT_THRESHOLD = 512;

interface BrushMaterialWithCommit extends BrushMaterial {
    _commitShaderSource(
        source: string,
        diagnostics?: readonly ShaderCompilationDiagnostic[],
        parameters?: ShaderParameters,
        warnings?: readonly ShaderDiagnostic[],
        parameterValues?: Readonly<Record<string, string | number | boolean>>,
        definitions?: readonly import('./shader-abi.js').ShaderParamDefinition[],
    ): void;
    _isAnimationEnabled(): boolean;
    _getShaderParameters(): ShaderParameters;
}

interface PreparedStrokePipeline {
    pipeline: GPURenderPipeline;
    diagnostics: readonly ShaderCompilationDiagnostic[];
    parameters: ShaderParameters;
    warnings: readonly ShaderDiagnostic[];
    definitions: readonly import('./shader-abi.js').ShaderParamDefinition[];
    parameterValues: Readonly<Record<string, string | number | boolean>>;
}

interface PreparedStrokePipelineCandidate {
    pipeline: GPURenderPipeline;
    definitions: readonly import('./shader-abi.js').ShaderParamDefinition[];
    parameterValues: Readonly<Record<string, string | number | boolean>>;
}

export interface LayerShaderVersionWarning {
    readonly fileShaderApiVersion: number;
    readonly materialShaderApiVersion: number;
}

export interface LayerImportResult {
    readonly shaderVersionWarning: LayerShaderVersionWarning | null;
    readonly shaderParameterWarnings: readonly ShaderParameterRecoveryWarning[];
}

/** One persistent buffer and the counters that belong to it. The other buffer is a separate slot. */
interface PersistSlot {
    buffer: GPUBuffer | null;
    frame: number;
    readIndex: number;
    key: string | null;
    byteLength: number;
}

function createPersistSlot(): PersistSlot {
    return { buffer: null, frame: 0, readIndex: 0, key: null, byteLength: 0 };
}

interface StrokePipelineRenderer {
    getStrokePipeline(shaderSource: string, shaderApiVersion: number): Promise<GPURenderPipeline>;
    beginRenderPass(
        texture: GPUTexture,
        uniformBindGroup: GPUBindGroup,
        clear?: boolean,
        pipeline?: GPURenderPipeline,
        stageBindGroup?: GPUBindGroup,
    ): void;
}

export class Layer {
    readonly renderer: WebGPURenderer;
    readonly device: GPUDevice;
    readonly wasmModule: WasmModule;
    renderContext!: RenderContext;
    private _viewUniBuf!: GPUBuffer;
    private _parameterBuf!: GPUBuffer;
    private _uniformBindGroup!: GPUBindGroup;
    private _stageIndexBuf!: GPUBuffer;
    private _stageBindGroup: GPUBindGroup | null = null;
    private _stageInputTexture: GPUTexture | null = null;
    private _stageBindGroupPersistKey: string | null = null;
    private _persistStageBindGroup: GPUBindGroup | null = null;
    private _wasmCtx: number = 0;
    private _wasmDrawingCtx: number = 0;
    /**
     * The Layer's own color output for the current composite: the drawing result plus the effect,
     * written whole each render and then fed to the next Layer as its previous image. It is cached
     * across frames so an unchanged prefix can be reused, which is the only sense in which it
     * "persists": its pixels are the visible image, not cross-frame state a Shader can read back.
     * Cross-frame Shader state lives in the pixel and memory slots instead, which is unrelated storage.
     */
    persistTex: GPUTexture | null = null;
    /** Pixel buffer: canvas-sized, in place. Its frame is independent of the memory buffer. */
    private _pixelPersist: PersistSlot = createPersistSlot();
    /** Memory buffer: fixed element count. Ping-pong keeps both halves in this one buffer. */
    private _memoryPersist: PersistSlot = createPersistSlot();
    private _viewer!: Viewer;
    private _currentDrawingStrokeId: number | null = null;
    private _lastEraserPoint: { x: number; y: number } | null = null;
    private _brush: Brush;

    private _sizeofStroke!: number;
    private _sizeofPoint!: number;
    private _strokeStartHistoryPointCount = 0;
    private _strokeStartHistoryStrokeCount = 0;
    private _uploadedActivePointCount = 0;
    private _unindexedPointCount = 0;
    private destroyed = false;
    private readonly _isPaperStrokeActive: () => boolean;
    private readonly _assertCanModify?: () => void;
    private readonly _onMaterialChange?: () => void;
    private readonly _onBrushChange?: () => void;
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
        assertCanModify?: () => void,
    ) {
        this.renderer = renderer;
        this.device = device;
        this.wasmModule = wasmModule;
        this._brush = new Brush();
        this._assertCanModify = assertCanModify;
        this._onMaterialChange = onMaterialChange;
        this._onBrushChange = onBrushChange;
        this._isPaperStrokeActive = isPaperStrokeActive ?? (() => (
            this._currentDrawingStrokeId !== null || this._lastEraserPoint !== null
        ));
        this._brushMaterial = createBrushMaterial({
            assertAlive: () => this._assertAlive(),
            assertCanModify: () => this._assertCanModify?.(),
            isStrokeActive: () => this._isPaperStrokeActive(),
            prepareShaderSource: async (source) => {
                const prepared = await this._prepareStrokePipeline(source);
                return {
                    candidate: {
                        pipeline: prepared.pipeline,
                        definitions: prepared.definitions,
                        parameterValues: prepared.parameterValues,
                    } satisfies PreparedStrokePipelineCandidate,
                    diagnostics: prepared.diagnostics,
                    parameters: prepared.parameters,
                    warnings: prepared.warnings,
                };
            },
            commitShaderSource: (_source, candidate) => {
                const prepared = candidate as PreparedStrokePipelineCandidate;
                this._writeParameterUniform(prepared.parameterValues, prepared.definitions);
                this._strokePipeline = prepared.pipeline;
            },
            onMaterialChange: () => {
                this._onMaterialChange?.();
            },
            onParameterValuesChange: (values) => this._writeParameterUniform(values),
        });

        let renderContext: RenderContext | null = null;
        let viewUniBuf: GPUBuffer | null = null;
        let parameterBuf: GPUBuffer | null = null;
        let stageIndexBuf: GPUBuffer | null = null;
        let persistTex: GPUTexture | null = null;
        let wasmCtx = 0;
        let wasmDrawingCtx = 0;
        const exports = this.wasmModule.instance.exports;

        try {
            this._viewer = new Viewer();

            this._strokePipeline = this.renderer.sdfPipeline;

            renderContext = new RenderContext(renderer, device, context, wasmModule);
            this.renderContext = renderContext;

            viewUniBuf = this.device.createBuffer({
                size: 16,
                usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
            });
            this._viewUniBuf = viewUniBuf;

            const parameterUniformSize = 16 * SHADER_PARAMETER_UNIFORM_CAPACITY;
            if (this.device.limits && this.device.limits.maxUniformBufferBindingSize < parameterUniformSize) {
                throw new Error(`Shader parameter uniform requires ${parameterUniformSize} bytes, exceeding maxUniformBufferBindingSize (${this.device.limits.maxUniformBufferBindingSize}).`);
            }
            parameterBuf = this.device.createBuffer({
                size: parameterUniformSize,
                usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
            });
            this._parameterBuf = parameterBuf;
            this._uniformBindGroup = this.renderer.createLayerUniformBindGroup(viewUniBuf, parameterBuf);
            this._writeParameterUniform(this._brushMaterial.getParameterValues());

            stageIndexBuf = this.device.createBuffer({
                size: SHADER_STAGE_UNIFORM_SIZE,
                usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
            });
            this._stageIndexBuf = stageIndexBuf;

            wasmCtx = exports.sd_new_strokecontext();
            if (!wasmCtx) throw new Error('Failed to initialize WASM context');
            this._wasmCtx = wasmCtx;

            wasmDrawingCtx = exports.sd_new_strokecontext();
            if (!wasmDrawingCtx) throw new Error('Failed to initialize WASM drawing context');
            this._wasmDrawingCtx = wasmDrawingCtx;

            this._sizeofStroke = exports.sd_sizeof_stroke();
            this._sizeofPoint = exports.sd_sizeof_point();

            const width = (renderer && renderer.canvas) ? renderer.canvas.width : 800;
            const height = (renderer && renderer.canvas) ? renderer.canvas.height : 600;
            persistTex = this.device.createTexture({
                label: 'layerPersistTexture',
                size: { width, height },
                format: LAYER_TEXTURE_FORMAT,
                usage: GPUTextureUsage.RENDER_ATTACHMENT
                    | GPUTextureUsage.COPY_SRC
                    | GPUTextureUsage.TEXTURE_BINDING,
            });
            this.persistTex = persistTex;
        } catch (error) {
            try { renderContext?.cleanup(); } catch {}
            try { viewUniBuf?.destroy(); } catch {}
            try { parameterBuf?.destroy(); } catch {}
            try { stageIndexBuf?.destroy(); } catch {}
            try { persistTex?.destroy(); } catch {}
            try { if (wasmCtx) exports.sd_delete_strokecontext(wasmCtx); } catch {}
            try { if (wasmDrawingCtx) exports.sd_delete_strokecontext(wasmDrawingCtx); } catch {}
            throw error;
        }
    }

    get viewer() {
        return this._viewer;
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

    /** Effective parameters belong to the currently committed Pipeline. */
    _getShaderParameters(): ShaderParameters {
        this._assertAlive();
        return this._brushMaterial._getShaderParameters();
    }

    getBrush(): Brush {
        this._assertAlive();
        return this._brush;
    }

    setBrush(brush: Brush): void {
        this._assertAlive();
        if (!brush) throw new TypeError('Brush is required');
        this._assertCanModify?.();
        this._brush = brush;
        this._onBrushChange?.();
    }

    _syncTimelinePos() {
        const exports = this.wasmModule.instance.exports;
        const pos = exports.sd_timeline_get_visible_pos(this._wasmCtx);
        this.renderContext.getStrokesGpuObj().setTimelinePos(pos);
    }

    private _logSpatialRebuild(wasmCtx: number, source: string, success: boolean): void {
        const strokes = this.wasmModule.instance.exports.sd_get_stroke_count(wasmCtx);
        const message = `[SpatialIndex] rebuild ${success ? 'completed' : 'failed'} (${source}): strokes=${strokes}`;
        if (success) console.info(message);
        else console.warn(message);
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

    get canUndo(): boolean {
        this._assertAlive();
        return Boolean(this.wasmModule.instance.exports.sd_timeline_can_undo(this._wasmCtx));
    }

    get canRedo(): boolean {
        this._assertAlive();
        return Boolean(this.wasmModule.instance.exports.sd_timeline_can_redo(this._wasmCtx));
    }

    undo() {
        this._assertAlive();
        const exports = this.wasmModule.instance.exports;
        const before = this._getTimelinePosition();
        if (!this.canUndo) return false;
        exports.sd_timeline_undo(this._wasmCtx);

        this._syncTimelinePos();
        this._syncAABB();
        const changed = this._getTimelinePosition() !== before;
        return changed;
    }

    redo() {
        this._assertAlive();
        const exports = this.wasmModule.instance.exports;
        const before = this._getTimelinePosition();
        if (!this.canRedo) return false;
        exports.sd_timeline_redo(this._wasmCtx);

        this._syncTimelinePos();
        this._syncAABB();
        const changed = this._getTimelinePosition() !== before;
        return changed;
    }

    _syncAABB() {
        const exports = this.wasmModule.instance.exports;
        const aabbPtr = exports.sd_get_aabb(this._wasmCtx);
        const aabbView = new Float32Array(exports.HEAPU8.buffer, aabbPtr, 4);
        this.renderContext.getStrokesGpuObj().writeAabb(aabbView);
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
        const history = renderContext.getStrokesGpuObj();
        history.writePointRange(pointsData, 0);
        history.writeAllStrokes(strokesData, strokeCount);
        history.writeAabb(aabbData);
        history.setTimelinePos(exports.sd_timeline_get_visible_pos(wasmCtx));
        this._syncSpatialIndex(wasmCtx, renderContext);
    }

    private _writeHistoryStrokesAndBounds(): void {
        const exports = this.wasmModule.instance.exports;
        const strokeCount = exports.sd_get_stroke_count(this._wasmCtx);
        const strokesData = strokeCount > 0
            ? new Uint8Array(exports.HEAPU8.buffer, exports.sd_get_strokes(this._wasmCtx), strokeCount * this._sizeofStroke)
            : new Uint8Array(4);
        const aabbData = new Float32Array(exports.HEAPU8.buffer, exports.sd_get_aabb(this._wasmCtx), 4);
        const gpu = this.renderContext.getStrokesGpuObj();
        gpu.writeAllStrokes(strokesData, strokeCount);
        gpu.writeAabb(aabbData);
        gpu.setTimelinePos(exports.sd_timeline_get_visible_pos(this._wasmCtx));
    }

    private _uploadActivePointTail(): void {
        if (this._currentDrawingStrokeId === null) return;
        const exports = this.wasmModule.instance.exports;
        const pointCount = exports.sd_get_point_count(this._wasmDrawingCtx);
        if (pointCount <= this._uploadedActivePointCount) return;
        const count = pointCount - this._uploadedActivePointCount;
        const pointer = exports.sd_get_point_at(this._wasmDrawingCtx, this._uploadedActivePointCount);
        const data = new Uint8Array(exports.HEAPU8.buffer, pointer, count * this._sizeofPoint);
        this.renderContext.getStrokesGpuObj().writePointRange(
            data,
            (this._strokeStartHistoryPointCount + this._uploadedActivePointCount) * this._sizeofPoint,
        );
        this._uploadedActivePointCount = pointCount;
    }

    private _syncActiveStrokeGpuData(): void {
        this._uploadActivePointTail();
        this._writeActiveStrokesAndBounds();
    }

    private _writeActiveStrokesAndBounds(): void {
        const exports = this.wasmModule.instance.exports;
        const historyCount = this._strokeStartHistoryStrokeCount;
        const activeCount = exports.sd_get_stroke_count(this._wasmDrawingCtx);
        const totalCount = historyCount + activeCount;
        const strokesData = new Uint8Array(Math.max(4, totalCount * this._sizeofStroke));
        if (historyCount > 0) {
            strokesData.set(new Uint8Array(exports.HEAPU8.buffer, exports.sd_get_strokes(this._wasmCtx), historyCount * this._sizeofStroke));
        }
        if (activeCount > 0) {
            const activeBytes = activeCount * this._sizeofStroke;
            const active = new Uint8Array(exports.HEAPU8.buffer, exports.sd_get_strokes(this._wasmDrawingCtx), activeBytes);
            const start = historyCount * this._sizeofStroke;
            strokesData.set(active, start);
            const view = new DataView(strokesData.buffer);
            for (let i = 0; i < activeCount; i++) {
                const offset = start + i * this._sizeofStroke;
                view.setUint32(offset, view.getUint32(offset, true) + this._strokeStartHistoryPointCount, true);
            }
        }
        const historyAabb = new Float32Array(exports.HEAPU8.buffer, exports.sd_get_aabb(this._wasmCtx), 4);
        const activeAabb = new Float32Array(exports.HEAPU8.buffer, exports.sd_get_aabb(this._wasmDrawingCtx), 4);
        const historyValid = historyAabb[0] <= historyAabb[2] && historyAabb[1] <= historyAabb[3];
        const activeValid = activeAabb[0] <= activeAabb[2] && activeAabb[1] <= activeAabb[3];
        const aabb = !historyValid ? activeAabb.slice() : !activeValid ? historyAabb.slice() : new Float32Array([
            Math.min(historyAabb[0], activeAabb[0]), Math.min(historyAabb[1], activeAabb[1]),
            Math.max(historyAabb[2], activeAabb[2]), Math.max(historyAabb[3], activeAabb[3]),
        ]);
        const gpu = this.renderContext.getStrokesGpuObj();
        gpu.writeAllStrokes(strokesData, totalCount);
        gpu.writeAabb(aabb);
        gpu.setTimelinePos(exports.sd_timeline_get_visible_pos(this._wasmCtx));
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
                brush: {
                    version: 2,
                    baseWidth: this._brush.baseWidth,
                } satisfies BrushFileInput,
                pointsData,
                strokesData,
                brushMaterial: {
                    type: this._brushMaterial.getType(),
                    version: this._brushMaterial.getVersion(),
                    shaderApiVersion: this._brushMaterial.getShaderApiVersion(),
                    shaderSource: this._brushMaterial.getShaderSource(),
                    parameterValues: this._brushMaterial.getParameterValues(),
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
            : new Brush({ baseWidth: decoded.brush.baseWidth });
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
            this._logSpatialRebuild(candidateCtx, 'import', Boolean(exports.sd_spatial_is_available(candidateCtx)));

            candidateRenderContext = new RenderContext(this.renderer, this.device, this.renderContext.getContext(), this.wasmModule);
            this._uploadHistoryFromContext(candidateCtx, candidateRenderContext);

            // Shader compilation is recoverable: preserve its source and render this
            // candidate Layer with the default pipeline. Other import failures remain
            // transactional and only tear down these candidates.
            const materialShaderApiVersion = this._brushMaterial.getShaderApiVersion();
            // Sources declared for the current ABI or any still compatible earlier version compose
            // against the same runtime and keep their parameter schema. Older schemas remain
            // diagnostic source and use fallback rendering.
            const schemaCompatible = isCompatibleShaderApiVersion(shaderApiVersion);
            const preparedPipeline = schemaCompatible
                ? await this._prepareStrokePipeline(shaderSource, shaderApiVersion)
                : this._prepareFallbackStrokePipeline([
                    { line: null, column: null, message: `Shader API v${shaderApiVersion} is incompatible with v${materialShaderApiVersion}.` },
                ], []);
            // A failed source has no usable editable parameters. Its original diagnostics
            // explain fallback; saved values must not turn it into a rejected import.
            const recovered = preparedPipeline.diagnostics.length === 0
                ? recoverShaderParameters(preparedPipeline.definitions, decoded.brushMaterial.parameterValues)
                : null;
            this._assertAlive();
            if (this._currentDrawingStrokeId !== null || this._lastEraserPoint !== null) {
                throw new Error('Cannot import a layer while a gesture is active');
            }

            const oldCtx = this._wasmCtx;
            const oldRenderContext = this.renderContext;
            // Upload the candidate's complete parameter layout before committing any live state.
            const committedValues = recovered?.parameterValues ?? preparedPipeline.parameterValues;
            this._writeParameterUniform(committedValues, preparedPipeline.definitions);
            this._wasmCtx = candidateCtx;
            this.renderContext = candidateRenderContext;
            this._strokePipeline = preparedPipeline.pipeline;
            this._brushMaterial._commitShaderSource(
                shaderSource,
                preparedPipeline.diagnostics,
                preparedPipeline.parameters,
                preparedPipeline.warnings,
                recovered?.parameterValues ?? Object.freeze({}),
                recovered ? preparedPipeline.definitions : Object.freeze([]),
            );
            this._brush = importedBrush;
            candidateCtx = 0;
            candidateRenderContext = null;
            this._viewer.left = decoded.view.left;
            this._viewer.top = decoded.view.top;
            this._viewer.zoom = decoded.view.zoom;
            this._currentDrawingStrokeId = null;
            this._lastEraserPoint = null;
            this._strokeStartHistoryPointCount = exports.sd_get_point_count(this._wasmCtx);
            this._strokeStartHistoryStrokeCount = exports.sd_get_stroke_count(this._wasmCtx);
            this._uploadedActivePointCount = 0;
            this._unindexedPointCount = exports.sd_spatial_is_available(this._wasmCtx)
                ? 0 : exports.sd_get_point_count(this._wasmCtx);
            exports.sd_clear_strokecontext(this._wasmDrawingCtx);
            exports.sd_delete_strokecontext(oldCtx);
            oldRenderContext.cleanup();
            const shaderVersionWarning = schemaCompatible
                ? null
                : Object.freeze({ fileShaderApiVersion: shaderApiVersion, materialShaderApiVersion });
            return Object.freeze({
                shaderVersionWarning,
                shaderParameterWarnings: recovered?.shaderParameterWarnings ?? Object.freeze([]),
            });
        } finally {
            if (strokesPtr) exports.free(strokesPtr);
            if (pointsPtr) exports.free(pointsPtr);
            if (candidateRenderContext) candidateRenderContext.cleanup();
            if (candidateCtx) exports.sd_delete_strokecontext(candidateCtx);
        }
    }

    strokeStart(x: number, y: number, radius: number): void {
        this._assertAlive();
        this._assertPointInput(x, y, radius);
        this.renderContext.getStrokesGpuObj().disableErasePreview();

        const exports = this.wasmModule.instance.exports;

        this._strokeStartHistoryPointCount = exports.sd_get_point_count(this._wasmCtx);
        this._strokeStartHistoryStrokeCount = exports.sd_get_stroke_count(this._wasmCtx);
        this._setDrawingStroke([{ x, y, radius }]);
    }

    replaceActiveStroke(samples: readonly StrokeSample[]): void {
        this._assertAlive();
        if (this._currentDrawingStrokeId === null) throw new Error('No active drawing stroke');
        if (!Array.isArray(samples) || samples.length === 0) throw new TypeError('Stroke samples must be a non-empty array');
        for (const sample of samples) {
            const { x, y, radius } = sample ?? {};
            this._assertPointInput(x, y, radius);
        }
        this._setDrawingStroke(samples);
    }

    /** Overwrites provisional points without changing the gesture or uploaded tail watermark. */
    updateActiveStrokeRange(startIndex: number, samples: readonly StrokeSample[]): void {
        this._assertAlive();
        if (this._currentDrawingStrokeId === null) throw new Error('No active drawing stroke');
        if (!Number.isSafeInteger(startIndex) || startIndex < 0) throw new RangeError('Start index must be a safe non-negative integer');
        if (!Array.isArray(samples) || samples.length === 0) throw new TypeError('Stroke samples must be a non-empty array');
        const exports = this.wasmModule.instance.exports;
        const ctx = this._wasmDrawingCtx;
        const pointCount = exports.sd_get_point_count(ctx);
        if (startIndex > pointCount || samples.length > pointCount - startIndex) throw new RangeError('Stroke range is out of bounds');
        for (const sample of samples) {
            const { x, y, radius } = sample ?? {};
            this._assertPointInput(x, y, radius);
        }
        const byteLength = samples.length * this._sizeofPoint;
        const pointer = exports.malloc(byteLength);
        if (!pointer) throw new Error('Failed to allocate WASM point range buffer');
        try {
            // malloc may grow memory: obtain the current heap only after allocation.
            const buffer = new Float32Array(exports.HEAPU8.buffer, pointer, samples.length * 3);
            for (let i = 0; i < samples.length; i++) {
                const { x, y, radius } = samples[i];
                const pos: [number, number] = [x, y];
                this._viewer.viewToWorld(pos);
                if (!pos.every(value => Number.isFinite(Math.fround(value)))) {
                    throw new TypeError('Stroke positions must fit finite world-space f32 values');
                }
                buffer.set([pos[0], pos[1], radius], i * 3);
            }
            if (exports.sd_set_point_range(ctx, startIndex, pointer, samples.length) !== 0) {
                throw new Error('Failed to update active stroke range');
            }
            const data = new Uint8Array(exports.HEAPU8.buffer, exports.sd_get_point_at(ctx, startIndex), byteLength);
            this.renderContext.getStrokesGpuObj().writePointRange(
                data, (this._strokeStartHistoryPointCount + startIndex) * this._sizeofPoint,
            );
            this._writeActiveStrokesAndBounds();
        } finally {
            exports.free(pointer);
        }
    }

    private _setDrawingStroke(samples: readonly StrokeSample[]): void {
        const exports = this.wasmModule.instance.exports;
        const ctx = this._wasmDrawingCtx;
        exports.sd_clear_strokecontext(ctx);
        const strokeId = exports.sd_create_stroke(ctx);
        exports.sd_set_stroke_always_visible(ctx, strokeId);
        for (const { x, y, radius } of samples) {
            const pos: [number, number] = [x, y];
            this._viewer.viewToWorld(pos);
            exports.sd_add_point(ctx, pos[0], pos[1], radius);
        }
        this._currentDrawingStrokeId = strokeId;
        this._uploadedActivePointCount = 0;
        this._syncActiveStrokeGpuData();
    }

    strokeDrawing(x: number, y: number, radius: number): void {
        this._assertAlive();
        this._assertPointInput(x, y, radius);
        if (this._currentDrawingStrokeId === null) {
            console.warn('No stroke is currently being drawn.');
            return;
        }

        const exports = this.wasmModule.instance.exports;

        let pos: [number, number] = [x, y];
        this._viewer.viewToWorld(pos);
        x = pos[0];
        y = pos[1];

        // drawing stroke
        {
            // 1. Accumulate point into _wasmDrawingCtx
            const ctx = this._wasmDrawingCtx;
            exports.sd_add_point(ctx, x, y, radius);
        }
    }

    strokeEnd(): boolean {
        this._assertAlive();
        if (this._currentDrawingStrokeId === null) return false;

        const exports = this.wasmModule.instance.exports;
        const before = this._getTimelinePosition();

        // The final pointer event may not have had a frame; append only points not uploaded yet.
        this._uploadActivePointTail();
        const committedPointCount = exports.sd_get_point_count(this._wasmDrawingCtx);

        // 1. Concat/append the drawing stroke to the history context
        exports.sd_concat_strokecontext(this._wasmCtx, this._wasmDrawingCtx);
        this._syncTimelinePos();

        // timeline_commit_stroke may modify old strokes' times; refresh all stroke metadata.
        this._writeHistoryStrokesAndBounds();

        this._unindexedPointCount += committedPointCount;
        if (this._unindexedPointCount >= BVH_REBUILD_POINT_THRESHOLD) {
            const rebuilt = Boolean(exports.sd_spatial_rebuild(this._wasmCtx));
            this._logSpatialRebuild(this._wasmCtx, 'strokeEnd', rebuilt);
            if (rebuilt) this._unindexedPointCount = 0;
            this._syncSpatialIndex();
        }

        // 5. Clean up
        this._currentDrawingStrokeId = null;
        this._uploadedActivePointCount = 0;
        exports.sd_clear_strokecontext(this._wasmDrawingCtx);
        return this._getTimelinePosition() !== before;
    }

    strokeCancel(): boolean {
        this._assertAlive();
        if (this._currentDrawingStrokeId === null) return false;

        const exports = this.wasmModule.instance.exports;

        // Reset drawing state
        this._currentDrawingStrokeId = null;

        // Restore history metadata; already-uploaded active points remain an invisible GPU tail.
        this._writeHistoryStrokesAndBounds();
        this._uploadedActivePointCount = 0;
        exports.sd_clear_strokecontext(this._wasmDrawingCtx);
        return false;
    }

    /** Marks strokes hit by the segment from the previous point, using a world-space radius. */
    eraseStrokes(x: number, y: number, radius: number): boolean {
        this._assertAlive();
        this._assertPointInput(x, y, radius);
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

        if (erased) this._writeEraseFlags();
        return erased;
    }

    private _writeEraseFlags(): void {
        const exports = this.wasmModule.instance.exports;
        const count = exports.sd_get_stroke_count(this._wasmCtx);
        const pointer = exports.sd_get_erase_flags(this._wasmCtx);
        const byteLength = Math.ceil(count / 4) * 4;
        this.renderContext.getStrokesGpuObj().writeEraseFlags(pointer && byteLength
            ? new Uint8Array(exports.HEAPU8.buffer, pointer, byteLength)
            : new Uint8Array(Math.max(4, byteLength)), count);
    }

    /** Commits pending marks as one history operation and resets the erase segment. */
    eraseEnd(): boolean {
        this._assertAlive();
        this._lastEraserPoint = null;
        const changed = Boolean(this.wasmModule.instance.exports.sd_erase_flush(this._wasmCtx));
        this.renderContext.getStrokesGpuObj().disableErasePreview();
        if (changed) this._writeHistoryStrokesAndBounds();
        return changed;
    }

    /** Discards the preview without modifying committed content or Undo/Redo. */
    eraseCancel(): boolean {
        this._assertAlive();
        this._lastEraserPoint = null;
        const changed = Boolean(this.wasmModule.instance.exports.sd_erase_cancel(this._wasmCtx));
        this.renderContext.getStrokesGpuObj().disableErasePreview();
        return changed;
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
        this._strokeStartHistoryPointCount = 0;
        this._strokeStartHistoryStrokeCount = 0;
        this._uploadedActivePointCount = 0;
        this._unindexedPointCount = 0;
        if (this._wasmCtx) exports.sd_clear_strokecontext(this._wasmCtx);
        if (this._wasmDrawingCtx) exports.sd_clear_strokecontext(this._wasmDrawingCtx);

        this._currentDrawingStrokeId = null;
        this._lastEraserPoint = null;

        this.renderContext.getStrokesGpuObj().clear();
        this._syncSpatialIndex();

        this._syncTimelinePos();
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
            this._stageBindGroup = null;
            this._stageInputTexture = null;
            this._stageBindGroupPersistKey = null;
            this._persistStageBindGroup = null;
        }

        this.persistTex = this.device.createTexture({
            label: 'layerPersistTexture',
            size: { width: width, height: height },
            format: LAYER_TEXTURE_FORMAT,
            usage: GPUTextureUsage.RENDER_ATTACHMENT
                | GPUTextureUsage.COPY_SRC
                | GPUTextureUsage.TEXTURE_BINDING,
        });
        this._syncPersistBuffers();
    }

    /** Persistent-buffer bookkeeping for diagnostics and tests; no GPU reads occur. */
    _getPersistState(): {
        readonly kind: PersistBufferKind | 'both' | null;
        readonly bufferCount: number;
        readonly frame: number;
        readonly byteLength: number;
        readonly readIndex: number;
        readonly randomAccess: boolean;
        readonly buffer: GPUBuffer | null;
        readonly pixel: { readonly frame: number; readonly byteLength: number; readonly buffer: GPUBuffer | null } | null;
        readonly memory: {
            readonly frame: number;
            readonly byteLength: number;
            readonly readIndex: number;
            readonly randomAccess: boolean;
            readonly buffer: GPUBuffer | null;
        } | null;
    } {
        this._assertAlive();
        const pixelLive = this._pixelPersist.buffer ? this._pixelPersist : null;
        const memoryLive = this._memoryPersist.buffer ? this._memoryPersist : null;
        const both = pixelLive !== null && memoryLive !== null;
        const single = both ? null : pixelLive ?? memoryLive;
        const randomAccess = memoryLive !== null && this._getShaderParameters().n1_persist_random_access;
        const snapshot = (slot: PersistSlot) => Object.freeze({
            frame: slot.frame, byteLength: slot.byteLength, buffer: slot.buffer,
        });
        return Object.freeze({
            kind: both ? 'both' : pixelLive ? 'pixel' : memoryLive ? 'memory' : null,
            bufferCount: (pixelLive ? 1 : 0) + (memoryLive ? 1 : 0),
            frame: single?.frame ?? pixelLive?.frame ?? 0,
            byteLength: single?.byteLength ?? pixelLive?.byteLength ?? 0,
            readIndex: single?.readIndex ?? memoryLive?.readIndex ?? 0,
            randomAccess,
            buffer: single?.buffer ?? null,
            pixel: pixelLive ? snapshot(pixelLive) : null,
            memory: memoryLive ? Object.freeze({ ...snapshot(memoryLive), readIndex: memoryLive.readIndex, randomAccess }) : null,
        });
    }

    /**
     * Reconciles each declared buffer with the committed declaration and the render size.
     * Canvas size is part of the pixel key only; the memory buffer is not reallocated on resize.
     * Dropping one declaration destroys only that slot.
     */
    _syncPersistBuffers(): void {
        const parameters = this._getShaderParameters();
        const width = this.persistTex?.width ?? 0;
        const height = this.persistTex?.height ?? 0;
        const pixel = parameters.n1_persist_pixel;
        const memory = parameters.n1_persist_memory;
        if (!pixel) this._destroyPersistSlot(this._pixelPersist);
        else {
            const key = `${pixel.elementType}:${width}x${height}`;
            this._syncPersistSlot(this._pixelPersist, pixel, width, height, false, key, 'layerPersistPixelBuffer');
        }
        if (!memory) this._destroyPersistSlot(this._memoryPersist);
        else {
            const randomAccess = parameters.n1_persist_random_access;
            const key = `${memory.elementType}:${memory.length}:${randomAccess ? 'ping' : 'inplace'}`;
            this._syncPersistSlot(this._memoryPersist, memory, width, height, randomAccess, key, 'layerPersistMemoryBuffer');
        }
    }

    private _syncPersistSlot(
        slot: PersistSlot,
        declaration: PersistBufferDeclaration,
        width: number,
        height: number,
        randomAccess: boolean,
        key: string,
        label: string,
    ): void {
        if (key === slot.key) return;
        this._destroyPersistSlot(slot);
        const logicalByteLength = persistBufferByteLength(declaration, width, height);
        if (logicalByteLength <= 0) { slot.key = key; return; }
        // Ping-pong keeps the previous and next halves in one binding, so the allocation is doubled.
        const byteLength = randomAccess ? logicalByteLength * 2 : logicalByteLength;
        this._assertPersistWithinLimits(byteLength);
        slot.buffer = this.device.createBuffer({
            label,
            size: byteLength,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        slot.byteLength = byteLength;
        slot.key = key;
        this._clearPersistSlot(slot);
    }

    private _assertPersistWithinLimits(byteLength: number): void {
        const limits = this.device.limits;
        if (limits && byteLength > limits.maxStorageBufferBindingSize) {
            throw new Error(`Layer persistent buffer requires ${byteLength} bytes, exceeding maxStorageBufferBindingSize (${limits.maxStorageBufferBindingSize}).`);
        }
        if (limits && byteLength > limits.maxBufferSize) {
            throw new Error(`Layer persistent buffer requires ${byteLength} bytes, exceeding maxBufferSize (${limits.maxBufferSize}).`);
        }
    }

    /**
     * History and pointer invalidation clear a pixel-only buffer and its frame.
     * A memory buffer is never cleared here. Once both are declared, the shader judges
     * whether pixels are stale, so neither buffer nor its frame is cleared.
     */
    _resetPersist(): void {
        if (this._memoryPersist.buffer) return;
        this._clearPersistSlot(this._pixelPersist);
    }

    /** Advances every declared buffer after a submitted frame. Memory ping-pong also flips its read half. */
    _advancePersist(): void {
        if (this._memoryPersist.buffer && this._getShaderParameters().n1_persist_random_access) {
            this._memoryPersist.readIndex ^= 1;
        }
        if (this._pixelPersist.buffer) this._pixelPersist.frame += 1;
        if (this._memoryPersist.buffer) this._memoryPersist.frame += 1;
    }

    /** In-place failure cannot roll back, so each in-place buffer restarts. Memory ping-pong keeps its half. */
    _handlePersistFailure(): void {
        if (this._pixelPersist.buffer) this._clearPersistSlot(this._pixelPersist);
        if (this._memoryPersist.buffer && !this._getShaderParameters().n1_persist_random_access) {
            this._clearPersistSlot(this._memoryPersist);
        }
    }

    private _clearPersistSlot(slot: PersistSlot): void {
        slot.frame = 0;
        slot.readIndex = 0;
        if (slot.buffer) this.renderer.clearBuffer(slot.buffer);
    }

    private _destroyPersistSlot(slot: PersistSlot): void {
        const buffer = slot.buffer;
        slot.buffer = null;
        slot.byteLength = 0;
        slot.frame = 0;
        slot.readIndex = 0;
        slot.key = null;
        if (buffer) { try { buffer.destroy(); } catch { /* already destroyed */ } }
    }

    private _takePersistBuffer(slot: PersistSlot): GPUBuffer | null {
        const buffer = slot.buffer;
        slot.buffer = null;
        slot.byteLength = 0;
        slot.frame = 0;
        slot.readIndex = 0;
        slot.key = null;
        return buffer;
    }

    /** Encode the complete accumulation through this Layer into persistTex. */
    _renderFullRebuild(previousTexture: GPUTexture = this.renderer.getBaseTexture(), layerIndex = 0, stateChangedAtUs = 0, isActive = true): boolean {
        this._assertAlive();
        if (!this.persistTex) return false;
        this._syncPersistBuffers();

        this.device.queue.writeBuffer(this._viewUniBuf, 0, this._viewer.array as GPUAllowSharedBufferSource);

        const strokesGpuObj = this.renderContext.getStrokesGpuObj();
        if (this._currentDrawingStrokeId !== null) this._syncActiveStrokeGpuData();

        const spatialGpuObj = this.renderContext.getSpatialGpuObj();
        spatialGpuObj.setQueryStrokeCount(this.wasmModule.instance.exports, this._wasmCtx);
        const bindGroup = strokesGpuObj.getBindGroup();
        if (!bindGroup) return false;

        if (previousTexture === this.persistTex) throw new Error('A Layer cannot read and write the same texture');
        const persistParameters = this._getShaderParameters();
        const pixelBuffer = this._pixelPersist.buffer;
        const memoryBuffer = this._memoryPersist.buffer;
        // One stage bind group. Binding 3 is the only buffer, or the pixel buffer when both exist.
        // The ping-pong half stays in the uniform.
        const persistKey = pixelBuffer || memoryBuffer
            ? `${this._pixelPersist.key ?? ''}|${this._memoryPersist.key ?? ''}`
            : null;
        const randomAccess = memoryBuffer !== null && persistParameters.n1_persist_random_access;
        if (this._stageInputTexture !== previousTexture || this._stageBindGroupPersistKey !== persistKey) {
            this._stageInputTexture = previousTexture;
            this._stageBindGroupPersistKey = persistKey;
            this._persistStageBindGroup = null;
            this._stageBindGroup = pixelBuffer || memoryBuffer
                ? null
                : this.renderer.createStageBindGroup(previousTexture, this._stageIndexBuf);
        }
        if (pixelBuffer || memoryBuffer) {
            let stageBindGroup = this._persistStageBindGroup;
            if (!stageBindGroup) {
                const primary = pixelBuffer ?? memoryBuffer;
                stageBindGroup = this.renderer.createPersistStageBindGroup(
                    previousTexture,
                    this._stageIndexBuf,
                    primary!,
                    randomAccess,
                    pixelBuffer && memoryBuffer ? memoryBuffer : undefined,
                );
                this._persistStageBindGroup = stageBindGroup;
            }
            this._stageBindGroup = stageBindGroup;
        }
        const persistHalf = randomAccess ? this._memoryPersist.readIndex : 0;
        this.device.queue.writeBuffer(this._stageIndexBuf, 0, encodeShaderStageUniform(
            layerIndex, stateChangedAtUs, this._getShaderParameters(), isActive,
            this._pixelPersist.frame, persistHalf, this._memoryPersist.frame,
        ));
        const renderer = this.renderer as WebGPURenderer & StrokePipelineRenderer;
        renderer.beginRenderPass(this.persistTex, this._uniformBindGroup, true, this._strokePipeline, this._stageBindGroup ?? undefined);
        try {
            this.renderer.drawStrokes(bindGroup, spatialGpuObj.getBindGroup());
        } finally {
            this.renderer.endRenderPass();
        }
        return true;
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

        attempt(() => this.renderContext.cleanup());
        if (this.persistTex) {
            const persistTex = this.persistTex;
            this.persistTex = null;
            attempt(() => persistTex.destroy());
        }
        const pixelBuffer = this._takePersistBuffer(this._pixelPersist);
        const memoryBuffer = this._takePersistBuffer(this._memoryPersist);
        if (pixelBuffer) attempt(() => pixelBuffer.destroy());
        if (memoryBuffer) attempt(() => memoryBuffer.destroy());
        this._stageBindGroup = null;
        this._stageInputTexture = null;
        this._stageBindGroupPersistKey = null;
        this._persistStageBindGroup = null;
        attempt(() => this._viewUniBuf.destroy());
        attempt(() => this._parameterBuf.destroy());
        attempt(() => this._stageIndexBuf.destroy());

        if (hasDestroyError) throw destroyError;
    }

    private _getStrokePipeline(shaderSource: string, shaderApiVersion: number = this._brushMaterial.getShaderApiVersion()): Promise<GPURenderPipeline> {
        return (this.renderer as WebGPURenderer & StrokePipelineRenderer)
            .getStrokePipeline(shaderSource, shaderApiVersion);
    }

    private _prepareFallbackStrokePipeline(
        diagnostics: readonly ShaderCompilationDiagnostic[],
        warnings: readonly ShaderDiagnostic[],
    ): PreparedStrokePipeline {
        const definitions = scanShaderParameters(DEFAULT_WGSL_SOURCE).definitions;
        return {
            pipeline: this.renderer.sdfPipeline,
            diagnostics,
            parameters: DEFAULT_SHADER_PARAMETERS,
            warnings,
            definitions,
            parameterValues: Object.freeze(Object.fromEntries(definitions.map(definition => [definition.name, definition.defaultValue]))),
        };
    }

    private async _prepareStrokePipeline(shaderSource: string, shaderApiVersion: number = this._brushMaterial.getShaderApiVersion()): Promise<PreparedStrokePipeline> {
        const scanned = scanShaderParameters(shaderSource);
        try {
            if (scanned.diagnostics.length > 0) throw new ShaderCompilationError(scanned.diagnostics);
            const persistSlots = persistStorageBufferCount(scanned.parameters);
            if (persistSlots > 0) {
                const required = EXISTING_FRAGMENT_STORAGE_BUFFERS + persistSlots;
                const limit = this._fragmentStorageBufferLimit();
                if (limit < required) {
                    throw new ShaderCompilationError([{
                        line: null,
                        column: null,
                        message: `Persistent buffer requires ${required} storage buffers in the fragment stage, exceeding the device limit (${limit}).`,
                    }]);
                }
            }
            return {
                pipeline: await this._getStrokePipeline(shaderSource, shaderApiVersion),
                diagnostics: [],
                parameters: scanned.parameters,
                warnings: scanned.warnings,
                definitions: scanned.definitions,
                parameterValues: Object.freeze(Object.fromEntries(scanned.definitions.map(definition => [definition.name, definition.defaultValue]))),
            };
        } catch (error) {
            if (!(error instanceof ShaderCompilationError)) throw error;
            return this._prepareFallbackStrokePipeline(error.diagnostics, scanned.warnings);
        }
    }

    private _fragmentStorageBufferLimit(): number {
        const limits = this.device.limits as { maxStorageBuffersPerShaderStage?: number; maxStorageBuffersInFragmentStage?: number } | undefined;
        const perStage = limits?.maxStorageBuffersPerShaderStage ?? EXISTING_FRAGMENT_STORAGE_BUFFERS;
        const fragment = limits?.maxStorageBuffersInFragmentStage;
        return typeof fragment === 'number' ? Math.min(perStage, fragment) : perStage;
    }

    private _writeParameterUniform(values: Readonly<Record<string, string | number | boolean>>, definitions = this._brushMaterial.getParameterDefinitions()): void {
        const slots = new Uint32Array(SHADER_PARAMETER_UNIFORM_CAPACITY * 4);
        for (let index = 0; index < definitions.length; index++) {
            const definition = definitions[index];
            const value = values[definition.name];
            if (definition.type === 'color') slots[index * 4] = Number.parseInt((value as string).slice(1), 16) >>> 0;
            else if (definition.type === 'bool') slots[index * 4] = value ? 1 : 0;
            else if (definition.type === 'i32') new DataView(slots.buffer).setInt32(index * 16, value as number, true);
            else new DataView(slots.buffer).setFloat32(index * 16, value as number, true);
        }
        this.device.queue.writeBuffer(this._parameterBuf, 0, slots);
    }

    private _assertPointInput(x: number, y: number, radius: number): void {
        if (![x, y].every(Number.isFinite)) {
            throw new TypeError('Stroke points require finite normalized x and y');
        }
        if (typeof radius !== 'number' || !Number.isFinite(Math.fround(radius)) || Math.fround(radius) <= 0) {
            throw new TypeError('Stroke points require a positive f32 radius');
        }
    }

    private _assertAlive(): void {
        if (this.destroyed) {
            throw new Error('Layer has been destroyed');
        }
    }
}
