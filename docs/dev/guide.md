[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 开发指南

要构建、改代码、写 shader、投稿模板的人看这一份。只想写字的人看[使用指南](../guide.md)。

---

## 环境与命令

| 依赖 | 用途 |
| --- | --- |
| Node 20 及以上 | 全部构建与测试 |
| Emscripten SDK（`emcc`、`emcmake`） | 编译 `packages/sdk/wasm` 的 C 核心。CI 固定 3.1.74，更新的版本改过 wasm 导出名 |
| CMake | WASM 核心的构建系统 |
| gettext（`envsubst`） | 渲染 `.clangd`，只在编译期用到 |

```bash
npm run dev      # 构建 SDK 的 debug 产物并启动 App，同时监听 SDK 构建输入
npm run build    # 先打包 SDK（release），再打包 App
npm test         # 根 vitest，跑各 package 的 browser 与 node 两套配置
```

- `npm run dev` 会先构建 SDK 再起 App；`packages/app` 下单独跑 `npm run dev` 只启动 Vite，需要 `packages/sdk/dist` 已存在且是最新的。
- App 不解析 SDK 源码，只消费 `packages/sdk/dist` 与它的类型声明。所以**改动 SDK 之后必须重新构建 SDK**，否则 App 看不到。
- 提交前分别跑两个 typecheck：

```bash
npm run typecheck --workspace=n1paper
npm run typecheck --workspace=n1paper-app
npm run typecheck --workspace=svg-stroke
```

项目没有 lint 脚本，代码质量的把关靠 typecheck、测试和 review。

---

## 目录与四层边界

<img src="../assets/architecture.png" alt="App 驱动 SDK，SDK 驱动 WebAssembly 核心与 WebGPU 渲染，每一层都是一次 shader pass" width="800">

- **App**（`packages/app`）— React 界面、输入处理、工具、文件、浏览器持久化、自动保存。它拥有 DOM、事件和存储。
- **SDK**（`packages/sdk`）— 图层、渲染调度、编辑命令、`.n1paper` 的字节。它不拥有 DOM、输入事件和存储。
- **WASM 核心**（`packages/sdk/wasm`，C）— 笔画存储、空间索引、二进制编码、撤销重做的历史坐标。
- **图层** — 每一层是以上一层图像为输入的一段 WGSL，可选一块跨帧持久缓冲，渲染顺序由图层顺序决定。
- **svg-stroke**（`packages/svg-stroke`）— 把 SVG 路径采样成笔画点序列，只在生成 App 内置 logo 的笔迹时用到，见 `0016-svg-stroke-sampler.md`。

SDK 里几个常用入口文件：`n1paper.ts`（门面）、`paper-layer.ts` 与 `paper-layers.ts`（图层与集合）、`brush-material.ts`（每层的 shader 源码与参数）、`webgpu-renderer.ts`（渲染）、`shader-abi.ts`（元数据解析与模块组合）、`paper-file/`（文件格式）。

边界背后的设计决定记在 [`docs/adr`](../adr)，其中 `sdk-app-boundary.md` 是这一节的上位依据。

---

## Shader API

语法只有一份文档：[`packages/sdk/docs/shader-api.md`](../../packages/sdk/docs/shader-api.md)。它面向 shader 作者，写的是可用类型、函数、参数声明与渲染语义。**本节不复制它的内容**，只说怎么用。

英文是这份文档的规范版本，中文译文在同目录的 `shader-api.zh.md`；两者冲突以英文为准。应用内的帮助链接跟随界面语言：中文界面打开中文译文，英文界面打开英文那份。

一段可用的层 shader 有三部分：

1. 顶部一个 `/* @n1paper meta */` 块，声明这一层的名字、说明、是否接收笔画，以及自定义参数。
2. 参数用 `<name> <type> <default> [key=value ...]` 声明，名字必须以 `n1_param_` 开头，类型是 `f32`、`i32`、`bool`、`color` 四种。数值类型必须同时给 `min=` 与 `max=`。
3. 入口固定是 `@fragment fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f`。

声明过的参数在 WGSL 里用同名无参函数读取，例如 `n1_param_hover_radius()`。界面面板由这些声明生成，不需要另写 UI。

当前 `SHADER_API_VERSION` 是 21，定义在 `shader-abi.ts`；`COMPATIBLE_SHADER_API_VERSION` 是 20，落在 [20, 21] 区间内的源码都能组合与编译。版本不匹配时分三种情形：

- 导入 `.n1paper` 时某个图层的版本不兼容：**不拒绝导入**，保留源码、用默认管线渲染，并在界面上给一条可关闭的警告。用户不会因此丢掉文件。
- 应用模板库里的旧模板：只警告，仍可应用。
- 组合模块时版本不兼容：SDK 内部抛错。正常路径走不到这里，走到了说明常量没同步。

编译错误会换算回**用户源码的行号**再显示。组合后的模块比用户源码多出前导部分，这个换算在 `shader-abi.ts` 的 `userLineForComposedLine` 里做；元数据解析错误则自带行号。面向作者的诊断（WGSL 编译错误与 SDK 元数据解析、版本不兼容、持久缓冲超限）保留英文原文，界面只本地化行号等外壳。

---

## 让 agent 来写 shader

把 [`shader-api.md`](../../packages/sdk/docs/shader-api.md) 整个交给 agent，然后描述你要的效果，而不是描述写法。API 文档写清了能读到什么、能返回什么，剩下的交给它。

1. 给 agent `shader-api.md`，说明目标是「一层的 fragment shader」。
2. 描述效果，例如「沿墨迹加一层光晕，色相随距笔尖的距离变化」。
3. 把返回的源码粘进 Shader 编辑器，点应用。
4. 失败时编辑器会指出第几行第几列，把那段错误贴回去让它改。

能写什么、不能写什么，取决于 shader 能读到什么：

- 每个点只有**位置**与**半径**。压力、倾斜、速度、逐点颜色都没有——压力在 App 输入层的 `stroke-radius-estimator.ts` 里就已经折进半径了，到 SDK 与 GPU 时已经不存在。
- 想表达持续的、与笔画无关的行为，用 `n1_animation_time()`、`n1_real_time()` 这类时间函数。
- 想读指针位置、设备类别与它此刻在做什么（接触 / 操作视图 / 悬停 / 无指针），用 `n1_pointer()`。动作由宿主报告，不是从按键位推断出来的。
- 想按当前工具改变外观（悬停光圈用书写色还是擦除色、按工具粗细画圈），读 `n1_pointer().tool_type` 与 `.tool_size`。工具是指针的属性，跟随同一份快照与同一个依赖开关；没有指针时也没有工具可读。
- 想做跨帧累积（拖尾、流体、反应扩散），用持久缓冲：在元数据里声明后，通过 `n1_persist_pixel_*` 与 `n1_persist_memory_*` 读取和写回。

要提醒 agent 的一件事：Shader API 没有模块系统。仓库里几款画笔模板共用的那段约 340 行的笔画绘制块是**逐字复制**的，不是 import。写新模板时要么复制这段，要么从最简的模板起步——`packages/app/src/shaders/hud.wgsl`，是最好的起点。

---

## 投稿模板

好的模板是一件真能用的工具，不是现有模板换个颜色。要进模板库：

1. **位置**：新增模板放在 `packages/app/src/shaders/`，并在 `packages/app/src/templates/system-shader-templates.ts` 注册。水性笔是 SDK 的默认笔，源文件在 `packages/sdk/src/rollerball-pen.wgsl`，不随 app 模板走。
2. **声明**：在 `@n1paper meta` 里写名字、说明与参数的 `label` / `description`，模板库才能预览它、参数面板才能跟随界面语言。这些展示文本写无标签默认文本（内置模板用英文）与简体中文 `[zh-Hans]` 覆盖（如 `name="Ink Pen" name[zh-Hans]="水性笔"`、`label="Color" label[zh-Hans]="颜色"`），与现有模板保持一致。
3. **字典与回落**：内置模板显示名按稳定 UUID 查 App 界面字典；把新模板注册为系统或实验模板时，还要在 `packages/app/src/template-library/template-library.tsx` 的 UUID 到消息键映射与 `packages/app/src/i18n/messages.ts` / `messages.en.ts` 的 `template.builtinName.*` 键里登记中英文显示名，系统模板目录的 `name` 保留作回落。未登记会回落记录 `name`，英文界面不会自动翻译。
4. **验收**：预览能渲染、`SHADER_API_VERSION` 与当前一致、动起来不掉帧。
5. **不重复**：不与现有模板撞效果，也不是同一个效果换配色。

---

## 测试

两套配置，按能不能拿到 WebGPU 分开：

```bash
npm test                              # 根配置，跑各 package 的两套
npm run test --workspace=n1paper      # 浏览器测试 + node 测试
```

- **node 测试**（`vitest.node.config.mjs`）不碰 GPU，纯逻辑与格式转换，CI 里跑这套。
- **浏览器测试**（`vitest.config.mjs`）需要真实 WebGPU，用 Playwright 驱动，覆盖渲染管线、shader 组合、GPU 结果回读。

浏览器测试的环境有讲究：部分 WSL2 + Mesa 环境拿不到项目需要的硬件 adapter，只能取到 fallback/SwiftShader，跑完了也不代表测到了目标能力。做法是让 Vitest 留在 WSL、把浏览器放在能取到 adapter 的主机上，经 Playwright browser server 连接。完整说明与判别方式见 [`docs/dev/browser-test-environment.md`](browser-test-environment.md)。

PWA 离线壳另有一组由 Node 驱动真实浏览器的自动验证（根配置的 `app-pwa` 项目）：测试自行把 App 构建到临时目录，覆盖断网冷启动（应用完成启动）、旧页面开着时新版本停在等待态、关闭旧页面后的冷启动接管与旧缓存清理。它沿用同一套浏览器入口，需要能完成 App 启动（WebGPU 可用）的浏览器（Windows Chrome 或 `N1PAPER_PW_ENDPOINT`），断言的是 service worker 与缓存行为，不校验渲染像素。

CI（`.github/workflows/ci.yml`）只跑构建、typecheck、node 测试、子路径校验和 changelog 校验，不跑浏览器测试——runner 没有 GPU。

站点挂在 `/n1paper/` 这个 base 下，构建产物里任何 URL 跑出 base 只会在部署后失败，所以 CI 里的 `npm run verify:subpath` 会把 `dist` 挂在 base 下逐一拉取文档引用的 URL，并校验 `.wasm` 的 MIME。新增静态资源或改引用路径时要过这一关。

---

## 版本号

App 与 SDK 各有一个版本号，不要求相同：SDK 的是 `packages/sdk/package.json`，App 的是 `packages/app/package.json`。根目录的 `package.json` 不带 version——它没有代码读取，留着只会让人以为它有意义。

两个号都按包元数据读，在构建期注入产物：App 的读自己的 manifest，SDK 的通过包解析读 `n1paper/package.json`（SDK 在 `exports` 里暴露了这一条，就是给工具读版本用的）。右下角、启动失败页、诊断日志读的是同一份注入值，所以一个号不会有两个来源。

App 对 SDK 的依赖写成本地路径 `file:../sdk`（`svg-stroke` 同理），不能换成版本号或版本范围：范围一旦与 workspace 版本不符，npm 会从 registry 装回已发布的旧包，构建就对着旧 SDK 跑，而且不报错。`verify-dist` 会拦这一条。SDK 侧另有 `verify-dist` 断言 `dist` 里报告的版本等于 manifest。

决定与原因见 [`docs/adr/version-numbering.md`](../adr/version-numbering.md)。

---

## 更新说明

使用者可观察的改动要记一条：`packages/app/CHANGELOG.md` 用中文，`packages/sdk/CHANGELOG.md` 用英文，跟各自 README 的语言方向一致。格式很窄——`## 版本 (日期)`、四个固定分组、单行条目；只写使用者能看见的变化，重构与文档不入。App 还有一份英文镜像 `packages/app/CHANGELOG.en.md`，发版时两边都要写；它的分组标题与中文固定配对（`新增↔Added`、`改进↔Improved`、`修复↔Fixed`、`破坏性变化↔Breaking`），版本集合、日期与每组条目数必须与中文一致。规则只有一条：文件里最新的版本必须精确等于那个包 manifest 的版本，落后报“改了没写”，超前报“没发先写”。`npm run verify:changelog` 在 CI 里跑，失败时指出文件与行号。

---

## ADR 索引

`docs/adr` 下的文档记录已成形的设计决定，文件名带序号的按时间排。按主题找：

| 主题 | ADR |
| --- | --- |
| App / SDK / WASM 的分层与版本号 | `sdk-app-boundary.md`、`version-numbering.md`、`triple-context.md`、`emscripten-glue-post-process.md` |
| 笔画：粗细、平滑、抗锯齿、命中范围 | `stroke-thick.md`、`stroke-input-smoothing.md`、`stroke-antialiasing.md`、`stroke-distance-query-bounds.md`、`brush-decoupling.md` |
| 撤销重做与历史坐标 | `undo-redo-timeline.md` |
| 图层的重建、纹理格式与持久缓冲 | `full-layer-rebuild.md`、`0002-layer-switch-full-rebuild.md`、`0009-float16-layer-textures.md`、`0010-layer-persistent-buffer.md`、`0014-layer-persistent-pixel-and-memory.md` |
| Shader 的 ABI、命名与入口限制 | `shader-configurable-parameter-naming.md`、`0004-fullscreen-layer-shader.md`、`0008-shader-name.md`、`0026-shader-metadata-localization.md` |
| 输入与交互 | `0001-pointerup-stroke-end.md`、`0023-pointer-and-tool-input.md`、`0005-canvas-mouse-history-shortcuts.md`、`0013-space-and-ctrl-pan.md`、`0020-hold-to-erase.md`、`0021-finger-drawing.md`、`eraser-gpu-optimization.md` |
| 文稿种类、文件格式、浏览器存储 | `0019-new-paper-kinds.md`、`paper-file-format.md`、`browser-paper-database.md`、`paper-frame-capture.md` |
| 渲染调度与动画 | `0030-frame-cadence.md` |
| 布局与视觉 | `app-responsive-layout.md`、`sidebar-responsive-state.md`、`0006-app-corner-radius.md` |
| 模板库与内置模板 | `0007-template-preview-card-size.md`、`0011-template-library-card-size.md`、`0012-template-library-view-state.md`、`0015-falling-leaves-shape-and-color.md`、`0017-template-preview-content.md` |
| Logo 与内置素材 | `0016-svg-stroke-sampler.md`、`0018-logo-ink-reference.md` |
| 界面语言与本地化 | `0025-app-localization.md`、`0026-shader-metadata-localization.md` |
| 安装为应用与离线（PWA） | `0027-site-icons.md`、`0028-safe-area-insets.md`、`0029-pwa-offline-shell.md` |
