// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { defineWorkspace } from 'vitest/config';

export default defineWorkspace([
  './packages/app/vitest.config.mjs',
  './packages/sdk/vitest.config.mjs',
  './packages/sdk/vitest.node.config.mjs',
]);
