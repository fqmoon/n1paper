// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { watch } from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const sdk = path.join(root, 'packages/sdk');
const directories = ['src/', 'scripts/', 'wasm/src/', 'wasm/include/', 'wasm/tools/', 'wasm/third_party/'];
const files = new Set(['package.json', 'tsconfig.json', 'tsconfig.types.json', 'vite.config.js', 'wasm/CMakeLists.txt']);
const children = new Set();
let timer;
let shutdownTimer;
let building = false;
let pending = false;
let app;
let stopping = false;

function log(message) {
    console.log(`[dev] ${message}`);
}

function isBuildInput(filename) {
    const relative = filename.split(path.sep).join('/');
    if (relative.split('/').some((part) => part.startsWith('.') || part.endsWith('~'))) return false;
    if (/\.(test|spec|typecheck)\.[^/]+$/.test(relative) || relative.startsWith('src/test-support/')) return false;
    return files.has(relative) || directories.some((directory) => relative.startsWith(directory));
}

function signalChild(child, signal) {
    if (!child.pid) return;
    try {
        if (process.platform === 'win32') child.kill(signal);
        else process.kill(-child.pid, signal);
    } catch (error) {
        if (error.code !== 'ESRCH') console.error(error);
    }
}

function stop(code) {
    if (stopping) return;
    stopping = true;
    process.exitCode = code;
    clearTimeout(timer);
    watcher.close();
    for (const child of children) signalChild(child, 'SIGTERM');
    if (children.size > 0) {
        shutdownTimer = setTimeout(() => {
            for (const child of children) signalChild(child, 'SIGKILL');
        }, 3000);
    }
}

function run(args, onClose) {
    const child = spawn('npm', args, {
        cwd: root,
        stdio: 'inherit',
        detached: process.platform !== 'win32',
    });
    children.add(child);
    child.on('error', (error) => {
        console.error('[dev] 无法启动 npm:', error);
        stop(1);
    });
    child.on('close', (code) => {
        // npm may exit before a command it launched; clean up its process group.
        signalChild(child, 'SIGTERM');
        children.delete(child);
        if (stopping) {
            if (children.size === 0) clearTimeout(shutdownTimer);
            return;
        }
        onClose(code ?? 1);
    });
    return child;
}

function build() {
    if (stopping || building) return;
    building = true;
    pending = false;
    log('开始构建 SDK debug ...');
    run(['run', 'build:debug', '--workspace=n1paper'], (code) => {
        building = false;
        log(code === 0 ? 'SDK debug 构建完成' : `SDK debug 构建失败（退出码 ${code}）`);
        if (!app) {
            if (code !== 0) {
                stop(code);
                return;
            }
            app = run(['run', 'dev', '--workspace=n1paper-app', '--', ...process.argv.slice(2)], (appCode) => {
                log(`App dev 已退出（退出码 ${appCode}）`);
                stop(appCode);
            });
        }
        // A change received during a build must also be built, even if its
        // debounce timer already fired while the previous build was running.
        if (pending && !timer) build();
    });
}

// Watch the directory rather than individual files so atomic replacements of
// configuration files remain observable. Generated output is never an input.
const watcher = watch(sdk, { recursive: true }, (_event, filename) => {
    if (stopping || (filename && !isBuildInput(filename.toString()))) return;
    pending = true;
    clearTimeout(timer);
    timer = setTimeout(() => {
        timer = undefined;
        log('检测到 SDK 构建输入变化');
        build();
    }, 700);
});
watcher.on('error', (error) => {
    console.error('[dev] SDK 监听失败:', error);
    stop(1);
});
process.on('SIGINT', () => stop(130));
process.on('SIGTERM', () => stop(143));

log('监听 SDK 构建输入变化');
build();
