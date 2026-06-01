import { WebGPURenderer } from './webgpu-renderer.js';
import { TouchManager } from './touch-manager.js';
import createWasmModule from "../wasm/wasm_core.js";
import { TouchStateMachine } from './operation-state.js';
import { Layer } from './layer.js';
import { Viewer } from './viewer.js';
import { NoneTouchState } from './touch/none-touch-state.js';
import { DrawingTouchState } from './touch/drawing-touch-state.js';
import { Dragging1PointerTouchState } from './touch/dragging-1-pointer-touch-state.js';
import { Dragging2PointerTouchState } from './touch/dragging-2-pointer-touch-state.js';

class App {
    constructor() {
        /** @type WebGPURenderer */
        this.renderer = null;
        this.wasmModule = null;
        /**
         * @type HTMLCanvasElement
         */
        this.canvas = null;

        this.layers = [];
        this.activeLayerIndex = -1;

        /**
         * @type {Viewer?}
         * The viewer that can be mutated by touch/wheel operations.
         * Always points to the top layer's viewer.
         */
        this.mutableViewer = null;

        /**
         * @type {boolean}
         * Deduplication flag: ensures only one _renderOnce per animation frame.
         */
        this._renderOver = false;

        /**
         * @type {TouchStateMachine}
         */
        this._touchStateMachine = new TouchStateMachine({
            noneState: new NoneTouchState(this),
            drawingState: new DrawingTouchState(this),
            dragging1PointerTouchState: new Dragging1PointerTouchState(this),
            dragging2PointerTouchState: new Dragging2PointerTouchState(this),
            onStateChange: (oldState, newState, context) => {
                this.updateCursor(newState, context);
            }
        })

        this.inited = false
    }

    /**
     * Updates the canvas cursor centrally based on state and space key press.
     * @param {string} stateName
     * @param {object} [context]
     */
    updateCursor(stateName, context) {
        if (!this.drawingManager) return;
        const isSpace = context ? context.isSpacePressed : this.drawingManager.isSpacePressed;
        if (stateName === 'dragging_1_pointer' || stateName === 'dragging_2_pointer') {
            this.drawingManager.setCursor('grabbing');
        } else if (stateName === 'none') {
            this.drawingManager.setCursor(isSpace ? 'grab' : 'default');
        } else {
            this.drawingManager.setCursor('default');
        }
    }

    get activeLayer() {
        if (this.activeLayerIndex >= 0 && this.activeLayerIndex < this.layers.length) {
            return this.layers[this.activeLayerIndex];
        }
        return null;
    }

    async init() {
        try {
            this.canvas = document.getElementById('webgpu-canvas');
            if (!this.canvas) {
                throw new Error('Canvas element not found');
            }

            this.resizeObserver = new ResizeObserver(entries => {
                for (let entry of entries) {
                    if (entry.target === this.canvas) {
                        this.handleResize();
                    }
                }
            });
            this.resizeObserver.observe(this.canvas);

            this.renderer = new WebGPURenderer(this.canvas);
            await this.renderer.init();

            await this.loadWasmModule();

            const layer0 = new Layer(this.renderer, this.renderer.device, this.renderer.context, this.wasmModule);
            const layer1 = new Layer(this.renderer, this.renderer.device, this.renderer.context, this.wasmModule);
            this.layers.push(layer0, layer1);
            this.activeLayerIndex = 0;

            layer0.setOpacity(1.0);
            layer1.setOpacity(0.5);

            this.mutableViewer = layer1.viewer;

            this.drawingManager = new TouchManager(this.canvas);
            this.drawingManager.addEventListener((evtName, evt) => {
                if (evtName === 'wheel') {
                    this.handleWheel(evt);
                } else {
                    this._touchStateMachine.dispatch(evtName, evt, {
                        isSpacePressed: this.drawingManager.isSpacePressed
                    });
                }
            });
            this.requestRenderOnce();
            console.log('App initialized successfully');
            this.inited = true
        } catch (error) {
            console.error('Failed to initialize triangle app:', error);
            this.showError(error.message);
        }
    }

    async loadWasmModule() {
        try {
            const originWasmModule = await createWasmModule();
            this.wasmModule = {
                instance: {
                    exports: new Proxy(originWasmModule, {
                        get(target, prop) {
                            const interName = `_${prop}`
                            if (interName in target) {
                                return target[interName]
                            }
                            return target[prop]
                        }
                    })
                }
            };
            console.log('WASM module loaded successfully, content=', this.wasmModule);
        } catch (error) {
            throw new Error(`Failed to load WASM module: ${error.message}`);
        }
    }

    /**
     * Starts a new stroke.
     * @param {number} x Normalized X coordinate [0, 1].
     * @param {number} y Normalized Y coordinate [0, 1].
     * @param {number} pressure Pressure value.
     * @param {number} tilt Tilt value.
     * @param {number} ori Orientation value.
     * @param {number} time Timestamp value.
     */
    strokeStart(x, y, pressure, tilt, ori, time) {
        if (this.activeLayer) {
            this.activeLayer.strokeStart(x, y, pressure, tilt, ori, time);
            this.requestRenderOnce();
        }
    }

    /**
     * Adds a point to the current stroke.
     * @param {number} x Normalized X coordinate [0, 1].
     * @param {number} y Normalized Y coordinate [0, 1].
     * @param {number} pressure Pressure value.
     * @param {number} tilt Tilt value.
     * @param {number} ori Orientation value.
     * @param {number} time Timestamp value.
     */
    strokeDrawing(x, y, pressure, tilt, ori, time) {
        if (this.activeLayer) {
            this.activeLayer.strokeDrawing(x, y, pressure, tilt, ori, time);
            this.requestRenderOnce();
        }
    }

    /**
     * Ends the current stroke.
     */
    strokeEnd() {
        if (this.activeLayer) {
            this.activeLayer.strokeEnd();
            this.requestRenderOnce();
        }
    }

    _renderOnce() {
        console.debug('render once');
        if (!this.inited) return

        let needsClear = false;
        for (const layer of this.layers) {
            if (Viewer.isEqual(layer.viewer, layer.lastViewer)) {
                needsClear = true;
                layer.lastViewer.copyFrom(layer.viewer);
            }
        }

        this.renderer.beginFrame(needsClear);

        for (const layer of this.layers) {
            layer.render(needsClear);
        }

        this.renderer.compositeLayers(this.layers);

        this.renderer.endFrame(null);
    }

    requestRenderOnce() {
        if (this._renderOver) return;
        this._renderOver = true;
        requestAnimationFrame(() => {
            this._renderOnce();
            this._renderOver = false;
        });
    }

    /**
     * Handles mouse wheel and trackpad pinch zooming.
     * @param {WheelEvent} event 
     */
    handleWheel(event) {
        const viewer = this.mutableViewer;
        if (!viewer) return;

        if (this._touchStateMachine._currentStateName === 'drawing') {
            return;
        }

        const rect = this.canvas.getBoundingClientRect();
        const x = event.offsetX / rect.width;
        const y = -event.offsetY / rect.width;

        const worldMouse = [x, y];
        viewer.viewToWorld(worldMouse);

        const zoomFactor = Math.pow(0.999, event.deltaY);
        viewer.zoom = viewer.zoom * zoomFactor;

        viewer.left = worldMouse[0] - x / viewer.zoom;
        viewer.top = worldMouse[1] - y / viewer.zoom;

        this.requestRenderOnce();
    }

    _renderLoop() {
        this._renderOnce();

        requestAnimationFrame(() => this._renderLoop());
    }

    beginRender() {
        requestAnimationFrame(() => this._renderLoop());
    }

    showError(message) {
        const errorDiv = document.getElementById('error-message');
        if (errorDiv) {
            errorDiv.textContent = message;
            errorDiv.style.display = 'block';
        }
    }

    handleResize() {
        if (this.canvas && this.renderer) {
            const displayWidth = this.canvas.clientWidth;
            const displayHeight = this.canvas.clientHeight;
            this.renderer.resize(displayWidth, displayHeight);
            for (const layer of this.layers) {
                layer.resize(displayWidth, displayHeight);
            }
            this.requestRenderOnce();
        }
    }

    switchLayer(index) {
        if (index < 0 || index >= this.layers.length) return;
        this.activeLayerIndex = index;

        if (this._touchStateMachine) {
            this._touchStateMachine.reset();
        }

        for (let i = 0; i < this.layers.length; i++) {
            if (i === this.activeLayerIndex) {
                this.layers[i].setOpacity(1.0);
            } else {
                this.layers[i].setOpacity(0.5);
            }
        }

        for (let i = 0; i < this.layers.length; i++) {
            const btn = document.getElementById(`layer-${i}-btn`);
            if (btn) {
                if (i === this.activeLayerIndex) {
                    btn.classList.add('active');
                } else {
                    btn.classList.remove('active');
                }
            }
        }

        this.requestRenderOnce();
    }

    reload() {
        console.log('重新加载应用...');
        this.cleanup();
        this.init();
    }

    cleanup() {
        for (const layer of this.layers) {
            layer.cleanup();
        }
        this.layers = [];
        this.activeLayerIndex = -1;
        this.mutableViewer = null;

        if (this.renderer) {
            this.renderer.cleanup();
        }
    }
}

let app;

document.addEventListener('DOMContentLoaded', async () => {
    app = new App();

    await app.init();

    app.handleResize();

    const reloadBtn = document.getElementById('reload-btn');
    const resizeBtn = document.getElementById('resize-btn');

    if (reloadBtn) {
        reloadBtn.addEventListener('click', () => {
            app.reload();
        });
    }

    if (resizeBtn) {
        resizeBtn.addEventListener('click', () => {
            app.handleResize();
        });
    }

    const layer0Btn = document.getElementById('layer-0-btn');
    const layer1Btn = document.getElementById('layer-1-btn');

    if (layer0Btn) {
        layer0Btn.addEventListener('click', () => {
            app.switchLayer(0);
        });
    }

    if (layer1Btn) {
        layer1Btn.addEventListener('click', () => {
            app.switchLayer(1);
        });
    }
});

window.App = App;
