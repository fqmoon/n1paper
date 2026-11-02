// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { needsQuantizedCanvasPresent, selectCanvasPresent } from './canvas-present.ts';

const LAYER_FORMAT = 'rgba16float';

test('keeps the half-float canvas outside WebKit', () => {
    let preferredReads = 0;
    const gpu = {
        getPreferredCanvasFormat() {
            preferredReads += 1;
            return 'bgra8unorm';
        },
    };
    for (const signals of [undefined, {}, {
        userAgent: 'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
        platform: 'Win32',
        maxTouchPoints: 0,
    }, {
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        platform: 'MacIntel',
        maxTouchPoints: 0,
    }, {
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0',
    }]) {
        expect(needsQuantizedCanvasPresent(signals)).toBe(false);
        expect(selectCanvasPresent(LAYER_FORMAT, gpu, signals)).toEqual({
            quantize: false,
            format: LAYER_FORMAT,
            usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_DST,
        });
    }
    expect(preferredReads).toBe(0);
});

test('selects an 8-bit canvas for WebKit, including iOS browsers and desktop-mode iPad', () => {
    const gpu = { getPreferredCanvasFormat: () => 'bgra8unorm' };
    const webkit = [{
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/119.0.6045.109 Mobile/15E148 Safari/604.1',
        platform: 'iPhone',
        maxTouchPoints: 5,
    }, {
        userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/120.0 Mobile/15E148 Safari/605.1.15',
        platform: 'iPad',
    }, {
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/119.0.6045.109 Safari/604.1',
        platform: 'MacIntel',
        maxTouchPoints: 5,
    }, {
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
        platform: 'MacIntel',
        maxTouchPoints: 0,
    }];
    for (const signals of webkit) {
        expect(needsQuantizedCanvasPresent(signals)).toBe(true);
        expect(selectCanvasPresent(LAYER_FORMAT, gpu, signals)).toEqual({
            quantize: true,
            format: 'bgra8unorm',
            usage: GPUTextureUsage.RENDER_ATTACHMENT,
        });
    }
});
