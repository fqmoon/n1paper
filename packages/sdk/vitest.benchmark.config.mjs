// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { defineConfig } from 'vitest/config';
import { fileURLToPath, URL } from 'node:url';
import { browserProvider } from '../../vitest-browser-provider.mjs';

// 最小性能基准的独立配置：不并入 `npm test` / CI，只在需要测性能时手动运行。
export default defineConfig({
    resolve: {
        alias: {
            '#n1paper-core': fileURLToPath(new URL('./src/test-support/wasm-core.js', import.meta.url)),
        },
    },
    test: {
        name: 'sdk-benchmark',
        maxWorkers: 1,
        include: ['benchmarks/**/*.test.mjs'],
        testTimeout: 120000,
        api: {
            port: 9002,
        },
        browser: {
            enabled: true,
            headless: process.env.N1PAPER_BROWSER_PROVIDER !== 'preview',
            instances: [{ browser: 'chromium' }],
            provider: browserProvider(),
        },
    },
});
