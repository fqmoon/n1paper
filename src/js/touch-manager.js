class TouchPoint {
    /**
     * Coordinate transformation:
     * - X is positive to the right, normalized to [0, 1]
     * - Y is positive upwards, normalized relative to the width (maintaining aspect ratio)
     * - top-left corner of the canvas as the origin
     * @param {PointerEvent} event 
     * @param {Element} element 
     */
    constructor(event, element) {
        const rect = element.getBoundingClientRect();
        const x = event.offsetX / rect.width; // Normalize to [0, 1]
        const y = -event.offsetY / rect.width; // Y increase by up, align aspect to width

        this.type = event.pointerType;
        this.id = event.pointerId;
        this.isPrimary = event.isPrimary;
        this.x = x;
        this.y = y;
        this.pressure = event.pressure;
        this.tilt = event.altitudeAngle;
        this.ori = event.azimuthAngle;
        this.time = event.timeStamp;
    }
}

class TouchPointContainer {
    constructor() {
        /** @type {Map<number, TouchPoint>} */
        this._points = new Map();
    }

    /**
     * @param {TouchPoint} touchPoint 
     */
    store(touchPoint) {
        this._points.set(touchPoint.id, touchPoint);
    }

    getPoints() {
        return Array.from(this._points.values());
    }

    /**
     * @param {number} id
     */
    remove(id) {
        this._points.delete(id);
    }

    isEmpty() {
        return this._points.size === 0;
    }
}

/**
 * Manages mouse interactions for drawing on a canvas.
 */
export class TouchManager {
    /**
     * @param {HTMLCanvasElement} canvas The canvas element to listen for events on.
     */
    constructor(canvas) {
        this._canvas = canvas;
        this._isDrawing = false;
        this._tpContainer = new TouchPointContainer();
        /**
         * @type {Function[]}
         */
        this._listeners = []

        this._canvas.addEventListener('pointerdown', this._onPointerDown.bind(this));
        this._canvas.addEventListener('pointermove', this._onPointerMove.bind(this));
        this._canvas.addEventListener('pointerup', this._onPointerUp.bind(this));
    }

    /**
     * Registers an event listener.
     * @param {Function} listener The function to call when the event is dispatched.
     */
    addEventListener(listener) {
        this._listeners.push(listener);
    }

    _dispatchEvent(eventName, detail = {}) {
        for (const l of this._listeners) {
            l(eventName, detail);
        }
    }

    /**
     * @param {PointerEvent} event
     */
    _onPointerDown(event) {
        this._isDrawing = true;
        this._canvas.setPointerCapture(event.pointerId);
        console.log(`Pointer down at (${event.offsetX}, ${event.offsetY})`);

        this._tpContainer.store(new TouchPoint(event, this._canvas));
        this._dispatchEvent('strokeStart', this._tpContainer.getPoints());
    }

    /**
     * @param {PointerEvent} event
     */
    _onPointerMove(event) {
        if (!this._isDrawing) {
            return;
        }

        this._tpContainer.store(new TouchPoint(event, this._canvas));
        this._dispatchEvent('strokeDrawing', this._tpContainer.getPoints());
    }

    /**
     * @param {PointerEvent} event
     */
    _onPointerUp(event) {
        if (!this._isDrawing) return;
        this._canvas.releasePointerCapture(event.pointerId);
        this._tpContainer.remove(event.pointerId);

        if (this._tpContainer.isEmpty()) {
            this._isDrawing = false;
            console.log('Mouse up, stroke ended.');
            this._dispatchEvent('strokeEnd', this._tpContainer.getPoints());
        } else {
            this._dispatchEvent('strokeDrawing', this._tpContainer.getPoints());
        }
    }
}