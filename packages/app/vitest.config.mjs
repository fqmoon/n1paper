// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { defineConfig } from 'vitest/config';
import { browserProvider } from '../../vitest-browser-provider.mjs';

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
    // scripts/ holds build-time node checks; they run in the app-node project.
    exclude: ['**/node_modules/**', '**/dist/**', 'scripts/**'],
    maxWorkers: 1,
    api: {
      port: 9000,
    },
    browser: {
      enabled: true,
      headless: process.env.N1PAPER_BROWSER_PROVIDER !== 'preview',
      instances: [{ browser: 'chromium' }],
      provider: browserProvider(),
    },
  },
});
