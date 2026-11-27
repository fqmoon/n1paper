// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { defineConfig } from 'vitest/config';

// Build-time checks: the reference document, the generator and the committed
// Logo data. No browser and no GPU are involved, so this runs anywhere.
export default defineConfig({
    test: {
        name: 'app-node',
        include: ['scripts/**/*.test.mjs'],
    },
});
