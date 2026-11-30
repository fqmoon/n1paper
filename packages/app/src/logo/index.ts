// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { LOGO_STROKES } from './logo-strokes';

export { LOGO_STROKES } from './logo-strokes';
export type { LogoStrokePoint } from './logo-strokes';

/** One stroke sample, in the shape the SDK's replay input expects. */
export interface StrokeSample {
    readonly x: number;
    readonly y: number;
    readonly radius: number;
}

/** What replaying needs from a Paper; tests pass a recorder instead of a runtime. */
export interface StrokeSink {
    beginStroke(sample: StrokeSample): void;
    addStrokePoint(sample: StrokeSample): void;
    endStroke(): void;
}

/**
 * Replays any point runs into a Paper, one stroke per run. The first point of a
 * run opens its stroke; the rest are appended.
 */
export function replayStrokes(strokes: readonly (readonly StrokeSample[])[], target: StrokeSink): void {
    for (const stroke of strokes) {
        const [first, ...rest] = stroke;
        if (!first) continue;
        target.beginStroke(first);
        for (const point of rest) target.addStrokePoint(point);
        target.endStroke();
    }
}

/**
 * Draws the Logo into the active Layer as ordinary strokes: they can be erased,
 * selected and undone one at a time like anything else the user drew.
 *
 * The data is already in world space (viewport-width normalized, Y up), which is
 * also view space while the viewer is at its default position. A new Paper is
 * exactly that state, so no conversion happens here.
 */
export function replayLogoStrokes(target: StrokeSink): void {
    replayStrokes(LOGO_STROKES, target);
}

/** What drawing across Layers needs from a Paper; tests pass a recorder instead. */
export interface LayeredStrokeSink<Layer> extends StrokeSink {
    readonly layers: {
        readonly items: readonly Layer[];
        readonly active: Layer;
        activate(layer: Layer): void;
    };
}

/**
 * Draws the same Logo into each listed Layer, then returns to the Layer that was
 * active on entry.
 *
 * The strokes are committed per Layer, so each one renders them with its own
 * Shader: the ghost pen adds its shadow, the rainbow paints the band, and both
 * stay editable, erasable and undoable on their own Layer.
 */
export function replayLogoAcrossLayers<Layer>(
    target: LayeredStrokeSink<Layer>,
    layerIndices: readonly number[],
): void {
    const restore = target.layers.active;
    try {
        for (const index of layerIndices) {
            const layer = target.layers.items[index];
            if (!layer) throw new RangeError(`Logo Layer index ${index} is out of range`);
            target.layers.activate(layer);
            replayLogoStrokes(target);
        }
    } finally {
        target.layers.activate(restore);
    }
}
