// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        name: 'svg-stroke-node',
        include: ['test/**/*.test.mjs'],
    },
});
