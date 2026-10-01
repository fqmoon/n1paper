// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

export interface BrushOptions {
    baseWidth?: number;
}

/** Per-Layer width configuration; callers compute the final radius before sending a Stroke sample. */
export class Brush {
    baseWidth: number;

    constructor({ baseWidth = 0.003 }: BrushOptions = {}) {
        this.baseWidth = baseWidth;
    }
}
