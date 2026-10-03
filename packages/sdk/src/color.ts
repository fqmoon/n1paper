// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/** Convert a six- or eight-digit CSS hex color (with optional "#") to a u32 RGBA value. */
export function hexToU32RGBA(hex: unknown): number {
    if (typeof hex !== 'string') return 0xFFFFFFFF;
    const cleanHex = hex.startsWith('#') ? hex.slice(1) : hex;
    const r = parseInt(cleanHex.slice(0, 2), 16) || 0;
    const g = parseInt(cleanHex.slice(2, 4), 16) || 0;
    const b = parseInt(cleanHex.slice(4, 6), 16) || 0;
    const a = cleanHex.length === 8 ? parseInt(cleanHex.slice(6, 8), 16) || 0 : 255;
    return ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
}
