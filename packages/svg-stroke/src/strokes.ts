// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { Vec2 } from './affine.ts';
import { flattenSubpaths } from './flatten.ts';
import type { FlattenOptions } from './flatten.ts';
import { parseSvgPath } from './svg-path.ts';

/** A sampled point: position in output space plus the radius the caller chose. */
export interface StrokePoint {
    readonly x: number;
    readonly y: number;
    readonly radius: number;
}

/** Geometry only. This is not the host's stroke object and carries no lifecycle. */
export interface Stroke {
    readonly points: readonly StrokePoint[];
}

export interface RadiusContext {
    /** Distance travelled along this stroke, in output space, up to this point. */
    readonly arcLength: number;
    /** Index of the point within its stroke. */
    readonly index: number;
    /** Index of the stroke within the result. */
    readonly strokeIndex: number;
}

export type RadiusSource = number | ((context: RadiusContext) => number);

export interface SvgToStrokesOptions extends FlattenOptions {
    /** Radius source; defaults to 0 so callers must usually state it. */
    readonly radius?: RadiusSource;
}

/** Points closer than this are treated as the same point. */
const MIN_POINT_DISTANCE = 1e-12;

function samePoint(a: Vec2, b: Vec2): boolean {
    return Math.hypot(a.x - b.x, a.y - b.y) <= MIN_POINT_DISTANCE;
}

function radiusAt(
    source: RadiusSource,
    arcLength: number,
    index: number,
    strokeIndex: number,
): number {
    const radius = typeof source === 'number'
        ? source
        : source({ arcLength, index, strokeIndex });
    if (!Number.isFinite(radius) || radius < 0) {
        throw new RangeError(`radius must be a finite non-negative number, received ${radius}`);
    }
    return radius;
}

/**
 * Samples path position data into strokes: one stroke per connected subpath,
 * each point carrying its radius. Style is deliberately not read from the path.
 */
export function svgPathToStrokes(pathData: string, options: SvgToStrokesOptions): Stroke[] {
    const radiusSource = options.radius ?? 0;
    const flattened = flattenSubpaths(parseSvgPath(pathData), options);

    const strokes: Stroke[] = [];
    for (const [strokeIndex, subpath] of flattened.entries()) {
        const points: StrokePoint[] = [];
        let arcLength = 0;
        for (const point of subpath.points) {
            const previous = points[points.length - 1];
            if (previous && samePoint(previous, point)) continue;
            if (previous) arcLength += Math.hypot(point.x - previous.x, point.y - previous.y);
            points.push({
                x: point.x,
                y: point.y,
                radius: radiusAt(radiusSource, arcLength, points.length, strokeIndex),
            });
        }
        if (points.length > 0) strokes.push({ points });
    }
    return strokes;
}
