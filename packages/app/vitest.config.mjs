// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { defineConfig } from 'vitest/config';

export default defineConfig({
  optimizeDeps: {
    include: ['react/jsx-dev-runtime'],
  },
  test: {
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
