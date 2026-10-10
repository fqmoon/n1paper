// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { scanShaderParameters, shaderPipelineKey, SHADER_API_VERSION } from './shader-abi.ts';

const block = (body) => `// @n1paper param begin\n${body}\n// @n1paper param end`;

test('registered parameters share defaults and canonical f32 values', () => {
    expect(scanShaderParameters('').parameters).toEqual({
        n1_animation_continuous: false, n1_animation_layer_switch_time: 0,
    });
    for (const source of [
        block('// n1_animation_continuous 1\n// n1_animation_layer_switch_time 0.3'),
        block('// n1_animation_layer_switch_time 3e-1\n// n1_animation_continuous 1').replaceAll('\n', '\r\n'),
    ]) {
        const result = scanShaderParameters(source);
        expect(result.diagnostics).toEqual([]);
        expect(result.warnings).toEqual([]);
        expect(result.parameters).toEqual({
            n1_animation_continuous: true, n1_animation_layer_switch_time: Math.fround(0.3),
        });
        expect(Object.isFrozen(result.parameters)).toBe(true);
    }
    expect(scanShaderParameters(block('// n1_animation_layer_switch_time 0')).parameters.n1_animation_layer_switch_time).toBe(0);
});

test('unknown and obsolete parameters warn without disabling known declarations', () => {
    expect(scanShaderParameters(block('// ggg 11')).warnings).toEqual([
        { kind: 'warning', line: 2, message: 'Unknown shader parameter "ggg"; declaration ignored.' },
    ]);
    const result = scanShaderParameters('// license\n' + block(
        '// animation on\n// n1_future_effect NaN ignored\n// n1_animation_continuous 1\n// n1_animation_layer_switch_time .25',
    ));
    expect(result.diagnostics).toEqual([]);
    expect(result.warnings).toMatchObject([
        { kind: 'warning', line: 3, message: expect.stringContaining('animation') },
        { kind: 'warning', line: 4, message: expect.stringContaining('n1_future_effect') },
    ]);
    expect(result.parameters).toEqual({ n1_animation_continuous: true, n1_animation_layer_switch_time: 0.25 });
    expect(Object.isFrozen(result.warnings[0])).toBe(true);
    expect(scanShaderParameters(block('// animation on')).parameters.n1_animation_continuous).toBe(false);
    expect(scanShaderParameters(block('// animation on\n// animation off')).diagnostics).toEqual([]);
});

test('invalid known values remain errors, including unsafe f32 conversion', () => {
    for (const value of ['2', 'true', '-1', 'NaN', 'Infinity', '1 ', '1 // comment', '']) {
        expect(scanShaderParameters(block(`// n1_animation_continuous ${value}`)).diagnostics).toHaveLength(1);
    }
    for (const value of ['-0.3', 'NaN', 'Infinity', '0x10', '1e40', '1e-50', '1e-999', 'true', '0.3 ', '']) {
        const result = scanShaderParameters(block(`// n1_animation_layer_switch_time ${value}`));
        expect(result.diagnostics, value).toMatchObject([{ line: 2, column: 1 }]);
        expect(result.warnings, value).toEqual([]);
    }
    const duplicate = scanShaderParameters(block('// n1_animation_continuous 2\n// n1_animation_continuous 1'));
    expect(duplicate.diagnostics).toHaveLength(2);
    expect(duplicate.diagnostics[1].message).toContain('Duplicate');
    expect(scanShaderParameters(block('// n1_animation_layer_switch_time 0\n// n1_animation_layer_switch_time 1')).diagnostics[0].message).toContain('Duplicate');
});

test('parameter blocks retain structural validation and source locations', () => {
    const begin = '// @n1paper param begin';
    const end = '// @n1paper param end';
    for (const [source, count] of [
        [end, 1], [`${block('')}\n${block('')}`, 1],
        [`${begin}\n${begin}\n${end}\n${end}`, 2],
        [` ${begin}\n${end}`, 2], [`${begin}\n${end} `, 2],
        ['// @n1paper animation on', 1], [block('fn main() {}'), 1],
        [block(' // n1_animation_continuous 1'), 1],
    ]) expect(scanShaderParameters(source).diagnostics, source).toHaveLength(count);
    expect(scanShaderParameters(`// license\n${begin}\n// n1_animation_continuous 1`).diagnostics[0]).toMatchObject({ line: 2, column: 1 });
    expect(scanShaderParameters(block('\n \t\n//\n// \t\n// n1_animation_continuous 1')).diagnostics).toEqual([]);
    expect(scanShaderParameters('// n1_animation_continuous 1').parameters.n1_animation_continuous).toBe(false);
    expect(shaderPipelineKey('source', SHADER_API_VERSION)).toBe('shader-api:10;runtime:9;source');
});
