[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# n1paper

A handwriting engine written in WebGPU and WebAssembly: layers, render scheduling, editing commands and the bytes of a `.n1paper` file all live here. Your DOM, your input events and your storage stay yours.

## Write with it first

**[Open the app →](https://fqmoon.github.io/n1paper/)**

That notebook is this engine, in the browser, with nothing to install and no account: the grid paper, the pens full of light, the leaves that fly off the tip — every one of them is a layer of WGSL rendered by the SDK you are reading about. Seeing it write is the fastest way to understand the rest of this file.

[Overview of the project](https://github.com/fqmoon/n1paper/blob/master/README.en.md) · [简体中文](https://github.com/fqmoon/n1paper/blob/master/packages/sdk/README.zh.md) · Needs WebGPU (Chrome / Edge 113+, Safari 26+, Firefox 141+ on Windows only)  
Shader spec: [`shader-api.md`](https://github.com/fqmoon/n1paper/blob/master/packages/sdk/docs/shader-api.md) ([Chinese translation](https://github.com/fqmoon/n1paper/blob/master/packages/sdk/docs/shader-api.zh.md)), shipped as `n1paper/shader-api.md` and `n1paper/shader-api.zh.md`. Hand it to an agent, describe the effect you want, paste the result back into the editor and apply.

## Install

```bash
npm i n1paper
```

Pure ESM, `import` only. The runtime must have WebGPU.

## Minimal usage

```js
import { N1Paper } from 'n1paper';
// The wasm ships in the same release as the JS; the SDK refuses to start when the two versions differ.
// With a bundler that supports `?url` (Vite, for example) this import gives you the packaged file:
import wasmUrl from 'n1paper/n1paper-core.wasm?url';

const paper = await N1Paper.create({
    canvas: document.querySelector('canvas'),
    wasmUrl,
    layers: [{}, { shaderSource: glowShader }],
});

// x and y are normalized view coordinates; radius is the final world radius you computed
paper.beginStroke({ x: 0.0, y: 0.0, radius: 0.004 });
paper.addStrokePoint({ x: 0.1, y: 0.02, radius: 0.005 });
paper.endStroke();
paper.requestRender();
```

`wasmUrl` has to be a URL string that resolves to the `n1paper-core.wasm` shipped in the package. A bundler with `?url` support hands you that string; without one, copy the file out of the package and serve it from a URL you control. TypeScript only knows the `?url` import through the bundler's ambient declarations (`vite/client`, or your own `declare module '*?url'`); without them a type check reports `TS2307`.

`N1Paper.create()` rejects with `WebGPUUnavailableError`; its `reason` tells the three cases apart: insecure context, no WebGPU in the browser, `navigator.gpu` present but no adapter.

## Input stays yours

The SDK listens to nothing, normalizes no coordinates, and cannot see pressure:

- **Strokes**: pressure, speed, tilt and sampling cadence are yours to decide. Fold them into each point's `radius` and hand the point over. `x` and `y` are finite view coordinates and may sit outside the canvas.
- **Pointer**: `setPointerState()` publishes a snapshot (position, device class, action, tool class and size) that shaders read through `n1_pointer()`; call `clearPointerState()` when the pointer leaves. A tool is a property of the pointer — no pointer, no tool.
- **View**: your gestures drive `pan()`, `zoomAt()` and `transformView()`. Layers can pan and zoom together or independently.

## Layers and shaders

A paper is a list of layers, each one an editable piece of WGSL:

```js
paper.layers.items              // in composition order
paper.layers.active             // the active layer, never null
const layer = paper.layers.add();

const material = layer.getBrushMaterial();
await material.setShaderSource(myShaderSource);
material.getParameterDefinitions();   // the panel is built from this
material.getParameterValues();
material.setParameter('width', 0.012);
material.getShaderCompilationDiagnostics();   // non-empty means this source did not compile
material.isUsingFallbackPipeline();           // fell back to the default brush after a failed compile
```

Rewrite a layer's shader and you rewrite what that layer draws. The shader declares its own parameters and defaults in its metadata block; see `n1paper/shader-api.md`.

## Paper files

`exportPaperFile()` returns a `Uint8Array`; `importPaperFile()` takes the same bytes:

```js
const bytes = paper.exportPaperFile();
await paper.importPaperFile(bytes);   // transactional: every layer parses before the paper is replaced
```

Writing files, storing in IndexedDB and syncing are the host's job. Import reports warnings about shader version and parameter restoration without blocking the paper from loading.

## Rendering and events

- `requestRender()` asks for a frame; `captureImage()` hands back the `ImageBitmap` of the most recent successful output.
- `paper.animation` drives the animation clock across frames: `setFrameRate()` (`0` freezes, `Infinity` follows the display), `pause()`, `resume()`, `setTime()`.
- Events: `contentchange`, `viewchange`, `frame`, `rendererror`, `devicelost`. `frame` means the compositing commands were submitted; `rendererror` means that frame produced no output.

## What it does not do

No UI, no toolbar or layer panel, no file download, no IndexedDB, no keyboard shortcuts, no coordinate smoothing — all of that lives on the host side. The SDK promises one thing: give it a canvas, a wasm URL and normalized samples, and it gives you a visible paper and exportable bytes.

## Versions and compatibility

- The SDK version and the WASM version must match; on a mismatch the SDK refuses to start.
- The shader API carries its own version number, exported as `SHADER_API_VERSION` (20 today) and floored by `COMPATIBLE_SHADER_API_VERSION`. Source below the compatibility floor takes no part in composition, falls back to the default brush and reports a warning.
- The paper format is 0.x and still moving; export any paper you care about.

## License

MIT © 2026 [fqmoon](https://github.com/fqmoon)
