// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { IDENTITY_AFFINE, applyAffine, composeAffine, scaleAffine, translateAffine } from '../src/affine.ts';

test('the identity transform leaves a point where it is', () => {
    expect(applyAffine(IDENTITY_AFFINE, { x: 3, y: -4 })).toEqual({ x: 3, y: -4 });
});

test('translate and scale follow SVG operand order', () => {
    const moved = applyAffine(translateAffine(1, 1), { x: 1, y: 2 });
    expect(moved).toEqual({ x: 2, y: 3 });

    const scaled = applyAffine(scaleAffine(2, 3), { x: 1, y: 2 });
    expect(scaled).toEqual({ x: 2, y: 6 });
});

test('composing applies the inner transform first', () => {
    // A scaled matrix wrapping a shift, which is how nested group transforms read.
    const group = { a: 2, b: 0, c: 0, d: 3, e: -10, f: -20 };
    const shift = translateAffine(0.5, -1);
    const combined = composeAffine(group, shift);

    // The shift runs first: x' = 2(x + 0.5) - 10, y' = 3(y - 1) - 20.
    expect(applyAffine(combined, { x: 1, y: 2 })).toEqual({ x: -7, y: -17 });

    // Reversing the order gives a different point, so the test is not order-blind.
    expect(applyAffine(composeAffine(shift, group), { x: 1, y: 2 })).toEqual({ x: -7.5, y: -15 });
});
