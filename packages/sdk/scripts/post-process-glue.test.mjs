// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { describe, expect, test } from 'vitest';
import { postProcessGlue } from './post-process-glue.mjs';

describe('postProcessGlue', () => {
  test('replaces the Emscripten WASM URL fallback exactly once', () => {
    const source = "wasmBinaryFile = new URL('n1paper-core.wasm', import.meta.url).toString();";

    expect(postProcessGlue(source)).toBe("wasmBinaryFile = 'n1paper-core.wasm';");
  });

  test('rejects glue without the expected fallback', () => {
    expect(() => postProcessGlue("wasmBinaryFile = 'n1paper-core.wasm';")).toThrow(
      'found 0',
    );
  });

  test('rejects glue with multiple fallbacks', () => {
    const source = [
      "new URL('n1paper-core.wasm', import.meta.url)",
      "new URL(\"n1paper-core.wasm\", import.meta.url)",
    ].join('\n');

    expect(() => postProcessGlue(source)).toThrow('found 2');
  });
});
