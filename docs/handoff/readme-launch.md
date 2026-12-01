[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# README 与公开发布方案

## 0. 这份文档是什么

公开发布前，README 与配套文档的定稿依据。英文正文草案已写到"复制即可定稿"的程度，其余是规格与清单。

语言决策（2026-12-02 改）：**默认 README 用中文，英文为 `README.en.md`**。原方案是英文默认、中文为 `README.zh-CN.md`，已推翻，理由与边界见 §4。

- 状态：方案，未执行。仓库里目前没有改动。
- 去向：发布前删除（见 §7 发布前检查清单，待确认）。
- 不覆盖：workflow 文件全文、素材录制的操作步骤细节。

已落地：`.github/workflows/ci.yml`（2026-11-30，单提交 `9b0f293`）。它只做构建与校验——装依赖、建 SDK、typecheck、建 App、node-only 测试、子路径校验、上传 `app-dist`——**不包含部署**，部署见 §8。浏览器测试有意排除（runner 无 GPU）。

站点预置已完成（2026-11-30）：`base` 统一为 `/n1paper/`、子路径校验进 CI、`pages.yml` 就位（仅 `workflow_dispatch`）。本地隧道配置移入不入库的 `packages/app/vite.tunnel.config.ts`。

---

## 1. 判据与读者

陌生人在仓库里只问三个问题，按顺序解决：

| 层 | 问题 | 由什么回答 |
| --- | --- | --- |
| 1 | 这是什么，跟我有关系吗 | logo 动图、一句话定位、首屏 |
| 2 | 我能用吗，怎么开始 | 打开链接、三步、功能边界 |
| 3 | 它靠谱吗，出问题去哪 | 数据在哪、已知限制、参与入口 |

读者顺序：**App 使用者 → SDK 开发者 → 技术同行**。README 的物理顺序必须与之一致，架构放最后。

三层里第 3 层最容易漏，因为它要求作者主动说自己的坏话。本方案把三件"坏话"固定下来：需要 WebGPU、0.x 格式可能不兼容、没有账号与同步。第四件"界面只有中文"只对英文版读者成立，写进 `README.en.md`，不进默认页。

---

## 2. 现状：四道门槛

| 门槛 | 后果 | 处理 |
| --- | --- | --- |
| 需要 WebGPU | 打不开的人比想象中多 | 首屏即声明浏览器要求，不作为免责条款藏在末尾 |
| 只能 clone 才能看到画面 | 对使用者是死路 | GitHub Pages 是产品本体，不是"试用" |
| 界面与内部文档只有中文 | 英文读者能读懂 README，翻第二页就断——`shader-api.md`、ADR、`CONTEXT.md` 全是中文 | 默认 README 用中文，但首屏三行内给出英文定位与 `README.en.md` 入口；英文版在首屏语言行明写界面与文档只有中文 |
| 0.x，文稿格式还在变 | 第一个丢笔记的人会来开 issue | 与"请导出"绑成一条，写在已知限制 |

---

## 3. 正文草案（英文，内容基准）

以下整块可直接另存为 `README.en.md`，它不是默认页。保留它作为**内容基准**：每节讲什么、讲多少先定在这里，中文默认版从它改写（见 §4）。图片路径假设素材放在 `docs/assets/`。

````markdown
# -1paper

<img src="docs/assets/logo.webp" alt="The -1paper logo drawn as real ink strokes, with a rainbow shader flowing through the letters" width="640">

**A Shadertoy-like handwriting notebook — every layer is an editable WGSL shader.**

Shadertoy lets you look at other people's shaders. Here you write the shader that draws your own ink.

[**Open the app**](https://fqmoon.github.io/n1paper/) · [简体中文](README.md) · The app UI and all documentation are currently Chinese only.

Needs a WebGPU browser — Chrome or Edge 113+. If the canvas stays blank, see [Known limitations](#known-limitations).

## Three steps to a first stroke

<img src="docs/assets/guide.png" alt="A screenshot of the app with hand-drawn arrows and labels pointing at the paper list, the pen in the toolbar, the layer rail, and the export entry" width="900">

1. Open the app. A new paper opens on the logo, painted across five layers.
2. Pick a pen and write. Scroll to zoom, hold Space or Ctrl and drag to pan.
3. Open a layer's shader, change it, apply. The layer redraws immediately.

<!-- 校对项：标注必须与实际界面一致——文稿列表位置、工具栏画笔、图层侧栏与 Shader Editor 入口、导出入口。标注是手绘的，图上一律用中文（默认 README 是中文，见 §6）——本块是英文版的对应说明文字，不是图的标注。CTAs 不加编号（三步只给 1/2/3）。 -->

## What it is

- An infinite canvas for pen, touch and mouse, with layers, undo and redo, autosave, and `.n1paper` files you can export.
- Every layer is a WGSL fragment shader. It receives your strokes, the pointer and the image below it, and returns that layer's color.
- Everything runs in the browser on WebGPU and a WebAssembly core written in C. No account, no server, nothing uploaded.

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

<img src="docs/assets/stroke-writing.webp" alt="The word -1paper written by hand across a grid page, with leaves flying out of the pen tip as it moves" width="900">

## Your agent can write these

The entire API is one document: [`shader-api.md`](packages/sdk/src/shader-api.md), currently written in Chinese. Hand it to an agent and describe the effect you want.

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

## 4. 默认正文：`README.md`（中文）

仓库首页显示 `README.md`，它就是产品门面，用中文写。英文在 `README.en.md`。

### 为什么倒过来（2026-12-02 定）

原方案以"英文读者第一屏就困惑"为由让英文当默认。推翻它的理由**不是**"多语言还没做完"——那是临时状态，拿它当理由，i18n 一落地这个决定就自动失效，README 语言被 UI 语言牵着走，翻两次，外链也跟着烂。

真正的理由是**承诺与受众的一致性**：除 README 之外仓库里全是中文——`shader-api.md`、`docs/adr/*`、`docs/CONTEXT.md`、issue 模板、commit message。英文当默认，实际承诺的是"这份文档你能读"，读者点进第二页就断。英文默认换来主要是路过的 star，不是能用的人；在 0.x、无 npm、无 i18n 的当前阶段，这个交换不值。

代价是英文读者的第一屏。缓解不是补一份完整英文文档，而是把首屏三行做到位（见下）。

### 中文正文的四处改写

不是逐句翻译。相对 §3 的英文基准稿：

| 位置 | 改写理由 |
| --- | --- |
| 首屏 | 中文读者不需要"Shadertoy 是什么"的铺垫，直接给类比结论；但顶部三行内**必须留英文**，让读不懂中文的人三秒内知道这是什么、点哪里 |
| 语言行 | 默认页不声明"界面只有中文"（中文读者不需要被提醒），要说的是反面——内部文档与界面均为中文，英文 README 供国际读者 |
| 三步 | 措辞更短，中文读者扫读更快 |
| Known limitations → 已知限制 | 不用逐条重建，但要保留"导出"这一动作 |

首屏形状：

```markdown
# -1paper

[English](README.en.md) · 简体中文

A shadertoy-like handwriting notebook — every layer is an editable WGSL shader.
[**打开应用**](https://fqmoon.github.io/n1paper/) · Needs WebGPU (Chrome or Edge 113+).
```

### 互链与对齐

`README.en.md` 顶部：

```markdown
[简体中文](README.md) · English
```

保持结构一一对应：同一节、同一顺序、同样的图。唯一的例外是素材 alt 文本——各写各的语言，不互译。

英文版比中文版多一句声明：界面与文档只有中文。它放在首屏语言行（§3 已写入 "The app UI and all documentation are currently Chinese only"），**不**单列进 Known limitations——首屏看得见才有用，藏到文末等于设声明。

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

### `docs/guide.md`（可选，不阻塞发布）

这是个路人开源项目，**图就是文档**：上手说明由 `docs/assets/guide.png` 的四步标注承担，这一份是**必须的**；`docs/guide.md` 只是可选的延伸（图注、五节展开），什么时候写都不影响发布，Shader 的细节本来就在 `shader-api.md` 里。

无论写不写它，只有两处必须用文字，因为图装不下且与损失相关：存储绑在地址上（换地址 = 空存储）、0.x 可能打不开旧稿所以先导出。这两句进 README 正文，站点不重复。

推论：站内默认不加「使用说明」入口——用户是从 README 那张图点进来的，图已经画完了；README 与站点共用同一张图。

---

## 6. 素材规格

素材的渲染必须在能取到 WebGPU 的设备上完成。本机当前已有 `emcc`、`emcmake`、`cmake` 与 `envsubst`，构建 App 不构成障碍（早先"本机没有 emcc"的结论已过时）；但没有 `/dev/dri`，取不到 GPU 设备，渲染不出画面。

### 规格

| 文件 | 内容 | 尺寸 | 帧 | 备注 |
| --- | --- | --- | --- | --- |
| `docs/assets/logo.webp` | Logo Paper 静止时彩虹在墨迹里流动 | 640 宽 | 20fps × 84 帧 = 4.2s | 无限循环，精度见下 |
| `docs/assets/stroke-writing.webp` | 手写「-1paper」，重影笔、落叶从笔尖飞散 | 1600×619 | 25fps × 103 帧 ≈ 4.1s | 单次播放，播完停在末帧 |
| `docs/assets/guide.png` | 有真实内容的文稿全景，叠手绘箭头与标注：文稿列表、工具栏画笔、图层侧栏与 Shader Editor 入口、导出 | 3200×2000 存，README 按 900 显示 | — | 空画布无效；标注需与实际界面一致；标注语言为中文（见下） |
| `docs/assets/architecture.png` | App → SDK → WASM/WebGPU 四段 | 1600 宽（README 按 800 显示） | — | 与 §3 架构一节一致 |

四份（2026-12-01 定）：原来的 `paper.png` 与 `guide.png` 合成一张。分开时前者只证明"画布上真有东西"、后者只标出三个控件，两张讲的是同一件事，读者要在一屏里对两次；合成后用一张带手绘箭头与说明的截图同时承担。位置在「三步」一节，`What it is` 只留文字条目——标注过的截图本身已经说明了成品长什么样。

这张图完全不进脚本：截图和标注都是人工的。原因是错位——脚本截到的画面、脚本量到的控件坐标，与实际要指的位置之间只要差一个滚动条、一次侧栏展开状态，箭头就指偏；而人截图时看到的就是图里的那一帧，箭头落点不需要任何换算。

1. 截整页。设备像素比设 2（3200×2000 存，README 按 900 显示），四个标注目标都在画面里：文稿列表在左、画笔在工具栏、图层侧栏与 Shader Editor 入口在右、导出在工作区菜单。
2. 在截图上加箭头与说明文字，标注用中文——`README.en.md` 复用同一张图，语义靠 ①②③ 编号与英文 alt 承载。（2026-12-02 改：默认 README 已是中文，图与默认页同语言；两套标注要各自手工重做，不值得。）
3. 原尺寸导出，命名 `docs/assets/guide.png`。

图注语言跟的是**图里指的东西的语言**，不是全文语言：`guide.png` 的标注是文稿列表、画笔、图层、导出，指的就是中文界面上的那四个位置，所以用中文；`architecture.png` 里是 App / SDK / WASM / WebGPU，中文正文里也保留英文，所以继续全英文（它已落地，不重录）。

可选：把这张截图里的文稿导出成 `.n1paper` 一并入库（例如 `tools/readme-assets/guide-paper.n1paper`）。它的作用只在重拍——内容导入后不必重画，但截图本身仍然是人来截。

已落地（2026-12-01）：`architecture.png`，1600×888。它不依赖 GPU，用 focusboard（0.2.4，亮色主题）写板、栅格化成 2 倍 PNG，命令与取舍见 [`tools/readme-assets/README.md`](../../tools/readme-assets/README.md)；源文件是 `tools/readme-assets/architecture.board.json`，重录命令是确定的，同版本重跑得到字节相同的 PNG。尺寸从 800 改为 1600 存、800 显示，是为了小字在 Retina 上不虚——版面上字高约 35 像素，按 800 显示时约 17 像素。

格式（2026-12-01 定）：两张动图用动画 WebP，两张静态留 PNG。静态两张不换的理由是界面截图与图里的小字用有损编码会发虚，而无损 WebP 相对 PNG 只省三成，不值得为它多一种格式；`og:image` 本来也必须是静态 PNG。

### 平台验证（2026-12-01 实测）

动画 WebP 能在 README 里播，是实测结论，不是推断：

- README 里引用仓库内相对路径的 `.webp`，GitHub 渲染成 `<img src="/owner/repo/raw/<branch>/...">`，**不经 camo 代理**（camo 只管外部 URL）。响应头是 `content-type: image/webp`，字节与仓库文件一致，没有转成 PNG。
- 取一个专门验证此事的仓库（README 内嵌 12 帧动画 WebP）核对：`VP8X` + `ANIM` + 12 个 `ANMF` 全部原样下发；用无头 Chromium 加载该文件，每 180ms 采样 6 次得到 4 种不同画面，确在播放。
- 采样必须密：先试 700ms 间隔采三帧，三张像素完全相同，几乎据此得出"GitHub 只给首帧"的错误结论。
- 官方"支持的文件类型"清单不含 WebP，但那份清单管的是**上传附件**（拖进评论框、贴进 issue），不是仓库内文件被 README 引用。两条路不同：README 引用可用，直接上传 `.webp` 附件不要指望。

残余限制：动画 WebP 在 github.com 与站点里正常，但链接预览（Slack、微信）、部分 Markdown 编辑器与邮件客户端未必播放。读者是要点进页面的人，接受这个限制。

### 循环精度

彩虹 shader 一个调色板循环是 4.194304 秒（`flow_speed = 1`），而帧间隔只能取整毫秒（ImageMagick 更粗，见下），总时长无法与周期严格相等。84 帧 × 50ms = 4200ms，与周期差 5.7ms，即相位误差 0.14%、条带位移不到 0.1%——肉眼不可见，不需要任何相位对齐裁切。改用 `img2webp` 的 1ms 粒度可让总时长落在 4194ms，残差再降两个数量级，但不是必需。

换到 WebP 后，GIF 时代"帧数必须凑 84"的理由已不存在，帧数可按观感自由取，只要总时长贴近周期。

### 编码

本机现成的编码器只有 ImageMagick（链接 libwebp 1.3.2，实测能写动画 WebP）。系统没有 ffmpeg；Playwright 自带的那份是最小构建，只有 PNG 与 VP9，没有 WebP 编码器；Python 也没有 Pillow。

两份动图都已脚本化，命令见 [`tools/readme-assets/README.md`](../../tools/readme-assets/README.md)：

```bash
node tools/readme-assets/capture-logo.mjs && node tools/readme-assets/encode-logo.mjs
node tools/readme-assets/capture-stroke.mjs && node tools/readme-assets/encode-stroke.mjs
```

合成用 libwebp 的 `img2webp`（Ubuntu `webp` 包）：`-delay` 按毫秒给，质量参数真的生效。当前取值 logo 为主 640 宽、q75、无限循环；书写为主 1600×619、40ms 一帧、q80、只播一次。

ImageMagick 只在意向阶段用过，已放弃：它的 WebP 委托对动画忽略 `-quality`——质量 20 与 90 输出字节数完全相同——没有调体积的手段。

### 录制方式

抓帧必须发生在能取到 WebGPU 的浏览器里。通路直接用 `docs/dev/browser-test-environment.md` 记录的那套：命令在 WSL，真浏览器是 Windows 主机的 Chrome，经 Playwright browser server 连接；App 由 WSL 里的 vite 提供（base 已是 `/n1paper/`），截下的帧落在 WSL 磁盘。

- **不要按墙钟定时连拍**：截图耗时不定，会丢帧或帧距不均，相位也不可复现。shader 的动画时间取自页面内的高精度时钟，可在页面加载前替换成固定步长的虚拟时间轴，每步等一帧渲染完成后再截图。这样每帧相位由算术决定，可重录、可换帧率、可只重录一段。
- 截图时把设备像素比设成 2 再缩到目标宽度，比 1 倍直抓清楚。
- 书写段需要 `pointerType: 'pen'` 且带压力的合成事件，否则 App 会按缺失压力给出的基准宽度画成等宽笔画，看不出起收笔。

---

## 7. 发布前检查清单（含站点预置）

目标：**转 public 之后只剩下十个分钟的动作**。凡是能提前做的，全部提前做掉——尤其能提前**验证**的部分，因为验证才是耗时的那一半。

### 7.1 内容

- [ ] 四份素材已进仓库，README 中无一处破图
- [ ] 三步与真实界面对得上（文稿列表、画笔、图层侧栏、Shader Editor、导出入口）
- [ ] `README.md`（中文，默认）与 `README.en.md` 互链正确，中文页开头三行内有一句英文定位
- [ ] `WHY.md`、`CONTRIBUTING.md` 就位
- [ ] 地址已定，并已写进 README（地址不依赖站点是否上线，可以提前写）
- [ ] "数据绑在这个地址上"一句已写入，并给出导出路径
- [ ] 已知限制三条例齐，0.x 一条与导出绑在一起

### 7.2 站点预置（已全部完成）

- [x] **地址定案**：`https://fqmoon.github.io/n1paper/`（项目页，不用 CNAME，`paper.fqmoon.cc` 与发布无关）
- [x] `base` 统一为 `/n1paper/`（dev 同 base），配错时本地即可发现
- [x] 子路径校验进 CI：`npm run verify:subpath --workspace=n1paper-app`。从 `vite.config.ts` 读 base，把 `dist` 挂在 base 下逐一拉取 `index.html` 引用的 URL，并校验 `.wasm` 的 MIME
- [x] `pages.yml` 就位，仅 `workflow_dispatch`，私有阶段不会红
- [ ] **真机验收**（仍需在有关 GPU 的机器上做）：写、存、刷新重开、导出全跑一遍
- [x] WebGPU 不可用时的提示页（中文说明 + 浏览器版本建议 + 重试 + 回 README + 报告问题）。SDK 把三类失败抛成带 `reason` 的 `WebGPUUnavailableError`，App 的静态 boot 遮罩按类型填文案：非安全上下文 / 浏览器没有 WebGPU / 有 `navigator.gpu` 却没有 adapter。三类都已在构建产物上按故障注入截图确认；顺带修掉一个真问题——`spatial-gpu-object.ts` 在模块顶层读 `GPUBufferUsage`，没有 WebGPU 的浏览器连 bundle 都评估不了，页面永远停在 Loading
- [x] 站点元信息：`meta description`、`og:image`（静态 PNG，不要 GIF）
- [x] favicon
- [x] 版本号可见：App 右下角一直是 `N1Paper.version`；启动失败页在构建期把同一个值写进静态 HTML（`scripts/app-version.mjs`），所以 bundle 没跑起来时也看得到。`wasmVersion` 不上页面——它与 SDK 版本不一致时 SDK 直接拒绝启动，能看到界面就说明两者相等
- [x] 帮助信息（2026-12-01 定：图即文档，`guide.png` 必须、`docs/guide.md` 可选；站内默认不加入口）

### 7.3 仓库卫生

- [ ] **全历史扫凭据（必做，阻塞发布）**——未扫完不得执行 §8 第 1 步。转 public 等于公开全部 `git log`：删掉的文件仍挂在旧提交的 blob 上，`git clone` 之后一条 `git log -p` 或逐 blob 检索就能翻出来。
  - 扫描对象是**全部提交可达的 blob**，不是当前工作区：`git rev-list --objects --all` 取出清单后逐个 `git cat-file` 匹配，或用 `gitleaks` / `trufflehog` 的历史模式。本仓库 747 个提交，量不大。
  - 不只扫令牌，也扫半凭据与个人信息：内网地址、隧道域名与端口、带参数的入口、CI 日志里 echo 过的变量、本机绝对路径里的用户名、真实笔记内容与截图。
  - 命中后不看历史改写，**先轮换凭据**（该动作独立于仓库，且不必等改写完成），再决定是否改写历史；公开之后改写历史已无意义，内容在那段时间里已被 clone、被 fork、被快照。
  - 注意点：`docs/handoff/` 这类过程文档、`tmp/`、`.pi/`、`.playwright*/` 下的运行残留，以及隧道配置在改名之前的形态。
  - 状态（2026-12-01）：已列为必做，暂未执行。
- [ ] 部署分支已定且与 `dev` 对齐（`master` 曾落后 60+ 提交，直接部署会发出旧版）
- [ ] 公开范围确认：`docs/`（ADR、CONTEXT、dev 等）与 `.agents/` 是否随仓库公开
- [x] Issue 模板就位（`.github/ISSUE_TEMPLATE/bug_report.yml`，失败页的「报告问题」按 `?template=bug_report.yml` 预填标题）
- [ ] 本文档删除

顺序不可颠倒：**素材到位 → README 定稿 → 站点可验（本地）→ 全历史扫凭据 → 仓库公开 → 站点上线 → 对外宣布**。先公开再补动图，首发就没有"真实渲染的动画 logo"了；先公开再扫凭据，则扫出来也无法撤回。

---

## 8. 站点切换（public 之后，约十分钟）

只所以只需要十分钟，是因为验证已经在 §7.2 做完了，`pages.yml` 也已经在仓库里。

### 切换步骤

| 序 | 动作 | 耗时 |
| --- | --- | --- |
| 1 | 仓库转 public | 1 分钟 |
| 2 | Settings → Pages → Source 选 **GitHub Actions** | 1 分钟 |
| 3 | Actions → 手动跑一次 `Deploy site` | 2 分钟 |
| 4 | 打开 `https://fqmoon.github.io/n1paper/`：页面 200、`.wasm` 200、能写字、刷新后文稿还在 | 3 分钟 |
| 5 | `pages.yml` 加上 `push` 触发并提交 | 2 分钟 |
| 6 | 对外宣布 | — |

### 三个约束

- **免费账号下 Pages 的开关只在公开仓库出现**，所以第 2 步不可能提前。若账号有 GitHub Pro，可把第 1、2 步提到 public 前完成，窗口降为零。
- **`pages.yml` 已经先于 public 存在**。`workflow_dispatch` 意味着它不会自动跑，因此不会在私有阶段变红，也不会因为 Pages 未开启而失败。
- **部署权限**：`pages: write`、`id-token: write`、`environment: github-pages`，三者缺一。

### 本地调试通路

隧道的 server 设置移入不入库的 `packages/app/vite.tunnel.config.ts`，入口是 `https://paper.fqmoon.cc/n1paper/`（根路径会重定向到 base）。启动：

```bash
npm run dev -- --config vite.tunnel.config.ts
```

systemd 单元 `n1paper-dev.service` 的 `ExecStart` 已带上这个参数。

### 之后

- 每次推部署分支自动发布；`dev` 不入站。
- 本站点无账号、无同步、无遥测；`IndexedDB` 按 origin 隔离，换地址即等于换一份空存储。

---

## 9. 方案里已按默认写入的取值

以下为各小节的默认取值：多数在讨论中未获明确回应、按推荐默认写入；标了日期的为已确认项。任一项要改，只影响对应小节：

| 项 | 取值 |
| --- | --- |
| 定位副句 | "Shadertoy lets you look at other people's shaders. Here you write the shader that draws your own ink." |
| agent 一节 | 独立成节，不并入功能表 |
| Shader 投稿验收 | 四条（位置、声明、可预览不掉帧、不重复不换色） |
| `shader-api.md` 语言 | 已定：英文版在 agent 一节明写 "currently written in Chinese"（§3 已写入） |
| 默认 README 语言 | 中文（2026-12-02 定），英文为 `README.en.md`；理由见 §4 |
| `guide.png` 标注语言 | 中文，英文版复用同一张图 |
| `WHY.md` 语言 | 中英同文件 |
| 0.x 格式风险 | 明写，且与导出建议合并为一条 |
