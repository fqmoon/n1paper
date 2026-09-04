// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { defineConfig } from 'vitest/config';
import { fileURLToPath, URL } from 'node:url';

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
    browser: {
      api: {
        port: 9001,
      },
      enabled: true,
      name: 'chromium',
      provider: 'preview',
    },
  },
});
