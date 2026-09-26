// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { describe, expect, test } from 'vitest';
import { shouldRequestRenderForStroke } from './render-scheduling.ts';

describe('shouldRequestRenderForStroke', () => {
    test('always schedules a frame for a drawing brush preview', () => {
        const layer = { _isFullRebuildDirty: () => false };

        expect(shouldRequestRenderForStroke({ type: 'brush' }, layer)).toBe(true);
    });

    test('skips an empty eraser operation', () => {
        const layer = { _isFullRebuildDirty: () => false };

        expect(shouldRequestRenderForStroke({ type: 'eraser' }, layer)).toBe(false);
    });

    test('schedules an eraser operation that changed renderable history', () => {
        const layer = { _isFullRebuildDirty: () => true };

        expect(shouldRequestRenderForStroke({ type: 'eraser' }, layer)).toBe(true);
    });
});
