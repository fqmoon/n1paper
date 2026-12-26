// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      './packages/app/vitest.config.mjs',
      './packages/app/vitest.node.config.mjs',
      './packages/app/vitest.pwa.config.mjs',
      './packages/sdk/vitest.config.mjs',
      './packages/sdk/vitest.node.config.mjs',
      './packages/svg-stroke/vitest.node.config.mjs',
    ],
    reporters: ['minimal'],
  },
});
