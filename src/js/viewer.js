export class Viewer {
    constructor() {
        this._arr = new Float32Array([0, 0, 1.0]);

        this._maxScaling = 100;
        this._minScaling = 0.01;
    }

    get array() {
        return this._arr;
    }

    get left() {
        return this._arr[0];
    }

    set left(value) {
        this._arr[0] = value;
    }

    get top() {
        return this._arr[1];
    }

    set top(value) {
        this._arr[1] = value;
    }

    get scaling() {
        return this._arr[2];
    }

    set scaling(value) {
        if (value <= this._minScaling) {
            console.warn(`Scaling too small, fallback to ${this._minScaling}`);
            value = this._minScaling
        } else if (value >= this._maxScaling) {
            console.warn(`Scaling too large, fallback to ${this._maxScaling}`);
            value = this._maxScaling
        }
        this._arr[2] = value;
    }

    move(offset) {
        this.left += offset[0];
        this.top += offset[1];
    }

    // TODO 根据某个位置（如鼠标）进行zoom才有意义
    zoom(factor) {
        if (factor <= 0) {
            console.warn("Zoom factor must be positive.");
            return;
        }
        this.scaling *= 1.0 / factor;
    }

    /**
     * world space -> view space
     * 注意view space 是以左上角为原点的，而非中心点
     */
    worldToView(pos) {
        console.assert(pos.length === 2, "pos must be [x, y]");
        pos[0] = (pos[0] - this.left) / this.scaling;
        pos[1] = (pos[1] - this.top) / this.scaling;
    }

    /**
     * view space -> world space
     * 注意view space 是以左上角为原点的，而非中心点
     */
    viewToWorld(pos) {
        console.assert(pos.length === 2, "pos must be [x, y]");
        pos[0] = pos[0] * this.scaling + this.left;
        pos[1] = pos[1] * this.scaling + this.top;
    }

    /**
     * @param {Viewer} v1 
     * @param {Viewer}} v2 
     * @returns boolean
     */
    static isEqual(v1, v2) {
        return v1.left !== v2.left || v1.top !== v2.top || v1.scaling !== v2.scaling;
    }

    /**
     * @param {Viewer} other 
     */
    copyFrom(other) {
        this._arr.set(other._arr);
    }
}
