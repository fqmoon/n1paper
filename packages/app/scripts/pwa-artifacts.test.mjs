// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// The PWA checks have to fail for the ways the offline shell can silently
// break: a missing icon, a precached file left out, or metadata pointing away
// from the base path. Each case starts from a passing fixture and breaks one
// thing, so every failure is attributable to that change.

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, expect, test } from 'vitest';

import { verifyPwaArtifacts } from './pwa-artifacts.mjs';

const BASE = '/n1paper/';
const DESCRIPTION = 'A handwriting notebook where every layer is an editable WGSL shader. Runs in the browser on WebGPU.';
const PRECACHED = [
    'index.html',
    'manifest.webmanifest',
    'icon-192.png',
    'icon-512.png',
    'maskable-512.png',
    'assets/index-abc.js',
];
const tempDirs = [];

afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function defaultManifest() {
    return {
        name: '-1paper',
        short_name: '-1paper',
        description: DESCRIPTION,
        lang: 'en',
        start_url: BASE,
        scope: BASE,
        display: 'standalone',
        theme_color: '#f7f8fa',
        background_color: '#f7f8fa',
        icons: [
            { src: `${BASE}icon-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: `${BASE}icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: `${BASE}maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
    };
}

function workerSource({ entries = PRECACHED, extra = '' } = {}) {
    const manifest = entries
        .map((url) => `  { "url": ${JSON.stringify(url)}, "revision": null },`)
        .join('\n');
    return [
        'define(["./workbox-abc123"], function (workbox) {',
        'self.addEventListener("message", (event) => { if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting(); });',
        `workbox.precaching.precacheAndRoute([\n${manifest}\n], {});`,
        'workbox.precaching.cleanupOutdatedCaches();',
        'workbox.routing.registerRoute(new workbox.routing.NavigationRoute(workbox.precaching.createHandlerBoundToURL("index.html")));',
        '});',
        extra,
    ].join('\n');
}

async function makeDist({
    manifest = defaultManifest(),
    worker = workerSource(),
    omit = [],
    extraFiles = {},
} = {}) {
    const dist = await mkdtemp(path.join(tmpdir(), 'n1paper-pwa-'));
    tempDirs.push(dist);
    const files = {
        'index.html': `<link rel="manifest" href="${BASE}manifest.webmanifest">`
            + `<meta name="description" content="${DESCRIPTION}">`
            + '<meta name="theme-color" content="#f7f8fa">',
        'manifest.webmanifest': JSON.stringify(manifest),
        'icon-192.png': 'png',
        'icon-512.png': 'png',
        'maskable-512.png': 'png',
        'assets/index-abc.js': 'console.log(1);',
        'sw.js': worker,
        'workbox-abc123.js': '// runtime',
        ...extraFiles,
    };
    for (const name of omit) delete files[name];
    for (const [name, content] of Object.entries(files)) {
        const target = path.join(dist, name);
        await mkdir(path.dirname(target), { recursive: true });
        await writeFile(target, content);
    }
    return dist;
}

test('accepts a complete installable offline shell', async () => {
    const dist = await makeDist();
    await expect(verifyPwaArtifacts({ dist, base: BASE })).resolves.toBeUndefined();
});

test('fails when an icon file is deleted from dist', async () => {
    const dist = await makeDist({ omit: ['icon-512.png'] });
    await expect(verifyPwaArtifacts({ dist, base: BASE })).rejects.toThrow('missing from dist');
});

test('fails when a dist file is left out of the precache manifest', async () => {
    const dist = await makeDist({
        worker: workerSource({ entries: PRECACHED.filter((url) => url !== 'assets/index-abc.js') }),
    });
    await expect(verifyPwaArtifacts({ dist, base: BASE })).rejects.toThrow('assets/index-abc.js');
});

test('fails when a file is added to dist without entering the precache manifest', async () => {
    const dist = await makeDist({ extraFiles: { 'assets/extra.js': 'console.log(2);' } });
    await expect(verifyPwaArtifacts({ dist, base: BASE })).rejects.toThrow('assets/extra.js');
});

test('fails when the manifest points at a different base path', async () => {
    const dist = await makeDist({ manifest: { ...defaultManifest(), start_url: '/other/' } });
    await expect(verifyPwaArtifacts({ dist, base: BASE })).rejects.toThrow('start_url');
});

test('fails when a precache entry escapes the base path', async () => {
    const dist = await makeDist({
        worker: workerSource({ entries: [...PRECACHED, '/other/extra.js'] }),
    });
    await expect(verifyPwaArtifacts({ dist, base: BASE })).rejects.toThrow('escapes the base');
});

test('fails when the worker is missing', async () => {
    const dist = await makeDist({ omit: ['sw.js'] });
    await expect(verifyPwaArtifacts({ dist, base: BASE })).rejects.toThrow('missing sw.js');
});

test('fails when the imported Workbox runtime is missing', async () => {
    const dist = await makeDist({ omit: ['workbox-abc123.js'] });
    await expect(verifyPwaArtifacts({ dist, base: BASE })).rejects.toThrow('missing the Workbox runtime');
});

test('fails when an extra Workbox runtime is left beside the referenced one', async () => {
    const dist = await makeDist({ extraFiles: { 'workbox-stale.js': '// old runtime' } });
    await expect(verifyPwaArtifacts({ dist, base: BASE })).rejects.toThrow('extra Workbox runtime files');
});

test('fails when the worker takes over instead of waiting for the next cold start', async () => {
    const skipping = await makeDist({ worker: workerSource({ extra: 'workbox.core.skipWaiting();' }) });
    await expect(verifyPwaArtifacts({ dist: skipping, base: BASE })).rejects.toThrow('skipWaiting');
    const claiming = await makeDist({ worker: workerSource({ extra: 'workbox.core.clientsClaim();' }) });
    await expect(verifyPwaArtifacts({ dist: claiming, base: BASE })).rejects.toThrow('clientsClaim');
});

test('fails when stale caches would not be cleaned up', async () => {
    const worker = workerSource().replace('workbox.precaching.cleanupOutdatedCaches();', '');
    const dist = await makeDist({ worker });
    await expect(verifyPwaArtifacts({ dist, base: BASE })).rejects.toThrow('outdated caches');
});

test('fails when navigations fall back to something other than index.html', async () => {
    const worker = workerSource().replace('createHandlerBoundToURL("index.html")', 'createHandlerBoundToURL("offline.html")');
    const dist = await makeDist({ worker });
    await expect(verifyPwaArtifacts({ dist, base: BASE })).rejects.toThrow('navigation fallback');
});
