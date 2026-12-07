// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

// The two version numbers this build carries, injected at build time by Vite's
// `define` from the App and SDK manifests. Every surface reads these constants —
// the corner label, the boot overlay and the diagnostics export — so a number is
// never assembled from a second source at runtime.
//
// `__N1PAPER_APP_VERSION__` / `__N1PAPER_SDK_VERSION__` are replaced by literals
// during the build and in the browser test run; see `vite.config.ts`.

declare const __N1PAPER_APP_VERSION__: string;
declare const __N1PAPER_SDK_VERSION__: string;

/** The App's own version, from `packages/app/package.json`. */
export const APP_VERSION: string = __N1PAPER_APP_VERSION__;

/** The version of the SDK this App was built against. */
export const SDK_VERSION: string = __N1PAPER_SDK_VERSION__;
