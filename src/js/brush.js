// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

export class Brush {
    /**
     * @param {object} options
     * @param {string} [options.name]
     * @param {number} [options.baseWidth]
     * @param {number} [options.color]
     */
    constructor({ name = 'Default Brush', baseWidth = 0.01, color = 0xFFFFFFFF, type = 'brush' } = {}) {
        this.name = name;
        this.baseWidth = baseWidth;
        this.color = color;
        this.type = type;
    }

    /**
     * Calculate dynamic width based on pressure and speed.
     * @param {number} pressure
     * @param {number} dist
     * @param {number} dt
     * @returns {number}
     */
    calculateWidth(pressure, dist, dt) {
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

/**
 * Helper to convert CSS hex color (e.g. "#RRGGBB" or "RRGGBB") to 32-bit unsigned integer (RGBA)
 * @param {string} hex
 * @returns {number}
 */
export function hexToU32RGBA(hex) {
    if (typeof hex !== 'string') return 0xFFFFFFFF;
    const cleanHex = hex.startsWith('#') ? hex.slice(1) : hex;
    const r = parseInt(cleanHex.slice(0, 2), 16) || 0;
    const g = parseInt(cleanHex.slice(2, 4), 16) || 0;
    const b = parseInt(cleanHex.slice(4, 6), 16) || 0;
    const a = 255;
    return ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
}
