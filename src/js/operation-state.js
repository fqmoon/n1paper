export class TouchState {
    /**
     * @param {TouchPoint[]|null} event 
     */
    onEntry(event) { }

    /**
     * @param {TouchPoint[]|null} event 
     */
    onExit(event) { }

    /**
     * @param {TouchPoint[]} event 
     */
    onTouch(event) { }
}

const transitionMap = {
    none: {
        touchDown: 'drawing',
    },
    drawing: {
        touchDown: 'dragging_2_pointer',
        touchMove: 'drawing',
        touchUp: 'none',
    },
    dragging_2_pointer: {
        touchDown: 'none',
        touchMove: 'dragging_2_pointer',
        touchUp: 'dragging_1_pointer',
    },
    dragging_1_pointer: {
        touchDown: 'dragging_2_pointer',
        touchMove: 'dragging_1_pointer',
        touchUp: 'none',
    },
}

export class TouchStateMachine {
    /**
     * @param {object} options
     * @param {TouchState} options.noneState
     * @param {TouchState} options.drawingState
     * @param {TouchState} options.dragging1PointerTouchState
     * @param {TouchState} options.dragging2PointerTouchState
     */
    constructor({ noneState, drawingState, dragging1PointerTouchState, dragging2PointerTouchState }) {
        this._states = {
            none: noneState,
            drawing: drawingState,
            dragging_1_pointer: dragging1PointerTouchState,
            dragging_2_pointer: dragging2PointerTouchState
        };
        this._currentStateName = 'none';
        this._states[this._currentStateName].onEntry(null);
    }

    /**
     * @return {TouchState}
     */
    get currentState() {
        return this._states[this._currentStateName];
    }

    dispatch(eventName, event) {
        const transitions = transitionMap[this._currentStateName];
        if (!transitions || !transitions[eventName]) {
            return;
        }

        const nextStateName = transitions[eventName];
        if (nextStateName === this._currentStateName) {
            this._states[this._currentStateName].onTouch(event);
        } else {
            this._states[this._currentStateName].onExit(event);
            this._currentStateName = nextStateName;
            this._states[this._currentStateName].onEntry(event);
        }
    }

    reset() {
        if (this._currentStateName !== 'none') {
            this._states[this._currentStateName].onExit(null);
            this._currentStateName = 'none';
            this._states[this._currentStateName].onEntry(null);
        }
    }
}
