// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/**
 * Determines whether an input event needs a render frame.
 *
 * Pen input always needs a frame to display the transient drawing segment.
 * Eraser input needs one only after the Layer has changed renderable history.
 * This is presentation policy: WASM only reports drawing-data changes.
 *
 * @param {{ type?: string }?} brush
 * @param {{ getNeedsRedraw: () => boolean }} layer
 * @returns {boolean}
 */
export function shouldRequestRenderForStroke(
    brush: { type?: string } | null | undefined,
    layer: { getNeedsRedraw(): boolean },
): boolean {
    return brush?.type !== 'eraser' || layer.getNeedsRedraw();
}
