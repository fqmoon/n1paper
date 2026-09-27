// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { preview } from '@vitest/browser-preview';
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
    api: {
      port: 9001,
    },
    browser: {
      enabled: true,
      instances: [{ browser: 'chromium' }],
      provider: preview(),
    },
  },
});
