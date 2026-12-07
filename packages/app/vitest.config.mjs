// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { createRequire } from 'node:module';

import { defineConfig } from 'vitest/config';
import { browserProvider } from '../../vitest-browser-provider.mjs';

// The App reads its version pair from build-time constants; the browser test run
// replaces them the same way the build does, so the components under test see
// the values they ship with rather than an undefined identifier.
const require = createRequire(import.meta.url);
const appVersion = require('n1paper-app/package.json').version;
const sdkVersion = require('n1paper/package.json').version;

export default defineConfig({
  define: {
    __N1PAPER_APP_VERSION__: JSON.stringify(appVersion),
    __N1PAPER_SDK_VERSION__: JSON.stringify(sdkVersion),
  },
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
