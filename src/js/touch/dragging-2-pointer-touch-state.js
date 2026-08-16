// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { TouchState } from './touch-state.js';

const EPSILON = 1e-6;

export class Dragging2PointerTouchState extends TouchState {
    /**
     * @param {App} app 
     */
    constructor(app) {
        super();
        this._app = app

        this._working = false;
        this._lstCenter = null;
        this._lstSpan = 0.0
    }

    /**
     * @param {TouchPoint[]} event 
     */
    onEntry(event) {
        console.log('Entering Dragging2PointerTouchState');
        if (!event || event.length === 0) {
            console.warn("Dragging2PointerTouchState entered without any touch points.");
            return;
        }

        this._lstCenter = this._getCenter(event)
        this._lstSpan = this._getSpan(event, this._lstCenter)
        this._working = true;
    }

    /**
     * @param {TouchPoint[]} event 
     * @param {string} [nextStateName]
     */
    onExit(event, nextStateName) {
        console.log(`Exiting Dragging2PointerTouchState, nextStateName = ${nextStateName}`);

        /**
         * @type {[number,number]?}
         */
        this._lstCenter = null
        this._lstSpan = 0.0
        this._working = false;
    }

    /**
     * @param {TouchPoint[]} event 
     */
    onTouch(event) {
        if (!(event && event.length >= 1))
            return;

        if (!this._working) {
            console.warn("Dragging2PointerTouchState onTouch called but not working.");
            return;
        }

        const pointer = event[0];
        if (pointer.type !== 'pointermove') {
            console.warn("Dragging2PointerTouchState onTouch called with non-pointermove event");
            return;
        }

        if (!this._lstCenter) {
            console.warn("Dragging2PointerTouchState onTouch called but _lstCenter is null.");
            return;
        }

        const center = this._getCenter(event);
        const span = this._getSpan(event, center);

        if (span < EPSILON) {
            return;
        }

        const viewer = this._app.mutableViewer;
        if (!viewer) return;

        let worldCenter = [...this._lstCenter]
        viewer.viewToWorld(worldCenter);

        this._app.updateMutableViewer({
            zoom: viewer.zoom * (span / this._lstSpan),
            left: (updatedViewer) => worldCenter[0] - center[0] / updatedViewer.zoom,
            top: (updatedViewer) => worldCenter[1] - center[1] / updatedViewer.zoom,
        });

        this._lstCenter = center;
        this._lstSpan = span;

        this._app.requestRenderOnce();
    }

    /**
     * @param {TouchPoint[]} points
     * @returns {[number,number]?}
     */
    _getCenter(points) {
        if (!points || points.length === 0) {
            return null;
        }
        const sum = points.reduce((acc, tp) => {
            return [acc[0] + tp.x, acc[1] + tp.y];
        }, [0.0, 0.0]);
        return [sum[0] / points.length, sum[1] / points.length];
    }

    /**
     * @param {TouchPoint[]} points
     * @param {[number,number]} center
     * @returns {number}
     */
    _getSpan(points, center) {
        if (!points || points.length === 0 || !center) {
            return 0.0
        }
        console.assert(center.length == 2, "center wrong size")

        const sum = points.reduce((acc, tp) => {
            return acc + Math.sqrt(Math.pow(tp.x - center[0], 2) + Math.pow(tp.y - center[1], 2));
        }, 0.0);
        return sum / points.length * 2.0;
    }
}
