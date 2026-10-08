// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import defaultWgslSource from './stroke.wgsl?raw';
import { scanShaderAnimationDirective, SHADER_API_VERSION } from './shader-abi.js';
import type { ShaderCompilationDiagnostic } from './shader-abi.js';

export interface BrushMaterialDefinitionUpdate {
    shaderSource?: string;
}

/** The runtime material owned by a single Layer. */
export interface BrushMaterial {
    getType(): 'wgsl';
    getVersion(): 3;
    getShaderApiVersion(): typeof SHADER_API_VERSION;
    getShaderSource(): string;
    /** True when the applied source could not compile and default rendering is active. */
    isUsingFallbackPipeline(): boolean;
    /** Diagnostics for the applied source, empty when its pipeline is active. */
    getShaderCompilationDiagnostics(): readonly ShaderCompilationDiagnostic[];
    updateDefinition(update: BrushMaterialDefinitionUpdate): Promise<void>;
    setShaderSource(source: string): Promise<void>;
}

/** The complete built-in stroke shader used by the default renderer. */
export const DEFAULT_WGSL_SOURCE = defaultWgslSource;
const MATERIAL_VERSION = 3 as const;

interface PreparedShaderSource {
    candidate: unknown;
    diagnostics: readonly ShaderCompilationDiagnostic[];
    animationEnabled: boolean;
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
}

interface BrushMaterialState {
    type: 'wgsl';
    version: 3;
    shaderApiVersion: typeof SHADER_API_VERSION;
    shaderSource: string;
    shaderCompilationDiagnostics: readonly ShaderCompilationDiagnostic[];
    animationEnabled: boolean;
}

interface RuntimeBrushMaterialInternals {
    _commitShaderSource(
        source: string,
        diagnostics?: readonly ShaderCompilationDiagnostic[],
        animationEnabled?: boolean,
    ): void;
    _isAnimationEnabled(): boolean;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
}

function fail(message: string): never { throw new TypeError(`Invalid BrushMaterial: ${message}`); }

class RuntimeBrushMaterial implements BrushMaterial, RuntimeBrushMaterialInternals {
    private readonly _owner: BrushMaterialOwner;
    private readonly _state: BrushMaterialState = {
        type: 'wgsl',
        version: MATERIAL_VERSION,
        shaderApiVersion: SHADER_API_VERSION,
        shaderSource: DEFAULT_WGSL_SOURCE,
        shaderCompilationDiagnostics: Object.freeze([]),
        animationEnabled: scanShaderAnimationDirective(DEFAULT_WGSL_SOURCE).animationEnabled,
    };
    private _pendingDefinition: Promise<void> = Promise.resolve();

    constructor(owner: BrushMaterialOwner) { this._owner = owner; }
    getType(): 'wgsl' { this._owner.assertAlive(); return this._state.type; }
    getVersion(): 3 { this._owner.assertAlive(); return this._state.version; }
    getShaderApiVersion(): typeof SHADER_API_VERSION { this._owner.assertAlive(); return this._state.shaderApiVersion; }
    getShaderSource(): string { this._owner.assertAlive(); return this._state.shaderSource; }
    isUsingFallbackPipeline(): boolean { this._owner.assertAlive(); return this._state.shaderCompilationDiagnostics.length > 0; }
    getShaderCompilationDiagnostics(): readonly ShaderCompilationDiagnostic[] { this._owner.assertAlive(); return this._state.shaderCompilationDiagnostics; }
    _commitShaderSource(
        source: string,
        diagnostics: readonly ShaderCompilationDiagnostic[] = [],
        animationEnabled = false,
    ): void {
        this._state.shaderSource = source;
        this._state.shaderCompilationDiagnostics = Object.freeze(diagnostics.map((diagnostic) => Object.freeze({ ...diagnostic })));
        this._state.animationEnabled = animationEnabled;
    }

    _isAnimationEnabled(): boolean {
        this._owner.assertAlive();
        return this._state.animationEnabled;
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
        let animationEnabled = false;
        if (this._owner.prepareShaderSource) {
            const prepared = await this._owner.prepareShaderSource(shaderSource);
            candidate = prepared.candidate;
            diagnostics = Object.freeze(prepared.diagnostics.map((diagnostic) => Object.freeze({ ...diagnostic })));
            animationEnabled = prepared.animationEnabled;
        } else await this._owner.updateShaderSource?.(shaderSource);

        this._owner.assertAlive();
        this._owner.assertCanModify?.();
        if (this._owner.isStrokeActive()) throw new Error('Cannot modify BrushMaterial while a stroke is active');
        this._owner.commitShaderSource?.(shaderSource, candidate);
        this._state.shaderSource = shaderSource;
        this._state.shaderCompilationDiagnostics = diagnostics;
        this._state.animationEnabled = animationEnabled;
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
