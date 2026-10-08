// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import RUNTIME_PRELUDE from './shader-abi-prelude.wgsl?raw';

export const SHADER_API_VERSION = 8 as const;

/** A recoverable diagnostic from compiling a user-owned WGSL module. */
export interface ShaderCompilationDiagnostic {
    /** 1-based user-source location when WebGPU can provide one. */
    line: number | null;
    /** 1-based user-source location when WebGPU can provide one. */
    column: number | null;
    message: string;
}

export interface ShaderAnimationDirective {
    /** Whether the source requests a continuous animation frame. */
    animationEnabled: boolean;
    /** Recoverable parameter-block diagnostics. */
    diagnostics: readonly ShaderCompilationDiagnostic[];
}

const INVALID_ANIMATION_DIRECTIVE_MESSAGE =
    'Invalid shader parameter; expected exactly "// animation on" or "// animation off".';
const DUPLICATE_ANIMATION_DIRECTIVE_MESSAGE =
    'Duplicate @n1paper animation directive; only one animation declaration is allowed.';

/**
 * Reads at most one begin/end parameter block anywhere in the source.
 * Malformed blocks are recoverable candidate errors so the source remains
 * available to the UI.
 */
export function scanShaderAnimationDirective(source: string): ShaderAnimationDirective {
    const diagnostics: ShaderCompilationDiagnostic[] = [];
    let animationEnabled = false;
    let hasAnimationDirective = false;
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

        const isAnimationDirective = line === '// animation on' || line === '// animation off';
        if (!isAnimationDirective) {
            diagnostics.push({
                line: index + 1,
                column: 1,
                message: INVALID_ANIMATION_DIRECTIVE_MESSAGE,
            });
            continue;
        }

        if (hasAnimationDirective) {
            diagnostics.push({
                line: index + 1,
                column: 1,
                message: DUPLICATE_ANIMATION_DIRECTIVE_MESSAGE,
            });
            continue;
        }
        hasAnimationDirective = true;
        animationEnabled = line === '// animation on';
    }

    if (beginLine !== null) report(beginLine, 'Missing @n1paper param end for this parameter block.');

    return {
        animationEnabled: diagnostics.length === 0 && animationEnabled,
        diagnostics: Object.freeze(diagnostics.map((diagnostic) => Object.freeze(diagnostic))),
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
    return `shader-api:${shaderApiVersion};runtime:7;${source}`;
}
