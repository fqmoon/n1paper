// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/** Expands an exponent without changing the decimal digits or numeric precision. */
function expandExponent(text: string): string {
  const match = /^(-?)(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/.exec(text);
  if (!match) return text;
  const [, sign, integer, fraction = '', exponent] = match;
  const digits = integer + fraction;
  const point = integer.length + Number(exponent);
  if (point <= 0) return `${sign}0.${'0'.repeat(-point)}${digits}`;
  if (point >= digits.length) return `${sign}${digits}${'0'.repeat(point - digits.length)}`;
  return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`;
}

/** A plain decimal spelling that round-trips to the original Number. */
export function fullDecimalValue(value: number): string {
  return expandExponent(String(value));
}

export function formatNumericValue(value: number, decimalPlaces: number): string {
  if (!Number.isInteger(decimalPlaces) || decimalPlaces < 0 || decimalPlaces > 100) {
    throw new RangeError('decimalPlaces must be an integer between 0 and 100');
  }
  return Number.isInteger(value) ? fullDecimalValue(value) : expandExponent(value.toFixed(decimalPlaces));
}

export function parseDecimalInput(text: string): number | null {
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return null;
  const value = Number(text);
  return Number.isFinite(value) && !(value === 0 && /[1-9]/.test(text)) ? value : null;
}
