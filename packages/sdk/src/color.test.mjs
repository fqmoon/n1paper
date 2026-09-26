// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { Brush, hexToU32RGBA } from './index.ts';

test('SDK entry point exports hexToU32RGBA with RGBA conversion behavior', () => {
  expect(hexToU32RGBA('#123456')).toBe(0x123456ff);
  expect(hexToU32RGBA('ABCDEF')).toBe(0xabcdefff);
  expect(hexToU32RGBA(null)).toBe(0xffffffff);
});

test('Brush instances expose only name, baseWidth, and type', () => {
  expect(Reflect.ownKeys(new Brush())).toEqual(['name', 'baseWidth', 'type']);
});
