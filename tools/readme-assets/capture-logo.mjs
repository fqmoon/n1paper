// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// Captures the Logo Paper frame by frame from a WebGPU browser into tmp/frames/logo.
//
// The browser must run where WebGPU has a real adapter. Browser tests in this
// repository already use a Windows Chrome reached over a Playwright browser
// server (see docs/dev/browser-test-environment.md); asset capture only needs
// remote debugging, so it connects over CDP instead:
//
//   pwsh.exe -NoProfile -Command "Start-Process 'C:\Program Files\Google\Chrome\Application\chrome.exe' -ArgumentList '--remote-debugging-port=9222','--remote-allow-origins=*','--user-data-dir=' + (Join-Path $env:TEMP 'n1paper-capture')"
//
// Usage: node tools/readme-assets/capture-logo.mjs [--frames 84] [--step-ms 50] [--no-server]

import { spawn } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import pw from 'playwright';

const { chromium } = pw;

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const modulePath = path.join(repoRoot, 'tools/readme-assets/logo-module.mjs');
const configPath = path.join(repoRoot, 'tools/readme-assets/vite.capture.config.mjs');
const outDir = path.join(repoRoot, 'tmp/frames/logo');

const args = process.argv.slice(2);
const option = (name, fallback) => {
    const index = args.indexOf(`--${name}`);
    return index === -1 ? fallback : args[index + 1];
};
const frames = Number(option('frames', 84));
const stepMs = Number(option('step-ms', 50));
const startServer = !args.includes('--no-server');
const cdpUrl = process.env.CDP_URL ?? 'http://127.0.0.1:9222';
const appUrl = process.env.APP_URL ?? 'http://localhost:5174/n1paper/';

/** Starts the capture dev server and resolves once it answers, or null when asked not to. */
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

async function waitForApp(url, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        try {
            const response = await fetch(url, { method: 'HEAD' });
            if (response.ok) return;
        } catch { /* keep polling: the server may still be binding */ }
        await new Promise((resolve) => setTimeout(resolve, 300));
    }
    throw new Error(`capture dev server did not answer at ${url}`);
}

async function connectBrowser() {
    try {
        return await chromium.connectOverCDP(cdpUrl);
    } catch (error) {
        throw new Error(
            `cannot reach Chrome at ${cdpUrl}: ${error.message}\n`
            + 'Start it with --remote-debugging-port=9222 in a separate profile; see the header of this file.',
        );
    }
}

const server = await ensureServer();
const browser = await connectBrowser();
const context = browser.contexts()[0];
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(String(error).slice(0, 300)));

try {
    // Playwright cannot change the device metrics of an existing context, so this goes over CDP.
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false,
    });

    await page.goto(appUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.addScriptTag({ type: 'module', url: new URL('@fs' + modulePath, appUrl).href });
    await page.waitForFunction(() => Boolean(window.__capture), null, { timeout: 60000 });
    // Background tabs throttle animation frames, and a throttled frame never matches its time.
    await page.bringToFront();

    await rm(outDir, { recursive: true, force: true });
    await mkdir(outDir, { recursive: true });
    const started = Date.now();
    for (let index = 0; index < frames; index++) {
        const dataUrl = String(await page.evaluate((us) => window.__capture.shot(us), index * stepMs * 1000));
        const png = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
        await writeFile(path.join(outDir, `${String(index).padStart(4, '0')}.png`), png);
    }
    const size = await page.evaluate(() => window.__capture.size());
    console.log(`${frames} 帧，${((Date.now() - started) / 1000).toFixed(1)}s，${size.width}×${size.height}，输出 ${path.relative(repoRoot, outDir)}/`);
    if (errors.length) console.log('页面错误:', errors.slice(0, 3));
    console.log('下一步：node tools/readme-assets/encode-logo.mjs');
} finally {
    await page.close();
    await browser.close();
    server?.kill('SIGTERM');
}
