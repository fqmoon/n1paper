[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# -1paper

<img src="docs/assets/logo.webp" alt="The -1paper logo, written in real ink, with a rainbow flowing through the strokes" width="640">

A handwriting notebook you can actually write in — and a Shadertoy-like shader sandbox, where every layer is an editable WGSL shader.

[简体中文](README.md) · English

[**Open the app**](https://fqmoon.github.io/n1paper/) · Needs WebGPU (Chrome / Edge 113+, Safari 26+, Firefox 141+ on Windows only). If the canvas stays blank, see [Known limitations](#known-limitations).

**The app UI is available in Chinese and English** — switch it in Settings, under the interface section. The guides linked below are Chinese only for now; translating them is still on the list. The Shader API document is the exception: English is its original version, with a Chinese translation next to it.

<img src="docs/assets/stroke-writing.webp" alt="The word -1paper written by hand: the ghost pen's shadow follows the tip and leaves fly out of it" width="900">

## Three steps to a first stroke

1. Open the app. An empty workspace opens a Logo paper: five layers with the logo already painted on them — grid paper, ghost pen, rainbow, one layer left for you, leaves floating on top. The **New** button (`+ 新建` in the Chinese interface) instead creates a blank paper of three layers: grid paper, one layer left for you, and a pointer ring.
2. Pick a pen and write. Scroll to zoom, hold Space or Ctrl/⌘ and drag to pan, keep the pen down without moving for half a second and that stroke turns into an eraser.
3. Open a layer's shader, change it, apply. That layer redraws immediately.

<img src="docs/assets/guide-workspace-papers.webp" alt="The paper list and new-paper button on the left, the layer rail on the right, and hand-written annotations on the canvas reading: a workspace is a set of papers, each can be imported or exported on its own, entirely offline" width="1100">

The left side is a workspace: one workspace holds many papers. Each paper exports as a `.n1paper` file; the whole workspace exports as one `.n1workspace` file.

## Where your papers live

In this browser's IndexedDB, isolated per address. There is no account, no server and no telemetry — nothing leaves your machine.

Open the app at a different address and you get empty storage, so either export, or do not leave a paper you care about only here. The paper format is also still moving (0.x) and stays backward compatible from release onward; until then, exporting is the safe answer.

**Data retention**: a browser under storage pressure may clear this site's local data. Installed as an app it is more likely to be kept; the Storage section in Settings shows whether that retention is currently granted, and once granted the browser will not clear it automatically — still, export papers you care about. See [Installing as an app (PWA)](docs/install.md) (Chinese) for how to install it.

On iOS, an app added to the home screen and Safari tabs keep separate storage: a fresh install opens an empty workspace while the Safari papers stay where they were. Export the workspace from the workspace menu in Safari, import it in the home-screen app, and keep writing in one of the two.

## Offline use

The site works fully offline: after the first online load finishes caching the assets, it opens and keeps writing offline, and a new version takes effect on the next launch. Installed as an app it also runs in its own window; see [Installing as an app (PWA)](docs/install.md) (Chinese).

## Every layer is a shader

The grid paper, the rainbow pen, the leaves that fly off the tip: all three are the same mechanism, a piece of WGSL attached to a layer. Rewrite the layer and you rewrite the tool.

This is an excerpt from the HUD template. The metadata block declares the layer's name, description and parameters, and the app builds the panel from it:

```wgsl
/* @n1paper meta
title name="HUD" description="Draws a hover ring and halo for the pointer; shows a window on finger touch so you can see the point the finger covers." description[zh-Hans]="指针悬停时绘制光圈与光晕；手指触摸时在触点上方显示视窗。"
n1_param_draw_color color #1AC7FFB3 control=color_picker label="Drawing Color" label[zh-Hans]="书写颜色"
n1_param_hover_radius f32 20 min=8 max=100 label="Hover Radius" label[zh-Hans]="悬停半径"
*/

@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    var result = n1_previous_color(position.xy);  // whatever is already painted below
    let pointer = n1_pointer();
    // build a glow and a ring from the pointer position, radius and distance, then composite them onto result
    return result;  // return what was there wherever nothing is drawn, or the ink below is lost
}
```

Display text in the metadata block uses an untagged default (English in the built-in templates) plus a Simplified Chinese `[zh-Hans]` variant; the app picks by interface language.

When compilation fails the editor says which line and column, and why. Fix it and apply again.

<img src="docs/assets/guide-layer-shader-entry.webp" alt="In the layer panel, each layer has two buttons on the right that open the template library and the shader editor" width="1100">

Those two buttons on every layer row are the whole entry point. The interface map, keyboard shortcuts and settings live in the [user guide](docs/guide.md) (Chinese).

## Let an agent write these

The entire API is one document: [`shader-api.md`](packages/sdk/docs/shader-api.md), written in English; the [Chinese translation](packages/sdk/docs/shader-api.zh.md) sits next to it. Hand it to an agent, describe the effect you want, paste the result back into the editor and apply — the effect is now on your pen.

Know the boundary before you promise yourself a fluid simulation: a shader reads each point's position and radius, and nothing else. No pressure, tilt, speed or per-point colour — pressure is folded into the radius in the app, long before a shader sees it. Continuous animation, pointer state and a buffer that persists across frames are the three ways around that.

## Features

| | |
| --- | --- |
| **Writing** | Pen, finger and mouse · pressure folded into stroke width · smoothed trajectories · erasure hit-tested on the GPU · undo and redo · hold the pen still for half a second to erase |
| **Layers** | Any number of layers · reorder, duplicate, hide, delete · one shader per layer with a parameter panel the shader declares itself · pan and zoom either linked across layers or independent |
| **Shaders** | WGSL editor with line-numbered diagnostics · parameter panels generated from the shader's own declaration · template library with animated previews · buffers that persist across frames |
| **Papers** | Many papers per workspace · autosave to the browser · import and export `.n1paper` and `.n1workspace` |
| **PWA** | Installable as an app in its own window · reopens and keeps writing offline after the first load · updates take effect on the next launch · persistent storage can be requested |

Seven templates ship with the app: Ink Pen (水性笔), Grid Paper (网格纸), HUD, Falling Leaves (落叶特效), Rainbow (彩虹), Ghost Pen (重影笔), Outline Pen (描边笔).

## Use it as an SDK

`N1Paper` is the engine the app is built on. It owns layers, rendering, editing commands and the `.n1paper` bytes; it does not own your DOM, your input events or your storage.

```js
import { N1Paper } from 'n1paper';

const paper = await N1Paper.create({
    canvas: document.querySelector('canvas'),
    wasmUrl: new URL('n1paper/n1paper-core.wasm', import.meta.url).href,
    layers: [{}, { shaderSource: myGlowShader }],
});

// x/y are normalized view coordinates; radius is the final world-space radius
// computed by the caller — the SDK never sees pressure
paper.beginStroke({ x: 0.0, y: 0.0, radius: 0.004 });
paper.addStrokePoint({ x: 0.1, y: 0.02, radius: 0.005 });
paper.endStroke();
paper.requestRender();
```

Install:

```bash
npm i n1paper
```

ESM only, and browser only — it needs WebGPU. It is the engine without a UI: toolbars, the layer panel, storage and shortcuts stay with the host.

## How it is built

```bash
npm run dev     # build the SDK's debug output, then start the app
npm run build   # bundle the SDK, then the app
npm test
```

- **App** (`packages/app`) — React UI, input, tools, files, browser persistence, autosave.
- **SDK** (`packages/sdk`) — layers, render scheduling, editing commands, paper file containers.
- **WASM core** (`packages/sdk/wasm`, C) — stroke storage, spatial indexing, binary encoding.
- **Layers** — each one is a WGSL pass over the previous layer's image, with an optional buffer that persists across frames.

<img src="docs/assets/architecture.png" alt="Diagram: the app drives the SDK, which drives a WebAssembly core and a WebGPU renderer, where each layer is a shader pass" width="800">

Environment, directory layout, how to use the shader API, template contributions and tests are in the [developer guide](docs/dev/guide.md) (Chinese). The decisions behind those boundaries are recorded in [`docs/adr`](docs/adr), also in Chinese.

## Known limitations

- **WebGPU is required.** No WebGPU, no canvas. This is the renderer, not a fallback path.
- **0.x.** The paper format is still moving; backward compatibility starts at release. Until then, export what matters.
- **No account, no sync, no telemetry.** Papers do not follow you between browsers or machines; `.n1paper` files do.
- **Guides are Chinese only for now.** The app UI switches between Chinese and English, and the Shader API document is English with a Chinese translation; the user guide and developer guide are still Chinese.

## Contributing

Shader contributions are welcome — a good one is a real tool, not a variant of an existing one. To be accepted:

1. It lives in `packages/app/src/shaders/` and is registered in `packages/app/src/templates/system-shader-templates.ts`. The water-ink pen is the SDK's default brush and lives in `packages/sdk/src/` instead.
2. It declares its name, description and parameter labels/descriptions in the `@n1paper meta` block with untagged English defaults and Simplified Chinese `[zh-Hans]` variants, so the library can preview it and the parameter panel can follow the interface language.
3. Its preview renders, its API version matches, and animating it does not tank the frame rate.
4. It is not a duplicate of an existing template, and not the same effect with a different colour.

Bugs and questions go to [Issues](https://github.com/fqmoon/n1paper/issues). Issues in English or Chinese are both fine.

## License

MIT © 2026 [fqmoon](https://github.com/fqmoon). See [LICENSE](LICENSE).
