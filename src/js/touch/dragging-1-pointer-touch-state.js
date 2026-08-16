// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { TouchState } from './touch-state.js';

export class Dragging1PointerTouchState extends TouchState {
    /**
     * @param {App} app 
     */
    constructor(app) {
        super();
        this._app = app;
        this._lstPoint = null;
    }

    onEntry(event) {
        console.log('Entering Dragging1PointerTouchState');
        if (event && event.length > 0) {
            this._lstPoint = [event[0].x, event[0].y];
        }
    }

    onExit(event, nextStateName) {
        console.log(`Exiting Dragging1PointerTouchState, nextStateName = ${nextStateName}`);
        this._lstPoint = null;
    }

    /**
     * @param {TouchPoint[]} event 
     */
    onTouch(event) {
        if (!(event && event.length >= 1)) return;

        const pointer = event[0];
        if (pointer.type !== 'pointermove') return;

        const viewer = this._app.mutableViewer;
        if (!viewer || !this._lstPoint) return;

        const dx = pointer.x - this._lstPoint[0];
        const dy = pointer.y - this._lstPoint[1];

        this._app.updateMutableViewer({
            left: viewer.left - dx / viewer.zoom,
            top: viewer.top - dy / viewer.zoom,
        });

        this._lstPoint = [pointer.x, pointer.y];
        this._app.requestRenderOnce();
    }
}
