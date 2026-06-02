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
