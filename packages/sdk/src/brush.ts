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

    /** Calculate dynamic width based on pressure and speed. */
    calculateWidth(pressure: number | null | undefined, dist: number, dt: number): number {
        // 1. Determine pressure factor
        let pressureFactor = 1.0;
        if (pressure !== undefined && pressure !== null && pressure >= 0.0) {
            // Map pressure from [0, 1] to [0.4, 1.6]
            pressureFactor = 0.4 + 1.2 * pressure;
        }

        // 2. Determine speed factor
        let speedFactor = 1.0;
        if (dt > 0 && dist > 0) {
            const speed = dist / dt; // screen coordinate units per millisecond
            // Map speed to factor from 1.0 (slow) to 0.3 (fast)
            speedFactor = Math.max(0.3, 1.0 - speed * 100.0);
        }

        return this.baseWidth * pressureFactor * speedFactor;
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
