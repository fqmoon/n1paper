// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/**
 * The name an automatically named Paper gets: local date, then local time, digits
 * and one separator only, so a reader who does not read the interface language
 * still recognises the name as generated. A fresh Paper's default name and a
 * template's default name both come from here, so the format is decided once.
 * A copy is named by its source plus a fixed word instead; see the caller.
 */
export function formatLocalName(value: Date | number): string {
  const date = value instanceof Date ? value : new Date(value);
  const part = (number: number) => String(number).padStart(2, '0');
  return `${date.getFullYear()}${part(date.getMonth() + 1)}${part(date.getDate())}_${part(date.getHours())}${part(date.getMinutes())}`;
}
