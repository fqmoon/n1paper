// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// The package promises a pure sampling algorithm: no host, no browser, no SDK.
// These cases turn that promise into a check, so a stray import or a DOM global
// fails here instead of surfacing as a dependency in someone else's build.

import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

const packageRoot = fileURLToPath(new URL('..', import.meta.url));
const sourceRoot = path.join(packageRoot, 'src');

/** Module specifiers this package must never depend on. */
const FORBIDDEN_SPECIFIERS = [
    { pattern: /^n1paper$/, reason: 'the SDK' },
    { pattern: /^node:/, reason: 'a Node built-in' },
    { pattern: /^(fs|path|os|url|process|util|stream|buffer)$/, reason: 'a Node built-in' },
    { pattern: /^\.\.?\/?.*\.\.\/\.\.\//, reason: 'a path outside this package' },
    { pattern: /^(react|react-dom)(\/|$)/, reason: 'the App framework' },
];

/** Globals that would tie the algorithm to a host environment. */
const FORBIDDEN_GLOBALS = [
    ['document', /\bdocument\b/],
    ['window', /\bwindow\b/],
    ['navigator', /\bnavigator\b/],
    ['self', /\bself\b/],
    ['globalThis', /\bglobalThis\b/],
    ['fetch', /\bfetch\s*\(/],
    ['XMLHttpRequest', /\bXMLHttpRequest\b/],
    ['localStorage', /\blocalStorage\b/],
    ['sessionStorage', /\bsessionStorage\b/],
    ['indexedDB', /\bindexedDB\b/],
    ['requestAnimationFrame', /\brequestAnimationFrame\b/],
    ['performance', /\bperformance\s*\./],
    ['GPUDevice', /\bGPUDevice\b/],
    ['GPUCanvasContext', /\bGPUCanvasContext\b/],
    ['HTMLElement', /\bHTMLElement\b/],
];

async function collectSources(directory) {
    const entries = await readdir(directory, { withFileTypes: true });
    const files = [];
    for (const entry of entries) {
        const fullPath = path.join(directory, entry.name);
        if (entry.isDirectory()) files.push(...(await collectSources(fullPath)));
        else if (entry.name.endsWith('.ts')) files.push(fullPath);
    }
    return files.sort();
}

/** Comments describe the contract; they are not code and must not trip the scan. */
function stripComments(source) {
    return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

const files = await collectSources(sourceRoot);
const sources = await Promise.all(
    files.map(async (file) => ({
        file: path.relative(packageRoot, file),
        source: stripComments(await readFile(file, 'utf8')),
    })),
);

test('the scanner sees the sources it is supposed to guard', () => {
    expect(sources.length).toBeGreaterThan(0);
});

test('src imports nothing from the SDK, Node, the App or outside the package', () => {
    const violations = [];
    for (const { file, source } of sources) {
        for (const match of source.matchAll(/(?:from\s*|import\s*\(\s*|require\s*\(\s*)['"]([^'"]+)['"]/g)) {
            const specifier = match[1];
            const hit = FORBIDDEN_SPECIFIERS.find(({ pattern }) => pattern.test(specifier));
            if (hit) violations.push(`${file}: ${specifier} (${hit.reason})`);
        }
    }
    expect(violations).toEqual([]);
});

test('src touches no host global', () => {
    const violations = [];
    for (const { file, source } of sources) {
        for (const [name, pattern] of FORBIDDEN_GLOBALS) {
            if (pattern.test(source)) violations.push(`${file}: ${name}`);
        }
    }
    expect(violations).toEqual([]);
});

test('the compiler has no DOM or host types to fall back on', async () => {
    const tsconfig = JSON.parse(await readFile(path.join(packageRoot, 'tsconfig.json'), 'utf8'));
    const options = tsconfig.compilerOptions ?? {};
    expect(options.lib ?? []).toEqual(['ES2022']);
    expect(options.types ?? []).toEqual([]);
});
