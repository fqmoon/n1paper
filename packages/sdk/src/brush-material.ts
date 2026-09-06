// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import defaultWgslSource from './stroke.wgsl?raw';

/** The runtime material owned by a single Layer. */
export interface BrushMaterial {
    getType(): 'wgsl';
    getVersion(): number;
    getShaderSource(): string;
    setShaderSource(source: string): Promise<void>;
}

/** The complete built-in stroke shader used by the default renderer. */
export const DEFAULT_WGSL_SOURCE = defaultWgslSource;

interface BrushMaterialOwner {
    assertAlive(): void;
    isStrokeActive(): boolean;
    /** Updates the owner with a validated candidate before it is committed. */
    updateShaderSource?(source: string): void | Promise<void>;
}

interface BrushMaterialState {
    type: 'wgsl';
    version: 1;
    shaderSource: string;
}

interface RuntimeBrushMaterialInternals {
    /** Commits a shader that has already been validated by the owning Layer. */
    _commitShaderSource(source: string): void;
}

class RuntimeBrushMaterial implements BrushMaterial, RuntimeBrushMaterialInternals {
    private readonly _owner: BrushMaterialOwner;
    private readonly _state: BrushMaterialState;

    constructor(owner: BrushMaterialOwner) {
        this._owner = owner;
        this._state = {
            type: 'wgsl',
            version: 1,
            shaderSource: DEFAULT_WGSL_SOURCE,
        };
    }

    getType(): 'wgsl' {
        this._owner.assertAlive();
        return this._state.type;
    }

    getVersion(): number {
        this._owner.assertAlive();
        return this._state.version;
    }

    getShaderSource(): string {
        this._owner.assertAlive();
        return this._state.shaderSource;
    }

    _commitShaderSource(source: string): void {
        this._state.shaderSource = source;
    }

    async setShaderSource(source: string): Promise<void> {
        this._owner.assertAlive();
        if (typeof source !== 'string') {
            throw new TypeError('BrushMaterial shader source must be a string');
        }
        if (source.trim() === '') {
            throw new TypeError('BrushMaterial shader source must not be blank');
        }
        if (this._owner.isStrokeActive()) {
            throw new Error('Cannot modify BrushMaterial while a stroke is active');
        }

        await this._owner.updateShaderSource?.(source);
        this._owner.assertAlive();
        if (this._owner.isStrokeActive()) {
            throw new Error('Cannot modify BrushMaterial while a stroke is active');
        }
        this._state.shaderSource = source;
    }
}

export function createBrushMaterial(owner: BrushMaterialOwner): BrushMaterial & RuntimeBrushMaterialInternals {
    return new RuntimeBrushMaterial(owner);
}
