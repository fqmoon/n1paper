// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';
import { Brush, hexToU32RGBA } from './index.ts';

test('SDK entry point exports hexToU32RGBA with RGBA conversion behavior', () => {
  expect(hexToU32RGBA('#123456')).toBe(0x123456ff);
  expect(hexToU32RGBA('ABCDEF')).toBe(0xabcdefff);
  expect(hexToU32RGBA('#12345678')).toBe(0x12345678);
  expect(hexToU32RGBA('ABCDEF80')).toBe(0xabcdef80);
  expect(hexToU32RGBA('#12345600')).toBe(0x12345600);
  expect(hexToU32RGBA('#123456ff')).toBe(0x123456ff);
  expect(hexToU32RGBA(null)).toBe(0xffffffff);
});

test('Brush instances expose only baseWidth', () => {
  const brush = new Brush();
  expect(Reflect.ownKeys(brush)).toEqual(['baseWidth']);
  expect(brush.baseWidth).toBe(0.003);
  expect(new Brush({ baseWidth: 0.02 }).baseWidth).toBe(0.02);
});
