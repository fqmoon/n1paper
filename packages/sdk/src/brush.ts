// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

export interface BrushOptions {
    name?: string;
    baseWidth?: number;
    color?: number;
    type?: string;
}

export function normalizeStrokePressure(pressure: number | null | undefined): number {
    if (pressure === undefined || pressure === null) return -1;
    if (typeof pressure !== 'number' || !Number.isFinite(pressure)
        || (pressure !== -1 && (pressure < 0 || pressure > 1))) {
        throw new TypeError('Stroke pressure must be -1 (missing) or a finite number in [0, 1]');
    }
    return pressure;
}

function normalizeViewportSpeed(viewportSpeed: number): number {
    if (Number.isNaN(viewportSpeed) || viewportSpeed < 0) return 0;
    return Math.min(viewportSpeed, 7);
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

    /** Calculate the final world-space radius used by the default circular geometry. */
    calculateWidth(pressure: number = -1, viewportSpeed: number = 0): number {
        const normalizedPressure = normalizeStrokePressure(pressure);
        const pressureFactor = normalizedPressure === -1 ? 1 : 0.4 + 0.6 * normalizedPressure;
        const speedFactor = Math.max(0.3, 1 - normalizeViewportSpeed(viewportSpeed) * 0.1);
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
