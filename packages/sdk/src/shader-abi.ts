// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import RUNTIME_PRELUDE from './shader-abi-prelude.wgsl?raw';

export const SHADER_API_VERSION = 18 as const;
/** Oldest Shader API version whose source composes against the current runtime. */
export const COMPATIBLE_SHADER_API_VERSION = 16 as const;
export const SHADER_PARAMETER_UNIFORM_CAPACITY = 256;

/** Versions in this declared compatibility range share the current runtime and parameter schema. */
export function isCompatibleShaderApiVersion(shaderApiVersion: number): boolean {
    return Number.isInteger(shaderApiVersion)
        && shaderApiVersion >= COMPATIBLE_SHADER_API_VERSION
        && shaderApiVersion <= SHADER_API_VERSION;
}

/** A recoverable diagnostic from compiling a user-owned WGSL module. */
export interface ShaderCompilationDiagnostic {
    /** 1-based user-source location when WebGPU can provide one. */
    line: number | null;
    /** 1-based user-source location when WebGPU can provide one. */
    column: number | null;
    message: string;
}

/** Supported persistent-buffer element types and their byte strides. */
export const PERSIST_ELEMENT_SIZES = Object.freeze({
    f32: 4,
    u32: 4,
    i32: 4,
    vec2f: 8,
    vec2u: 8,
    vec4f: 16,
    vec4u: 16,
} as const);

export type PersistElementType = keyof typeof PERSIST_ELEMENT_SIZES;

/**
 * Parsed `n1_persist_elements` declaration. The length is an element count, or
 * `'canvas'` when it tracks the render-target size (width × height).
 */
export interface PersistBufferDeclaration {
    readonly elementType: PersistElementType;
    /** Bytes per element, derived from `elementType`. */
    readonly elementSize: number;
    readonly length: number | 'canvas';
}

/** Element count for a declaration; `canvas` resolves to width × height. */
export function persistBufferElementCount(declaration: PersistBufferDeclaration, width: number, height: number): number {
    return declaration.length === 'canvas' ? Math.max(0, width) * Math.max(0, height) : declaration.length;
}

/** Required buffer size in bytes for a declaration at the given render size. */
export function persistBufferByteLength(declaration: PersistBufferDeclaration, width: number, height: number): number {
    return persistBufferElementCount(declaration, width, height) * declaration.elementSize;
}

/** Which buffer an existing declaration maps to. Canvas length is the pixel buffer; a count is the memory buffer. */
export type PersistBufferKind = 'pixel' | 'memory';

/**
 * Canvas length is always the in-place pixel buffer. Combining it with random access is unsupported
 * and maps to nothing. A numeric length is the memory buffer; random access only changes how it is addressed.
 */
export function persistBufferKind(declaration: PersistBufferDeclaration | null, randomAccess: boolean): PersistBufferKind | null {
    if (declaration === null || (declaration.length === 'canvas' && randomAccess)) return null;
    return declaration.length === 'canvas' ? 'pixel' : 'memory';
}

/** Fragment storage bindings added by the declared buffers. Each buffer takes one slot. */
export function persistStorageBufferCount(parameters: Pick<ShaderParameters, 'n1_persist_pixel' | 'n1_persist_memory'>): number {
    return (parameters.n1_persist_pixel ? 1 : 0) + (parameters.n1_persist_memory ? 1 : 0);
}

/** Registered configuration shared by CPU scheduling and the Shader runtime. */
export interface ShaderParameters {
    readonly n1_animation_continuous: boolean;
    readonly n1_animation_layer_switch_time: number;
    /** Dependency declaration only; it produces no Material control or accessor. */
    readonly n1_animation_pointer: boolean;
    /** Canvas-length pixel buffer. Null when the source does not declare one. */
    readonly n1_persist_pixel: PersistBufferDeclaration | null;
    /** Fixed-count memory buffer. Null when the source does not declare one. */
    readonly n1_persist_memory: PersistBufferDeclaration | null;
    /**
     * True when a memory buffer may read other elements from the previous frame.
     * A pixel buffer never uses this. Declaring it with only a pixel buffer is a diagnostic.
     */
    readonly n1_persist_random_access: boolean;
}

export type ShaderParamValue = string | number | boolean;

/** Optional display text for a declared parameter; omitted when the source does not provide it. */
interface ShaderParamText {
    /** Display name replacing the identifier shown in the parameter panel. */
    readonly label?: string;
    /** Short single-line help text describing what the parameter changes. */
    readonly description?: string;
}

export type ShaderParamDefinition = { readonly name: string; readonly line: number } & ShaderParamText & (
    | { readonly type: 'f32' | 'i32'; readonly defaultValue: number; readonly control: 'number'; readonly min: number; readonly max: number }
    | { readonly type: 'bool'; readonly defaultValue: boolean; readonly control: 'switch' }
    | { readonly type: 'color'; readonly defaultValue: string; readonly control: 'color_picker' }
);

/**
 * Read-only metadata declared by a Shader source. It describes the effect for callers and never
 * changes SDK stroke input, rendering or scheduling by itself.
 */
export interface ShaderMetadata {
    /** False when the effect declares that it does not use this layer's strokes. */
    readonly acceptStrokes: boolean;
    /** Display name of the effect; omitted when the source does not declare one. */
    readonly name?: string;
    /** Single-line description of the effect; omitted when the source does not declare one. */
    readonly description?: string;
}

/** Metadata used when a source omits the declaration or cannot provide a reliable declaration set. */
export const DEFAULT_SHADER_METADATA: ShaderMetadata = Object.freeze({ acceptStrokes: true });

export interface ShaderParameterScan {
    readonly parameters: ShaderParameters;
    /** Source metadata, separate from the parameters that drive animation scheduling. */
    readonly metadata: ShaderMetadata;
    readonly definitions: readonly ShaderParamDefinition[];
    readonly diagnostics: readonly ShaderCompilationDiagnostic[];
    readonly warnings: readonly ShaderDiagnostic[];
}

function parseF32(value: string): number | null {
    if (!/^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/.test(value)) return null;
    const number = Number(value);
    const encoded = Math.fround(number);
    const nonzero = /[1-9]/.test(value.split(/[eE]/)[0]);
    return Number.isFinite(number) && Number.isFinite(encoded) && !(nonzero && encoded === 0) ? encoded : null;
}

function parseI32(value: string): number | null {
    if (!/^[+-]?[0-9]+$/.test(value)) return null;
    const number = Number(value);
    return Number.isInteger(number) && number >= -2147483648 && number <= 2147483647 ? number : null;
}

/** Positive element count for `n1_persist_elements`, bounded by the u32 index space. */
function parsePersistCount(value: string): number | null {
    if (!/^[1-9][0-9]*$/.test(value)) return null;
    const number = Number(value);
    return Number.isSafeInteger(number) && number <= 0xFFFFFFFF ? number : null;
}

/** Module-level names that would collide with a future generated accessor. */
function moduleDeclarationNames(source: string): Set<string> {
    const names = new Set<string>();
    let depth = 0;
    const tokens = /[{}]|\b(?:fn|struct|alias|const|override|var)(?:\s*<[^>]*>)?\s+([_\p{XID_Start}][\p{XID_Continue}]*)/gu;
    for (const match of stripComments(source).matchAll(tokens)) {
        if (match[0] === '{') depth++;
        else if (match[0] === '}') depth--;
        else if (depth === 0) names.add(match[1]);
    }
    return names;
}

const LABEL_TEXT = /^[\p{L} _-]+$/u;
/** Parameter attributes whose value is one double-quoted, single-line string without escapes. */
const QUOTED_ATTRIBUTES = new Set(['label', 'description']);
/** Metadata attributes on a `title` line; `name` is only valid here, never on a parameter line. */
const TITLE_ATTRIBUTES = new Set(['name', 'description']);
/**
 * A `title` metadata line: the keyword must be followed by whitespace, a comment, the end of the line,
 * or `=`. The last form (`title=1`) is a malformed title line, not a parameter, so it must be routed
 * to the title-line diagnostics instead of the parameter tokenizer.
 */
const TITLE_LINE = /^title(?=\s|$|\/\/|=)/;
const ATTRIBUTE_KEY = /^[A-Za-z][A-Za-z0-9_]*=/;

type QuotedValueFailure = 'expected' | 'unclosed' | 'trailing';

/** Locates the end of one double-quoted, single-line attribute value starting at `valueStart`. */
function quotedValueEnd(text: string, valueStart: number): { end: number } | { failure: QuotedValueFailure } {
    if (text[valueStart] !== '"') return { failure: 'expected' };
    const end = text.indexOf('"', valueStart + 1);
    if (end < 0) return { failure: 'unclosed' };
    const after = end + 1;
    if (after < text.length && !/\s/.test(text[after]) && !text.startsWith('//', after)) return { failure: 'trailing' };
    return { end: after };
}

/** Diagnostic text for a malformed quoted attribute; title attributes name their declaration. */
function quotedAttributeError(attribute: string, failure: QuotedValueFailure, title: boolean): string {
    const subject = title ? `title attribute "${attribute}"` : attribute;
    if (failure === 'expected') return `Invalid ${subject}; expected a double-quoted string.`;
    if (failure === 'unclosed') return `Invalid ${subject}; the double quote is not closed.`;
    return `Invalid ${subject}; unexpected text after the closing quote.`;
}

/** Splits one parameter declaration. `label="..."` and `description="..."` stay one token, including internal spaces. */
function tokenizeParameterDeclaration(text: string): { tokens: string[] } | { error: string } {
    const tokens: string[] = [];
    let index = 0;
    while (index < text.length) {
        while (index < text.length && /\s/.test(text[index])) index++;
        if (index >= text.length || text.startsWith('//', index)) break;
        const quotedKey = ATTRIBUTE_KEY.exec(text.slice(index));
        if (quotedKey !== null && QUOTED_ATTRIBUTES.has(quotedKey[0].slice(0, -1))) {
            const attribute = quotedKey[0].slice(0, -1);
            const value = quotedValueEnd(text, index + quotedKey[0].length);
            if ('failure' in value) return { error: quotedAttributeError(attribute, value.failure, false) };
            tokens.push(text.slice(index, value.end));
            index = value.end;
            continue;
        }
        const start = index;
        while (index < text.length && !/\s/.test(text[index]) && !text.startsWith('//', index)) index++;
        tokens.push(text.slice(start, index));
    }
    return { tokens };
}

/** Splits one `title` metadata line whose `title` keyword has already been consumed. */
function tokenizeTitleDeclaration(text: string): { entries: readonly { attribute: string; value: string }[] } | { error: string } {
    const entries: { attribute: string; value: string }[] = [];
    let index = 0;
    while (index < text.length) {
        while (index < text.length && /\s/.test(text[index])) index++;
        if (index >= text.length || text.startsWith('//', index)) break;
        const quotedKey = ATTRIBUTE_KEY.exec(text.slice(index));
        if (quotedKey === null || !TITLE_ATTRIBUTES.has(quotedKey[0].slice(0, -1))) {
            if (quotedKey === null) return { error: 'Invalid title line; expected title name="..." description="...".' };
            return { error: `Invalid or unknown title attribute "${quotedKey[0].slice(0, -1)}".` };
        }
        const attribute = quotedKey[0].slice(0, -1);
        const valueStart = index + quotedKey[0].length;
        const value = quotedValueEnd(text, valueStart);
        if ('failure' in value) return { error: quotedAttributeError(attribute, value.failure, true) };
        entries.push({ attribute, value: text.slice(valueStart + 1, value.end - 1).trim() });
        index = value.end;
    }
    return { entries };
}

/** Quoted text attributes that ended up empty are omitted instead of reported as fields. */
function declaredText<K extends string>(attributes: ReadonlyMap<string, string>, keys: readonly K[]): { [P in K]?: string } {
    const declared: { [P in K]?: string } = {};
    for (const key of keys) {
        const value = attributes.get(key);
        if (value) declared[key] = value;
    }
    return declared;
}

/** Reads API v18 declarations without creating GPU resources or parameter instances. */
export function scanShaderParameters(source: string): ShaderParameterScan {
    const parameters: {
        n1_animation_continuous: boolean;
        n1_animation_layer_switch_time: number;
        n1_animation_pointer: boolean;
        n1_persist_pixel: PersistBufferDeclaration | null;
        n1_persist_memory: PersistBufferDeclaration | null;
        n1_persist_random_access: boolean;
    } = {
        n1_animation_continuous: false,
        n1_animation_layer_switch_time: 0,
        n1_animation_pointer: false,
        n1_persist_pixel: null,
        n1_persist_memory: null,
        n1_persist_random_access: false,
    };
    let acceptStrokes = DEFAULT_SHADER_METADATA.acceptStrokes;
    const definitions: ShaderParamDefinition[] = [];
    const diagnostics: ShaderCompilationDiagnostic[] = [];
    const report = (line: number, message: string) => diagnostics.push({ line, column: 1, message });
    let persistElementsLine = 0;
    let persistRandomLine = 0;
    const seen = new Set<string>();
    const reserved = moduleDeclarationNames(RUNTIME_PRELUDE);
    const userNames = moduleDeclarationNames(source);
    let titleSeen = false;
    const titleAttributes = new Map<string, string>();

    const parseTitleLine = (text: string, line: number) => {
        if (titleSeen) { report(line, 'Duplicate title line; only one title line is allowed per metadata block.'); return; }
        titleSeen = true;
        const tokenized = tokenizeTitleDeclaration(text);
        if ('error' in tokenized) { report(line, tokenized.error); return; }
        const attributes = new Map<string, string>();
        for (const { attribute, value } of tokenized.entries) {
            if (attributes.has(attribute)) { report(line, `Duplicate title attribute "${attribute}".`); return; }
            attributes.set(attribute, value);
        }
        for (const [attribute, value] of attributes) {
            if (value !== '') titleAttributes.set(attribute, value);
        }
    };

    const parseLine = (text: string, line: number) => {
        const trimmed = text.trimStart();
        const titleKeyword = TITLE_LINE.exec(trimmed);
        if (titleKeyword !== null) { parseTitleLine(trimmed.slice(titleKeyword[0].length), line); return; }
        const tokenized = tokenizeParameterDeclaration(text);
        if ('error' in tokenized) { report(line, tokenized.error); return; }
        const [name, type, value, ...tokens] = tokenized.tokens;
        if (name === undefined) return;
        if (!/^[_\p{XID_Start}][\p{XID_Continue}]*$/u.test(name) || name === '_' || name.startsWith('__')) {
            report(line, `Invalid shader parameter name "${name}".`); return;
        }
        // Two n1_persist_elements lines are one pixel buffer and one memory buffer, not a duplicate name.
        if (name !== 'n1_persist_elements') {
            if (seen.has(name)) { report(line, `Duplicate shader parameter "${name}".`); return; }
            seen.add(name);
        }
        if (value === undefined || type.includes('=')) {
            report(line, 'Expected "name type default [key=value ...]" on one line.'); return;
        }
        const attributes = new Map<string, string>();
        for (const token of tokens) {
            const quoted = /^([A-Za-z][A-Za-z0-9_]*)="([^"]*)"$/.exec(token);
            if (quoted) {
                const [, attribute, raw] = quoted;
                if (!QUOTED_ATTRIBUTES.has(attribute)) { report(line, `Invalid or unknown shader parameter attribute "${token}".`); return; }
                if (attributes.has(attribute)) { report(line, `Duplicate shader parameter attribute "${attribute}".`); return; }
                const text = raw.trim();
                if (attribute === 'label' && text !== '' && !LABEL_TEXT.test(text)) {
                    report(line, `Invalid label for "${name}"; use letters, Han characters, spaces, hyphens, or underscores.`);
                    return;
                }
                attributes.set(attribute, text);
                continue;
            }
            const attribute = /^(control|min|max)=([^=]+)$/.exec(token);
            if (!attribute) { report(line, `Invalid or unknown shader parameter attribute "${token}".`); return; }
            if (attributes.has(attribute[1])) { report(line, `Duplicate shader parameter attribute "${attribute[1]}".`); return; }
            attributes.set(attribute[1], attribute[2]);
        }
        if (name === 'n1_animation_continuous' || name === 'n1_animation_layer_switch_time' || name === 'n1_animation_pointer' || name === 'n1_layer_accept_strokes'
            || name === 'n1_persist_elements' || name === 'n1_persist_random_access') {
            if (attributes.size > 0) { report(line, 'Built-in parameters do not accept attributes.'); return; }
            if (name === 'n1_persist_elements') {
                const elementSize = PERSIST_ELEMENT_SIZES[type as PersistElementType];
                if (elementSize === undefined) {
                    report(line, `Invalid shader parameter "${name}"; expected one of ${Object.keys(PERSIST_ELEMENT_SIZES).join(', ')}.`); return;
                }
                let length: number | 'canvas';
                if (value === 'canvas') length = 'canvas';
                else {
                    const count = parsePersistCount(value);
                    if (count === null) { report(line, `Invalid shader parameter "${name}"; expected a positive element count or canvas.`); return; }
                    length = count;
                }
                const declaration = Object.freeze({ elementType: type as PersistElementType, elementSize, length });
                if (length === 'canvas') {
                    if (parameters.n1_persist_pixel) {
                        report(line, 'Duplicate n1_persist_elements canvas declaration.'); return;
                    }
                    parameters.n1_persist_pixel = declaration;
                } else {
                    if (parameters.n1_persist_memory) {
                        report(line, 'Duplicate n1_persist_elements count declaration.'); return;
                    }
                    parameters.n1_persist_memory = declaration;
                }
                persistElementsLine = line;
            } else if (name === 'n1_persist_random_access') {
                if (type !== 'bool' || (value !== 'true' && value !== 'false')) {
                    report(line, `Invalid shader parameter "${name}"; expected bool true or false.`); return;
                }
                parameters.n1_persist_random_access = value === 'true';
                persistRandomLine = line;
            } else if (name === 'n1_layer_accept_strokes') {
                if (type !== 'bool' || (value !== 'true' && value !== 'false')) {
                    report(line, `Invalid shader parameter "${name}"; expected bool true or false.`); return;
                }
                acceptStrokes = value === 'true';
            } else if (name === 'n1_animation_pointer') {
                if (type !== 'bool' || (value !== 'true' && value !== 'false')) {
                    report(line, `Invalid shader parameter "${name}"; expected bool true or false.`); return;
                }
                parameters.n1_animation_pointer = value === 'true';
            } else if (name === 'n1_animation_continuous') {
                if (type !== 'bool' || (value !== 'true' && value !== 'false')) {
                    report(line, `Invalid shader parameter "${name}"; expected bool true or false.`); return;
                }
                parameters.n1_animation_continuous = value === 'true';
            } else {
                const parsed = parseF32(value);
                if (type !== 'f32' || parsed === null || value.startsWith('-')) {
                    report(line, `Invalid shader parameter "${name}"; expected non-negative finite f32 seconds.`); return;
                }
                parameters.n1_animation_layer_switch_time = parsed;
            }
            return;
        }
        if (!/^n1_param_[\p{XID_Continue}]+$/u.test(name) || reserved.has(name) || userNames.has(name)) {
            report(line, `Unknown or conflicting shader parameter "${name}"; custom names must use n1_param_*.`); return;
        }
        const control = attributes.get('control');
        const hasRange = attributes.has('min') || attributes.has('max');
        if (type === 'f32' || type === 'i32') {
            const parse = type === 'f32' ? parseF32 : parseI32;
            const defaultValue = parse(value);
            if (defaultValue === null) { report(line, `Invalid ${type} default for "${name}".`); return; }
            if (control !== undefined && control !== 'number') {
                report(line, `Invalid control for ${type} parameter "${name}"; expected number.`); return;
            }
            if (!attributes.has('min') || !attributes.has('max')) {
                report(line, `Expected min and max for ${type} parameter "${name}".`); return;
            }
            const min = parse(attributes.get('min') ?? '');
            const max = parse(attributes.get('max') ?? '');
            if (min === null || max === null || min > defaultValue || defaultValue > max) {
                report(line, `Expected valid min <= default <= max for "${name}".`); return;
            }
            definitions.push({ name, line, ...declaredText(attributes, ['label', 'description'] as const), type, defaultValue, control: 'number', min, max });
        } else if (type === 'bool') {
            if (hasRange || (value !== 'true' && value !== 'false') || (control !== undefined && control !== 'switch')) {
                report(line, `Invalid bool declaration for "${name}".`); return;
            }
            definitions.push({ name, line, ...declaredText(attributes, ['label', 'description'] as const), type, defaultValue: value === 'true', control: 'switch' });
        } else if (type === 'color') {
            if (hasRange || !/^#[0-9a-fA-F]{8}$/.test(value) || (control !== undefined && control !== 'color_picker')) {
                report(line, `Invalid color declaration for "${name}"; expected #RRGGBBAA.`); return;
            }
            definitions.push({ name, line, ...declaredText(attributes, ['label', 'description'] as const), type, defaultValue: value.toUpperCase(), control: control ?? 'color_picker' });
        } else report(line, `Unknown shader parameter type "${type}".`);
    };

    let index = 0;
    let line = 1;
    let hasBlock = false;
    while (index < source.length) {
        if (source.startsWith('//', index)) {
            const end = source.indexOf('\n', index);
            const comment = source.slice(index, end < 0 ? source.length : end);
            if (/^\/\/\s*@n1paper\b/.test(comment)) report(line, 'Obsolete or invalid @n1paper directive; use /* @n1paper meta.');
            index = end < 0 ? source.length : end;
        } else if (source.startsWith('/*', index)) {
            const start = index;
            const startLine = line;
            const firstLineEnd = source.indexOf('\n', start);
            const firstLine = source.slice(start, firstLineEnd < 0 ? source.length : firstLineEnd).trim();
            const isMetadata = firstLine === '/* @n1paper meta';
            if (!isMetadata && /^\/\*\s*@n1paper\b/.test(firstLine)) report(startLine, 'Invalid @n1paper metadata block marker; use /* @n1paper meta.');
            if (isMetadata && hasBlock) report(startLine, 'Duplicate @n1paper metadata block; only one block is allowed.');
            if (isMetadata) hasBlock = true;
            let depth = 1;
            let nested = false;
            index += 2;
            while (index < source.length && depth > 0) {
                if (source.startsWith('/*', index)) {
                    depth++;
                    if (isMetadata) { report(line, 'Nested block comments in metadata blocks are not supported.'); nested = true; }
                    index += 2;
                } else if (source.startsWith('*/', index)) { depth--; index += 2; }
                else { if (source[index] === '\n') line++; index++; }
            }
            if (isMetadata && depth > 0) report(startLine, 'Unclosed @n1paper metadata block.');
            if (isMetadata && depth === 0 && !nested) {
                const body = source.slice(firstLineEnd + 1, index - 2);
                body.split('\n').forEach((text, offset) => parseLine(text, startLine + offset + 1));
            }
        } else { if (source[index] === '\n') line++; index++; }
    }
    // Random access addresses the memory buffer. A pixel buffer is always in place, so the flag
    // is rejected only when there is no memory buffer for it to apply to.
    if (parameters.n1_persist_pixel && !parameters.n1_persist_memory && parameters.n1_persist_random_access) {
        report(persistRandomLine || persistElementsLine || 1, 'n1_persist_elements canvas does not support n1_persist_random_access.');
        parameters.n1_persist_pixel = null;
        parameters.n1_persist_random_access = false;
    }
    if (definitions.length > SHADER_PARAMETER_UNIFORM_CAPACITY) {
        report(1, `Shader declares ${definitions.length} custom parameters; the runtime limit is ${SHADER_PARAMETER_UNIFORM_CAPACITY}.`);
    }
    // A block with diagnostics is not a reliable declaration set, so metadata falls back to its
    // documented default while the diagnostics still describe the rejected source.
    return {
        parameters: Object.freeze(parameters),
        metadata: diagnostics.length === 0
            ? Object.freeze({ acceptStrokes, ...declaredText(titleAttributes, ['name', 'description'] as const) })
            : DEFAULT_SHADER_METADATA,
        definitions: Object.freeze(definitions.map(definition => Object.freeze(definition))),
        diagnostics: Object.freeze(diagnostics.map(diagnostic => Object.freeze(diagnostic))),
        warnings: Object.freeze([]),
    };
}

/** A user shader candidate was rejected while the renderer itself remains usable. */
export class ShaderCompilationError extends Error {
    readonly diagnostics: readonly ShaderCompilationDiagnostic[];

    constructor(diagnostics: readonly ShaderCompilationDiagnostic[]) {
        super(diagnostics.map((diagnostic) => {
            const location = diagnostic.line === null
                ? 'Shader ABI runtime'
                : `user WGSL line ${diagnostic.line}${diagnostic.column === null ? '' : `:${diagnostic.column}`}`;
            return `${location}: ${diagnostic.message}`;
        }).join('\n'));
        this.name = 'ShaderCompilationError';
        this.diagnostics = Object.freeze(diagnostics.map((diagnostic) => Object.freeze({ ...diagnostic })));
    }
}

export interface ShaderDiagnostic {
    kind: 'warning';
    line: number;
    message: string;
}

function stripComments(source: string): string {
    let result = '';
    let index = 0;
    let blockDepth = 0;
    while (index < source.length) {
        if (blockDepth > 0) {
            if (source.startsWith('/*', index)) { blockDepth++; result += '  '; index += 2; continue; }
            if (source.startsWith('*/', index)) { blockDepth--; result += '  '; index += 2; continue; }
            result += source[index] === '\n' ? '\n' : ' ';
            index++;
            continue;
        }
        if (source.startsWith('//', index)) {
            while (index < source.length && source[index] !== '\n') { result += ' '; index++; }
            continue;
        }
        if (source.startsWith('/*', index)) { blockDepth = 1; result += '  '; index += 2; continue; }
        result += source[index++];
    }
    return result;
}

/** Non-blocking ABI hygiene diagnostics for a user-owned WGSL module. */
export function scanShaderAbiUsage(source: string): ShaderDiagnostic[] {
    const clean = stripComments(source);
    const diagnostics: ShaderDiagnostic[] = [];
    const addMatches = (pattern: RegExp, message: string) => {
        for (const match of clean.matchAll(pattern)) {
            const line = clean.slice(0, match.index).split('\n').length;
            diagnostics.push({ kind: 'warning', line, message });
        }
    };
    addMatches(/\b(?:__n1_|n1_internal_)[A-Za-z0-9_]*\b/g, '“n1_internal_*” 是 n1paper runtime 私有命名空间，不保证兼容性。');
    addMatches(/@(group|binding)\s*\(/g, `自定义 GPU binding 不属于 Shader API v${SHADER_API_VERSION}，不保证兼容性。`);
    return diagnostics;
}

export interface ShaderComposition {
    source: string;
    /** Maps a final-module line to its user-source line, when it has one. */
    userLineForComposedLine(line: number): number | null;
}

function splitLeadingDirectives(source: string): { prefix: string; body: string; bodyLine: number } {
    // Comment stripping preserves offsets so a directive or comment can share
    // a line with the body without moving a directive after runtime declarations.
    const clean = stripComments(source);
    let index = 0;
    while (index < clean.length) {
        while (index < clean.length && /\s/.test(clean[index])) index++;
        if (!/^(enable|requires|diagnostic)\b/.test(clean.slice(index))) break;
        const end = clean.indexOf(';', index);
        if (end < 0) break;
        index = end + 1;
    }
    const prefix = source.slice(0, index);
    return { prefix, body: source.slice(index), bodyLine: prefix.split('\n').length };
}

/** In-place or ping-pong accessors for one storage binding. Ping-pong reads one half and writes the other. */
function persistAccessors(
    binding: number,
    variable: string,
    element: string,
    readName: string,
    writeName: string,
    randomAccess: boolean,
): string {
    if (!randomAccess) {
        return `@group(3) @binding(${binding}) var<storage, read_write> ${variable}: array<${element}>;
fn ${readName}(index: u32) -> ${element} { return ${variable}[index]; }
fn ${writeName}(index: u32, value: ${element}) { ${variable}[index] = value; }`;
    }
    const slot = `${variable}_slot`;
    return `@group(3) @binding(${binding}) var<storage, read_write> ${variable}: array<${element}>;
fn ${slot}(index: u32, writing: bool) -> u32 {
    let half = arrayLength(&${variable}) / 2u;
    let which = select(n1_internal_stage.persist_half, 1u - n1_internal_stage.persist_half, writing);
    if (index < half) { return which * half + index; }
    return 0xffffffffu;
}
fn ${readName}(index: u32) -> ${element} { return ${variable}[${slot}(index, false)]; }
fn ${writeName}(index: u32, value: ${element}) { ${variable}[${slot}(index, true)] = value; }`;
}

function persistFrameAccessor(name: string, field: string): string {
    return `fn ${name}() -> u32 { return n1_internal_stage.${field}; }`;
}

/** Clamps like n1_previous_color and returns the row-major element for that pixel. */
function persistIndexAccessor(name: string): string {
    return `fn ${name}(pixel_position: vec2f) -> u32 {
    let dimensions = vec2u(n1_resolution());
    let pixel = clamp(vec2i(pixel_position), vec2i(0), vec2i(dimensions) - vec2i(1));
    return u32(pixel.y) * dimensions.x + u32(pixel.x);
}`;
}

/**
 * WGSL declarations and accessors for the declared persistent buffers. The result is empty when the
 * source declares none, so undeclared modules keep the base runtime and binding layout untouched.
 * One buffer keeps the unprefixed names. Two buffers use pixel and memory names, so one frame
 * count cannot stand for both.
 */
function generatePersistPrelude(
    pixel: PersistBufferDeclaration | null,
    memory: PersistBufferDeclaration | null,
    randomAccess: boolean,
): string {
    if (pixel && memory) {
        const pixelAccess = persistAccessors(3, 'n1_internal_persist_pixel', pixel.elementType, 'n1_persist_pixel_read', 'n1_persist_pixel_write', false);
        const memoryAccess = persistAccessors(4, 'n1_internal_persist_memory', memory.elementType, 'n1_persist_memory_read', 'n1_persist_memory_write', randomAccess);
        return `${pixelAccess}
${memoryAccess}
${persistFrameAccessor('n1_persist_pixel_frame', 'persist_pixel_frame')}
${persistFrameAccessor('n1_persist_memory_frame', 'persist_memory_frame')}
${persistIndexAccessor('n1_persist_pixel_index')}`;
    }
    const declaration = pixel ?? memory;
    if (!declaration) return '';
    const kind = pixel ? 'pixel' : 'memory';
    const access = persistAccessors(
        3,
        'n1_internal_persist',
        declaration.elementType,
        'n1_persist_read',
        'n1_persist_write',
        kind === 'memory' && randomAccess,
    );
    const frameField = kind === 'pixel' ? 'persist_pixel_frame' : 'persist_memory_frame';
    const indexHelper = kind === 'pixel' ? `\n${persistIndexAccessor('n1_persist_index')}` : '';
    return `${access}\n${persistFrameAccessor('n1_persist_frame', frameField)}${indexHelper}`;
}

/** Composes a module while keeping WGSL directives before runtime declarations. */
export function composeShaderModule(source: string, shaderApiVersion: number): ShaderComposition {
    if (!isCompatibleShaderApiVersion(shaderApiVersion)) {
        throw new Error(`Unsupported Shader API version: ${shaderApiVersion}`);
    }
    const { prefix, body, bodyLine } = splitLeadingDirectives(source);
    const prefixLines = prefix === '' ? 0 : bodyLine - (prefix.endsWith('\n') ? 1 : 0);
    const scanned = scanShaderParameters(source);
    const generated = scanned.diagnostics.length === 0 ? scanned.definitions.map((definition, index) => {
        const slot = `n1_internal_parameters.values[${index}]`;
        if (definition.type === 'f32') return `fn ${definition.name}() -> f32 { return bitcast<f32>(${slot}.x); }`;
        if (definition.type === 'i32') return `fn ${definition.name}() -> i32 { return bitcast<i32>(${slot}.x); }`;
        if (definition.type === 'bool') return `fn ${definition.name}() -> bool { return ${slot}.x != 0u; }`;
        return `fn ${definition.name}() -> vec4f { let c = ${slot}.x; return vec4f(f32((c >> 24u) & 255u), f32((c >> 16u) & 255u), f32((c >> 8u) & 255u), f32(c & 255u)) / 255.0; }`;
    }).join('\n') : '';
    const persistPrelude = generatePersistPrelude(
        scanned.parameters.n1_persist_pixel,
        scanned.parameters.n1_persist_memory,
        scanned.parameters.n1_persist_random_access,
    );
    const persistLines = persistPrelude === '' ? 0 : persistPrelude.split('\n').length;
    const runtimeLines = RUNTIME_PRELUDE.split('\n').length + persistLines + (generated ? generated.split('\n').length : 0);
    const composed = `${prefix}${prefix === '' || prefix.endsWith('\n') ? '' : '\n'}${RUNTIME_PRELUDE}\n${persistPrelude}${persistPrelude ? '\n' : ''}${generated}${generated ? '\n' : ''}${body}`;
    return {
        source: composed,
        userLineForComposedLine(line: number): number | null {
            if (line <= prefixLines) return line;
            const bodyStart = prefixLines + runtimeLines + 1;
            return line >= bodyStart ? bodyLine + line - bodyStart : null;
        },
    };
}

export function composeShaderSource(source: string, shaderApiVersion: number): string {
    return composeShaderModule(source, shaderApiVersion).source;
}

export function shaderPipelineKey(source: string, shaderApiVersion: number): string {
    return `shader-api:${shaderApiVersion};runtime:${SHADER_API_VERSION};${source}`;
}
