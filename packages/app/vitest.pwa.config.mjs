// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { defineConfig } from 'vitest/config';

// The offline shell only exists in a production build served over HTTP, so these
// checks run as node tests driving a real browser instead of the dev-server
// browser project. They need a browser that can complete App startup (WebGPU
// available: local Chrome or N1PAPER_PW_ENDPOINT); the assertions target the
// service worker and the cache, not rendered pixels.
export default defineConfig({
    test: {
        name: 'app-pwa',
        include: ['scripts/pwa-runtime.e2e.mjs'],
        maxWorkers: 1,
        testTimeout: 120_000,
        hookTimeout: 120_000,
    },
});
