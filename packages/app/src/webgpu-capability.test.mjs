// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { test } from 'vitest';
import { probeWebGpuCapability } from '../../sdk/src/test-support/webgpu-capability.mjs';

// 每个 browser session 必须无条件执行一次。不得跳过，也不得作为其他 GPU
// 测试的 skip 开关。
test('App browser session 具备项目所需的 WebGPU 能力', async () => {
    await probeWebGpuCapability();
});
