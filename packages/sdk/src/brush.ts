// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

export interface BrushOptions {
    name?: string;
    baseWidth?: number;
    color?: number;
    type?: string;
}

export class Brush {
    name: string;
    baseWidth: number;
    color: number;
    type: string;

    constructor({ name = 'Default Brush', baseWidth = 0.003, color = 0x000000FF, type = 'brush' }: BrushOptions = {}) {
        this.name = name;
        this.baseWidth = baseWidth;
        this.color = color;
        this.type = type;
    }

    /** Return the Point's Host bounds and eraser reference radius. */
    calculateWidth(): number {
        return this.baseWidth;
    }
}

/** Convert a CSS hex color (e.g. "#RRGGBB" or "RRGGBB") to a u32 RGBA value. */
export function hexToU32RGBA(hex: unknown): number {
    if (typeof hex !== 'string') return 0xFFFFFFFF;
    const cleanHex = hex.startsWith('#') ? hex.slice(1) : hex;
    const r = parseInt(cleanHex.slice(0, 2), 16) || 0;
    const g = parseInt(cleanHex.slice(2, 4), 16) || 0;
    const b = parseInt(cleanHex.slice(4, 6), 16) || 0;
    const a = 255;
    return ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
}
