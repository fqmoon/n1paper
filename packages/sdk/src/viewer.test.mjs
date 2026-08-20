// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { Viewer } from './viewer.js';

test('Viewer.isEqual 仅在完整视图状态相等时返回 true', () => {
    const first = new Viewer();
    const second = new Viewer();

    expect(Viewer.isEqual(first, second)).toBe(true);

    for (const [key, value] of [['left', 1], ['top', -1], ['zoom', 2]]) {
        second.copyFrom(first);
        second[key] = value;
        expect(Viewer.isEqual(first, second)).toBe(false);
    }
});
