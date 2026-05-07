/**
 * Manages mouse interactions for drawing on a canvas.
 */
export class DrawingInteractionManager {
    /**
     * @param {HTMLCanvasElement} canvas The canvas element to listen for events on.
     * @param {App} app The TriangleApp instance to call drawing methods on.
     */
    constructor(canvas, app) {
        this._canvas = canvas;
        this._app = app;
        this._isDrawing = false;

        this._canvas.addEventListener('pointerdown', this._onPointerDown.bind(this));
        this._canvas.addEventListener('pointermove', this._onPointerMove.bind(this));
        this._canvas.addEventListener('pointerup', this._onPointerUp.bind(this));
    }

    /**
     * Handles the mousedown event.
     * @param {MouseEvent} event
     */
    _onPointerDown(event) {
        this._isDrawing = true;

        this._canvas.setPointerCapture(event.pointerId);
        const [x, y] = this._getCoord(event)
        console.log(`Mouse down at (${x}, ${y})`);
        // TODO: Pass actual pressure, tilt, orientation if available from pointer events
        this._app.strokeStart(x, y, 1.0, 0.0, 0.0);
    }

    /**
     * Handles the mousemove event.
     * @param {MouseEvent} event
     */
    _onPointerMove(event) {
        if (!this._isDrawing) {
            return;
        }
        const [x, y] = this._getCoord(event)
        // TODO: Pass actual pressure, tilt, orientation if available from pointer events
        this._app.strokeDrawing(x, y, 1.0, 0.0, 0.0);
    }

    /**
     * Handles the mouseup event.
     * @param {MouseEvent} event
     */
    _onPointerUp(event) {
        if (!this._isDrawing) return;
        this._isDrawing = false;
        console.log('Mouse up, stroke ended.');
        this._app.strokeEnd();
    }

    /**
     * Coordinate transformation:
     * - X is positive to the right, normalized to [0, 1]
     * - Y is positive upwards, normalized relative to the width (maintaining aspect ratio)
     * - top-left corner of the canvas as the origin
     * @param {MouseEvent} event
     */
    _getCoord(event) {
        const rect = this._canvas.getBoundingClientRect();
        const x = event.offsetX / rect.width; // Normalize to [0, 1]
        const y = -event.offsetY / rect.width; // Y increase by up, align aspect to width
        return [x, y]
    }
}