[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Changelog

User-visible changes only. Refactors, documentation and internal test work are not listed here; they live in the repository history.

What stays true across releases:

- The JS bundle and the WASM core ship together, and the SDK refuses to start when their versions differ. A mismatched pair is never a supported combination.
- The shader API carries its own version, 21 today, with a compatibility floor of 20. Source written below the floor takes no part in composition and falls back to the default brush.
- The paper container is 0.1. A paper written in container 0.1 stays readable from 0.50.0 onward; the promise is attached to that version number, not to "whichever SDK wrote it".

Newest release first.

## 0.51.1 (2026-12-30)

### Fixed
- Continuous animation now renders on a fixed target schedule at the configured FPS instead of judging from the last actual render, so long-running shaders no longer drift or alternate between 33 and 50 ms gaps at 30 FPS on 60 Hz displays. Values stay unchanged; only scheduling moved. A long stall drops missed beats instead of catching up, and immediate renders such as pointer or stroke updates no longer shift the continuous cadence.

## 0.51.0 (2026-12-16)

### Added
- Shader display text can declare a Simplified Chinese variant next to its untagged default: write `name[zh-Hans]="水性笔"`, and the same `[zh-Hans]` tag on a parameter's `label` and `description`. Only `zh-Hans` is accepted (case-insensitively); any other language tag is a diagnostic, and an empty default still lets the variant serve every reader.
- Scan results expose the Simplified Chinese variant on exact fields `name_zh_hans`, `label_zh_hans` and `description_zh_hans`. The new exported `selectLocalizedText(record, field, languageTag)` returns that variant only for an exact `zh-Hans` request and otherwise falls back to the untagged default (then to the variant when no default is declared); the new `LocalizedTextField` type names the three display fields.
- `isCompatibleShaderApiVersion(version)` and `COMPATIBLE_SHADER_API_VERSION` are exported so a host can check whether a source's Shader API version is still accepted instead of comparing against the current version alone.
- `scanShaderParameters()` now exposes ABI hygiene warnings in `warnings`: declaring `@group` / `@binding` GPU resources reports a non-blocking `custom-gpu-binding` warning explaining that custom GPU bindings are not part of Shader API v21.
- `ShaderDiagnostic` now carries a stable required `code` next to `kind`, `line` and its English `message`; the new exported `ShaderDiagnosticCode` type names the values, so a host can localize warnings by code and fall back to `message` for unknown codes.

### Changed
- Shader API is now 21, with a compatibility floor of 20. Sources written for v20 keep composing on this runtime; sources using the `[zh-Hans]` tag should declare v21.
- The built-in Ink Pen shader now declares its display texts with untagged English defaults and Simplified Chinese `[zh-Hans]` variants.
- `n1paper/shader-api.md` and `n1paper/shader-api.zh.md` are updated for Shader API v21 and document the default text and Simplified Chinese variant rules.
- The default Shader compilation console report is now in English, matching the fixed-English SDK console output policy.

## 0.50.1 (2026-12-07)

### Added
- `n1paper/shader-api.zh.md` now exists next to `n1paper/shader-api.md`, so the specification ships in both languages and each one appears exactly once. The Chinese translation points at the English file as the authority.
- `n1paper/package.json` is an export. Tooling can read the version of the SDK that is actually installed instead of guessing a path inside it.
- `N1PaperOptions` is exported, so a host can type the object it hands to `N1Paper.create()`.

### Fixed
- The install example in the README resolved the core with `new URL('n1paper/n1paper-core.wasm', import.meta.url)`, which points at nothing after install. It now imports the file through the bundler — `import wasmUrl from 'n1paper/n1paper-core.wasm?url'` — and the note above explains the `TS2307` that follows without the bundler's ambient declaration.
- The shader specification is no longer duplicated inside the package. It moved out of `src` into the docs directory and is copied into `dist` once, which keeps the tarball at one copy per language.

## 0.50.0 (2026-12-03)

### Added
- The engine is on npm as `n1paper`, pure ESM, WebGPU required. When it cannot start, `N1Paper.create()` rejects with `WebGPUUnavailableError` and the reason tells the three cases apart: insecure context, no WebGPU in the browser, and `navigator.gpu` without an adapter.
- The WASM core is its own entry, `n1paper/n1paper-core.wasm`, and the host resolves it to a URL it passes as `wasmUrl` — `new URL(..., import.meta.url)`, or a bundler's `?url` import. TypeScript only knows the second form through the bundler's ambient declaration (`vite/client`, or your own `declare module '*?url'`), and reports `TS2307` without it.
- The shader specification travels inside the package as `n1paper/shader-api.md`: the available types and functions, how a layer declares its parameters, and the rendering semantics a shader author works against. This release ships it in Chinese.
- A layer's shader declares its own parameters and defaults, so a host builds its control panel from `getParameterDefinitions()` instead of keeping a parallel list that can drift.
