[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Changelog

User-visible changes only. Refactors, documentation and internal test work are not listed here; they live in the repository history.

What stays true across releases:

- The JS bundle and the WASM core ship together, and the SDK refuses to start when their versions differ. A mismatched pair is never a supported combination.
- The shader API carries its own version, 20 today, with a compatibility floor of 20. Source written below the floor takes no part in composition and falls back to the default brush.
- The paper container is 0.1. A paper written in container 0.1 stays readable from 0.50.0 onward; the promise is attached to that version number, not to "whichever SDK wrote it".

Newest release first.

## 0.50.0 (2026-12-03)

### Added
- The engine is on npm as `n1paper`, pure ESM, WebGPU required. When it cannot start, `N1Paper.create()` rejects with `WebGPUUnavailableError` and the reason tells the three cases apart: insecure context, no WebGPU in the browser, and `navigator.gpu` without an adapter.
- The WASM core is its own entry, `n1paper/n1paper-core.wasm`, and the host resolves it to a URL it passes as `wasmUrl` — `new URL(..., import.meta.url)`, or a bundler's `?url` import. TypeScript only knows the second form through the bundler's ambient declaration (`vite/client`, or your own `declare module '*?url'`), and reports `TS2307` without it.
- The shader specification travels inside the package as `n1paper/shader-api.md`: the available types and functions, how a layer declares its parameters, and the rendering semantics a shader author works against. This release ships it in Chinese.
- A layer's shader declares its own parameters and defaults, so a host builds its control panel from `getParameterDefinitions()` instead of keeping a parallel list that can drift.
