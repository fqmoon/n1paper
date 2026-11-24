// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/** A point in whatever space the caller works in; the package never names a host space. */
export interface Vec2 {
    readonly x: number;
    readonly y: number;
}

/**
 * A 2D affine transform in SVG's operand order:
 * `x' = a·x + c·y + e`, `y' = b·x + d·y + f`.
 */
export interface Affine {
    readonly a: number;
    readonly b: number;
    readonly c: number;
    readonly d: number;
    readonly e: number;
    readonly f: number;
}

export const IDENTITY_AFFINE: Affine = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

export function applyAffine(transform: Affine, point: Vec2): Vec2 {
    return {
        x: transform.a * point.x + transform.c * point.y + transform.e,
        y: transform.b * point.x + transform.d * point.y + transform.f,
    };
}

/**
 * Builds the transform that applies `inner` first and `outer` second, so nested
 * group transforms compose in document order: `composeAffine(child, parent)`.
 */
export function composeAffine(outer: Affine, inner: Affine): Affine {
    return {
        a: outer.a * inner.a + outer.c * inner.b,
        b: outer.b * inner.a + outer.d * inner.b,
        c: outer.a * inner.c + outer.c * inner.d,
        d: outer.b * inner.c + outer.d * inner.d,
        e: outer.a * inner.e + outer.c * inner.f + outer.e,
        f: outer.b * inner.e + outer.d * inner.f + outer.f,
    };
}

export function translateAffine(x: number, y: number): Affine {
    return { a: 1, b: 0, c: 0, d: 1, e: x, f: y };
}

export function scaleAffine(x: number, y: number = x): Affine {
    return { a: x, b: 0, c: 0, d: y, e: 0, f: 0 };
}
