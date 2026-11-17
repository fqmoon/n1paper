// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import type { ShaderParameters } from './shader-abi.js';

export const SHADER_STAGE_UNIFORM_SIZE = 48;

/** Matches N1InternalStageUniforms; the timestamp is low/high Unix microseconds. */
export function encodeShaderStageUniform(
    layerIndex: number,
    stateChangedAtUs: number,
    parameters: ShaderParameters,
    isActive: boolean,
    pixelFrame = 0,
    persistHalf = 0,
    memoryFrame = 0,
): Uint8Array<ArrayBuffer> {
    const buffer = new ArrayBuffer(SHADER_STAGE_UNIFORM_SIZE);
    const words = new Uint32Array(buffer);
    words[0] = layerIndex;
    words[1] = isActive ? 1 : 0;
    words[2] = stateChangedAtUs >>> 0;
    words[3] = Math.floor(stateChangedAtUs / 0x1_0000_0000) >>> 0;
    words[4] = parameters.n1_animation_continuous ? 1 : 0;
    new Float32Array(buffer)[5] = parameters.n1_animation_layer_switch_time;
    // Word 6 is the pixel buffer's frame. Word 7 stays the ping-pong read half.
    // Word 8 is the memory buffer's frame. Do not reuse word 7 as a frame count.
    words[6] = pixelFrame >>> 0;
    words[7] = persistHalf >>> 0;
    words[8] = memoryFrame >>> 0;
    return new Uint8Array(buffer);
}
