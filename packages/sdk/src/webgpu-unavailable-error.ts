// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

/**
 * Why no WebGPU device could be obtained. The three cases need different advice,
 * and they are indistinguishable from the outside: a browser without
 * `navigator.gpu`, a supported browser on a machine without a usable adapter, and
 * a page that is not a secure context.
 */
export type WebGPUUnavailableReason =
    /** The page is not served over HTTPS or localhost, so the browser hides WebGPU. */
    | 'insecure-context'
    /** `navigator.gpu` is absent: the browser has no WebGPU at all. */
    | 'no-navigator-gpu'
    /** `navigator.gpu` exists, but `requestAdapter()` found no usable device. */
    | 'no-adapter';

/**
 * Thrown while initializing the renderer, before any document is touched.
 *
 * The message stays the plain English sentence it has always been, so existing
 * logging and tests keep reading the same text; `reason` is the machine-readable
 * classification callers should branch on.
 */
export class WebGPUUnavailableError extends Error {
    readonly reason: WebGPUUnavailableReason;

    constructor(reason: WebGPUUnavailableReason, message: string) {
        super(message);
        this.name = 'WebGPUUnavailableError';
        this.reason = reason;
    }
}
