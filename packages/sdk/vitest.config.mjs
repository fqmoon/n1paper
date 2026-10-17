// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { defineConfig } from 'vitest/config';
import { fileURLToPath, URL } from 'node:url';
import { browserProvider } from '../../vitest-browser-provider.mjs';

export default defineConfig({
  resolve: {
    alias: {
      '#n1paper-core': fileURLToPath(new URL('./src/test-support/wasm-core.js', import.meta.url)),
    },
  },
  test: {
    name: 'sdk-browser',
    maxWorkers: 1,
    include: ['src/**/*.test.mjs'],
    api: {
      port: 9001,
    },
    browser: {
      enabled: true,
      headless: process.env.N1PAPER_BROWSER_PROVIDER !== 'preview',
      instances: [{ browser: 'chromium' }],
      provider: browserProvider(),
    },
  },
});
