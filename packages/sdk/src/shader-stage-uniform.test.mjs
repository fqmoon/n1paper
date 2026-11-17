// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { encodeShaderStageUniform, SHADER_STAGE_UNIFORM_SIZE } from './shader-stage-uniform.ts';

const parameters = {
    n1_animation_continuous: false,
    n1_animation_layer_switch_time: 0,
    n1_animation_pointer: false,
    n1_persist_pixel: null, n1_persist_memory: null,
    n1_persist_random_access: false,
};

test('stage uniform encodes separate pixel and memory frame counts around the half index', () => {
    const bytes = encodeShaderStageUniform(3, 0x1_0000_0001, parameters, true, 0x12345678, 0, 0x9abcdef0);
    expect(SHADER_STAGE_UNIFORM_SIZE).toBe(48);
    expect(bytes.byteLength).toBe(SHADER_STAGE_UNIFORM_SIZE);
    const words = new Uint32Array(bytes.buffer, bytes.byteOffset, SHADER_STAGE_UNIFORM_SIZE / 4);
    expect(words[0]).toBe(3);
    expect(words[1]).toBe(1);
    expect(words[2]).toBe(1);
    expect(words[3]).toBe(1);
    expect(words[6]).toBe(0x12345678);
    expect(words[7]).toBe(0);
    expect(words[8]).toBe(0x9abcdef0);
    expect(words[9]).toBe(0);
    expect(words[11]).toBe(0);
    const swapped = encodeShaderStageUniform(3, 0x1_0000_0001, parameters, true, 0x12345678, 1, 7);
    const swappedWords = new Uint32Array(swapped.buffer, swapped.byteOffset, SHADER_STAGE_UNIFORM_SIZE / 4);
    expect(swappedWords[6]).toBe(0x12345678);
    expect(swappedWords[7]).toBe(1);
    expect(swappedWords[8]).toBe(7);
    expect(encodeShaderStageUniform(0, 0, parameters, false).byteLength).toBe(SHADER_STAGE_UNIFORM_SIZE);
});
