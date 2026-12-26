// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// Serves the built App under the base path from vite.config.ts and asserts that
// every URL the document references actually resolves there.
//
// The failure this exists for: a build that works locally but ships URLs outside
// its base, so the deployed site loads nothing and shows a blank page with no
// error at all. Nothing else in the pipeline looks at the built paths.
//
//   node scripts/verify-subpath.mjs        verify packages/app/dist

import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadConfigFromFile } from 'vite';

const CONFIG = fileURLToPath(new URL('../vite.config.ts', import.meta.url));
const DIST = resolve(fileURLToPath(new URL('../dist/', import.meta.url)));

const MIME = new Map([
    ['.html', 'text/html; charset=utf-8'],
    ['.js', 'text/javascript; charset=utf-8'],
    ['.css', 'text/css; charset=utf-8'],
    ['.wasm', 'application/wasm'],
    ['.md', 'text/markdown; charset=utf-8'],
    ['.woff2', 'font/woff2'],
    ['.svg', 'image/svg+xml'],
    ['.png', 'image/png'],
    ['.json', 'application/json'],
    ['.webmanifest', 'application/manifest+json'],
]);

/** Fails the run with one line, instead of an assertion stack nobody reads. */
function fail(message) {
    console.error(`verify-subpath: ${message}`);
    process.exit(1);
}

function startServer(base) {
    const server = createServer(async (request, response) => {
        const pathname = new URL(request.url, 'http://localhost').pathname;
        if (!pathname.startsWith(base)) {
            response.writeHead(404).end();
            return;
        }
        const target = resolve(DIST, `.${pathname.slice(base.length - 1)}`);
        if (target !== DIST && !target.startsWith(DIST + sep)) {
            response.writeHead(403).end();
            return;
        }
        try {
            const body = await readFile(extname(target) === '' ? join(target, 'index.html') : target);
            response.writeHead(200, { 'content-type': MIME.get(extname(target)) ?? 'application/octet-stream' });
            response.end(body);
        } catch {
            response.writeHead(404).end();
        }
    });
    return new Promise((accept) => {
        server.listen(0, '127.0.0.1', () => accept({ server, port: server.address().port }));
    });
}

/** Every root-relative URL the document points at. */
function rootRelativeUrls(source) {
    return [...source.matchAll(/(?:src|href)="(\/[^"]*)"/g)].map((match) => match[1]);
}

async function main() {
    // The base is read from the config, not duplicated here: if the config changes
    // shape, this check reports that instead of silently checking the wrong path.
    const loaded = await loadConfigFromFile({ command: 'build', mode: 'production' }, CONFIG);
    const base = loaded?.config.base;
    if (typeof base !== 'string' || !base.endsWith('/')) fail(`vite.config.ts declares no usable base (got ${String(base)})`);
    if (base === '/') fail('vite.config.ts declares base "/", so nothing is checked; publish a project page needs a prefix');

    const index = await readFile(join(DIST, 'index.html'), 'utf8').catch(() => null);
    if (index === null) fail('packages/app/dist/index.html is missing; build the App first');

    const urls = rootRelativeUrls(index);
    if (urls.length === 0) fail('index.html references no root-relative URL; the build looks wrong');
    for (const url of urls) {
        if (!url.startsWith(base)) fail(`${url} escapes the base ${base}`);
    }

    const manifestTag = /<link\b[^>]*\brel=["']manifest["'][^>]*>/.exec(index)?.[0];
    const manifestUrl = manifestTag ? /\bhref=["']([^"']+)["']/.exec(manifestTag)?.[1] : undefined;
    if (!manifestUrl) fail('index.html references no Web App Manifest');
    if (!manifestUrl.startsWith(base)) fail(`manifest link ${manifestUrl} escapes the base ${base}`);

    const files = await readdir(DIST, { recursive: true });
    const wasmFiles = files.filter((file) => file.endsWith('.wasm'));
    if (wasmFiles.length !== 1) fail(`expected one .wasm in dist, found ${wasmFiles.length}`);
    const wasmUrl = `${base}${wasmFiles[0].split(sep).join('/')}`;

    const manifestPath = join(DIST, manifestUrl.slice(base.length));
    const pwaManifest = JSON.parse(await readFile(manifestPath, 'utf8').catch(() => {
        fail(`manifest file ${manifestUrl} is missing from dist`);
    }));
    const iconUrls = Array.isArray(pwaManifest?.icons) ? pwaManifest.icons.map((icon) => icon?.src) : [];
    if (iconUrls.length === 0) fail('manifest declares no icons');
    for (const url of iconUrls) {
        if (typeof url !== 'string' || !url.startsWith(base)) fail(`manifest icon ${JSON.stringify(url)} escapes the base ${base}`);
    }

    const { server, port } = await startServer(base);
    const origin = `http://127.0.0.1:${port}`;
    const checks = [
        ...urls.map((url) => ({ url, type: null })),
        { url: wasmUrl, type: 'application/wasm' },
        { url: manifestUrl, type: 'application/manifest+json' },
        { url: `${base}sw.js`, type: 'text/javascript' },
        ...iconUrls.map((url) => ({ url, type: 'image/png' })),
    ];

    try {
        for (const check of checks) {
            const response = await fetch(`${origin}${check.url}`);
            if (response.status !== 200) fail(`${check.url} answered ${response.status}`);
            const type = response.headers.get('content-type') ?? '';
            if (check.type !== null && !type.startsWith(check.type)) {
                fail(`${check.url} served as "${type}", expected "${check.type}"`);
            }
        }
    } finally {
        await new Promise((done) => server.close(done));
    }

    console.log(`verify-subpath: ${checks.length} URLs resolved under ${base} (wasm: ${relative(DIST, join(DIST, wasmFiles[0]))})`);
}

await main();
