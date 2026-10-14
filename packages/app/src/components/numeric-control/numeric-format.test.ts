// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { expect, test } from 'vitest';

import { formatNumericValue, fullDecimalValue, parseDecimalInput } from './numeric-format';

test.each([
  [1.5, '1.5'],
  [-0.25, '-0.25'],
  [0, '0'],
  [1e-7, '0.0000001'],
  [1e21, '1000000000000000000000'],
  [-1e21, '-1000000000000000000000'],
  [1.5e21, '1500000000000000000000'],
  [Number.MIN_VALUE, `0.${'0'.repeat(323)}5`],
])('expands %s to the plain decimal %s', (value, expected) => {
  expect(fullDecimalValue(value)).toBe(expected);
  expect(fullDecimalValue(value)).not.toMatch(/[eE]/);
  expect(Number(fullDecimalValue(value))).toBe(value);
});

test.each([
  [5, 3, '5'],
  [1.5, 3, '1.500'],
  [1.6, 0, '2'],
  [1.4, 0, '1'],
  [-1.6, 0, '-2'],
  [0.001, 2, '0.00'],
  [1e-7, 2, '0.00'],
  [1.23456, 3, '1.235'],
  [1.5e21, 2, '1500000000000000000000'],
  [1.5, 100, (1.5).toFixed(100)],
])('formats %s with %s decimal places as %s', (value, decimalPlaces, expected) => {
  expect(formatNumericValue(value, decimalPlaces)).toBe(expected);
  expect(formatNumericValue(value, decimalPlaces)).not.toMatch(/[eE]/);
});

test.each([-1, 1.5, 101, Number.NaN])('rejects the out-of-contract decimalPlaces %s', (decimalPlaces) => {
  expect(() => formatNumericValue(1.5, decimalPlaces)).toThrow(RangeError);
});

test.each([
  ['0', 0],
  ['0.0', 0],
  ['+1.5', 1.5],
  ['.5', 0.5],
  ['1.', 1],
  ['-0.25', -0.25],
  ['007', 7],
])('parses %s as %s', (text, expected) => {
  expect(parseDecimalInput(text)).toBe(expected);
});

test.each(['', ' ', 'abc', '1e3', '1E3', '0x10', '1+2', '1,5', '1.2.3', '--1', '+', '.'])('rejects %j', (text) => {
  expect(parseDecimalInput(text)).toBeNull();
});

test('rejects a nonzero decimal that underflows to Number zero', () => {
  expect(parseDecimalInput(`0.${'0'.repeat(400)}1`)).toBeNull();
});
