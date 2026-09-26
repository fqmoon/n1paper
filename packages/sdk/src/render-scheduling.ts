// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/**
 * Determines whether an input event needs a render frame.
 *
 * Pen input always needs a frame to display the active transient Stroke.
 * Eraser input needs one only after the Layer has changed renderable history.
 * This is presentation policy: WASM only reports drawing-data changes.
 *
 * @param {{ type?: string }?} brush
 * @param {{ _isFullRebuildDirty: () => boolean }} layer
 * @returns {boolean}
 */
export function shouldRequestRenderForStroke(
    brush: { type?: string } | null | undefined,
    layer: { _isFullRebuildDirty(): boolean },
): boolean {
    return brush?.type !== 'eraser' || layer._isFullRebuildDirty();
}
