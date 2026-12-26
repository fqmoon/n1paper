// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// Drives the built App in a real browser to pin the behavior the service
// worker configuration promises: an installed shell starts offline, a new
// version waits while an old page is open, and the next cold start swaps in
// the new version and drops what the old one cached.
//
// The browser is the same one the browser tests use (local Chrome, or the
// Playwright browser server behind N1PAPER_PW_ENDPOINT). The build is made into
// a temporary directory so this test never depends on, or disturbs, dist/.

import { createServer } from 'node:http';
import { cp, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { build } from 'vite';

import { verifyPwaArtifacts } from './pwa-artifacts.mjs';

const APP_ROOT = fileURLToPath(new URL('..', import.meta.url));
const BASE = '/n1paper/';

const MIME = new Map([
    ['.html', 'text/html; charset=utf-8'],
    ['.js', 'text/javascript; charset=utf-8'],
    ['.css', 'text/css; charset=utf-8'],
    ['.wasm', 'application/wasm'],
    ['.md', 'text/markdown; charset=utf-8'],
    ['.woff2', 'font/woff2'],
    ['.svg', 'image/svg+xml'],
    ['.png', 'image/png'],
    ['.ico', 'image/x-icon'],
    ['.webmanifest', 'application/manifest+json'],
]);

let workDir;
let v1Dir;
let v2Dir;
let oldAsset;
let newAsset;
let server;
let origin;
let browser;

function startServer(initialDir) {
    let activeDir = initialDir;
    const started = createServer(async (request, response) => {
        const pathname = new URL(request.url, 'http://localhost').pathname;
        if (pathname === '/__probe') {
            response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
            response.end('<!doctype html><title>probe</title>');
            return;
        }
        if (!pathname.startsWith(BASE)) {
            response.writeHead(404).end();
            return;
        }
        let relativePath;
        try {
            relativePath = decodeURIComponent(pathname.slice(BASE.length)) || 'index.html';
        } catch {
            response.writeHead(400).end();
            return;
        }
        const target = path.resolve(activeDir, relativePath);
        if (target !== activeDir && !target.startsWith(`${activeDir}${path.sep}`)) {
            response.writeHead(403).end();
            return;
        }
        try {
            const body = await readFile(target);
            response.writeHead(200, {
                'content-type': MIME.get(path.extname(target)) ?? 'application/octet-stream',
                'cache-control': 'no-store',
            });
            response.end(body);
        } catch {
            response.writeHead(404).end();
        }
    });
    return new Promise((resolve) => {
        started.listen(0, '127.0.0.1', () => {
            resolve({
                origin: `http://localhost:${started.address().port}`,
                setDir: (dir) => { activeDir = dir; },
                close: () => new Promise((done) => started.close(done)),
            });
        });
    });
}

/** Builds the next release from the current one, changing one hashed asset. */
async function makeNextRelease(toDir) {
    const htmlPath = path.join(toDir, 'index.html');
    const html = await readFile(htmlPath, 'utf8');
    const oldRel = /(?:src=["']|\/)(assets\/index-[^"'/]+\.js)/.exec(html)?.[1];
    if (!oldRel) throw new Error('Built App has no hashed entry script to replace');
    const oldPath = path.join(toDir, oldRel);
    const newRel = 'assets/index-pwa-v2.js';
    const newPath = path.join(toDir, newRel);
    await rename(oldPath, newPath);

    const oldBase = path.posix.basename(oldRel);
    const newBase = path.posix.basename(newRel);
    if (!html.includes(oldBase)) throw new Error('Built index.html does not reference the entry script');
    await writeFile(htmlPath, html.replaceAll(oldBase, newBase));

    const swPath = path.join(toDir, 'sw.js');
    let sw = await readFile(swPath, 'utf8');
    const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const assetEntry = new RegExp(`(url["']?\\s*:\\s*)(["'])${escapeRegExp(oldRel)}\\2`);
    if (!assetEntry.test(sw)) throw new Error(`Built sw.js does not precache the entry script ${oldRel}`);
    sw = sw.replace(assetEntry, (_match, prefix, quote) => `${prefix}${quote}${newRel}${quote}`);
    const indexRevision = /(url["']?\s*:\s*["']index\.html["']\s*,\s*["']?revision["']?\s*:\s*["'])[^"']+(["'])/;
    const next = sw.replace(indexRevision, '$1pwa-v2$2');
    if (next === sw) throw new Error('Built sw.js has no revision for index.html');
    await writeFile(swPath, next);

    return { oldRel, newRel };
}

async function openBrowser() {
    const endpoint = process.env.N1PAPER_PW_ENDPOINT;
    if (endpoint) return chromium.connect(endpoint);
    return chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu'] });
}

async function waitForActiveWorker(page) {
    const deadline = Date.now() + 30_000;
    let info;
    while (Date.now() < deadline) {
        info = await page.evaluate(async () => {
            const registration = await navigator.serviceWorker.getRegistration('/n1paper/');
            return {
                active: registration?.active?.state ?? null,
                installing: registration?.installing?.state ?? null,
                waiting: registration?.waiting?.state ?? null,
                scriptURL: registration?.active?.scriptURL ?? registration?.installing?.scriptURL ?? null,
            };
        });
        if (info.active === 'activated') return info.scriptURL;
        await new Promise((done) => setTimeout(done, 250));
    }
    throw new Error(`Service worker did not activate: ${JSON.stringify(info)}`);
}

async function precacheCachePaths(page) {
    return page.evaluate(async () => {
        const paths = [];
        for (const name of await caches.keys()) {
            if (!name.includes('-precache-')) continue;
            const cache = await caches.open(name);
            for (const request of await cache.keys()) {
                paths.push(new URL(request.url).pathname);
            }
        }
        return paths;
    });
}

async function allCachePaths(page) {
    return page.evaluate(async () => {
        const paths = [];
        for (const name of await caches.keys()) {
            const cache = await caches.open(name);
            for (const request of await cache.keys()) {
                paths.push(new URL(request.url).pathname);
            }
        }
        return paths;
    });
}

beforeAll(async () => {
    workDir = await mkdtemp(path.join(tmpdir(), 'n1paper-pwa-'));
    v1Dir = path.join(workDir, 'v1');
    v2Dir = path.join(workDir, 'v2');
    // Vitest runs with NODE_ENV=test, which makes Vite treat import.meta.env.PROD
    // as false and strip the registration code from an otherwise production build.
    const previousNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
        await build({
            root: APP_ROOT,
            mode: 'production',
            logLevel: 'error',
            build: { outDir: v1Dir, emptyOutDir: true },
        });
    } finally {
        if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = previousNodeEnv;
    }
    await verifyPwaArtifacts({ dist: v1Dir, base: BASE });
    await cp(v1Dir, v2Dir, { recursive: true });
    ({ oldRel: oldAsset, newRel: newAsset } = await makeNextRelease(v2Dir));
    await verifyPwaArtifacts({ dist: v2Dir, base: BASE });

    server = await startServer(v1Dir);
    origin = server.origin;
    browser = await openBrowser();
});

afterAll(async () => {
    await Promise.allSettled([
        browser?.close(),
        server?.close(),
        workDir ? rm(workDir, { recursive: true, force: true }) : undefined,
    ]);
});

test('the installed shell starts from cache while offline', async () => {
    const appUrl = `${origin}${BASE}`;
    const context = await browser.newContext();
    try {
        const first = await context.newPage();
        await first.goto(appUrl, { waitUntil: 'load' });
        expect(await waitForActiveWorker(first)).toBe(`${origin}${BASE}sw.js`);
        await first.close();

        await context.setOffline(true);
        const offline = await context.newPage();
        await offline.goto(appUrl, { waitUntil: 'load' });
        expect(await offline.evaluate(() => navigator.serviceWorker.controller?.scriptURL ?? null))
            .toBe(`${origin}${BASE}sw.js`);
        await offline.waitForFunction(() => !document.querySelector('#boot-overlay'), null, { timeout: 30_000 });
        expect(await offline.evaluate(() => document.querySelector('#root')?.hasAttribute('inert'))).toBe(false);

        const precached = await precacheCachePaths(offline);
        const files = await readdir(v1Dir, { recursive: true, withFileTypes: true });
        const required = files
            .filter((entry) => entry.isFile())
            .map((entry) => path.relative(v1Dir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
            .filter((file) => {
                const name = path.posix.basename(file);
                return name !== 'sw.js' && !(name.startsWith('workbox-') && name.endsWith('.js'));
            })
            .map((file) => `${BASE}${file}`);
        for (const url of required) expect(precached).toContain(url);

        const statuses = await offline.evaluate(async (urls) => {
            const result = {};
            for (const url of urls) {
                try {
                    result[url] = (await fetch(url)).status;
                } catch {
                    result[url] = 'network-error';
                }
            }
            return result;
        }, required);
        expect(statuses).toEqual(Object.fromEntries(required.map((url) => [url, 200])));
    } finally {
        await context.close();
    }
});

test('a new version waits while an old page is open, then replaces it on the next cold start', async () => {
    const appUrl = `${origin}${BASE}`;
    server.setDir(v1Dir);
    const context = await browser.newContext();
    try {
        const oldPage = await context.newPage();
        await oldPage.goto(appUrl, { waitUntil: 'load' });
        await waitForActiveWorker(oldPage);
        await oldPage.reload({ waitUntil: 'load' });
        await oldPage.waitForFunction(() => navigator.serviceWorker.controller !== null);
        await oldPage.evaluate(() => { window.__pwaOldPageMarker = true; });

        // A cache left by an older Workbox generation: the new activation has to
        // remove it, which only happens while cleanupOutdatedCaches is enabled.
        const staleCache = `workbox-precache-v1-${origin}${BASE}`;
        await oldPage.evaluate(async (name) => { await caches.open(name); }, staleCache);

        server.setDir(v2Dir);
        await oldPage.evaluate(async () => {
            const registration = await navigator.serviceWorker.getRegistration('/n1paper/');
            await registration.update();
        });
        await oldPage.waitForFunction(async () => {
            const registration = await navigator.serviceWorker.getRegistration('/n1paper/');
            return Boolean(registration?.waiting);
        }, null, { timeout: 30_000 });

        // The old page keeps running the old version and can still read the old
        // asset: the waiting worker must not take over or reload it.
        expect(await oldPage.evaluate(() => window.__pwaOldPageMarker)).toBe(true);
        expect(await oldPage.evaluate(async (url) => (await fetch(url)).status, `${BASE}${oldAsset}`)).toBe(200);

        await oldPage.close();

        // The probe is outside the worker scope, so it does not keep the old
        // worker alive; it only asks the origin when activation has finished.
        const probe = await context.newPage();
        await probe.goto(`${origin}/__probe`, { waitUntil: 'load' });
        await probe.waitForFunction(async ({ staleName, oldPath, newPath }) => {
            const registration = await navigator.serviceWorker.getRegistration('/n1paper/');
            if (!registration?.active || registration.active.state !== 'activated'
                || registration.waiting || registration.installing) return false;
            const names = await caches.keys();
            if (names.includes(staleName)) return false;
            const paths = [];
            for (const name of names) {
                if (!name.includes('-precache-')) continue;
                const cache = await caches.open(name);
                for (const request of await cache.keys()) paths.push(new URL(request.url).pathname);
            }
            return paths.includes(newPath) && !paths.includes(oldPath);
        }, { staleName: staleCache, oldPath: `${BASE}${oldAsset}`, newPath: `${BASE}${newAsset}` }, { timeout: 30_000 });

        const nextPage = await context.newPage();
        await nextPage.goto(appUrl, { waitUntil: 'load' });
        await nextPage.waitForFunction(() => Boolean(navigator.serviceWorker.controller));

        // The next cold start came from the new version, and the previous
        // version's asset and stale precache are gone.
        const scripts = await nextPage.evaluate(() => [...document.querySelectorAll('script[src]')].map((script) => script.src));
        expect(scripts.some((src) => src.endsWith(newAsset))).toBe(true);
        expect(scripts.some((src) => src.endsWith(oldAsset))).toBe(false);

        const paths = await allCachePaths(nextPage);
        expect(paths).toContain(`${BASE}${newAsset}`);
        expect(paths).not.toContain(`${BASE}${oldAsset}`);
        await probe.close();
        expect(await nextPage.evaluate(async (url) => (await fetch(url)).status, `${BASE}${oldAsset}`)).toBe(404);
    } finally {
        await context.close();
    }
});
