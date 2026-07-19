// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { TouchState } from './touch-state.js';

export class DrawingTouchState extends TouchState {
    /**
     * @param {App} app 
     */
    constructor(app) {
        super();
        this._app = app
    }

    onEntry(event) {
        console.log('Entering DrawingTouchState');
        if (event && event.length === 1) {
            const { x, y, pressure, tilt, ori, time } = event[0];
            this._app.strokeStart(x, y, pressure, tilt, ori, time);
        } else {
            console.warn("DrawingTouchState entered without a single touch point.");
        }
    }

    onExit(event, nextStateName) {
        console.log(`Exiting DrawingTouchState, nextStateName = ${nextStateName}`);
        if (nextStateName === 'dragging_2_pointer' || !event) {
            this._app.strokeCancel();
        } else {
            this._app.strokeEnd();
        }
    }

    /**
     * @param {TouchPoint[]} event 
     */
    onTouch(event) {
        if (!(event && event.length === 1))
            return;

        const pointer = event[0];
        if (pointer.type !== 'pointermove') {
            return
        }

        const { x, y, pressure, tilt, ori, time } = pointer;
        this._app.strokeDrawing(x, y, pressure, tilt, ori, time);
    }
}
