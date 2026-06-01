import { TouchState } from '../operation-state.js';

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

    onExit(event) {
        console.log('Exiting NoneTouchState');
    }
}
