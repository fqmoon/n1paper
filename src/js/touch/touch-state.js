// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

export class TouchState {
    /**
     * @param {TouchPoint[]|null} event 
     */
    onEntry(event) { }

    /**
     * @param {TouchPoint[]|null} event 
     * @param {string} [nextStateName]
     */
    onExit(event, nextStateName) { }

    /**
     * @param {TouchPoint[]} event 
     */
    onTouch(event) { }
}
