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

SDK 里几个常用入口文件：`n1paper.ts`（门面）、`paper-layer.ts` 与 `paper-layers.ts`（图层与集合）、`brush-material.ts`（每层的 shader 源码与参数）、`webgpu-renderer.ts`（渲染）、`shader-abi.ts`（元信息解析与模块组合）、`paper-file/`（文件格式）。

边界背后的设计决定记在 [`docs/adr`](../adr)，其中 `sdk-app-boundary.md` 是这一节的上位依据。

---

## Shader API

语法只有一份文档：[`packages/sdk/docs/shader-api.md`](../../packages/sdk/docs/shader-api.md)。它面向 shader 作者，写的是可用类型、函数、参数声明与渲染语义。**本节不复制它的内容**，只说怎么用。

英文是这份文档的规范版本，中文译文在同目录的 `shader-api.zh.md`；两者冲突以英文为准。应用内的帮助链接指向中文译文，与中文界面一致。

一段可用的层 shader 有三部分：

1. 顶部一个 `/* @n1paper meta */` 块，声明这一层的名字、说明、是否接收笔画，以及自定义参数。
2. 参数用 `<name> <type> <default> [key=value ...]` 声明，名字必须以 `n1_param_` 开头，类型是 `f32`、`i32`、`bool`、`color` 四种。数值类型必须同时给 `min=` 与 `max=`。
3. 入口固定是 `@fragment fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f`。

声明过的参数在 WGSL 里用同名无参函数读取，例如 `n1_param_hover_radius()`。界面面板由这些声明生成，不需要另写 UI。

当前 `SHADER_API_VERSION` 是 20，定义在 `shader-abi.ts`；`COMPATIBLE_SHADER_API_VERSION` 也是 20，因此只有当前版本的源码能组合与编译。版本不匹配时分三种情形：

- 导入 `.n1paper` 时某个图层的版本不兼容：**不拒绝导入**，保留源码、用默认管线渲染，并在界面上给一条可关闭的警告。用户不会因此丢掉文件。
- 应用模板库里的旧模板：只警告，仍可应用。
- 组合模块时版本不兼容：SDK 内部抛错。正常路径走不到这里，走到了说明常量没同步。

编译错误会换算回**用户源码的行号**再显示。组合后的模块比用户源码多出前导部分，这个换算在 `shader-abi.ts` 的 `userLineForComposedLine` 里做；元信息解析错误则自带行号。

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
- 想做跨帧累积（拖尾、流体、反应扩散），用持久缓冲：在元信息里声明后，通过 `n1_persist_pixel_*` 与 `n1_persist_memory_*` 读取和写回。

要提醒 agent 的一件事：Shader API 没有模块系统。仓库里几款画笔模板共用的那段约 340 行的笔画绘制块是**逐字复制**的，不是 import。写新模板时要么复制这段，要么从最简的模板起步——`packages/app/src/shaders/hud.wgsl`，是最好的起点。

---

## 投稿模板

好的模板是一件真能用的工具，不是现有模板换个颜色。要进模板库：

1. **位置**：新增模板放在 `packages/app/src/shaders/`，并在 `packages/app/src/templates/system-shader-templates.ts` 注册。水性笔是 SDK 的默认笔，源文件在 `packages/sdk/src/rollerball-pen.wgsl`，不随 app 模板走。
2. **声明**：在 `@n1paper meta` 里写名字与说明，模板库才能预览它。名字用中文，与现有七款保持一致。
3. **验收**：预览能渲染、`SHADER_API_VERSION` 与当前一致、动起来不掉帧。
4. **不重复**：不与现有模板撞效果，也不是同一个效果换配色。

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

CI（`.github/workflows/ci.yml`）只跑构建、typecheck、node 测试、子路径校验和 changelog 校验，不跑浏览器测试——runner 没有 GPU。

---

## 版本号

App 与 SDK 各有一个版本号，不要求相同：SDK 的是 `packages/sdk/package.json`，App 的是 `packages/app/package.json`。根目录的 `package.json` 不带 version——它没有代码读取，留着只会让人以为它有意义。

两个号都按包元数据读，在构建期注入产物：App 的读自己的 manifest，SDK 的通过包解析读 `n1paper/package.json`（SDK 在 `exports` 里暴露了这一条，就是给工具读版本用的）。右下角、启动失败页、诊断日志读的是同一份注入值，所以一个号不会有两个来源。

升级只动要发的那一处：

```bash
npm version <x> --workspace=n1paper        # 发 npm 包
npm version <x> --workspace=n1paper-app    # 只改 App
```

`npm version` 在 workspace 模式下只改 `package.json` 与 lock，**不提交、不打 tag**，随后手动提交并打 `n1paper@<x>` / `n1paper-app@<x>` 形式的 tag——两个号独立之后，`v<版本>` 表达不了是哪个包发了什么。

App 对 SDK 的依赖写成本地路径 `file:../sdk`（`svg-stroke` 同理），不能换成版本号或版本范围：范围一旦与 workspace 版本不符，npm 会从 registry 装回已发布的旧包，构建就对着旧 SDK 跑，而且不报错。`verify-dist` 会拦这一条。SDK 侧另有 `verify-dist` 断言 `dist` 里报告的版本等于 manifest，防止旧的 `dist` 顶着新版本号发布。

决定与原因见 [`docs/adr/version-numbering.md`](../adr/version-numbering.md)。

---

## 发布

### SDK（npm）

发版是推 tag：`.github/workflows/publish.yml` 监听 `n1paper@*`。所以动作有三步——版本号与更新说明落在同一个提交、合进 master、在 master 上打 tag 推上去。`npm publish` 本身由 CI 执行，本机不需要登录 npm。

tag push **不会**触发 `ci.yml`（它只过滤 master 与 dev 分支），因此这个 workflow 是发布路径上唯一的门禁。它依次检查：tag 指向的提交能从 master 走到、tag 名与 `packages/sdk/package.json` 的版本一致、`verify:changelog` 通过，然后跑 typecheck 与 SDK 的 node 测试；`prepublishOnly` 会再重建 release 产物并跑 `verify-dist`，所以发出去的包是从这次提交构建的，不会带着本机的旧 `dist`。

认证走 npm 的受信发布（OIDC），仓库里不存 token，provenance 由 npm 自动生成。npm 侧需要登记一次：包设置里的 Trusted Publisher 填仓库 `fqmoon/n1paper`、workflow 文件名 `publish.yml`，并勾上允许 `npm publish`（新建配置默认只允许 staged，不勾会在发布时报 `ENEEDAUTH`，而报错不会说明原因）。**登记后两天内必须有一次成功发布**，否则配置作废，所以登记的时机是“文件已在 master 上、tag 随时能推”的时候。

### App（GitHub Pages）

站点由 `.github/workflows/pages.yml` 部署到 GitHub Pages，`base` 固定为 `/n1paper/`。构建产物里任何 URL 跑出这个 base，只会在部署后才失败，所以 CI 里有一道 `npm run verify:subpath --workspace=n1paper-app`：把 `dist` 挂在 base 下，逐一拉取文档引用的每个 URL，并校验 `.wasm` 的 MIME。

`pages.yml` 平时只有 `workflow_dispatch`：免费账号下 Pages 只对公开仓库开放，私有阶段的推送不该把它跑红。仓库转 public 之后怎么开 Pages、首次部署怎么验、什么时候加自动触发，都写在那个 workflow 文件顶部的注释里，改它的时候顺手看那段。App 不发 npm 包，它的“发布”就是部署站点。

### 更新说明

改完版本号要在**同一个提交**里补上更新说明：`packages/app/CHANGELOG.md` 用中文，`packages/sdk/CHANGELOG.md` 用英文，与各自 README 的语言方向一致。规则只有一条：文件里最新的版本必须精确等于那个包 manifest 的版本——落后报“改了没写”，超前报“没发先写”。`npm run verify:changelog` 在发布 workflow 与 CI 里都跑，失败时指出文件与行号（缺文件、manifest 本身不合规这类问题只能指到文件）。SDK 那份会随包发布，所以它在 `files` 白名单里；App 那份不进包。

---

## ADR 索引

`docs/adr` 下的文档记录已成形的设计决定，文件名带序号的按时间排。按主题找：

| 主题 | ADR |
| --- | --- |
| App / SDK / WASM 的分层与版本号 | `sdk-app-boundary.md`、`version-numbering.md`、`triple-context.md`、`emscripten-glue-post-process.md` |
| 笔画：粗细、平滑、抗锯齿、命中范围 | `stroke-thick.md`、`stroke-input-smoothing.md`、`stroke-antialiasing.md`、`stroke-distance-query-bounds.md`、`brush-decoupling.md` |
| 撤销重做与历史坐标 | `undo-redo-timeline.md` |
| 图层的重建、纹理格式与持久缓冲 | `full-layer-rebuild.md`、`0002-layer-switch-full-rebuild.md`、`0009-float16-layer-textures.md`、`0010-layer-persistent-buffer.md`、`0014-layer-persistent-pixel-and-memory.md` |
| Shader 的 ABI、命名与入口限制 | `shader-configurable-parameter-naming.md`、`0004-fullscreen-layer-shader.md`、`0008-shader-name.md` |
| 输入与交互 | `0001-pointerup-stroke-end.md`、`0023-pointer-and-tool-input.md`、`0005-canvas-mouse-history-shortcuts.md`、`0013-space-and-ctrl-pan.md`、`0020-hold-to-erase.md`、`0021-finger-drawing.md`、`eraser-gpu-optimization.md` |
| 文稿种类、文件格式、浏览器存储 | `0019-new-paper-kinds.md`、`paper-file-format.md`、`browser-paper-database.md`、`paper-frame-capture.md` |
| 布局与视觉 | `app-responsive-layout.md`、`sidebar-responsive-state.md`、`0006-app-corner-radius.md` |
| 模板库与内置模板 | `0007-template-preview-card-size.md`、`0011-template-library-card-size.md`、`0012-template-library-view-state.md`、`0015-falling-leaves-shape-and-color.md`、`0017-template-preview-content.md` |
| Logo 与内置素材 | `0016-svg-stroke-sampler.md`、`0018-logo-ink-reference.md` |
