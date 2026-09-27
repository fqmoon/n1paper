// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { SHADER_API_VERSION } from 'n1paper';

import {
    BREATHING_SHADER_TEMPLATE_UUID,
    DEFAULT_SHADER_TEMPLATE_UUID,
} from './shader-template';
import { SYSTEM_SHADER_TEMPLATES } from './system-shader-templates';

const BREATHING_PERIOD_US = 3_000_000n;

type TimestampPair = readonly [low: number, high: number];

function referenceTimestampModulo([low, high]: TimestampPair): number {
    const timestamp = (BigInt(high >>> 0) << 32n) + BigInt(low >>> 0);
    return Number(timestamp % BREATHING_PERIOD_US);
}

test('registers the default and breathing system templates in order', () => {
    expect(SYSTEM_SHADER_TEMPLATES.map(({ uuid, name, shaderApiVersion }) => ({ uuid, name, shaderApiVersion })))
        .toEqual([
            { uuid: DEFAULT_SHADER_TEMPLATE_UUID, name: '默认笔刷', shaderApiVersion: SHADER_API_VERSION },
            { uuid: BREATHING_SHADER_TEMPLATE_UUID, name: '呼吸', shaderApiVersion: SHADER_API_VERSION },
        ]);

    const breathingSource = SYSTEM_SHADER_TEMPLATES[1].shaderSource;
    expect(breathingSource.split('\n').slice(0, 3)).toEqual([
        '// @n1paper animation on',
        '// SPDX-License-Identifier: MIT',
        '// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)',
    ]);
    expect(breathingSource).toContain(
        'return vec4f(color.rgb, color.a * coverage * breathing_opacity());',
    );
    expect(breathingSource).toContain('let color = n1_layer_color();');
    expect(breathingSource).toContain('0.5 * fwidth(min_distance)');
    expect(breathingSource).toContain('clamp(0.5 - min_distance / (2.0 * aa_width), 0.0, 1.0)');
    expect(breathingSource).not.toContain('smoothstep(');
    expect(breathingSource).not.toContain('point.color');
    expect(breathingSource).not.toContain('first.color');
    expect(breathingSource).toContain(
        '0.65 + 0.35 * sin(6.28318530717958647692 * phase - 1.57079632679489661923),\n        0.3,\n        1.0);',
    );
    expect(breathingSource).toContain('distance - point.radius');
    expect(breathingSource).toContain('let radius = mix(first.radius, second.radius, k);');
    for (const field of ['pressure', 'viewportSpeed', 'tilt', 'orientation']) {
        expect(breathingSource).not.toContain(`.${field}`);
    }
});

test('the full timestamp remains continuous when the low word wraps', () => {
    const high = 0x12345678;
    const beforeWrap: TimestampPair = [0xffff_ffff, high];
    const afterWrap: TimestampPair = [0, high + 1];

    expect(referenceTimestampModulo(afterWrap))
        .toBe((referenceTimestampModulo(beforeWrap) + 1) % Number(BREATHING_PERIOD_US));
    expect(referenceTimestampModulo([0, high])).not.toBe(referenceTimestampModulo([0, 0]));
});
