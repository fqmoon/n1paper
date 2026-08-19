// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { defineConfig } from 'vite';

export default defineConfig(({ command }) => ({
  resolve: command === 'serve' ? {
    alias: [{
      find: /^n1paper$/,
      replacement: new URL('../sdk/src/index.js', import.meta.url).pathname,
    }],
  } : undefined,
  server: {
    port: 8080,
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
}));
