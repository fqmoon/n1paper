// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import RUNTIME_PRELUDE from './shader-abi-prelude.wgsl?raw';

export const SHADER_API_VERSION = 10 as const;

/** A recoverable diagnostic from compiling a user-owned WGSL module. */
export interface ShaderCompilationDiagnostic {
    /** 1-based user-source location when WebGPU can provide one. */
    line: number | null;
    /** 1-based user-source location when WebGPU can provide one. */
    column: number | null;
    message: string;
}

/** Registered configuration shared by CPU scheduling and the Shader runtime. */
export interface ShaderParameters {
    readonly n1_animation_continuous: boolean;
    readonly n1_animation_layer_switch_time: number;
}

export interface ShaderParameterScan {
    readonly parameters: ShaderParameters;
    readonly diagnostics: readonly ShaderCompilationDiagnostic[];
    readonly warnings: readonly ShaderDiagnostic[];
}

const PARAMETER_REGISTRY = {
    n1_animation_continuous: {
        type: 'bool', defaultValue: false, unit: null,
        parse(value: string): boolean | null {
            return value === '1' ? true : value === '0' ? false : null;
        },
    },
    n1_animation_layer_switch_time: {
        type: 'f32', defaultValue: 0, unit: 'seconds',
        parse(value: string): number | null {
            if (!/^(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/.test(value)) return null;
            const number = Number(value);
            const encoded = Math.fround(number);
            const positive = /[1-9]/.test(value.split(/[eE]/)[0]);
            return Number.isFinite(number) && Number.isFinite(encoded) && !(positive && encoded === 0)
                ? encoded : null;
        },
    },
} as const;

/** Reads one strict parameter block; unknown declarations are non-blocking. */
export function scanShaderParameters(source: string): ShaderParameterScan {
    const diagnostics: ShaderCompilationDiagnostic[] = [];
    const warnings: ShaderDiagnostic[] = [];
    const parameters = {
        n1_animation_continuous: PARAMETER_REGISTRY.n1_animation_continuous.defaultValue as boolean,
        n1_animation_layer_switch_time: PARAMETER_REGISTRY.n1_animation_layer_switch_time.defaultValue as number,
    };
    const seen = new Set<string>();
    let hasBlock = false;
    let beginLine: number | null = null;
    const lines = source.split('\n');
    const report = (line: number, message: string) => {
        diagnostics.push({ line, column: 1, message });
    };

    for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index].endsWith('\r') ? lines[index].slice(0, -1) : lines[index];
        if (line === '// @n1paper param begin') {
            if (beginLine !== null) {
                report(index + 1, 'Nested @n1paper parameter blocks are not allowed.');
            } else {
                if (hasBlock) report(index + 1, 'Duplicate @n1paper parameter block; only one block is allowed.');
                hasBlock = true;
                beginLine = index + 1;
            }
            continue;
        }
        if (line === '// @n1paper param end') {
            if (beginLine === null) report(index + 1, 'Unexpected @n1paper param end without a matching begin.');
            beginLine = null;
            continue;
        }
        if (beginLine === null) {
            if (/^\s*\/\/\s*@n1paper\b/.test(line)) {
                report(index + 1, 'Invalid @n1paper directive; expected exactly "// @n1paper param begin" or "// @n1paper param end".');
            }
            continue;
        }
        if (/^\s*$/.test(line) || /^\/\/\s*$/.test(line)) continue;
        const declaration = /^\s*\/\/\s*([A-Za-z_][A-Za-z0-9_]*)(.*)$/.exec(line);
        if (!declaration) {
            report(index + 1, 'Invalid shader parameter declaration; expected "// parameter_name value".');
            continue;
        }
        const name = declaration[1];
        if (!Object.prototype.hasOwnProperty.call(PARAMETER_REGISTRY, name)) {
            warnings.push({ kind: 'warning', line: index + 1, message: `Unknown shader parameter "${name}"; declaration ignored.` });
            continue;
        }
        if (seen.has(name)) {
            report(index + 1, `Duplicate shader parameter "${name}"; only one declaration is allowed.`);
            continue;
        }
        seen.add(name);
        const value = declaration[2].slice(1);
        const strict = line === `// ${name} ${value}`;
        if (name === 'n1_animation_continuous') {
            const parsed = strict ? PARAMETER_REGISTRY.n1_animation_continuous.parse(value) : null;
            if (parsed === null) report(index + 1, `Invalid shader parameter "${name}"; expected 0 or 1.`);
            else parameters.n1_animation_continuous = parsed;
        } else {
            const parsed = strict ? PARAMETER_REGISTRY.n1_animation_layer_switch_time.parse(value) : null;
            if (parsed === null) report(index + 1, `Invalid shader parameter "${name}"; expected non-negative finite f32 seconds.`);
            else parameters.n1_animation_layer_switch_time = parsed;
        }
    }
    if (beginLine !== null) report(beginLine, 'Missing @n1paper param end for this parameter block.');
    return {
        parameters: Object.freeze(parameters),
        diagnostics: Object.freeze(diagnostics.map((diagnostic) => Object.freeze(diagnostic))),
        warnings: Object.freeze(warnings.map((warning) => Object.freeze(warning))),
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
            if (source.startsWith('/*', index)) { blockDepth++; index += 2; continue; }
            if (source.startsWith('*/', index)) { blockDepth--; index += 2; continue; }
            result += source[index] === '\n' ? '\n' : ' ';
            index++;
            continue;
        }
        if (source.startsWith('//', index)) {
            while (index < source.length && source[index] !== '\n') { result += ' '; index++; }
            continue;
        }
        if (source.startsWith('/*', index)) { blockDepth = 1; index += 2; continue; }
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

function splitLeadingDirectives(source: string): { prefix: string; body: string } {
    const lines = source.split('\n');
    let end = 0;
    let inBlockComment = false;
    for (; end < lines.length; end++) {
        const line = lines[end];
        const trimmed = line.trim();
        if (inBlockComment) {
            if (trimmed.includes('*/')) inBlockComment = false;
            continue;
        }
        if (trimmed === '' || trimmed.startsWith('//')) continue;
        if (trimmed.startsWith('/*')) {
            if (!trimmed.includes('*/')) inBlockComment = true;
            continue;
        }
        if (/^(enable|requires|diagnostic)\b/.test(trimmed)) continue;
        break;
    }
    return { prefix: lines.slice(0, end).join('\n'), body: lines.slice(end).join('\n') };
}

/** Composes a module while keeping WGSL directives before runtime declarations. */
export function composeShaderModule(source: string, shaderApiVersion: number): ShaderComposition {
    if (shaderApiVersion !== SHADER_API_VERSION) {
        throw new Error(`Unsupported Shader API version: ${shaderApiVersion}`);
    }
    const { prefix, body } = splitLeadingDirectives(source);
    const prefixLines = prefix === '' ? 0 : prefix.split('\n').length;
    const runtimeLines = RUNTIME_PRELUDE.split('\n').length;
    const composed = `${prefix}${prefix === '' ? '' : '\n'}${RUNTIME_PRELUDE}\n${body}`;
    return {
        source: composed,
        userLineForComposedLine(line: number): number | null {
            if (line <= prefixLines) return line;
            const bodyStart = prefixLines + runtimeLines + 1;
            return line >= bodyStart ? line - runtimeLines : null;
        },
    };
}

export function composeShaderSource(source: string, shaderApiVersion: number): string {
    return composeShaderModule(source, shaderApiVersion).source;
}

export function shaderPipelineKey(source: string, shaderApiVersion: number): string {
    return `shader-api:${shaderApiVersion};runtime:9;${source}`;
}
