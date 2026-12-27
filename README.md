[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# -1paper

<img src="docs/assets/logo.webp" alt="「-1paper」的标志，用真实墨迹写出，彩虹在笔画里流动" width="640">

一个能真正用来写字的手写笔记应用，同时是一个类 Shadertoy 的 Shader 沙盒：每一层都是一段可编辑的 WGSL。

[English](README.en.md) · 简体中文

A handwriting notebook you can actually write in — and a Shadertoy-like shader sandbox, where every layer is an editable WGSL shader.

[**打开应用**](https://fqmoon.github.io/n1paper/) · 需要 WebGPU（Chrome / Edge 113+，Safari 26+，Firefox 141+ 仅 Windows）。画布一片空白时见[已知限制](#已知限制)。界面支持中英切换：在设置里切换语言后整页生效，首次打开跟随浏览器语言；下面链接的指南目前仍只有中文。

<img src="docs/assets/stroke-writing.webp" alt="手写「-1paper」的过程，重影笔的投影跟着笔尖走，落叶从笔尖飞散" width="900">

## 三步写下第一笔

1. 打开应用。工作区为空的时候得到一份 Logo 文稿，五层，logo 已经画在上面——网格纸、重影笔、彩虹、留给你的一层、落叶浮在最上面。点「+ 新建」得到的是空白文稿：网格纸、留给你的一层、HUD。
2. 选一支笔就写。滚轮缩放，按住 Space 或 Ctrl/⌘ 拖动平移，落笔停住半秒这一笔就变成橡皮。
3. 点某一层右侧的 shader 按钮，改完应用，那一层立刻重绘。

<img src="docs/assets/guide-workspace-papers.webp" alt="界面左侧是 paper 列表与新建按钮，右侧是图层轨道，画布上用手写标注了「工作区是 paper 集合，可单独导入/导出，纯离线」" width="1100">

图上的左侧就是工作区：一个工作区装多张 paper，每张能单独导出成 `.n1paper`，整个工作区能导出成 `.n1workspace`。

## 你的文稿在哪

浏览器的 IndexedDB 里，按地址隔离。没有账号、没有服务器、没有遥测，任何东西都不离开你的机器。

换一个地址打开就是一份空存储，所以要么导出，要么别把重要的文稿只留在这里。文稿格式还在改（0.x），发布后会保持向后兼容；在那之前写下的，导出是稳妥答案。

**数据保留**：浏览器在空间紧张时可能清掉本站的本地数据。装成应用后浏览器更倾向于长期保留，设置里的「存储」区会显示当前是否已经获得这种保留，获得后浏览器不会自动清理；重要文稿仍建议导出留底。安装方法见[安装为应用（PWA）](docs/install.md)。

在 iOS 上，装到主屏的应用与 Safari 标签页各存一份文稿：装完看到空工作区不代表原来的没了，先在 Safari 的工作区菜单里导出 `.n1workspace`，再在主屏应用里导入，之后固定只用一处。

## 离线使用

本站完全支持离线使用：首次联网打开、等资源缓存完成后，断网或关掉页面再打开仍能进入并继续写，新版本在下次打开时生效。安装成应用后还能在独立窗口打开，方法见[安装为应用（PWA）](docs/install.md)。

## 每一层都是一段 Shader

网格纸、彩虹笔、飞散的落叶，三样东西是同一个机制：一段挂在图层上的 WGSL。改掉这一层，就改掉了这支笔。

下面是「HUD」的节选。元数据块声明这一层的名字、说明和参数，应用据此生成面板：

```wgsl
/* @n1paper meta
title name="HUD" description="Draws a hover ring and halo for the pointer; shows a window on finger touch so you can see the point the finger covers." description[zh-Hans]="指针悬停时绘制光圈与光晕；手指触摸时在触点上方显示视窗。"
n1_param_draw_color color #1AC7FFB3 control=color_picker label="Drawing Color" label[zh-Hans]="书写颜色"
n1_param_hover_radius f32 20 min=8 max=100 label="Hover Radius" label[zh-Hans]="悬停半径"
*/

@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    var result = n1_previous_color(position.xy);  // 先拿到下面已经画好的图
    let pointer = n1_pointer();
    // 用指针位置、半径和距离算出光晕与圆环，叠到 result 上（计算略）
    return result;  // 没画到的地方原样返回，下面那层的墨迹才留得住
}
```

元数据里的展示文本用无标签默认文本（内置模板用英文）加简体中文 `[zh-Hans]` 变体，应用按界面语言选择。

编译失败会说清是第几行第几列、错在哪，改完再应用。

<img src="docs/assets/guide-layer-shader-entry.webp" alt="图层侧栏里每一层右侧有两个按钮，分别打开模板库和 Shader 编辑器" width="1100">

每一层右侧那两个按钮就是全部入口。界面地图、快捷键、设置项都在[使用指南](docs/guide.md)。

## 让 agent 帮你写 shader

整个 API 就是一份文档：[`shader-api.md`](packages/sdk/docs/shader-api.md)（英文规范，[中文译文](packages/sdk/docs/shader-api.zh.md) 在同目录）。把它交给 agent，说清你想要的效果，粘回编辑器、应用，效果就长在你的笔上了。

知道边界才不会白试：shader 只能读到每个点的位置和半径，读不到压力、倾斜、速度和逐点颜色——压力在应用层就已经折进半径了。持续动画、指针状态、跨帧缓冲，是绕开这个限制的三条路。

## 功能

| | |
| --- | --- |
| **书写** | 笔、手指、鼠标 · 压感折进笔画粗细 · 轨迹平滑 · 擦除在 GPU 上做命中 · 撤销重做 · 落笔停半秒变橡皮 |
| **图层** | 层数不限 · 排序、复制、隐藏、删除 · 每层一段 shader 和由它自己声明的参数面板 · 平移缩放可以锁在一起，也可以每层独立 |
| **Shader** | 带行号诊断的 WGSL 编辑器 · 参数面板由 shader 自己声明 · 模板库与动画预览 · 跨帧持久缓冲 |
| **文稿** | 一个工作区多张 paper · 自动保存到浏览器 · 导入导出 `.n1paper` 与 `.n1workspace` |
| **PWA** | 可安装为应用，独立窗口打开 · 首次加载后断网也能打开并继续写 · 新版本下次冷启动生效 · 可申请持久化存储 |

内置七款模板：水性笔（Ink Pen）、网格纸（Grid Paper）、HUD、落叶特效（Falling Leaves）、彩虹（Rainbow）、重影笔（Ghost Pen）、描边笔（Outline Pen）；模板库按界面语言显示内置模板名。

## 作为 SDK

`N1Paper` 是 App 底下的引擎：它管图层、渲染、编辑命令和 `.n1paper` 的字节，不管你的 DOM、你的输入事件和你的存储。

```js
import { N1Paper } from 'n1paper';

const paper = await N1Paper.create({
    canvas: document.querySelector('canvas'),
    wasmUrl: new URL('n1paper/n1paper-core.wasm', import.meta.url).href,
    layers: [{}, { shaderSource: myGlowShader }],
});

// 坐标是归一化的视图坐标，radius 是调用方算好的最终世界半径——SDK 读不到压力
paper.beginStroke({ x: 0.0, y: 0.0, radius: 0.004 });
paper.addStrokePoint({ x: 0.1, y: 0.02, radius: 0.005 });
paper.endStroke();
paper.requestRender();
```

装：

```bash
npm i n1paper
```

纯 ESM，只在浏览器里跑（需要 WebGPU）。它只给引擎，不带界面——工具栏、图层面板、存储、快捷键都在宿主侧。

## 怎么构建

```bash
npm run dev     # 构建 SDK 的 debug 产物并启动 App
npm run build   # 打包 SDK 与 App
npm test
```

- **App**（`packages/app`）— React 界面、输入、工具、文件、浏览器持久化、自动保存。
- **SDK**（`packages/sdk`）— 图层、渲染调度、编辑命令、文稿文件容器。
- **WASM 核心**（`packages/sdk/wasm`，C）— 笔画存储、空间索引、二进制编码。
- **图层** — 每一层是以上一层图像为输入的一段 WGSL，可选一块跨帧缓冲。

<img src="docs/assets/architecture.png" alt="App 驱动 SDK，SDK 驱动 WebAssembly 核心与 WebGPU 渲染，每一层都是一次 shader pass" width="800">

环境、目录结构、Shader API 的用法、模板投稿与测试都在[开发指南](docs/dev/guide.md)；边界背后的设计决定记在 [`docs/adr`](docs/adr)。

## 已知限制

- **必须有 WebGPU。** 没有 WebGPU 就没有画布，这不是一条降级的备用路径。
- **0.x。** 文稿格式还在改，发布后保持向后兼容；在那之前写下的文稿，重要的先导出一份。
- **没有账号、没有同步、没有遥测。** 文稿不会跟着你换浏览器或换机器，`.n1paper` 文件才会。

## 参与

欢迎投 shader 模板——好的模板是一件真能用的工具，不是现有模板换个颜色。要进模板库：

1. 放在 `packages/app/src/shaders/`（水性笔是 SDK 的默认笔，源文件在 `packages/sdk/src/`）。
2. 在 `@n1paper meta` 里声明名字和说明，模板库才能预览它。
3. 预览能渲染、API 版本一致、动起来不掉帧。
4. 不与现有模板重复，也不是同一个效果换个配色。

问题和 bug 报 [Issues](https://github.com/fqmoon/n1paper/issues)，中英文都行。

## License

MIT © 2026 [fqmoon](https://github.com/fqmoon)。见 [LICENSE](LICENSE)。
