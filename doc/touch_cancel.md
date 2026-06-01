# Legacy Touch Cancel (pointercancel) Issue & Proposed Solution

This document records the legacy issue regarding browser `pointercancel` handling and outlines the proposed solution for future implementation.

## Background

In touch-enabled environments (stylus, tablets, trackpads, mobile browsers), the native browser dispatches a `pointercancel` event when a touch/drawing interaction is interrupted by the system. Examples include:
- **Palm Rejection**: Accidental touch detected by the system while drawing with a stylus.
- **System Gestures**: The user performs a gesture like swipe-to-go-home or swipe-to-back, transferring focus away from the canvas.
- **System Interrupts**: Screen lock, incoming call alerts, or background page scrolling initialization.

## Current Leftover Issue

Currently, in [touch-manager.js](file:///home/fqmoon/code/wasm-webgpu/src/js/touch-manager.js#L215-L217):
```javascript
// FIXME 暂时用touchUp替代，链路未实现cancel
this._dispatchEvent('touchUp', this._tpContainer.getPoints());
```

The system forcefully treats pointer cancellation as a normal `touchUp` event. This commits the current incomplete/accidental stroke to history, leaving fragmented or ugly stroke artifacts on the canvas.

## Proposed Future Solution

To address this cleanly in the future, we should implement a dedicated `touchCancel` pipeline in the event flow and touch state machine.

### 1. Event Dispatching
In `touch-manager.js`, dispatch `'touchCancel'` when a pointer cancellation event is received:
```diff
    _onPointerCancel(event) {
        if (!this._isTouching) return;
        this._canvas.releasePointerCapture(event.pointerId);
        const touchPoint = this._tpContainer.remove(event.pointerId);

-       // FIXME 暂时用touchUp替代，链路未实现cancel
-       this._dispatchEvent('touchUp', this._tpContainer.getPoints());
+       this._dispatchEvent('touchCancel', this._tpContainer.getPoints());
        if (this._tpContainer.isEmpty()) {
            this._isTouching = false;
        }
    }
```

### 2. State Machine Transitions
In [operation-state.js](file:///home/fqmoon/code/wasm-webgpu/src/js/touch/operation-state.js), update the state transition map for `drawing` state to handle the `'touchCancel'` event explicitly, transitioning to `'none'` with a `'cancel'` action:
```javascript
    drawing: {
        touchDown: { target: 'dragging_2_pointer', action: 'cancel' },
        touchMove: 'drawing',
        touchUp: 'none',
        touchCancel: { target: 'none', action: 'cancel' }, // Added for cancel support
    }
```

### 3. State Machine dispatch Action Handling
Update the state machine's dispatch logic to inspect the descriptor's action and call `onCancel(event)` instead of `onExit(event)` when the action is `'cancel'`.

This ensures all system-level interrupts immediately trigger a safe discard (`strokeCancel()`) rather than persisting half-finished lines to the layer.
