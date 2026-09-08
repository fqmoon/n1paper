// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import defaultWgslSource from './stroke.wgsl?raw';

export interface BrushMaterialDefinitionUpdate {
    shaderSource?: string;
}

/** The runtime material owned by a single Layer. */
export interface BrushMaterial {
    getType(): 'wgsl';
    getVersion(): 2;
    getShaderApiVersion(): 1;
    getShaderSource(): string;
    updateDefinition(update: BrushMaterialDefinitionUpdate): Promise<void>;
    setShaderSource(source: string): Promise<void>;
}

/** The complete built-in stroke shader used by the default renderer. */
export const DEFAULT_WGSL_SOURCE = defaultWgslSource;
const MATERIAL_VERSION = 2 as const;

interface BrushMaterialOwner {
    assertAlive(): void;
    isStrokeActive(): boolean;
    prepareShaderSource?(source: string): unknown | Promise<unknown>;
    commitShaderSource?(source: string, candidate: unknown): void;
    /** Compatibility hook for owners that only provide candidate compilation. */
    updateShaderSource?(source: string): void | Promise<void>;
    onMaterialChange?(): void;
}

interface BrushMaterialState {
    type: 'wgsl';
    version: 2;
    shaderApiVersion: 1;
    shaderSource: string;
}

interface RuntimeBrushMaterialInternals {
    _commitShaderSource(source: string): void;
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
        shaderApiVersion: 1,
        shaderSource: DEFAULT_WGSL_SOURCE,
    };
    private _pendingDefinition: Promise<void> = Promise.resolve();

    constructor(owner: BrushMaterialOwner) { this._owner = owner; }
    getType(): 'wgsl' { this._owner.assertAlive(); return this._state.type; }
    getVersion(): 2 { this._owner.assertAlive(); return this._state.version; }
    getShaderApiVersion(): 1 { this._owner.assertAlive(); return this._state.shaderApiVersion; }
    getShaderSource(): string { this._owner.assertAlive(); return this._state.shaderSource; }
    _commitShaderSource(source: string): void { this._state.shaderSource = source; }

    updateDefinition(update: BrushMaterialDefinitionUpdate): Promise<void> {
        const pending = this._pendingDefinition.then(() => this._applyDefinition(update));
        this._pendingDefinition = pending.catch(() => undefined);
        return pending;
    }

    private async _applyDefinition(update: BrushMaterialDefinitionUpdate): Promise<void> {
        this._owner.assertAlive();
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
        if (this._owner.prepareShaderSource) candidate = await this._owner.prepareShaderSource(shaderSource);
        else await this._owner.updateShaderSource?.(shaderSource);

        this._owner.assertAlive();
        if (this._owner.isStrokeActive()) throw new Error('Cannot modify BrushMaterial while a stroke is active');
        this._owner.commitShaderSource?.(shaderSource, candidate);
        this._state.shaderSource = shaderSource;
        this._owner.onMaterialChange?.();
    }

    async setShaderSource(source: string): Promise<void> { return this.updateDefinition({ shaderSource: source }); }

    private _validateShaderSource(source: unknown): string {
        if (typeof source !== 'string') fail('shader source must be a string');
        if (source.trim() === '') fail('shader source must not be blank');
        return source;
    }
}

export function createBrushMaterial(owner: BrushMaterialOwner): BrushMaterial & RuntimeBrushMaterialInternals {
    return new RuntimeBrushMaterial(owner);
}
