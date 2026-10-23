// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import defaultWgslSource from './rollerball-pen.wgsl?raw';
import { scanShaderParameters, SHADER_API_VERSION } from './shader-abi.js';
import type { ShaderCompilationDiagnostic, ShaderDiagnostic, ShaderMetadata, ShaderParameters, ShaderParamDefinition, ShaderParamValue } from './shader-abi.js';

export interface BrushMaterialDefinitionUpdate {
    shaderSource?: string;
}

/** The runtime material owned by a single Layer. */
export interface BrushMaterial {
    getType(): 'wgsl';
    getVersion(): 4;
    getShaderApiVersion(): typeof SHADER_API_VERSION;
    getShaderSource(): string;
    /** Source metadata of the applied source; it never affects SDK stroke input or rendering. */
    getShaderMetadata(): ShaderMetadata;
    getParameterDefinitions(): readonly ShaderParamDefinition[];
    getParameterValues(): Readonly<Record<string, ShaderParamValue>>;
    setParameter(name: string, value: ShaderParamValue): void;
    /** True when the applied source could not compile and default rendering is active. */
    isUsingFallbackPipeline(): boolean;
    /** Diagnostics for the applied source, empty when its pipeline is active. */
    getShaderCompilationDiagnostics(): readonly ShaderCompilationDiagnostic[];
    /** Non-blocking parameter warnings for the applied source (reserved for future use). */
    getShaderParameterWarnings(): readonly ShaderDiagnostic[];
    updateDefinition(update: BrushMaterialDefinitionUpdate): Promise<void>;
    setShaderSource(source: string): Promise<void>;
}

/** The complete built-in stroke shader used by the default renderer. */
export const DEFAULT_WGSL_SOURCE = defaultWgslSource;
export const DEFAULT_SHADER_PARAMETERS = scanShaderParameters(DEFAULT_WGSL_SOURCE).parameters;
const MATERIAL_VERSION = 4 as const;

interface PreparedShaderSource {
    candidate: unknown;
    diagnostics: readonly ShaderCompilationDiagnostic[];
    parameters: ShaderParameters;
    warnings: readonly ShaderDiagnostic[];
}

interface BrushMaterialOwner {
    assertAlive(): void;
    assertCanModify?(): void;
    isStrokeActive(): boolean;
    prepareShaderSource?(source: string): PreparedShaderSource | Promise<PreparedShaderSource>;
    commitShaderSource?(source: string, candidate: unknown): void;
    /** Compatibility hook for owners that only provide candidate compilation. */
    updateShaderSource?(source: string): void | Promise<void>;
    onMaterialChange?(): void;
    onParameterValuesChange?(values: Readonly<Record<string, ShaderParamValue>>): void;
}

interface BrushMaterialState {
    type: 'wgsl';
    version: 4;
    shaderApiVersion: typeof SHADER_API_VERSION;
    shaderSource: string;
    metadata: ShaderMetadata;
    shaderCompilationDiagnostics: readonly ShaderCompilationDiagnostic[];
    parameters: ShaderParameters;
    warnings: readonly ShaderDiagnostic[];
    definitions: readonly ShaderParamDefinition[];
    parameterValues: Readonly<Record<string, ShaderParamValue>>;
}

interface RuntimeBrushMaterialInternals {
    _commitShaderSource(
        source: string,
        diagnostics?: readonly ShaderCompilationDiagnostic[],
        parameters?: ShaderParameters,
        warnings?: readonly ShaderDiagnostic[],
        parameterValues?: Readonly<Record<string, ShaderParamValue>>,
        definitions?: readonly ShaderParamDefinition[],
    ): void;
    _isAnimationEnabled(): boolean;
    _getShaderParameters(): ShaderParameters;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
}

function fail(message: string): never { throw new TypeError(`Invalid BrushMaterial: ${message}`); }

export function normalizeShaderParameterValue(definition: ShaderParamDefinition, value: unknown): ShaderParamValue {
    if (definition.type === 'color') {
        if (typeof value !== 'string' || !/^#[0-9a-fA-F]{8}$/.test(value)) fail(`parameter ${definition.name} must be #RRGGBBAA`);
        return value.toUpperCase();
    }
    if (definition.type === 'bool') {
        if (typeof value !== 'boolean') fail(`parameter ${definition.name} must be boolean`);
        return value;
    }
    if (typeof value !== 'number' || !Number.isFinite(value)) fail(`parameter ${definition.name} must be a finite number`);
    if (definition.type === 'i32' ? !Number.isInteger(value) || value < -2147483648 || value > 2147483647 : !Number.isFinite(Math.fround(value)) || (value !== 0 && Math.fround(value) === 0)) fail(`parameter ${definition.name} is outside its ${definition.type} range`);
    if (definition.type === 'f32') value = Math.fround(value);
    if ((value as number) < definition.min || (value as number) > definition.max) fail(`parameter ${definition.name} must be within [${definition.min}, ${definition.max}]`);
    return value as number;
}

class RuntimeBrushMaterial implements BrushMaterial, RuntimeBrushMaterialInternals {
    private readonly _owner: BrushMaterialOwner;
    private readonly _state: BrushMaterialState = {
        type: 'wgsl',
        version: MATERIAL_VERSION,
        shaderApiVersion: SHADER_API_VERSION,
        shaderSource: DEFAULT_WGSL_SOURCE,
        metadata: scanShaderParameters(DEFAULT_WGSL_SOURCE).metadata,
        shaderCompilationDiagnostics: Object.freeze([]),
        parameters: DEFAULT_SHADER_PARAMETERS,
        warnings: Object.freeze([]),
        definitions: scanShaderParameters(DEFAULT_WGSL_SOURCE).definitions,
        parameterValues: Object.freeze(Object.fromEntries(scanShaderParameters(DEFAULT_WGSL_SOURCE).definitions.map(definition => [definition.name, definition.defaultValue]))),
    };
    private _pendingDefinition: Promise<void> = Promise.resolve();

    constructor(owner: BrushMaterialOwner) { this._owner = owner; }
    getType(): 'wgsl' { this._owner.assertAlive(); return this._state.type; }
    getVersion(): 4 { this._owner.assertAlive(); return this._state.version; }
    getShaderApiVersion(): typeof SHADER_API_VERSION { this._owner.assertAlive(); return this._state.shaderApiVersion; }
    getShaderSource(): string { this._owner.assertAlive(); return this._state.shaderSource; }
    getShaderMetadata(): ShaderMetadata { this._owner.assertAlive(); return this._state.metadata; }
    getParameterDefinitions(): readonly ShaderParamDefinition[] { this._owner.assertAlive(); return this._state.definitions; }
    getParameterValues(): Readonly<Record<string, ShaderParamValue>> { this._owner.assertAlive(); return this._state.parameterValues; }
    setParameter(name: string, value: ShaderParamValue): void {
        this._owner.assertAlive();
        this._owner.assertCanModify?.();
        if (this._owner.isStrokeActive()) throw new Error('Cannot modify BrushMaterial while a stroke is active');
        const definition = this._state.definitions.find(item => item.name === name);
        if (!definition) throw new TypeError(`Unknown shader parameter "${name}"`);
        const normalized = normalizeShaderParameterValue(definition, value);
        if (this._state.parameterValues[name] === normalized) return;
        const values = Object.freeze({ ...this._state.parameterValues, [name]: normalized });
        this._owner.onParameterValuesChange?.(values);
        this._state.parameterValues = values;
        this._owner.onMaterialChange?.();
    }
    isUsingFallbackPipeline(): boolean { this._owner.assertAlive(); return this._state.shaderCompilationDiagnostics.length > 0; }
    getShaderCompilationDiagnostics(): readonly ShaderCompilationDiagnostic[] { this._owner.assertAlive(); return this._state.shaderCompilationDiagnostics; }
    getShaderParameterWarnings(): readonly ShaderDiagnostic[] { this._owner.assertAlive(); return this._state.warnings; }
    _commitShaderSource(
        source: string,
        diagnostics: readonly ShaderCompilationDiagnostic[] = [],
        parameters?: ShaderParameters,
        warnings?: readonly ShaderDiagnostic[],
        parameterValues?: Readonly<Record<string, ShaderParamValue>>,
        definitions?: readonly ShaderParamDefinition[],
    ): void {
        const scanned = scanShaderParameters(source);
        this._state.shaderSource = source;
        // Metadata describes the applied declaration itself rather than the fallback pipeline, so a
        // recoverable compile failure keeps the declared value and a rejected block keeps the default.
        this._state.metadata = scanned.metadata;
        const hasUsableShader = diagnostics.length === 0 && scanned.diagnostics.length === 0;
        this._state.definitions = hasUsableShader ? definitions ?? scanned.definitions : Object.freeze([]);
        // Fallback uniforms are internal rendering state, not editable parameters
        // of the failed source. Do not expose controls that cannot affect rendering.
        this._state.parameterValues = Object.freeze(!hasUsableShader ? {}
            : parameterValues === undefined
                ? Object.fromEntries(this._state.definitions.map(definition => [definition.name, definition.defaultValue]))
                : { ...parameterValues });
        this._state.shaderCompilationDiagnostics = Object.freeze(diagnostics.map((diagnostic) => Object.freeze({ ...diagnostic })));
        this._state.parameters = parameters ?? (diagnostics.length > 0 ? DEFAULT_SHADER_PARAMETERS : scanned.parameters);
        this._state.warnings = Object.freeze((warnings ?? scanned.warnings).map((warning) => Object.freeze({ ...warning })));
    }

    _isAnimationEnabled(): boolean {
        this._owner.assertAlive();
        return this._getShaderParameters().n1_animation_continuous;
    }

    _getShaderParameters(): ShaderParameters {
        this._owner.assertAlive();
        return this._state.parameters;
    }

    updateDefinition(update: BrushMaterialDefinitionUpdate): Promise<void> {
        try {
            this._owner.assertCanModify?.();
        } catch (error) {
            return Promise.reject(error);
        }
        const pending = this._pendingDefinition.then(() => this._applyDefinition(update));
        this._pendingDefinition = pending.catch(() => undefined);
        return pending;
    }

    private async _applyDefinition(update: BrushMaterialDefinitionUpdate): Promise<void> {
        this._owner.assertAlive();
        this._owner.assertCanModify?.();
        if (!isPlainObject(update)) fail('definition update must be an object');
        for (const key of Object.keys(update)) {
            if (key !== 'shaderSource') fail(`definition update field ${key} is not supported`);
        }
        if (this._owner.isStrokeActive()) throw new Error('Cannot modify BrushMaterial while a stroke is active');

        const shaderSource = update.shaderSource === undefined
            ? this._state.shaderSource
            : this._validateShaderSource(update.shaderSource);
        if (shaderSource === this._state.shaderSource) return;

        let candidate: unknown;
        let diagnostics: readonly ShaderCompilationDiagnostic[] = Object.freeze([]);
        let parameters: ShaderParameters;
        let warnings: readonly ShaderDiagnostic[];
        if (this._owner.prepareShaderSource) {
            const prepared = await this._owner.prepareShaderSource(shaderSource);
            candidate = prepared.candidate;
            diagnostics = Object.freeze(prepared.diagnostics.map((diagnostic) => Object.freeze({ ...diagnostic })));
            parameters = prepared.parameters;
            warnings = prepared.warnings;
        } else {
            const scanned = scanShaderParameters(shaderSource);
            await this._owner.updateShaderSource?.(shaderSource);
            diagnostics = scanned.diagnostics;
            parameters = diagnostics.length > 0 ? DEFAULT_SHADER_PARAMETERS : scanned.parameters;
            warnings = scanned.warnings;
        }

        this._owner.assertAlive();
        this._owner.assertCanModify?.();
        if (this._owner.isStrokeActive()) throw new Error('Cannot modify BrushMaterial while a stroke is active');
        this._owner.commitShaderSource?.(shaderSource, candidate);
        this._commitShaderSource(shaderSource, diagnostics, parameters, warnings);
        this._owner.onMaterialChange?.();
    }

    async setShaderSource(source: string): Promise<void> { return this.updateDefinition({ shaderSource: source }); }

    private _validateShaderSource(source: unknown): string {
        if (typeof source !== 'string') fail('shader source must be a string');
        return source;
    }
}

export function createBrushMaterial(owner: BrushMaterialOwner): BrushMaterial & RuntimeBrushMaterialInternals {
    return new RuntimeBrushMaterial(owner);
}
