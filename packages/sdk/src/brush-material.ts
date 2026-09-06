// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import defaultWgslSource from './stroke.wgsl?raw';

export type BrushMaterialParameterType = 'f32' | 'i32' | 'bool' | 'color' | 'enum';
export type BrushMaterialParameterValue = number | boolean | string | readonly number[];

export interface BrushMaterialParameterDefinition {
    type: BrushMaterialParameterType;
    default: BrushMaterialParameterValue;
    label?: string;
    min?: number;
    max?: number;
    step?: number;
    options?: readonly string[];
}

/** Parameter definitions indexed by their stable, material-local business key. */
export type BrushMaterialSchema = Readonly<Record<string, BrushMaterialParameterDefinition>>;
export type BrushMaterialValues = Readonly<Record<string, BrushMaterialParameterValue>>;
export type BrushMaterialMetadataValue = string | number | boolean | null | readonly BrushMaterialMetadataValue[] | { readonly [key: string]: BrushMaterialMetadataValue };
export type BrushMaterialMetadata = Readonly<Record<string, BrushMaterialMetadataValue>>;

export interface BrushMaterialDefinitionUpdate {
    shaderSource?: string;
    schema?: BrushMaterialSchema;
    metadata?: BrushMaterialMetadata;
}

/** The runtime material owned by a single Layer. */
export interface BrushMaterial {
    getType(): 'wgsl';
    getVersion(): number;
    getShaderSource(): string;
    getSchema(): BrushMaterialSchema;
    getValues(): BrushMaterialValues;
    getMetadata(): BrushMaterialMetadata;
    updateDefinition(update: BrushMaterialDefinitionUpdate): Promise<void>;
    setShaderSource(source: string): Promise<void>;
    setSchema(schema: BrushMaterialSchema): Promise<void>;
    setMetadata(metadata: BrushMaterialMetadata): Promise<void>;
    setValues(values: BrushMaterialValues): void;
    setValue(key: string, value: BrushMaterialParameterValue): void;
}

/** The complete built-in stroke shader used by the default renderer. */
export const DEFAULT_WGSL_SOURCE = defaultWgslSource;
const MATERIAL_VERSION = 2;
const I32_MIN = -2147483648;
const I32_MAX = 2147483647;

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
    shaderSource: string;
    schema: BrushMaterialSchema;
    values: BrushMaterialValues;
    metadata: BrushMaterialMetadata;
}

export interface BrushMaterialStateSnapshot {
    schema: BrushMaterialSchema;
    values: BrushMaterialValues;
    metadata: BrushMaterialMetadata;
}

interface RuntimeBrushMaterialInternals {
    _commitShaderSource(source: string): void;
    _prepareState(schema: BrushMaterialSchema, values: BrushMaterialValues, metadata: BrushMaterialMetadata): BrushMaterialStateSnapshot;
    _commitState(state: BrushMaterialStateSnapshot): void;
}

const hasOwn = (value: object, key: string): boolean => Object.prototype.hasOwnProperty.call(value, key);
const unsafeKey = (key: string): boolean => key === '__proto__' || key === 'constructor' || key === 'prototype';

function isPlainObject(value: unknown): value is Record<string, unknown> {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
}

function clone<T>(value: T): T {
    if (Array.isArray(value)) return value.map(clone) as T;
    if (isPlainObject(value)) return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, clone(child)])) as T;
    return value;
}

function equal(left: unknown, right: unknown): boolean {
    if (Object.is(left, right)) return true;
    if (Array.isArray(left) && Array.isArray(right)) return left.length === right.length && left.every((value, index) => equal(value, right[index]));
    if (isPlainObject(left) && isPlainObject(right)) {
        const keys = Object.keys(left);
        return keys.length === Object.keys(right).length && keys.every((key) => hasOwn(right, key) && equal(left[key], right[key]));
    }
    return false;
}

function fail(message: string): never { throw new TypeError(`Invalid BrushMaterial: ${message}`); }
function finiteNumber(value: unknown, path: string): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) fail(`${path} must be finite`);
    return value;
}
function validateJson(value: unknown, path: string, seen = new Set<object>()): asserts value is BrushMaterialMetadataValue {
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
    if (typeof value === 'number') { finiteNumber(value, path); return; }
    if (typeof value !== 'object' || seen.has(value)) fail(`${path} must be JSON-compatible`);
    seen.add(value);
    if (Array.isArray(value)) value.forEach((entry, index) => validateJson(entry, `${path}[${index}]`, seen));
    else if (isPlainObject(value)) Object.entries(value).forEach(([key, entry]) => {
        if (unsafeKey(key)) fail(`${path}.${key} is not allowed`);
        validateJson(entry, `${path}.${key}`, seen);
    });
    else fail(`${path} must be JSON-compatible`);
    seen.delete(value);
}

export function normalizeBrushMaterialMetadata(metadata: unknown): BrushMaterialMetadata {
    if (!isPlainObject(metadata)) fail('metadata must be an object');
    validateJson(metadata, 'metadata');
    return clone(metadata) as BrushMaterialMetadata;
}

function validateColor(value: unknown, path: string): readonly number[] {
    if (!Array.isArray(value) || value.length !== 4) fail(`${path} must be an RGBA tuple`);
    return value.map((channel, index) => {
        const number = finiteNumber(channel, `${path}[${index}]`);
        if (number < 0 || number > 1) fail(`${path}[${index}] must be in 0..1`);
        return number;
    });
}

function normalizeDefinition(key: string, value: unknown): BrushMaterialParameterDefinition {
    if (key.trim() === '' || unsafeKey(key)) fail(`schema.${key} is not a valid key`);
    if (!isPlainObject(value)) fail(`schema.${key} must be an object`);
    const allowed = new Set(['type', 'default', 'label', 'min', 'max', 'step', 'options']);
    for (const field of Object.keys(value)) if (!allowed.has(field)) fail(`schema.${key}.${field} is not supported`);
    if (!hasOwn(value, 'default')) fail(`schema.${key}.default is required`);
    if (!['f32', 'i32', 'bool', 'color', 'enum'].includes(value.type as string)) fail(`schema.${key}.type is unsupported`);
    const type = value.type as BrushMaterialParameterType;
    const label = value.label;
    if (label !== undefined && (typeof label !== 'string' || label.trim() === '')) fail(`schema.${key}.label must be non-blank`);
    const base = { type, ...(label === undefined ? {} : { label }) };
    if (type === 'f32' || type === 'i32') {
        const integer = type === 'i32';
        const numeric = (entry: unknown, name: string) => {
            const number = finiteNumber(entry, `schema.${key}.${name}`);
            if (integer && (!Number.isInteger(number) || number < I32_MIN || number > I32_MAX)) fail(`schema.${key}.${name} must be an i32`);
            return number;
        };
        const min = value.min === undefined ? undefined : numeric(value.min, 'min');
        const max = value.max === undefined ? undefined : numeric(value.max, 'max');
        const step = value.step === undefined ? undefined : numeric(value.step, 'step');
        if (min !== undefined && max !== undefined && min > max) fail(`schema.${key}.min must not exceed max`);
        if (step !== undefined && step <= 0) fail(`schema.${key}.step must be positive`);
        const defaultValue = numeric(value.default, 'default');
        if ((min !== undefined && defaultValue < min) || (max !== undefined && defaultValue > max)) fail(`schema.${key}.default is outside range`);
        if (value.options !== undefined) fail(`schema.${key}.options is only valid for enum`);
        return { ...base, type, default: defaultValue, ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }), ...(step === undefined ? {} : { step }) } as BrushMaterialParameterDefinition;
    }
    if (value.min !== undefined || value.max !== undefined || value.step !== undefined) fail(`schema.${key} does not support numeric constraints`);
    if (type === 'bool') {
        if (typeof value.default !== 'boolean') fail(`schema.${key}.default must be bool`);
        if (value.options !== undefined) fail(`schema.${key}.options is only valid for enum`);
        return { ...base, type, default: value.default };
    }
    if (type === 'color') {
        if (value.options !== undefined) fail(`schema.${key}.options is only valid for enum`);
        return { ...base, type, default: validateColor(value.default, `schema.${key}.default`) };
    }
    if (!Array.isArray(value.options) || value.options.length === 0 || value.options.some((option) => typeof option !== 'string' || option === '') || new Set(value.options).size !== value.options.length) fail(`schema.${key}.options must contain unique non-blank strings`);
    if (typeof value.default !== 'string' || !value.options.includes(value.default)) fail(`schema.${key}.default must be an enum option`);
    return { ...base, type, default: value.default, options: [...value.options] };
}

export function normalizeBrushMaterialSchema(schema: unknown): BrushMaterialSchema {
    if (!isPlainObject(schema)) fail('schema must be an object');
    return Object.fromEntries(Object.entries(schema).map(([key, value]) => [key, normalizeDefinition(key, value)]));
}

function normalizeValue(definition: BrushMaterialParameterDefinition, value: unknown): BrushMaterialParameterValue {
    switch (definition.type) {
        case 'f32': {
            if (typeof value !== 'number' || !Number.isFinite(value)) return definition.default as number;
            return Math.min(definition.max ?? Infinity, Math.max(definition.min ?? -Infinity, value));
        }
        case 'i32': {
            if (!Number.isInteger(value) || (value as number) < I32_MIN || (value as number) > I32_MAX) return definition.default as number;
            return Math.min(definition.max ?? I32_MAX, Math.max(definition.min ?? I32_MIN, value as number));
        }
        case 'bool': return typeof value === 'boolean' ? value : definition.default as boolean;
        case 'color': {
            try { return validateColor(value, 'value'); } catch { return clone(definition.default); }
        }
        case 'enum': return typeof value === 'string' && definition.options?.includes(value) ? value : definition.default as string;
    }
}

export function normalizeBrushMaterialValues(schema: BrushMaterialSchema, values: unknown, rejectUnknown = false): BrushMaterialValues {
    if (!isPlainObject(values)) fail('values must be an object');
    if (rejectUnknown) for (const key of Object.keys(values)) if (!hasOwn(schema, key)) fail(`values.${key} is not in schema`);
    return Object.fromEntries(Object.entries(schema).map(([key, definition]) => [key, normalizeValue(definition, values[key])]));
}

class RuntimeBrushMaterial implements BrushMaterial, RuntimeBrushMaterialInternals {
    private readonly _owner: BrushMaterialOwner;
    private readonly _state: BrushMaterialState = { type: 'wgsl', version: MATERIAL_VERSION, shaderSource: DEFAULT_WGSL_SOURCE, schema: {}, values: {}, metadata: {} };
    private _pendingDefinition: Promise<void> = Promise.resolve();

    constructor(owner: BrushMaterialOwner) { this._owner = owner; }
    getType(): 'wgsl' { this._owner.assertAlive(); return this._state.type; }
    getVersion(): number { this._owner.assertAlive(); return this._state.version; }
    getShaderSource(): string { this._owner.assertAlive(); return this._state.shaderSource; }
    getSchema(): BrushMaterialSchema { this._owner.assertAlive(); return clone(this._state.schema); }
    getValues(): BrushMaterialValues { this._owner.assertAlive(); return clone(this._state.values); }
    getMetadata(): BrushMaterialMetadata { this._owner.assertAlive(); return clone(this._state.metadata); }
    _commitShaderSource(source: string): void { this._state.shaderSource = source; }
    _prepareState(schema: BrushMaterialSchema, values: BrushMaterialValues, metadata: BrushMaterialMetadata): BrushMaterialStateSnapshot {
        const normalizedSchema = normalizeBrushMaterialSchema(schema);
        return { schema: normalizedSchema, values: normalizeBrushMaterialValues(normalizedSchema, values), metadata: normalizeBrushMaterialMetadata(metadata) };
    }
    _commitState(state: BrushMaterialStateSnapshot): void { this._state.schema = clone(state.schema); this._state.values = clone(state.values); this._state.metadata = clone(state.metadata); }

    updateDefinition(update: BrushMaterialDefinitionUpdate): Promise<void> {
        const pending = this._pendingDefinition.then(() => this._applyDefinition(update));
        this._pendingDefinition = pending.catch(() => undefined);
        return pending;
    }
    private async _applyDefinition(update: BrushMaterialDefinitionUpdate): Promise<void> {
        this._owner.assertAlive();
        if (!isPlainObject(update)) fail('definition update must be an object');
        for (const key of Object.keys(update)) if (!['shaderSource', 'schema', 'metadata'].includes(key)) fail(`definition update field ${key} is not supported`);
        if (this._owner.isStrokeActive()) throw new Error('Cannot modify BrushMaterial while a stroke is active');
        const shaderSource = update.shaderSource === undefined ? this._state.shaderSource : this._validateShaderSource(update.shaderSource);
        const schema = update.schema === undefined ? this._state.schema : normalizeBrushMaterialSchema(update.schema);
        const metadata = update.metadata === undefined ? this._state.metadata : normalizeBrushMaterialMetadata(update.metadata);
        const values = normalizeBrushMaterialValues(schema, this._state.values);
        const changed = shaderSource !== this._state.shaderSource || !equal(schema, this._state.schema) || !equal(values, this._state.values) || !equal(metadata, this._state.metadata);
        if (!changed) return;
        let candidate: unknown;
        if (shaderSource !== this._state.shaderSource) {
            if (this._owner.prepareShaderSource) candidate = await this._owner.prepareShaderSource(shaderSource);
            else await this._owner.updateShaderSource?.(shaderSource);
        }
        this._owner.assertAlive();
        if (this._owner.isStrokeActive()) throw new Error('Cannot modify BrushMaterial while a stroke is active');
        if (shaderSource !== this._state.shaderSource) this._owner.commitShaderSource?.(shaderSource, candidate);
        this._state.shaderSource = shaderSource;
        this._commitState({ schema, values, metadata });
        this._owner.onMaterialChange?.();
    }
    async setShaderSource(source: string): Promise<void> { return this.updateDefinition({ shaderSource: source }); }
    async setSchema(schema: BrushMaterialSchema): Promise<void> { return this.updateDefinition({ schema }); }
    async setMetadata(metadata: BrushMaterialMetadata): Promise<void> { return this.updateDefinition({ metadata }); }
    setValues(values: BrushMaterialValues): void {
        this._owner.assertAlive();
        if (this._owner.isStrokeActive()) throw new Error('Cannot modify BrushMaterial while a stroke is active');
        const normalized = normalizeBrushMaterialValues(this._state.schema, values, true);
        if (equal(normalized, this._state.values)) return;
        this._state.values = normalized;
        this._owner.onMaterialChange?.();
    }
    setValue(key: string, value: BrushMaterialParameterValue): void {
        this.setValues({ ...this._state.values, [key]: value });
    }
    private _validateShaderSource(source: unknown): string {
        if (typeof source !== 'string') fail('shader source must be a string');
        if (source.trim() === '') fail('shader source must not be blank');
        return source;
    }
}

export function createBrushMaterial(owner: BrushMaterialOwner): BrushMaterial & RuntimeBrushMaterialInternals {
    return new RuntimeBrushMaterial(owner);
}
