// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { IDENTITY_AFFINE } from './affine.ts';
import type { Affine, Vec2 } from './affine.ts';
import { flattenSubpaths } from './flatten.ts';
import type { FlattenOptions } from './flatten.ts';
import { parseSvgPath } from './svg-path.ts';

/** A sampled point: position in output space plus the radius the width implies. */
export interface StrokePoint {
    readonly x: number;
    readonly y: number;
    readonly radius: number;
}

/** Geometry and width only. This is not the host's stroke object and carries no lifecycle. */
export interface Stroke {
    readonly points: readonly StrokePoint[];
}

/** What a width function may read while a stroke is sampled. */
export interface WidthContext {
    /** Distance travelled along this stroke, in output space, up to this point. */
    readonly arcLength: number;
    /**
     * How far along the stroke this point sits, from 0 at the first point to 1
     * at the last, measured by arc length so uneven sampling cannot skew it.
     * A stroke with no length reports 0 everywhere.
     */
    readonly progress: number;
    /** Index of the point within its stroke. */
    readonly index: number;
    /** Index of the stroke within the result. */
    readonly strokeIndex: number;
}

/**
 * Full stroke width in the path's own input units, as an SVG `stroke-width`
 * states it: the width of the ink, not the radius. A number applies to every
 * point; a function may vary it along the stroke.
 */
export type StrokeWidth = number | ((context: WidthContext) => number);

export interface SvgToStrokesOptions extends FlattenOptions {
    readonly width: StrokeWidth;
}

/**
 * A width stated as `[progress, width]` stops, interpolated linearly between
 * them and held constant outside the first and last. Progress runs 0 to 1 along
 * a stroke, so a stop is a fraction of the stroke rather than a distance.
 */
export type WidthStop = readonly [progress: number, width: number];

/**
 * Builds a width from progress/width stops. Two stops are a plain ramp; three
 * can make a stroke that thickens and then thins, which is what a mark with a
 * pressed entry and a tapered exit needs. Widths are ink widths in input units.
 */
export function piecewiseWidth(stops: readonly WidthStop[]): StrokeWidth {
    if (!Array.isArray(stops) || stops.length < 2) {
        throw new RangeError('piecewiseWidth needs at least two stops');
    }
    let previous = Number.NEGATIVE_INFINITY;
    for (const stop of stops) {
        const [progress, width] = stop;
        if (!Number.isFinite(progress) || !Number.isFinite(width) || width < 0) {
            throw new RangeError(`width stops need a finite progress and a finite non-negative width, received ${stop}`);
        }
        if (progress < previous) {
            throw new RangeError(`width stops must be ordered by progress, received ${progress} after ${previous}`);
        }
        previous = progress;
    }

    return ({ progress }) => {
        if (progress <= stops[0][0]) return stops[0][1];
        for (let index = 1; index < stops.length; index += 1) {
            const [to, toWidth] = stops[index];
            if (progress <= to) {
                const [from, fromWidth] = stops[index - 1];
                const span = to - from;
                const ratio = span > 0 ? (progress - from) / span : 1;
                return fromWidth + (toWidth - fromWidth) * ratio;
            }
        }
        return stops[stops.length - 1][1];
    };
}

/** Points closer than this are treated as the same point. */
const MIN_POINT_DISTANCE = 1e-12;

/**
 * The factor that turns an input-space width into an output-space radius.
 *
 * Width is a scalar in the path's own coordinates, so an affine only maps it
 * faithfully when it has a single scale factor. `sqrt(|det|)` is the
 * area-equivalent scale, which equals that factor for uniform and rotated
 * uniform transforms and stays a defined, conservative choice otherwise.
 */
export function widthScale(transform: Affine = IDENTITY_AFFINE): number {
    const scale = Math.sqrt(Math.abs(transform.a * transform.d - transform.b * transform.c));
    if (!Number.isFinite(scale) || scale <= 0) {
        throw new RangeError('transform must not collapse the plane: an output width needs a positive area scale');
    }
    return scale;
}

function samePoint(a: Vec2, b: Vec2): boolean {
    return Math.hypot(a.x - b.x, a.y - b.y) <= MIN_POINT_DISTANCE;
}

/**
 * Resolves the width at one point and returns the radius it implies: a radius
 * is half the ink width, mapped into output space.
 */
function radiusAt(
    source: StrokeWidth,
    scale: number,
    arcLength: number,
    progress: number,
    index: number,
    strokeIndex: number,
): number {
    const width = typeof source === 'number'
        ? source
        : source({ arcLength, progress, index, strokeIndex });
    if (!Number.isFinite(width) || width < 0) {
        throw new RangeError(`width must be a finite non-negative number, received ${width}`);
    }
    return width / 2 * scale;
}

/**
 * Samples path position and width into strokes: one stroke per connected
 * subpath, each point carrying the radius its width implies. Style is
 * deliberately not read from the path.
 */
export function svgPathToStrokes(pathData: string, options: SvgToStrokesOptions): Stroke[] {
    const { width: widthSource } = options;
    if (widthSource === undefined || widthSource === null) {
        throw new TypeError('width is required: state the stroke width in input units');
    }
    const scale = widthScale(options.transform);
    const flattened = flattenSubpaths(parseSvgPath(pathData), options);

    const strokes: Stroke[] = [];
    for (const [strokeIndex, subpath] of flattened.entries()) {
        // Positions and distances first: a width that varies along the stroke
        // needs the whole length before it can state any one radius.
        const positions: Vec2[] = [];
        const arcLengths: number[] = [];
        let arcLength = 0;
        for (const point of subpath.points) {
            const previous = positions[positions.length - 1];
            if (previous && samePoint(previous, point)) continue;
            if (previous) arcLength += Math.hypot(point.x - previous.x, point.y - previous.y);
            positions.push(point);
            arcLengths.push(arcLength);
        }
        if (positions.length === 0) continue;

        const total = arcLength;
        const points: StrokePoint[] = positions.map((point, index) => ({
            x: point.x,
            y: point.y,
            radius: radiusAt(
                widthSource,
                scale,
                arcLengths[index],
                total > 0 ? arcLengths[index] / total : 0,
                index,
                strokeIndex,
            ),
        }));
        strokes.push({ points });
    }
    return strokes;
}
