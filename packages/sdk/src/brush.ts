// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

export interface BrushOptions {
    name?: string;
    baseWidth?: number;
    type?: string;
}

export class Brush {
    name: string;
    baseWidth: number;
    type: string;

    constructor({ name = 'Default Brush', baseWidth = 0.003, type = 'brush' }: BrushOptions = {}) {
        this.name = name;
        this.baseWidth = baseWidth;
        this.type = type;
    }

}
