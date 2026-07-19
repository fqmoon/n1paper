// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { TouchState } from './touch-state.js';

export class NoneTouchState extends TouchState {
    /**
     * @param {App} app 
     */
    constructor(app) {
        super();
        this._app = app
    }

    onEntry(event) {
        console.log('Entering NoneTouchState');
    }

    onExit(event, nextStateName) {
        console.log(`Exiting NoneTouchState, nextStateName = ${nextStateName}`);
    }
}
