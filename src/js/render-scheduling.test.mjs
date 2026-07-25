// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { describe, expect, test } from 'vitest';
import { shouldRequestRenderForStroke } from './render-scheduling.js';

describe('shouldRequestRenderForStroke', () => {
    test('always schedules a frame for a drawing brush preview', () => {
        const layer = { getNeedsRedraw: () => false };

        expect(shouldRequestRenderForStroke({ type: 'brush' }, layer)).toBe(true);
    });

    test('skips an empty eraser operation', () => {
        const layer = { getNeedsRedraw: () => false };

        expect(shouldRequestRenderForStroke({ type: 'eraser' }, layer)).toBe(false);
    });

    test('schedules an eraser operation that changed renderable history', () => {
        const layer = { getNeedsRedraw: () => true };

        expect(shouldRequestRenderForStroke({ type: 'eraser' }, layer)).toBe(true);
    });
});
