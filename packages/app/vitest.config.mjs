// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': new URL('./src', import.meta.url).pathname,
    },
  },
  optimizeDeps: {
    include: ['react/jsx-dev-runtime'],
  },
  test: {
    name: 'app-browser',
    maxWorkers: 1,
    browser: {
      api: {
        port: 9000,
      },
      enabled: true,
      name: 'chromium',
      provider: 'preview',
    },
  },
});
