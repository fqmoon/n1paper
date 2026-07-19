// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

export class TouchPoint {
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

        this.type = event.type;
        this.pointerType = event.pointerType;
        this.id = event.pointerId;
        this.isPrimary = event.isPrimary;
        this.x = x;
        this.y = y;

        // Sanitize pressure: mouse events have standard pressure of 0.5 when pressed, which isn't real pressure
        let pressure = event.pressure;
        if (event.pointerType === 'mouse' || pressure === undefined || pressure === null) {
            pressure = -1.0;
        }
        this.pressure = pressure;

        // Sanitize tilt: altitudeAngle is stylus tilt angle
        let tilt = event.altitudeAngle;
        if (tilt === undefined || tilt === null) {
            tilt = -1.0;
        }
        this.tilt = tilt;

        // Sanitize orientation: azimuthAngle is stylus orientation angle
        let ori = event.azimuthAngle;
        if (ori === undefined || ori === null) {
            ori = -1.0;
        }
        this.ori = ori;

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

    getPointCount() {
        return this._points.size;
    }

    /**
     * @param {number} id
     */
    remove(id) {
        const touchPoint = this._points.get(id);
        this._points.delete(id);
        return touchPoint;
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
        this._isTouching = false;
        this._tpContainer = new TouchPointContainer();
        /**
         * @type {Function[]}
         */
        this._listeners = []

        this._canvas.addEventListener('pointerdown', this._onPointerDown.bind(this));
        this._canvas.addEventListener('pointermove', this._onPointerMove.bind(this));
        this._canvas.addEventListener('pointerup', this._onPointerUp.bind(this));
        this._canvas.addEventListener('pointercancel', this._onPointerCancel.bind(this));

        this.isSpacePressed = false;

        // Smart global key listeners
        this._onKeyDown = (event) => {
            if (event.code === 'Space') {
                // Smart check: ignore if user is currently inside an input/textarea/contenteditable
                const activeEl = document.activeElement;
                if (activeEl && (
                    activeEl.tagName === 'INPUT' ||
                    activeEl.tagName === 'TEXTAREA' ||
                    activeEl.isContentEditable
                )) {
                    return;
                }

                event.preventDefault();
                if (!this.isSpacePressed) {
                    this.isSpacePressed = true;
                    this._dispatchEvent('spaceKeyChange', this.isSpacePressed);
                }
            }
        };

        this._onKeyUp = (event) => {
            if (event.code === 'Space') {
                if (this.isSpacePressed) {
                    this.isSpacePressed = false;
                    this._dispatchEvent('spaceKeyChange', this.isSpacePressed);
                }
            }
        };

        this._onBlur = () => {
            if (this.isSpacePressed) {
                this.isSpacePressed = false;
                this._dispatchEvent('spaceKeyChange', this.isSpacePressed);
            }
        };

        window.addEventListener('keydown', this._onKeyDown);
        window.addEventListener('keyup', this._onKeyUp);
        window.addEventListener('blur', this._onBlur);

        // Wheel listener with passive: false to allow preventDefault
        this._canvas.addEventListener('wheel', this._onWheel.bind(this), { passive: false });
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
        this._isTouching = true;
        this._canvas.setPointerCapture(event.pointerId);
        const touchPoint = new TouchPoint(event, this._canvas);
        this._tpContainer.store(touchPoint);
        console.log(`Pointer down at (${touchPoint.x}, ${touchPoint.y})`
            + `, cur point count=${this._tpContainer.getPointCount()}`);

        this._dispatchEvent('touchDown', this._tpContainer.getPoints());
    }

    /**
     * @param {PointerEvent} event
     */
    _onPointerMove(event) {
        if (!this._isTouching) {
            return;
        }

        this._tpContainer.store(new TouchPoint(event, this._canvas));
        this._dispatchEvent('touchMove', this._tpContainer.getPoints());
    }

    /**
     * @param {PointerEvent} event
     */
    _onPointerUp(event) {
        if (!this._isTouching) return;
        this._canvas.releasePointerCapture(event.pointerId);
        const touchPoint = this._tpContainer.remove(event.pointerId);
        console.log(`Pointer up at (${touchPoint.x}, ${touchPoint.y})`
            + `, cur point count=${this._tpContainer.getPointCount()}`);

        this._dispatchEvent('touchUp', this._tpContainer.getPoints());
        if (this._tpContainer.isEmpty()) {
            this._isTouching = false;
        }
    }

    /**
     * @param {PointerEvent} event
     */
    _onPointerCancel(event) {
        if (!this._isTouching) return;
        this._canvas.releasePointerCapture(event.pointerId);
        const touchPoint = this._tpContainer.remove(event.pointerId);
        console.log(`Pointer cancel at (${touchPoint.x}, ${touchPoint.y})`
            + `, cur point count=${this._tpContainer.getPointCount()}`);

        // FIXME 暂时用touchUp替代，链路未实现cancel
        this._dispatchEvent('touchUp', this._tpContainer.getPoints());
        if (this._tpContainer.isEmpty()) {
            this._isTouching = false;
        }
    }

    /**
     * @param {WheelEvent} event
     */
    _onWheel(event) {
        event.preventDefault();
        this._dispatchEvent('wheel', event);
    }

    /**
     * @param {string} cursorStyle
     */
    setCursor(cursorStyle) {
        this._canvas.style.cursor = cursorStyle;
    }
}