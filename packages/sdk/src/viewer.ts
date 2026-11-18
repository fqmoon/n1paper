// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

export class Viewer {
    private readonly _arr: Float32Array;
    private readonly _maxScaling: number;
    private readonly _minScaling: number;

    constructor() {
        this._arr = new Float32Array([0, 0, 1.0]);

        this._maxScaling = 100;
        this._minScaling = 0.01;
    }

    get array(): Float32Array {
        return this._arr;
    }

    get left(): number {
        return this._arr[0];
    }

    set left(value: number) {
        this._arr[0] = value;
    }

    get top(): number {
        return this._arr[1];
    }

    set top(value: number) {
        this._arr[1] = value;
    }

    get zoom(): number {
        return this._arr[2];
    }

    set zoom(value: number) {
        if (value <= this._minScaling) {
            console.warn(`Scaling too small, fallback to ${this._minScaling}`);
            value = this._minScaling
        } else if (value >= this._maxScaling) {
            console.warn(`Scaling too large, fallback to ${this._maxScaling}`);
            value = this._maxScaling
        }
        this._arr[2] = value;
    }

    /**
     * world space -> normalized view coordinates
     * 原点在左上角，不是中心点
     */
    worldToView(pos: [number, number]): void {
        console.assert(pos.length === 2, "pos must be [x, y]");
        pos[0] = (pos[0] - this.left) * this.zoom;
        pos[1] = (pos[1] - this.top) * this.zoom;
    }

    /**
     * normalized view coordinates -> world space
     * 原点在左上角，不是中心点
     */
    viewToWorld(pos: [number, number]): void {
        console.assert(pos.length === 2, "pos must be [x, y]");
        pos[0] = pos[0] / this.zoom + this.left;
        pos[1] = pos[1] / this.zoom + this.top;
    }

    /**
     * @param {Viewer} v1 
     * @param {Viewer}} v2 
     * @returns boolean
     */
    static isEqual(v1: Viewer, v2: Viewer): boolean {
        return v1.left === v2.left && v1.top === v2.top && v1.zoom === v2.zoom;
    }

    /**
     * @param {Viewer} other 
     */
    copyFrom(other: Viewer): void {
        this._arr.set(other._arr);
    }
}
