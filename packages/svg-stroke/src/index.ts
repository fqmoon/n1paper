// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

export type { Affine, Vec2 } from './affine.ts';
export { IDENTITY_AFFINE, applyAffine, composeAffine, scaleAffine, translateAffine } from './affine.ts';

export type { CubicSegment, LineSegment, PathSegment, Subpath } from './svg-path.ts';
export { SvgPathSyntaxError, parseSvgPath } from './svg-path.ts';

export type { FlattenOptions, FlattenedSubpath } from './flatten.ts';
export { MAX_SUBDIVISION_DEPTH, flattenSubpath, flattenSubpaths } from './flatten.ts';

export type { Stroke, StrokePoint, StrokeWidth, SvgToStrokesOptions, WidthContext, WidthStop } from './strokes.ts';
export { piecewiseWidth, svgPathToStrokes, widthScale } from './strokes.ts';
