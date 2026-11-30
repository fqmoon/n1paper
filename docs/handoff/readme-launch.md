[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# README 与公开发布方案

## 0. 这份文档是什么

公开发布前，README 与配套文档的定稿依据。英文正文草案已写到"复制即可定稿"的程度，其余是规格与清单。

- 状态：方案，未执行。仓库里目前没有改动。
- 去向：发布前删除（见 §7 发布前检查清单，待确认）。
- 不覆盖：workflow 文件全文、素材录制的操作步骤细节。

已落地：`.github/workflows/ci.yml`（2026-11-30，单提交 `9b0f293`）。它只做构建与校验——装依赖、建 SDK、typecheck、建 App、node-only 测试、上传 `app-dist`——**不包含部署**，部署见 §8。浏览器测试有意排除（runner 无 GPU）。

---

## 1. 判据与读者

陌生人在仓库里只问三个问题，按顺序解决：

| 层 | 问题 | 由什么回答 |
| --- | --- | --- |
| 1 | 这是什么，跟我有关系吗 | logo 动图、一句话定位、首屏 |
| 2 | 我能用吗，怎么开始 | 打开链接、三步、功能边界 |
| 3 | 它靠谱吗，出问题去哪 | 数据在哪、已知限制、参与入口 |

读者顺序：**App 使用者 → SDK 开发者 → 技术同行**。README 的物理顺序必须与之一致，架构放最后。

三层里第 3 层最容易漏，因为它要求作者主动说自己的坏话。本方案把四件"坏话"固定下来：需要 WebGPU、0.x 格式可能不兼容、界面只有中文、没有账号与同步。

---

## 2. 现状：四道门槛

| 门槛 | 后果 | 处理 |
| --- | --- | --- |
| 需要 WebGPU | 打不开的人比想象中多 | 首屏即声明浏览器要求，不作为免责条款藏在末尾 |
| 只能 clone 才能看到画面 | 对使用者是死路 | GitHub Pages 是产品本体，不是"试用" |
| 只有中文 | 英文读者第一屏就困惑 | 英文 README 为默认，界面语言状态写在语言行 |
| 0.x，文稿格式还在变 | 第一个丢笔记的人会来开 issue | 与"请导出"绑成一条，写在已知限制 |

---

## 3. README 英文正文草案

以下整块可直接另存为 `README.md`。图片路径假设素材放在 `docs/assets/`。

````markdown
# -1paper

<img src="docs/assets/logo.gif" alt="The -1paper logo drawn as real ink strokes, with a rainbow shader flowing through the letters" width="640">

**A Shadertoy-like handwriting notebook — every layer is an editable WGSL shader.**

Shadertoy lets you look at other people's shaders. Here you write the shader that draws your own ink.

[**Open the app**](https://fqmoon.github.io/n1paper/) · [简体中文](README.zh-CN.md) · The app UI is currently Chinese only.

Needs a WebGPU browser — Chrome or Edge 113+. If the canvas stays blank, see [Known limitations](#known-limitations).

## Three steps to a first stroke

<img src="docs/assets/guide.png" alt="The app with three numbered callouts: the paper list, the pen in the toolbar, and the layer rail that opens the shader editor" width="800">

1. Open the app. A new paper opens on the logo, painted across five layers.
2. Pick a pen and write. Scroll to zoom, hold Space or Ctrl and drag to pan.
3. Open a layer's shader, change it, apply. The layer redraws immediately.

<!-- 校对项：三个标注必须与实际界面一致（文稿列表位置、工具栏画笔、图层侧栏与 Shader Editor 入口、导出入口）。 -->

## What it is

- An infinite canvas for pen, touch and mouse, with layers, undo and redo, autosave, and `.n1paper` files you can export.
- Every layer is a WGSL fragment shader. It receives your strokes, the pointer and the image below it, and returns that layer's color.
- Everything runs in the browser on WebGPU and a WebAssembly core written in C. No account, no server, nothing uploaded.

<img src="docs/assets/paper.png" alt="A paper with handwriting across several layers, the paper list on the left and the layer rail on the right" width="900">

## Layers are shaders

The grid paper, the rainbow pen, the leaves that fly off the pen tip: all three are the same mechanism, a few dozen lines of WGSL attached to a layer. Rewrite the layer and you rewrite the tool.

A layer shader declares its own name, description and controls, and the app builds the panel from that declaration:

```wgsl
/* @n1paper meta
title name="Glow Ink" description="Draw this layer's strokes with a soft outer glow."
n1_param_glow color #FF3355FF
n1_param_width f32 0.01 min=0 max=0.05
*/

@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let previous = n1_previous_color(position.xy);
    // Walk this layer's strokes: n1_stroke_count(), n1_stroke(i), n1_point(index).
    // Return the color composited over previous; keep previous where nothing is drawn.
    return previous;
}
```

Compile errors come back with a line number and the reason. Applying re-renders the layer.

<img src="docs/assets/stroke-writing.gif" alt="A single pen stroke written across the page, with leaves flying out of the pen tip as it moves" width="900">

## Your agent can write these

The entire API is one document: [`shader-api.md`](packages/sdk/src/shader-api.md). Hand it to an agent and describe the effect you want.

1. Give your agent `shader-api.md`.
2. Describe the effect — "a glow along the ink that shifts hue with distance from the pen".
3. Paste the returned source into the app's Shader Editor.
4. Press Apply. If it fails, the editor shows the line and the reason.

Know the boundary before you promise yourself a fluid simulation: a shader reads each point's position and radius, not pressure, tilt, speed or per-point color. Continuous animation, pointer input and a buffer that persists across frames are how you work around that.

## Features

| | |
| --- | --- |
| **Writing** | Pen, touch and mouse · pressure from a pen becomes width · smoothed trajectories · GPU-side stroke hit testing for the eraser · undo and redo |
| **Layers** | Any number of layers · reorder, duplicate, hide, delete · per-layer opacity · per-layer shader · pan and zoom held independently per layer, or linked |
| **Shaders** | WGSL editor with line-numbered diagnostics · custom controls generated from the shader's own declaration · a template library with animated previews · persistent buffers for cross-frame effects |
| **Papers** | Multiple papers in one workspace · autosave to the browser · import and export `.n1paper` |

Seven templates ship with the app: 水性笔 (water-ink pen), 网格纸 (grid paper), 指针光圈 (pointer ring), 落叶特效 (falling leaves), 彩虹 (rainbow), 重影笔 (ghost pen), 描边笔 (outline pen).

## Where your notes live

In this browser's IndexedDB, at this address. There is no account, no server and no telemetry — nothing leaves your machine. Export to `.n1paper` to keep a copy, or to move a paper to another machine.

Because storage is tied to the address, export before you rely on a paper you cannot lose. Note also that this is a 0.x project: a later version may not open a paper written today. Export is the answer to both.

## Use it as an SDK

`N1Paper` is the engine the app is built on. It owns layers, rendering, editing commands and the `.n1paper` bytes; it does not own your DOM, your input events or your storage.

It takes a canvas, a WASM URL and normalized stroke samples:

```js
import { N1Paper } from 'n1paper';

const paper = await N1Paper.create({
    canvas: document.querySelector('canvas'),
    wasmUrl: new URL('n1paper/n1paper-core.wasm', import.meta.url).href,
    layers: [{}, { shaderSource: myGlowShader }],
});

paper.beginStroke({ x: 0.0, y: 0.0, radius: 0.004 });
paper.addStrokePoint({ x: 0.1, y: 0.02, radius: 0.005 });
paper.endStroke();
paper.requestRender();
```

The package is not published to npm yet; build it from this repository. See [`shader-api.md`](packages/sdk/src/shader-api.md) for the shader side and `packages/sdk/src` for the API surface.

## How it is built

- **App** (`packages/app`) — React UI, input handling, tools, files, browser persistence, autosave.
- **SDK** (`packages/sdk`) — layers, render scheduling, editing commands, paper file containers.
- **WASM core** (`packages/sdk/wasm`, C) — stroke storage, spatial indexing, binary encoding.
- **Layers** — each one is a WGSL pass over the previous layer's image, with an optional persistent buffer.

<img src="docs/assets/architecture.png" alt="Diagram: the app drives the SDK, which drives a WebAssembly core and a WebGPU renderer, where each layer is a shader pass" width="800">

The design decisions behind the boundaries are recorded in [`docs/adr`](docs/adr). Those documents are in Chinese.

## Known limitations

- **WebGPU is required.** No WebGPU, no canvas. This is the renderer, not a fallback path.
- **0.x.** Paper files written today may not open in a later version. Export what matters.
- **No account, no sync, no telemetry.** Papers do not follow you between browsers or machines; `.n1paper` files do.

## Contributing

Shader contributions are welcome — a good one is a real tool, not a variant of an existing one. To be accepted:

1. It lives in `packages/app/src/shaders/` and is registered as a system template.
2. It declares its name and description in the `@n1paper meta` block, so the library can preview it.
3. Its preview renders, its API version matches, and animating it does not tank the frame rate.
4. It is not a duplicate of an existing template, and not the same effect with a different color.

Bugs and questions go to [Issues](https://github.com/fqmoon/n1paper/issues). Issues in English or Chinese are both fine.

## License

MIT © 2026 [fqmoon](https://github.com/fqmoon). See [LICENSE](LICENSE).
````

## 4. 中文版：`README.zh-CN.md`

不是逐句翻译，四处必须改写：

| 位置 | 改写理由 |
| --- | --- |
| 首屏 | 中文读者不需要"Shadertoy 是什么"的铺垫，直接给类比的结论 |
| 语言行 | 中文版不再声明"界面只有中文"，改为说明"内部文档与界面均为中文，英文 README 供国际读者" |
| 三步 | 措辞更短，中文读者扫读更快 |
| Known limitations → 已知限制 | 不用逐条重建，但要保留"导出"这一动作 |

两版顶部互链，英文版在前：

```markdown
[English](README.md) · 简体中文
```

保持结构一一对应：同一节、同一顺序、同样的图。唯一的例外是素材 alt 文本——中文版写中文，不翻译英文 alt。

---

## 5. 配套文档

### `WHY.md`（根目录，中英同文件）

一份文件，先英文后中文，各 200 词以内。结构：

1. 为什么做这个：市面上的手写软件把效果锁死在固定笔刷里。
2. 为什么是 shader：一层一段 WGSL，是唯一能让"效果"变成用户可改的东西的形状。
3. 名字由来（待确认是否写）。
4. `Later, maybe` / 远景：可离线安装的 Web 应用、桌面批注应用、Shader 模板库网站。一行一条，不写时间，不写成计划。

远景区分于欠账：欠账是"打算做、还没做"，进 README；想法是"想过、还没决定做"，只进这里。

### `CONTRIBUTING.md`

1. 环境：Node 20+、emsdk（`emcc`/`emcmake`）、cmake、`envsubst`。
2. 命令：`npm run dev` / `npm run build` / `npm test` / 两个 `typecheck`。
3. 代码约定：SPDX 头、`npm run typecheck --workspace=...` 必须过。
4. Shader 投稿的四条件（同 README 的 Contributing 一节，此处展开验收方式）。
5. 测试与浏览器环境指向 `docs/dev/browser-test-environment.md`。

### `docs/guide.md`

应用内不做帮助，所以这是唯一的上手入口，与 README 同级：

1. 第一次打开：新文稿、Logo 五层、活动层。
2. 工具与画笔：宽度、压力、橡皮、撤销。
3. 图层：增删、顺序、显隐、不透明度、视图联动。
4. Shader：编辑器、应用、参数面板、模板库。
5. 文稿：自动保存、多文稿、导入导出 `.n1paper`、数据在哪、备份建议。

---

## 6. 素材规格

素材必须在当前设备之外产出：本机没有 `emcc`，也拿不到 WebGPU 设备（只有 `/dev/dri/card0`，无 render 节点），既构建不了 App 也渲染不出画面。

### 规格

| 文件 | 内容 | 尺寸 | 帧 | 备注 |
| --- | --- | --- | --- | --- |
| `docs/assets/logo.gif` | Logo Paper 静止时彩虹在墨迹里流动 | 640 宽 | 20fps × 84 帧 = 4.2s | 无需对齐，理由见下 |
| `docs/assets/stroke-writing.gif` | 一笔书写，落叶从笔尖飞散 | 960 宽 | 25fps × 4–5s | 单次播放，不要求循环 |
| `docs/assets/paper.png` | 有真实内容的文稿全景，含左右侧栏 | 1600×1000 | — | 空画布无效 |
| `docs/assets/guide.png` | 同画面叠 1/2/3 标注 | 同上 | — | 标注需与实际界面一致 |
| `docs/assets/architecture.png` | App → SDK → WASM/WebGPU 四段 | 800 宽 | — | 与 §3 架构一节一致 |

### 无缝循环

彩虹 shader 一个调色板循环是 4.194304 秒（`flow_speed = 1`）。84 帧 × 50ms = 4200ms，与周期差 5.7ms，即相位误差 0.14%、条带位移不到 0.1%——肉眼不可见，不需要任何相位对齐裁切。

### 编码

```bash
ffmpeg -framerate 20 -i frames/%04d.png \
  -vf "scale=640:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=192:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=3" \
  -loop 0 logo.gif
```

GIF 每帧 256 色，彩虹渐变必须靠抖动才能不出色带。预计 2–4MB；超过 4MB 时优先降宽度，而不是降帧率。

### 录制方式

优先用脚本按固定间隔抓帧再合成（尺寸、帧率、循环都可控、可重录），其次才是系统录屏后裁切。书写段需要 `pointerType: 'pen'` 且带压力的合成事件，否则 App 会按缺失压力给出的基准宽度画成等宽笔画，看不出起收笔。

---

## 7. 发布前检查清单

- [ ] 五份素材已进仓库，README 中无一处破图
- [ ] 三步与真实界面对得上（文稿列表、画笔、图层侧栏、Shader Editor、导出入口）
- [ ] 英文 `README.md` 与 `README.zh-CN.md` 互链正确
- [ ] `WHY.md`、`CONTRIBUTING.md`、`docs/guide.md` 就位
- [ ] **全历史扫凭据**：转 public 等于公开全部 `git log`，删掉的文件仍在历史里。扫出即先改写历史，转完再改来不及
- [ ] 确定部署分支，并让它与 `dev` 对齐（`master` 曾落后 60+ 提交，直接部署会发出旧版）
- [ ] "数据绑在这个地址上"一句已写入，并给出导出路径
- [ ] 已知限制三条例齐，0.x 一条与导出绑在一起
- [ ] 公开范围确认：`docs/`（ADR、CONTEXT、dev 等）与 `.agents/` 是否随仓库公开
- [ ] Issue 模板就位
- [ ] 本文档删除

顺序不可颠倒：**素材到位 → README 定稿 → 仓库公开 → 站点上线 → 对外宣布**。先公开再补动图，首发就没有"真实渲染的动画 logo"了。

---

## 8. 发布之后：GitHub Pages 上线

站点在**仓库转 public 之后**做，不早于转公开。原因只有一条：免费账号的私有仓库开不了 Pages，开关在转 public 那一刻才出现。

三层时间线要分清：转 public（仓库可见）≠ 站点可用 ≠ 对外宣布。中间没有人访问，正是低风险窗口。

| 时刻 | 动作 | 谁能看到 |
| --- | --- | --- |
| T1 | 仓库转 public | 理论上任何人，实际没人知道 |
| T2 | Settings → Pages → Source 选 GitHub Actions，触发部署 | 同上 |
| T3 | 真机验收（写、存、导出、刷新重开） | 同上 |
| T4 | 对外宣布 | 才开始有人来 |

### T2 要改的代码

1. **`base`**：`packages/app/vite.config.ts` 改为 `base: command === 'build' ? '/n1paper/' : '/'`。不配则 JS/CSS/wasm 在 `/n1paper/` 下全部 404。dev 不受影响。
2. **deploy job**：复用 `.github/workflows/ci.yml` 的 build，追加 `upload-pages-artifact`（`packages/app/dist`）与 `deploy-pages`；需要 `pages: write`、`id-token: write` 与 `environment: github-pages`。
3. **子路径冒烟**：构建后把 dist 挂到 `/n1paper/` 下起静态服务器，请求 `index.html`、打包后的 JS 与 `.wasm`，非 200 即失败。防的是"CI 绿而站点白屏"。

### T3 之前应补的体验项（按优先级）

| 优先 | 项 | 现状 |
| --- | --- | --- |
| 1 | WebGPU 不可用时的提示页 | 目前直接把 SDK 的英文异常 `WebGPU not supported by this browser or device` 显示在启动遮罩上，中文界面配一句英文报错，没有浏览器版本建议，也没有回 README 的链接 |
| 2 | 站点元信息 | `index.html` 只有 `<title>`；缺 `meta description` 与 `og:image`（用静态 PNG，不要 GIF），分享预览为空 |
| 3 | 版本号可见 | 全仓库不显示 `0.26.0`；`N1Paper.version` / `wasmVersion` 已有，放进状态栏或帮助弹层 |
| 4 | favicon | 没有，浏览器标签是空白文档图标 |
| 5 | 帮助入口 | 应用内帮助不做，站点上至少要有一条到 `docs/guide.md` 的路径 |

### 之后

- 每次推部署分支自动发布；`dev` 不入站。
- 本站点无账号、无同步、无遥测；`IndexedDB` 按 origin 隔离，换地址即等于换一份空存储。

---

## 9. 方案里已按默认写入的取值

以下取自在本次讨论中未获明确回应、按推荐默认写入草案的项。任一项要改，只影响对应小节：

| 项 | 取值 |
| --- | --- |
| 定位副句 | "Shadertoy lets you look at other people's shaders. Here you write the shader that draws your own ink." |
| agent 一节 | 独立成节，不并入功能表 |
| Shader 投稿验收 | 四条（位置、声明、可预览不掉帧、不重复不换色） |
| `shader-api.md` 语言 | 草案未标注；若英文读者承载力不足，在 agent 一节补 "Chinese only for now" |
| `WHY.md` 语言 | 中英同文件 |
| 0.x 格式风险 | 明写，且与导出建议合并为一条 |
