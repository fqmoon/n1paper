// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { applyAffine, IDENTITY_AFFINE } from './affine.ts';
import type { Affine, Vec2 } from './affine.ts';
import type { PathSegment, Subpath } from './svg-path.ts';

/**
 * Beyond this depth the input is pathological: flatness shrinks by 4 per level,
 * so 16 levels cover a ratio of 4^16 ≈ 4.3e9 between curve size and tolerance.
 * Stopping keeps the call bounded when a caller asks for something absurd.
 */
export const MAX_SUBDIVISION_DEPTH = 16;

export interface FlattenOptions {
    /** Largest allowed distance, in output space, between a chord and the curve. */
    readonly tolerance: number;
    /** Input-to-output transform; identity when omitted. */
    readonly transform?: Affine;
}

export interface FlattenedSubpath {
    readonly points: readonly Vec2[];
    readonly closed: boolean;
}

function samePoint(a: Vec2, b: Vec2): boolean {
    return a.x === b.x && a.y === b.y;
}

/**
 * Why the plain maximum is used below, and not a shrunken estimate: distance to
 * the chord segment is measured with the projection clamped, so the set of
 * points within `d` of the chord is a stadium, which is convex. If both control
 * points sit within `d`, the whole control hull does too, and the curve with it.
 * That makes `d` a guaranteed bound rather than an estimate. A curve that is
 * collinear with its chord but overshoots past the endpoints is caught here,
 * because its control points fall outside the segment.
 */
function distanceToChord(point: Vec2, from: Vec2, to: Vec2): number {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared === 0) return Math.hypot(point.x - from.x, point.y - from.y);
    const projection = ((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSquared;
    const clamped = Math.max(0, Math.min(1, projection));
    return Math.hypot(point.x - (from.x + clamped * dx), point.y - (from.y + clamped * dy));
}

function midpoint(a: Vec2, b: Vec2): Vec2 {
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function emitCubic(
    from: Vec2,
    c1: Vec2,
    c2: Vec2,
    to: Vec2,
    tolerance: number,
    points: Vec2[],
    depth: number,
): void {
    const flatness = Math.max(distanceToChord(c1, from, to), distanceToChord(c2, from, to));
    if (flatness <= tolerance || depth >= MAX_SUBDIVISION_DEPTH) {
        points.push(to);
        return;
    }

    const c01 = midpoint(from, c1);
    const c12 = midpoint(c1, c2);
    const c23 = midpoint(c2, to);
    const c012 = midpoint(c01, c12);
    const c123 = midpoint(c12, c23);
    const c0123 = midpoint(c012, c123);

    emitCubic(from, c01, c012, c0123, tolerance, points, depth + 1);
    emitCubic(c0123, c123, c23, to, tolerance, points, depth + 1);
}

function validateTolerance(tolerance: number): void {
    if (!Number.isFinite(tolerance) || tolerance <= 0) {
        throw new RangeError(`tolerance must be a finite positive number, received ${tolerance}`);
    }
}

function mapPoint(point: Vec2, transform: Affine): Vec2 {
    return transform === IDENTITY_AFFINE ? point : applyAffine(transform, point);
}

function mapSegment(segment: PathSegment, transform: Affine): PathSegment {
    if (transform === IDENTITY_AFFINE) return segment;
    if (segment.kind === 'line') {
        return { kind: 'line', from: applyAffine(transform, segment.from), to: applyAffine(transform, segment.to) };
    }
    return {
        kind: 'cubic',
        from: applyAffine(transform, segment.from),
        c1: applyAffine(transform, segment.c1),
        c2: applyAffine(transform, segment.c2),
        to: applyAffine(transform, segment.to),
    };
}

/**
 * Turns one connected run into a point sequence whose chords stay within the
 * tolerance of the original curve. The tolerance is measured after the
 * transform, so it means what the output actually looks like.
 */
export function flattenSubpath(subpath: Subpath, options: FlattenOptions): FlattenedSubpath {
    validateTolerance(options.tolerance);
    const transform = options.transform ?? IDENTITY_AFFINE;

    const points: Vec2[] = [mapPoint(subpath.start, transform)];
    for (const original of subpath.segments) {
        const segment = mapSegment(original, transform);
        if (segment.kind === 'line') {
            if (!samePoint(segment.from, segment.to)) points.push(segment.to);
            continue;
        }
        emitCubic(segment.from, segment.c1, segment.c2, segment.to, options.tolerance, points, 0);
    }

    if (subpath.closed && points.length > 1 && !samePoint(points[points.length - 1], points[0])) {
        points.push(points[0]);
    }
    return { points, closed: subpath.closed };
}

export function flattenSubpaths(subpaths: readonly Subpath[], options: FlattenOptions): FlattenedSubpath[] {
    validateTolerance(options.tolerance);
    return subpaths.map((subpath) => flattenSubpath(subpath, options));
}
