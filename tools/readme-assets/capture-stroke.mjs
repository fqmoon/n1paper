// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// Captures the "-1paper" writing clip from a WebGPU browser into tmp/frames/stroke.
//
// Same prerequisites as capture-logo.mjs: a Chrome reachable over CDP with a real
// WebGPU adapter, and a built SDK.
//
// Usage:
//   node tools/readme-assets/capture-stroke.mjs --preview   # one frame, whole word
//   node tools/readme-assets/capture-stroke.mjs             # the writing animation

import { spawn } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import pw from 'playwright';

const { chromium } = pw;

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const modulePath = path.join(repoRoot, 'tools/readme-assets/stroke-module.mjs');
const configPath = path.join(repoRoot, 'tools/readme-assets/vite.capture.config.mjs');
const outDir = path.join(repoRoot, 'tmp/frames/stroke');

const preview = process.argv.includes('--preview');
const startServer = !process.argv.includes('--no-server');
const cdpUrl = process.env.CDP_URL ?? 'http://127.0.0.1:9222';
const appUrl = process.env.APP_URL ?? 'http://localhost:5174/n1paper/';

async function waitForApp(url, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        try {
            const response = await fetch(url, { method: 'HEAD' });
            if (response.ok) return;
        } catch { /* still binding */ }
        await new Promise((resolve) => setTimeout(resolve, 300));
    }
    throw new Error(`capture dev server did not answer at ${url}`);
}

async function ensureServer() {
    if (!startServer) {
        await waitForApp(appUrl, 5000);
        return null;
    }
    const child = spawn(path.join(repoRoot, 'node_modules/.bin/vite'), ['--config', configPath], {
        cwd: repoRoot,
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    const logs = [];
    child.stdout.on('data', (chunk) => logs.push(String(chunk)));
    child.stderr.on('data', (chunk) => logs.push(String(chunk)));
    try {
        await waitForApp(appUrl, 60000);
    } catch (error) {
        child.kill('SIGTERM');
        throw new Error(`${error.message}\n${logs.join('').slice(-800)}`);
    }
    return child;
}

const server = await ensureServer();
let browser;
try {
    browser = await chromium.connectOverCDP(cdpUrl);
} catch (error) {
    server?.kill('SIGTERM');
    throw new Error(`cannot reach Chrome at ${cdpUrl}: ${error.message}\nStart it with --remote-debugging-port=9222 in a separate profile.`);
}

const context = browser.contexts()[0];
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(String(error).slice(0, 300)));

const writePng = async (file, dataUrl) => {
    const text = String(dataUrl);
    await writeFile(file, Buffer.from(text.slice(text.indexOf(',') + 1), 'base64'));
};

try {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false,
    });
    await page.goto(appUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.addScriptTag({ type: 'module', url: new URL('@fs' + modulePath, appUrl).href });
    await page.waitForFunction(() => Boolean(window.__capture), null, { timeout: 60000 });
    await page.bringToFront();

    if (preview) {
        await mkdir(path.dirname(path.join(outDir, 'x')), { recursive: true });
        await writePng(path.join(repoRoot, 'tmp/preview-stroke.png'), await page.evaluate(() => window.__capture.preview(0)));
        console.log('预览：tmp/preview-stroke.png');
    } else {
        await rm(outDir, { recursive: true, force: true });
        await mkdir(outDir, { recursive: true });
        const total = await page.evaluate(() => window.__capture.frames);
        const started = Date.now();
        for (let index = 0; index < total; index++) {
            const dataUrl = await page.evaluate((frame) => window.__capture.frame(frame), index);
            await writePng(path.join(outDir, `${String(index).padStart(4, '0')}.png`), dataUrl);
        }
        console.log(`${total} 帧，${((Date.now() - started) / 1000).toFixed(1)}s，输出 ${path.relative(repoRoot, outDir)}/`);
        console.log('下一步：node tools/readme-assets/encode-stroke.mjs');
    }
    if (errors.length) console.log('页面错误:', errors.slice(0, 3));
} finally {
    await page.close();
    await browser.close();
    server?.kill('SIGTERM');
}
