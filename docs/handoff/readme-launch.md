[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# README 与公开发布方案

## 0. 这份文档是什么

公开发布前，README 与配套文档的定稿依据。README 与两份指南已于 2026-12-02 落地，本文件剩余部分是素材规格、发布检查清单与站点切换步骤。

语言决策（2026-12-02 改）：**默认 README 用中文，英文为 `README.en.md`**。原方案是英文默认、中文为 `README.zh-CN.md`，已推翻，理由与边界见 §4。

- 状态：内容侧已全部落地（README 中英、两份指南、`WHY.md`、七份素材），站点预置与真机验收完成（2026-12-04）。剩下的是仓库侧动作与一次版本发布，见 §7。
- 去向：发布前删除（见 §7 发布前检查清单）。
- 不覆盖：workflow 文件全文、素材录制的操作步骤细节。

已落地：`.github/workflows/ci.yml`（2026-11-30，单提交 `9b0f293`）。它只做构建与校验——装依赖、建 SDK、typecheck、建 App、node-only 测试、子路径校验、上传 `app-dist`——**不包含部署**，部署见 §8。浏览器测试有意排除（runner 无 GPU）。

站点预置已完成（2026-11-30）：`base` 统一为 `/n1paper/`、子路径校验进 CI、`pages.yml` 就位（仅 `workflow_dispatch`）。本地隧道配置移入不入库的 `packages/app/vite.tunnel.config.ts`。

README 与指南已落地（2026-12-02）：`README.md`（中文，来源）、`README.en.md`（英文，翻译）、`docs/guide.md`（使用指南）、`docs/dev/guide.md`（开发指南）、五张界面图进 `docs/assets/`。§3 与 §4 相应改写，§6 素材规格换成实际文件。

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

## 3. 正文草案（英文，已被 `README.en.md` 取代）

**2026-12-02 已落地**。实际交付的是两个文件：`README.md`（中文，唯一来源）与 `README.en.md`（英文，翻译）。本节保留作为内容基准的历史记录，**要改文案请直接改那两个文件**，不要再改这里。图片路径假设素材放在 `docs/assets/`。

````markdown
# -1paper

<img src="docs/assets/logo.webp" alt="The -1paper logo drawn as real ink strokes, with a rainbow shader flowing through the letters" width="640">

**A Shadertoy-like handwriting notebook — every layer is an editable WGSL shader.**

Shadertoy lets you look at other people's shaders. Here you write the shader that draws your own ink.

[**Open the app**](https://fqmoon.github.io/n1paper/) · [简体中文](README.md) · The app UI and all documentation are currently Chinese only.

Needs a WebGPU browser — Chrome or Edge 113+. If the canvas stays blank, see [Known limitations](#known-limitations).

## Three steps to a first stroke

<img src="docs/assets/guide-workspace-papers.webp" alt="The paper list and hand-written labels on the canvas" width="1100">
<!-- 历史草案：实际交付见 README.md 与 README.en.md，图片见 §6 -->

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

## 4. 中文是唯一来源，英文是翻译

仓库首页显示 `README.md`，它就是产品门面，用中文写；英文在 `README.en.md`。两份都在 2026-12-02 落地，结构一一对应。

### 为什么倒过来（2026-12-02 定）

原方案以"英文读者第一屏就困惑"为由让英文当默认。推翻它的理由**不是**"多语言还没做完"——那是临时状态，拿它当理由，i18n 一落地这个决定就自动失效，README 语言被 UI 语言牵着走，翻两次，外链也跟着烂。

真正的理由是**承诺与受众的一致性**：除 README 之外仓库里全是中文——`shader-api.md`、`docs/adr/*`、`docs/CONTEXT.md`、issue 模板、commit message。英文当默认，实际承诺的是"这份文档你能读"，读者点进第二页就断。英文默认换来主要是路过的 star，不是能用的人；在 0.x、无 npm、无 i18n 的当前阶段，这个交换不值。

代价是英文读者的第一屏。缓解不是补一份完整英文文档，而是把首屏做到位（见下）。

### 首屏形状

中文版前几行，英文定位句不能省：

```markdown
# -1paper

[logo.webp]

一个能真正用来写字的手写笔记应用，同时是一个类 Shadertoy 的 Shader 沙盒：
每一层都是一段可编辑的 WGSL。

[English](README.en.md) · 简体中文

A handwriting notebook you can actually write in — and a Shadertoy-like shader sandbox,
where every layer is an editable WGSL shader.

[**打开应用**](https://fqmoon.github.io/n1paper/) · 需要 WebGPU（Chrome / Edge 113+，Safari 26+，Firefox 141+ 仅 Windows）。

[stroke-writing.webp]
```

定位是双的：**能用的手写笔记应用 + 类 Shadertoy 的 shader 沙盒**，两面对应两类读者。顺序不能反：先说能写字，再说能改 shader——反了会被当玩具 demo。

### 英文版的四处例外

其余逐句翻译，只有这四处各写各的：

| 位置 | 中文版 | 英文版 |
| --- | --- | --- |
| 语言行 | `[English](README.en.md) · 简体中文` | `[简体中文](README.md) · English` |
| 定位句 | 中文一句 | 英文那句**不可省**，是英文读者唯一的三秒窗口 |
| 「只有中文」声明 | **不写** | **必须写**，首屏语言行下，并额外列为一条已知限制 |
| alt 文本 | 中文 | 英文，不互译 |

另外两处照拄不译：报 Issue 中英文都收；App / SDK / WASM / WebGPU / WGSL / `.n1paper` 这类词保持英文。模板名在英文版写成"水性笔 (water-ink pen)"——名字是产品里的真名，译掉就对不上界面。

术语以 `docs/CONTEXT.md` 为准：实体叫**文稿（Paper）**，不用"笔记"；中文正文统一用"文稿"，只有 `paper` 这个词保留，因为界面上就叫 paper。

---

## 5. 配套文档

### `WHY.md`（根目录，中英同文件）

一份文件，先英文后中文，各 200 词以内。结构：

1. 为什么做这个：市面上的手写软件把效果锁死在固定笔刷里。
2. 为什么是 shader：一层一段 WGSL，是唯一能让"效果"变成用户可改的东西的形状。
3. 名字由来（待确认是否写）。
4. `Later, maybe` / 远景：可离线安装的 Web 应用、桌面批注应用、Shader 模板库网站。一行一条，不写时间，不写成计划。

远景区分于欠账：欠账是"打算做、还没做"，进 README；想法是"想过、还没决定做"，只进这里。

### `CONTRIBUTING.md`（已取消，`3fa36df`）

原方案要求单独建一份 `CONTRIBUTING.md`，实际没有建，内容并进了两处：README 的「参与」一节（中英两版都有，写投稿的四条验收）与 `docs/dev/guide.md`（环境、命令、SPDX 头、typecheck、测试与浏览器环境）。Issue 模板的引导也改成指向 README 的对应小节。此处保留这条只是为了说明取舍：参与方式只写在一处 README 里，不再有第二份入口会过期。

### `docs/guide.md` 与 `docs/dev/guide.md`（已落地，必写）

2026-12-02 定：README 不再装全部界面说明，只放两张图；剩下三张进使用者指南，开发者另有一份。两份都已落地：

| 文件 | 读者 | 内容 |
| --- | --- | --- |
| `docs/guide.md` | 打开应用就要写字的人 | 五张界面图全在这里（含 README 那两张，复用同一文件）、快捷键全表、设置项、文稿存在哪、打不开怎么办 |
| `docs/dev/guide.md` | 构建、改代码、写 shader、投稿的人 | 环境与命令、四层边界、Shader API 的用法、让 agent 来写、投稿验收、测试、发布、ADR 索引 |

边界：WGSL 语法只存在于 `shader-api.md`，两份指南都不复制它。开发指南里那一节只说"怎么用这份规范"。

三处必须用文字、图装不下且与损失相关，这三句进 README 正文，指南里展开：存储绑在地址上（换地址 = 空存储）、0.x 可能打不开旧稿所以先导出、WebGPU 不可用时页面说什么。

原推论作废（2026-12-02）：早先认为"图即文档，站内不加使用说明入口"。现在文档有了明确去处，要不要在应用里放个指南入口是个待定项，本轮不改应用。

---

## 6. 素材规格

素材的渲染必须在能取到 WebGPU 的设备上完成。本机当前已有 `emcc`、`emcmake`、`cmake` 与 `envsubst`，构建 App 不构成障碍（早先"本机没有 emcc"的结论已过时）；但没有 `/dev/dri`，取不到 GPU 设备，渲染不出画面。

### 规格

| 文件 | 内容 | 尺寸 | 帧 | 备注 |
| --- | --- | --- | --- | --- |
| `docs/assets/logo.webp` | Logo Paper 静止时彩虹在墨迹里流动 | 640×538 | 20fps × 84 帧 = 4.2s | 无限循环，精度见下 |
| `docs/assets/stroke-writing.webp` | 手写「-1paper」，重影笔、落叶从笔尖飞散 | 1600×619 | 25fps × 103 帧 ≈ 4.1s | 无限循环；首屏紧跟 logo |
| `docs/assets/architecture.png` | App → SDK → WASM/WebGPU 四段 | 1600×888（README 按 800 显示） | — | 与 §3 架构一节一致 |

五张界面图（2026-12-02 落地）：全部是作者在应用内用自己的笔直接在画布上手写标注的截图，不是后期叠字。裁掉顶部 310px 浏览器外壳（状态栏 + 标签栏 + 地址栏），**保留**底部 Android 手势胶囊；原图 2800×2000 → 2800×1690。

| 文件 | 内容 | 用在哪 |
| --- | --- | --- |
| `guide-workspace-papers.webp` | 工作区 / 文稿列表 / 新建 / 设置；画布上写着“工作区是 paper 集合，可单独导入/导出，纯离线” | README ＋ 指南 |
| `guide-layer-shader-entry.webp` | 每层右侧两个按钮：模板库、Shader 编辑器 | README ＋ 指南 |
| `guide-template-library.webp` | 模板库：七款系统预置 + 实验功能 | 仅指南 |
| `guide-layer-rail.webp` | 图层快速切换：轨道序号、联动锁、展开收起、新建 | 仅指南 |
| `guide-layer-panel.webp` | 图层面板：卡片动作、参数、折叠 | 仅指南 |

README 只放前两张，其余进 `docs/guide.md`——README 不允许巨长（作者明确要求，目标 140 行内）。三张图层图连着放时必须靠图注分工：入口在哪、怎么换层、每层能调什么，三句不能落在同一件事上。

显示宽度：五张均按 1100 宽显示（缩到 0.39 倍，灰笔迹约 16px）。按 900 缩到 0.32 倍时细笔迹会糊。

这五张图完全不进脚本：截图和标注都是人工的。原因是错位——脚本截到的画面、脚本量到的控件坐标，与实际要指的位置之间只要差一个滚动条、一次侧栏展开状态，箭头就指偏。

图注语言跟的是**图里指的东西的语言**，不是全文语言：五张界面图指的是中文界面上的控件，所以全中文，`README.en.md` 复用同一张图、靠英文 alt 与图后文字承载语义；`architecture.png` 里是 App / SDK / WASM / WebGPU，中文正文里也保留英文，所以继续全英文（它已落地，不重录）。

可选：把图里那份文稿导出成 `.n1paper` 一并入库（例如 `tools/readme-assets/guide-paper.n1paper`）。它的作用只在重拍——内容导入后不必重画，但截图与手写标注仍然是人来做的。五张图目前都还没有这个备份。

已落地（2026-12-01）：`architecture.png`，1600×888。它不依赖 GPU，用 focusboard（0.2.4，亮色主题）写板、栅格化成 2 倍 PNG，命令与取舍见 [`tools/readme-assets/README.md`](../../tools/readme-assets/README.md)；源文件是 `tools/readme-assets/architecture.board.json`，重录命令是确定的，同版本重跑得到字节相同的 PNG。尺寸从 800 改为 1600 存、800 显示，是为了小字在 Retina 上不虚——版面上字高约 35 像素，按 800 显示时约 17 像素。

格式（2026-12-02 修正）：两张动图用动画 WebP，静态图用**无损** WebP（早先定的是静态留 PNG，已推翻）。实测五张界面图：PNG 合计 4.0 MB，无损 WebP 2.0 MB（少 50%，原估的“只省三成”偏保守），有损 q90 690 KB、q80 468 KB。**有损不能用**：q80 会把稿纸网格基本糊掉、灰笔迹边缘发软，而这批图的信息全在细灰笔迹与网格上。`og:image` 仍必须是静态 PNG，不受此影响。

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

- [x] 七份素材已进仓库（两张动图 + `architecture.png` + 五张界面图），README 与指南中无一处破图
- [x] 三步与真实界面对得上（文稿列表、画笔、每层右侧两个入口、快捷键、导出入口）——2026-12-04 真机验收时逐项走过
- [x] `README.md`（中文，默认）与 `README.en.md` 互链正确，中文页开头三行内有一句英文定位
- [x] `docs/guide.md` 与 `docs/dev/guide.md` 就位，README 中三处链接可达
- [x] `WHY.md` 就位；`CONTRIBUTING.md` 不再单独建文件，内容并入 README 的「参与」一节与 `docs/dev/guide.md`（`3fa36df`）
- [x] 地址已定，并已写进 README（地址不依赖站点是否上线，可以提前写）
- [x] "数据绑在这个地址上"一句已写入，并给出导出路径
- [x] 已知限制三条例齐，0.x 一条与导出绑在一起
- [x] **版本号 0.50.0 已 bump**（2026-12-04）：根、`packages/sdk`、`packages/app` 三处 `package.json`，加上 app 对 `n1paper` 的依赖、`package-lock.json` 五处与 issue 模板里的版本示例都改了；`svg-stroke` 保持 0.1.0 不动。`v0.26.0` 之后累计 119 个提交，其中含破坏性改动（指针快照结构、Shader API v20）
- [ ] **打 tag `v0.50.0`**：跟 npm 发布同一时间点，不在之前
- [x] **向后兼容从 0.50.0 起**（2026-12-04 定）：已落到格式侧——[文稿文件的数据协议](../adr/paper-file-format.md) 的读取边界段改写成「兼容起点是 0.50.0」：基线为容器 `0.1` 与 Material v4，新增格式必须新版本号并保留旧读取路径，已写出的字段只能放宽不能收紧；0.50.0 之前的文件不作保证。承诺的边界是文件版本而不是写出时间，因为文件里只有版本号能区分新旧
- [ ] **SDK 上 npm（卡在 staged 占位）**（2026-12-04）：包名 `n1paper` 已被 npm 的 staged publishing 用 `0.0.0-stage` 占位（描述就是 "Temporary package placeholder for staged publishing"，2 个文件 329 字节），但 **`0.50.0` 并没上线**——`npm view n1paper versions` 只有占位版本，`npm stage list` 也是空的，说明 stage 没建成或已被丢弃。前置工作都已就位：`exports` / `files` / `repository`、`README.md` 与 `prepublishOnly`（`c05d2c6`）、release 构建与 `npm pack --dry-run`（68 个文件 / 174 KB）。下一步：在 TTY 里 `npm publish --workspace=n1paper` 输 OTP；若它再走 staged 流程，则 `npm stage list` 取 id 后 `npm stage approve <id>`。注意：占位版本现在就是 `latest`，`npm i n1paper` 装到的是那 329 字节占位
- [ ] **发布后同步 README**：中英两版里"这个包还没发布到 npm / build it from this repository"那两句改成 `npm i n1paper` 与最小用法

### 7.2 站点预置（已全部完成）

- [x] **地址定案**：`https://fqmoon.github.io/n1paper/`（项目页，不用 CNAME，`paper.fqmoon.cc` 与发布无关）
- [x] `base` 统一为 `/n1paper/`（dev 同 base），配错时本地即可发现
- [x] 子路径校验进 CI：`npm run verify:subpath --workspace=n1paper-app`。从 `vite.config.ts` 读 base，把 `dist` 挂在 base 下逐一拉取 `index.html` 引用的 URL，并校验 `.wasm` 的 MIME
- [x] `pages.yml` 就位，仅 `workflow_dispatch`，私有阶段不会红
- [x] **真机验收**（2026-12-04 完成）：写、存、刷新重开、导出全跑一遍；同时确认了 [ADR 0023](../adr/0023-pointer-and-tool-input.md) 里"悬停光圈按工具换色"这处用户可见变化
- [x] WebGPU 不可用时的提示页（中文说明 + 浏览器版本建议 + 重试 + 回 README + 报告问题）。SDK 把三类失败抛成带 `reason` 的 `WebGPUUnavailableError`，App 的静态 boot 遮罩按类型填文案：非安全上下文 / 浏览器没有 WebGPU / 有 `navigator.gpu` 却没有 adapter。三类都已在构建产物上按故障注入截图确认；顺带修掉一个真问题——`spatial-gpu-object.ts` 在模块顶层读 `GPUBufferUsage`，没有 WebGPU 的浏览器连 bundle 都评估不了，页面永远停在 Loading
- [x] 站点元信息：`meta description`、`og:image`（静态 PNG，不要 GIF）
- [x] favicon
- [x] 版本号可见：App 右下角一直是 `N1Paper.version`；启动失败页在构建期把同一个值写进静态 HTML（`scripts/app-version.mjs`），所以 bundle 没跑起来时也看得到。`wasmVersion` 不上页面——它与 SDK 版本不一致时 SDK 直接拒绝启动，能看到界面就说明两者相等
- [x] 帮助信息（2026-12-04 定：**应用内不加指南入口**，文档只留在仓库里。理由：指南跟着仓库走，界面里再放一份就多一处会过期的入口；设置面板已经能导出诊断日志，报问题时够用）

### 7.3 仓库卫生

- [x] **全历史扫凭据（2026-12-04 完成）**：`gitleaks detect --log-opts="--all"`（8.16，规则库 + 熵）扫全部提交无命中；另以 `git grep` 逐提交扫全部树，覆盖内网 IPv4、邮箱、Windows 路径与历史图片——邮箱只有占位符 `user@example.com`，历史图片 11 张全是有意入库的素材，`.pi/`、`tmp/`、`.playwright*/` 从未进过历史。
- [x] **命中的个人信息在历史改写中清除（2026-12-04）**：扫描只命中了一处本机用户名与 `paper.fqmoon.cc`。用户名已随 0.50.0 的历史改写替换为 `fqmoon`，新仓库的全部对象里不再出现（`git cat-file --batch-all-objects` 逐对象核过）；域名留在 `.gitignore` 注释与本文档中，与作者邮箱 `fqmoon@outlook.com` 一样按公开身份保留。**没有需要轮换的凭据。**
- [x] 部署分支已定且与 `dev` 对齐（2026-12-04）：仓库重建后 `master` 与 `dev` 同为 `2d91d28`；`pages.yml` 的 `checkout` 不带 `ref`，按默认分支触发，所以默认分支必须是发布分支——重建后默认分支落在哪个上要手动确认（见下方「默认分支」一条）。
- [x] 公开范围确认（2026-12-04 定）：`docs/`（ADR、CONTEXT、dev、hardening、handoff、investigations）与 `.agents/` 都随仓库公开
- [ ] **默认分支确认为 `master`**：仓库重建后默认分支落在 `dev`（`refs/remotes/origin/HEAD -> origin/dev`），而 `pages.yml` 按默认分支触发部署；去 Settings → General 改成 `master`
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
| 定位 | 双定位（2026-12-02 定）：**能用的手写笔记应用 + 类 Shadertoy 的 Shader 沙盒**。先说能写字，再说能改 shader；反了会被当玩具。不用"电子墨水"一词（那是 E Ink 屏幕） |
| agent 一节 | 独立成节，不并入功能表 |
| Shader 投稿验收 | 四条（位置、声明、可预览不掉帧、不重复不换色） |
| `shader-api.md` 语言 | 已定：英文版在 agent 一节明写 "currently written in Chinese"（已落地） |
| 默认 README 语言 | 中文（2026-12-02 定），英文为 `README.en.md`；理由见 §4 |
| 界面图标注语言 | 中文；五张界面图全中文，`README.en.md` 复用同一张图 |
| README 图片数量 | 两张（工作区、图层 shader 入口），其余进 `docs/guide.md`；作者要求 README 不得巨长 |
| 界面图编码 | 无损 WebP；有损会把稿纸网格与细笔迹糊掉 |
| 落地文件（2026-12-02） | `README.md`（中文，来源）、`README.en.md`（英文，翻译）、`docs/guide.md`、`docs/dev/guide.md`、五张界面图 |
| `WHY.md` 语言 | 中英同文件 |
| 0.x 格式风险 | 明写，且与导出建议合并为一条 |
| 公开范围（2026-12-04 定） | `docs/` 与 `.agents/` 随仓库公开 |
| 发布版本（2026-12-04 定） | 0.50.0，向后兼容从 0.50.0 起算 |
| SDK 分发（2026-12-04 定） | 发到 npm，包名 `n1paper` |
| 应用内指南入口（2026-12-04 定） | 不做，文档只留在仓库 |
| 真机验收 | 2026-12-04 完成（写、存、刷新重开、导出） |
