// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { detectCanvasPresentCapabilities, selectCanvasPresent } from './canvas-present.ts';

const LAYER_FORMAT = 'rgba16float';

const DIRECT_CAPABILITIES = {
    halfFloatCanvasSupported: true,
    halfFloatCanvasPreservesAlpha: true,
};

test('detects half-float canvas compatibility outside WebKit and Gecko', () => {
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
        expect(detectCanvasPresentCapabilities(signals)).toEqual(DIRECT_CAPABILITIES);
    }
});

test('detects WebKit alpha incompatibility, including iOS browsers and desktop-mode iPad', () => {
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
        expect(detectCanvasPresentCapabilities(signals)).toEqual({
            halfFloatCanvasSupported: true,
            halfFloatCanvasPreservesAlpha: false,
        });
    }
});

test('detects Gecko half-float canvas rejection on desktop and Android Firefox', () => {
    const gecko = [{
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:141.0) Gecko/20100101 Firefox/141.0',
        platform: 'Win32',
        maxTouchPoints: 0,
    }, {
        userAgent: 'Mozilla/5.0 (Android 14; Mobile; rv:141.0) Gecko/141.0 Firefox/141.0',
        platform: 'Linux armv8l',
        maxTouchPoints: 5,
    }];
    for (const signals of gecko) {
        expect(detectCanvasPresentCapabilities(signals)).toEqual({
            halfFloatCanvasSupported: false,
            halfFloatCanvasPreservesAlpha: false,
        });
    }
});

test('keeps the half-float canvas copy when the capabilities allow it', () => {
    let preferredReads = 0;
    const gpu = {
        getPreferredCanvasFormat() {
            preferredReads += 1;
            return 'bgra8unorm';
        },
    };
    expect(selectCanvasPresent(LAYER_FORMAT, gpu, DIRECT_CAPABILITIES)).toEqual({
        quantize: false,
        format: LAYER_FORMAT,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_DST,
    });
    expect(preferredReads).toBe(0);
});

test('selects an 8-bit quantized canvas when any half-float capability is missing', () => {
    const gpu = { getPreferredCanvasFormat: () => 'bgra8unorm' };
    for (const capabilities of [{
        halfFloatCanvasSupported: true,
        halfFloatCanvasPreservesAlpha: false,
    }, {
        halfFloatCanvasSupported: false,
        halfFloatCanvasPreservesAlpha: false,
    }, {
        halfFloatCanvasSupported: false,
        halfFloatCanvasPreservesAlpha: true,
    }]) {
        expect(selectCanvasPresent(LAYER_FORMAT, gpu, capabilities)).toEqual({
            quantize: true,
            format: 'bgra8unorm',
            usage: GPUTextureUsage.RENDER_ATTACHMENT,
        });
    }
});
