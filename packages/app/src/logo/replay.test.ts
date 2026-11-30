// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';

import { LOGO_STROKES, replayLogoAcrossLayers, replayLogoStrokes, type StrokeSample } from './index';

function recorder() {
    const events: string[] = [];
    const points: StrokeSample[] = [];
    const strokeStarts: StrokeSample[] = [];
    const sink = {
        beginStroke(sample: StrokeSample) {
            events.push('begin');
            strokeStarts.push(sample);
        },
        addStrokePoint(sample: StrokeSample) {
            events.push('point');
            points.push(sample);
        },
        endStroke() {
            events.push('end');
        },
    };
    return { events, points, strokeStarts, sink };
}

test('one begin/end pair per stroke, first point included', () => {
    const { events, strokeStarts, sink } = recorder();
    replayLogoStrokes(sink);

    expect(events.filter((event) => event === 'begin')).toHaveLength(LOGO_STROKES.length);
    expect(events.filter((event) => event === 'end')).toHaveLength(LOGO_STROKES.length);
    expect(events[0]).toBe('begin');
    expect(events.at(-1)).toBe('end');
    expect(strokeStarts.map((sample) => sample)).toEqual(LOGO_STROKES.map((stroke) => stroke[0]));
});

test('every sampled point reaches the runtime exactly once, unchanged', () => {
    const { events, points, sink } = recorder();
    replayLogoStrokes(sink);

    // The first point of each stroke opens it, so only the rest are appended.
    const expected = LOGO_STROKES.flatMap((stroke) => stroke.slice(1));
    expect(points).toHaveLength(expected.length);
    expect(points).toEqual(expected);
    expect(events.filter((event) => event === 'point')).toHaveLength(expected.length);
});

test('the replay issues no coordinate conversion of its own', () => {
    const { strokeStarts, sink } = recorder();
    replayLogoStrokes(sink);
    // World space and view space coincide on a fresh Paper; a conversion here
    // would move the opening points away from the committed data.
    expect(strokeStarts).toEqual(LOGO_STROKES.map((stroke) => stroke[0]));
});

test('draws the Logo into every listed Layer and restores the Layer active on entry', () => {
    const layers = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    let active = layers[0];
    const order: string[] = [];
    const strokes: string[] = [];
    const sink = {
        layers: {
            items: layers,
            get active() {
                return active;
            },
            activate(layer: (typeof layers)[number]) {
                active = layer;
                order.push(layer.id);
            },
        },
        beginStroke() {
            strokes.push(`${active.id}:begin`);
        },
        addStrokePoint() {},
        endStroke() {
            strokes.push(`${active.id}:end`);
        },
    };

    replayLogoAcrossLayers(sink, [1, 2]);

    // One stroke set per Layer, in the given order, then back to the entry Layer.
    expect(order).toEqual(['b', 'c', 'a']);
    expect(strokes.filter((event) => event.endsWith(':begin'))).toEqual(
        ['b', 'c'].flatMap((id) => Array.from({ length: LOGO_STROKES.length }, () => `${id}:begin`)),
    );
    expect(sink.layers.active).toBe(layers[0]);
});

test('restores the entry Layer even when a Layer index is out of range', () => {
    const layers = [{ id: 'a' }, { id: 'b' }];
    let active = layers[0];
    const sink = {
        layers: {
            items: layers,
            get active() {
                return active;
            },
            activate(layer: (typeof layers)[number]) {
                active = layer;
            },
        },
        beginStroke() {},
        addStrokePoint() {},
        endStroke() {},
    };

    expect(() => replayLogoAcrossLayers(sink, [1, 9])).toThrow(RangeError);
    expect(active).toBe(layers[0]);
});
