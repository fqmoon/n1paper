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
        touchDown: [
            { target: 'dragging_1_pointer', cond: (event, context) => context && context.isSpacePressed },
            { target: 'drawing' }
        ],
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
     * @param {Function} [options.onStateChange]
     */
    constructor({ noneState, drawingState, dragging1PointerTouchState, dragging2PointerTouchState, onStateChange }) {
        this._states = {
            none: noneState,
            drawing: drawingState,
            dragging_1_pointer: dragging1PointerTouchState,
            dragging_2_pointer: dragging2PointerTouchState
        };
        this._currentStateName = 'none';
        this.onStateChange = onStateChange;
        this._states[this._currentStateName].onEntry(null);
        // Dispatch initial state trigger to set the default cursor
        this.onStateChange?.(null, 'none', { isSpacePressed: false });
    }

    /**
     * @return {TouchState}
     */
    get currentState() {
        return this._states[this._currentStateName];
    }

    /**
     * @param {string} eventName
     * @param {any} event
     * @param {object} [context]
     */
    dispatch(eventName, event, context) {
        if (eventName === 'spaceKeyChange') {
            this.onStateChange?.(this._currentStateName, this._currentStateName, context);
            return;
        }

        const transitions = transitionMap[this._currentStateName];
        if (!transitions || !transitions[eventName]) {
            return;
        }

        const transitionRule = transitions[eventName];
        let nextStateName = null;

        if (Array.isArray(transitionRule)) {
            const matched = transitionRule.find(rule => !rule.cond || rule.cond(event, context));
            nextStateName = matched ? matched.target : null;
        } else {
            nextStateName = transitionRule;
        }

        if (!nextStateName) {
            return;
        }

        if (nextStateName === this._currentStateName) {
            this._states[this._currentStateName].onTouch(event);
        } else {
            const oldState = this._currentStateName;
            this._states[this._currentStateName].onExit(event);
            this._currentStateName = nextStateName;
            this._states[this._currentStateName].onEntry(event);
            this.onStateChange?.(oldState, nextStateName, context);
        }
    }

    reset() {
        if (this._currentStateName !== 'none') {
            const oldState = this._currentStateName;
            this._states[this._currentStateName].onExit(null);
            this._currentStateName = 'none';
            this._states[this._currentStateName].onEntry(null);
            this.onStateChange?.(oldState, 'none', { isSpacePressed: false });
        }
    }
}


