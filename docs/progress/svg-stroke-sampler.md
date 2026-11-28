[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Implementation Plan

## Goal

新建 workspace 包 `packages/svg-stroke`，提供一条**纯算法**流水线：SVG path 位置 → 采样点列（stroke）。包内不含 Logo、App、SDK 的任何具体参数与用法，不依赖 DOM、WebGPU、文件系统或浏览器，测试全部在 node 中跑。

**本轮唯一的产级代码就是这个包**。Logo 的坐标映射、容差、半径、以及「喂给 App 画出来」全部属于验证行为，只存在于测试里：不产出提交进仓库的点数据文件，不接入产品路径，不修改 App 的运行时代码。

## Progress

- Current: Phase 1–3、5–8 已交付；Phase 4 本轮取消
- Next: 等粗细细档与轴的粗细定下来，并在用户修改 `logo.svg`（去掉数字 0）后重新生成数据

## Relevant Intent / Gate / Constraints

来自用户 Gate（本轮不可协商）：

- 核心代码是一个**独立纯算法模块**：本质是采样算法，输入 SVG path 位置，输出 stroke。
- 与 App、SDK 都没有关系：不 import `n1paper`，不 import App 代码，不依赖浏览器/DOM/WebGPU/fs。
- 包只放通用算法；具体参数与使用方式是 App 的事情。
- **只做算法模块。** 接到 App 里去画出来、以及任何 Logo 参数，都是测试行为，不是产品级代码。本轮不产出要提交的几何数据、不改 App 运行时。
- 若需要中间数据格式，用 JSON。

来自已确定的设计约定（`docs/idea/logo-centerline-strokes.md`）：

- 采样精度用**容差**定义：折线允许偏离真实曲线多远；容差是输入，步长与点数是结果，不按参数或弧长均匀取。
- 容差定义在**输出空间**（变换之后），不涉及「页级 SVG 单位 / 组内局部单位」的歧义——模块不认识画布。
- 只取位置：颜色、粗细、端点形状、连接方式、填充都不从 SVG 读；半径由调用方给。
- 一条笔画不能中途抬笔：断开的子路径各自成一条。
- 采样在生成期完成；本轮不把采样结果当作要提交的产品数据，只在测试运行时临时生成。

仓库约束：

- 新建/编辑 `.js`、`.mjs`、`.md` 必须带 SPDX 头（`//` 或 `[//]: # (...)`）。
- 没有 lint 脚本；各包用自己的 `typecheck`（`tsc --noEmit`）。
- 测试按 `.agents/rules/testing.md`：常规入口是根 `npm test`；调试单个项目时用 `--project`，不得并行跑同一项目的两个进程。

## Current State

与本方案直接相关的仓库现状（已核对）：

- 根 `package.json`：`workspaces: ["packages/*"]`，目前只有 `packages/app`、`packages/sdk`。
- 根 `vitest.config.mjs` 的 `test.projects` 调度三个项目：`app-browser`、`sdk-browser`、`sdk-node`。**没有**任何非浏览器项目承载 App 侧代码。
- `packages/app/vitest.config.mjs`（`app-browser`）没有显式 `include`，默认扫描整个 `packages/app`；`packages/sdk/vitest.config.mjs` 则显式 `include: ['src/**/*.test.mjs']`。本方案不在 App 新增 node 测试，所以不需要动这个配置；App 侧验证直接作为 `src/` 下的浏览器测试存在。
- `packages/sdk/vitest.node.config.mjs` 是新项目的最小样板：`name: 'sdk-node'`、`include: ['scripts/**/*.test.mjs']`。
- SDK 测试直接 `import './xxx.ts'`（vitest 转译），仓库内没有 tsx/ts-node 依赖；Node 版本 26，类型剥离默认可用，但方案不依赖它。
- 浏览器测试里读不了文件；App 现有的渲染测试都是把输入写死在测试里（如 `cornell-ball-render.test.mjs`），或依赖构建期 `?raw`/`?url` 导入。
- SDK 术语（`docs/terminology/sdk.md`）：**笔画（Stroke）**是带创建/擦除生命周期的编辑对象，**点（Point）**是文稿坐标位置 + 最终半径。本包输出的是**几何点列**，没有生命周期；命名与文档必须避免让人误认为它就是 SDK 的笔画对象。
- `docs/logo/` 下：`logo.svg`（位置参考）、`README.md`。SVG 内 `path` 的 `d` 实际出现 `m`(5) `c`(1) `a`(2) `v`(1) `z`(2)，其中坐标轴那条 `d="m 82.31... 0.59771,0.34149 ..."` 依赖 `m` 之后多组坐标的隐式 lineto。中心线只在 `inkscape:original-d` 里。
- `logo.svg` 的变换按 path 各自不同（已核对）：中心线 `path1` 自身 `translate(4.9425075,-28.419418)`；坐标轴 `path27` 与数字 0 `path28` 在 `g30 matrix(30.554325,0,0,30.610842,-2071.9078,-6739.3945)` 与 `g31 translate(-0.08959501,0.89601636)` 之下；`layer1` 无变换。
- SDK 里 `BVH_REBUILD_POINT_THRESHOLD = 512`（`packages/sdk/src/layer.ts:20`）属于消费侧增量绘制成本，与本包无关，本方案不碰。
- 文档现状：`docs/idea/logo-centerline-strokes.md` 仍写着「生成逻辑放 App，不放 SDK」，与本次 Gate 冲突，需在 Phase 5 改掉。
- ADR 最新编号 0015，`docs/adr/` 有「新增机制/决定」的写作先例；无 `docs/progress/` 目录，本文件为第一份。

## Technical Direction

**新增一个 workspace 包，纯 TS + 零依赖 + 零构建，只用 node 项目测试；Logo 用例只作为 App 侧测试存在。**

选择理由：

- Gate 要求核心与 App/SDK 无关。放在 `packages/svg-stroke` 而不是 App 里，使「无浏览器依赖」可以被配置强制（`tsconfig` 无 DOM、`types: []`），而不是靠注释约定。
- 零构建（`exports` 直接指向 `src/index.ts`）让包内测试与 App 侧测试都能经 Vite/vitest 转译消费同一份源码，不需要 `dist`。代价是暂不能直接用 `node` 运行（记为 Deferred）。
- 纯函数接口以「变换 + 容差 + 半径」为全部外部输入，使容差的单位歧义在 API 上消失。

## Phases

### Phase 1: 包骨架与 Gate 强制

Status: done

Result:
- 新建 `packages/svg-stroke/`：`package.json`（`private`、`exports` 指向 `src/index.ts`、`test`/`typecheck` 脚本、devDeps 仅 typescript + vitest）、`tsconfig.json`（lib 仅 `ES2022`、`types: []`、strict、`verbatimModuleSyntax`）、`vitest.node.config.mjs`（`svg-stroke-node`）。
- 根 `vitest.config.mjs` 增加 `./packages/svg-stroke/vitest.node.config.mjs`；根 `npm install` 已更新 lockfile。
- `test/purity.test.mjs` 四例：扫描非空、模块说明符黑名单（n1paper / node 内建 / 跨包相对路径 / react）、宿主全局黑名单、tsconfig 无 DOM 与空 types。已用临时 `src/probe.ts` 验证能捕获 `document`（红），删除后恢复绿。
- `npx vitest run --project svg-stroke-node` 4 passed；`npm run typecheck --workspace=svg-stroke` 通过。

Purpose:
- 让「纯算法、无浏览器依赖」成为可执行的约束，而不是文档承诺。

Changes:
- 新建 `packages/svg-stroke/`：`package.json`（`"name": "svg-stroke"`、`"private": true`、`"type": "module"`、`exports` 指向 `./src/index.ts`、`scripts.test` / `scripts.typecheck`）、`tsconfig.json`（target/lib 仅 ES2022，`types: []`，`strict`，`noEmit`）、`vitest.node.config.mjs`（`name: 'svg-stroke-node'`，`include: ['test/**/*.test.mjs']`）。
- 根 `vitest.config.mjs` 的 `projects` 增加该配置。
- `test/purity.test.mjs`：扫描 `src/**/*.ts`，出现 `from 'n1paper'`、跨包相对路径、`node:fs`、`document`/`window`/`navigator` 即失败。
- 根目录 `npm install`，让新包进 workspaces 与 lockfile。

Gate:
- 包内 `import` 不含 App/SDK；`tsc --noEmit` 在无 DOM 类型下通过。
- `npx vitest run --project svg-stroke-node` 可独立跑；根 `npm test` 仍能调度全部项目。

Notes:
- `src/index.ts` 本阶段可以只有类型与空导出占位，Phase 2/3 填内容。
- 不引入任何第三方依赖（解析器、几何库都不用）。

### Phase 2: 路径解析与仿射

Status: done

Result:
- `src/affine.ts`：`Vec2`/`Affine`、`IDENTITY_AFFINE`、`applyAffine`、`composeAffine(outer, inner)`、`translateAffine`、`scaleAffine`。
- `src/svg-path.ts`：字符级扫描器（数字、单字符 arc flag、内部逗号），支持 `m/M l/L h/H v/V c/C s/S a/A z/Z`；`m` 后多组坐标为隐式 lineto；`s` 反射控制点；弧按规范端点→中心参数化后切成 ≤90° 三次贝塞尔；`rx`/`ry` 为 0 退化为直线；`q/t` 等未支持命令抛 `SvgPathSyntaxError` 并带命令名。
- 实现细节两处被实测逼出：① 正好 90° 的弧因浮点会多切一刀，加入 `ARC_SWEEP_SLACK = 1e-5`（转角比）并补了 180°/270° 分段测试；② `Scanner` 不用构造器参数属性，因为 `node file.ts` 的 strip-only 模式不支持该语法。
- `test/affine.test.mjs`（3 例）与 `test/svg-path.test.mjs`（17 例）通过；测试数据是合成路径，不用 Logo 的真实坐标，包内不出现任何用例数据。

Purpose:
- 把 SVG path 变成「只含直线与三次贝塞尔」的段列表，并消除组变换。

Changes:
- `src/affine.ts`：`{a,b,c,d,e,f}` 形式（`x' = a·x + c·y + e`，`y' = b·x + d·y + f`），提供 `apply` 与 `compose`（右乘，便于按祖先顺序叠加）。
- `src/svg-path.ts`：
  - 支持 `m/M l/L h/H v/V c/C s/S a/A z/Z`；`m`/`M` 之后的多组坐标按规范展开为 lineto；`s` 按反射控制点处理；数值解析支持紧凑写法（`0.59771,0.34149` 与 `-0.394434` 这类）。
  - 弧转三次贝塞尔：按 SVG 规范的端点→中心参数化，切成 ≤90° 的段再逐段拟合；`rx` 或 `ry` 为 0 时按规范退化为直线。
  - 输出 `PathSegment`：`{ kind: 'line' | 'cubic', ... }`，以及子路径边界信息（供拆条与闭合用）。
  - 未支持的命令（如 `q/Q/t/T`）抛出带命令名的明确错误，而不是静默跳过。

Gate:
- 解析只保留位置；不读取 `style`、`stroke-width`、`fill`、`stroke-linecap`。
- 无第三方依赖；不引入 DOM。

Notes:
- 弧的拟合误差约为 `2.7e-4 × r`（≤90° 一段的上界），远小于任何合理容差；该界由测试钉住，不靠注释。
- 「每个 path 的祖先变换」由调用方合成后作为单个 affine 传入，解析器不遍历文档树。

### Phase 3: 自适应细分与 stroke 组装

Status: done

Result:
- `src/flatten.ts`：de Casteljau 二分；flatness 取「控制点到**弦段**（投影夹紧）的距离的最大值」，`≤ tolerance` 停；`MAX_SUBDIVISION_DEPTH = 16`；容差非有限正数抛 `RangeError`；transform 先作用于端点与控制点（仿射不变），容差因此在输出空间度量；闭合子路径末尾补回首点。
- `src/strokes.ts`：每子路径一条 stroke；`radius` 支持数值或 `({ arcLength, index, strokeIndex }) => number`；相邻重复点（≤1e-12）合并；输出点仅 `{ x, y, radius }`。
- **实现被测试否定过一次**：初版 flatness 用「到弦所在无限直线的距离 + 3/4 系数」，对共线但越过弦端点的曲线（`M0,0 C100,0 -100,0 0,0`）判为平坦，实测偏差 0.74 超过容差 0.25。改为夹紧投影的弦段距离并去掉系数后，论证变成「控制点距离 ≤ d ⇒ 控制凸包 ⊆ 弦的 stadium ⇒ 曲线 ⊆」的硬上界，实测全部满足。
- `test/flatten.test.mjs`（8 例）与 `test/strokes.test.mjs`（9 例）通过；容差上界用 2000 点密采样对三条曲线 × 四档容差核对。
- 合计 `npx vitest run --project svg-stroke-node` 41 passed；`npm run typecheck --workspace=svg-stroke` 通过。

Purpose:
- 实现容差契约本体：容差是输入，点数是结果；输出几何点列。

Changes:
- `src/flatten.ts`：de Casteljau 二分细分，flatness 取 `(3/4) · max(d(p1), d(p2))`（控制点到弦的距离），`≤ tolerance` 即停；设递归深度上限（如 24）防病态输入；`tolerance` 必须是有限正数，否则抛错。
- `src/strokes.ts`：把子路径点列组装成 `Stroke`；闭合子路径末尾重复首点；丢弃显式重复（距离 ≤ 1e-12）的相邻点；只有 move 没有绘制段的子路径不产生笔画。
- `src/index.ts`：导出 `svgPathToStrokes(d, options)` 与全部类型。
- 公开契约（写入包 README，Phase 5 落笔）：
  - `options.transform`：输入坐标 → 输出坐标，缺省为单位矩阵。
  - `options.tolerance`：**输出空间**单位，保证任一点到所在弦的距离不超过它。
  - `options.radius`：`number` 或 `(arcLength: number, index: number) => number`；半径不由 SVG 提供。
  - 输出 `Stroke[]`，每个 `Stroke` 是 `{ points: { x, y, radius }[] }`。

Gate:
- 输出点只含 `x`、`y`、`radius`，不携带 SVG 或 SDK 的额外字段。
- 容差语义严格在输出空间生效（同一份输入换 transform，点数随之变化）。
- 包内不含任何具体用例常量。

Notes:
- 不做曲线平滑、不猜样式、不做半径渐变策略；这些都是调用方选择。
- 细分深度上限与最坏深度在测试中核对，确保正常输入不会被上限截断。

### Phase 4: App 侧验证（本轮取消）

Status: pending

Deviation:
- 原计划让 App 测试用 `?raw` 读取 `docs/logo/logo.svg`，现场采样、现场画出来。用户指出 App 不该读 SVG：那会把一份位置参考变成 App 侧依赖，而本包又不产出任何 App 可用的数据。
- 本轮删除该测试与 App 的 `devDependencies.svg-stroke`，App 侧不留任何与该包相关的代码。
- 渲染验证推迟到产品接入：那时点数据以产品数据形式存在，测试消费那份数据，而不是重新解析 SVG。

Notes（供后续接入参考，本轮不再执行）：
- `?raw` 跨包读取 `docs/` 在 `server.fs.strict` 下是可行的，当时已验证，不需要 `server.fs.allow`。
- 删除前通过的三例（SVG transform 与常量一致、采样得 5 条笔画、点落在目标正方形内）已随文件一起移除；它们的价值由包的 node 测试与本文的实测点数承接。
- 本机 `app-browser` 能力探查失败（`Instance dropped in popErrorScope` → device lost），既有 `rainbow-render.test.mjs` 同样失败，与本次改动无关。按测试规则未加绕过参数、未跳过能力探查。
### Phase 5: 容差定值、文档与 ADR

Status: done

Purpose:
- 让容差从「机制已定」走到「数值已定」，并让文档与实现一致。

Changes:
- 一次性出图脚本（node + Playwright 2D canvas，`tmp/` 内，用完删除）对比 2–3 档容差。
- 更新 `docs/idea/logo-centerline-strokes.md`、`docs/logo/README.md`、`packages/svg-stroke/README.md`，新增 `docs/adr/0016-svg-stroke-sampler.md`。

Gate:
- 文档中没有任何「只有看过对话才成立」的说明；实现与文档一致。
- ADR 只记录不可逆或跨模块的取舍，不重述代码。

Result:
- 容差定为 **3e-4 文稿单位**（≈0.29 页级单位；400 px 画布上 0.12 px，1600 px 上 0.48 px）。
- 出图对比 3e-3 / 1e-3 / 3e-4：3e-3 时数字 0 的圈已看出棱角，1e-3 基本看不出，3e-4 留出放大余量；合计点数 33 / 51 / 85。PNG 留在 `tmp/logo-tol-*.png`。
- **更正了一处早前的错误数据**：先前记录的点数表是在坐标组的缩放空间（约 30.6 倍）里测的，把容差当成了页级单位；真实输出空间里的点数远少于此（3e-4 时中心线 45 点而非 237 点）。`docs/idea/logo-centerline-strokes.md` 已换成按输出空间实测的表。
- SVG 文档级验证回补进本包：`test/fixtures/mixed-shapes.svg`（组变换 + 椭圆弧 + 隐式 lineto + baked outline）与 `test/svg-fixture.test.mjs`（8 例）——变换字面量与常量对齐、每个 path 的子路径条数、嵌套变换是合成而非替换、采样点仍在该椭圆上、中心线用 `inkscape:original-d` 而非烤出来的可见 `d`、闭合子路径首尾重合、容差收紧加点、放大变换只增加成本不改保证。SVG 读取只发生在包自己的 node 测试里。
- 包内测试合计 49 例通过；`npm run typecheck --workspace=svg-stroke` 通过。

Notes:
- 实测点数（输出空间容差）：3e-3 → 33 点，1e-3 → 51，3e-4 → 85（中心线 45 + 坐标轴 7 + 数字 0 33），1e-4 → 126。

## Cross-cutting Changes

- 根 `vitest.config.mjs`：`projects` 由 3 项增至 4 项（新增 `svg-stroke-node`）。
- `package-lock.json`：登记新 workspace 包。App 的 `package.json` 已恢复原状，没有任何依赖变化。
- 术语：包输出的是「几何点列 / 采样点」，不称其为 SDK 的「笔画对象」；文档与类型注释统一这一措辞。

### Phase 6: 接入 App（宽度归包、构建期生成、新建入口）

Status: done

Purpose:
- 让 Logo 轨迹真的出现在新建文稿里，并把"宽度"的语义收进采样包。

Changes:
- `packages/svg-stroke`：接口从"位置 + 调用方给的半径"改为"位置 + 线宽"，包的职责扩到半径（半宽 × `sqrt(|det|)`）。`widthScale()` 导出；宽度非有限/为负、仿射压扁平面都抛错。
- `packages/app/scripts/logo-source.mjs`：读 `docs/logo/logo.svg`，按组嵌套解析 `matrix/translate/scale` 变换链与 `stroke-width` 继承，合成页方→world 的仿射后采样。
- `packages/app/scripts/generate-logo-strokes.mjs`：写出 `src/logo/logo-strokes.ts`，`--check` 比对；App 的 `prebuild` 用 `--check`。
- `packages/app/src/logo/`：提交型数据（5 条 / 85 点 / world / y 向上 / 半径 0.005127 与 0.002563）、`replayLogoStrokes()`、replay 测试。
- 入口：`WorkspaceMenu` 新增「新建 Logo Paper」→ `usePaperWorkspace.createLogoPaper()` → `EditablePaper.newLogoPaper()`（`newPaper()` + replay）；boot 且 Workspace 为空时在持久化之前 replay。
- `packages/app/vite.config.ts`：dev 监听 `docs/logo/logo.svg`，变更即重生成（实测触发成功）。
- 测试：新增 node 项目 `app-node`（`packages/app/vitest.node.config.mjs`），`scripts/logo-strokes.test.mjs` 7 例（漂移、条数、包围盒、半径两档、闭合性、组嵌套继承、original-d 优先）。App 浏览器项目的 `exclude` 增加 `scripts/**`。

Gate:
- 提交数据与重新采样完全一致；85 点与文档表一致。
- 改了 SVG 忘记重生成必须失败：`--check` 与 node 测试双保险。
- App 运行期不读 SVG、不做采样。

Result:
- `npx vitest run --project app-node --project svg-stroke-node`：58 例通过；`svg-stroke` 51 例。
- `npm run typecheck --workspace=svg-stroke` 与 `--workspace=n1paper-app` 通过。
- 浏览器项目中 `paper-list-panel.test.tsx`（16 例，含新入口）与 `logo/replay.test.ts`（3 例）通过；GPU 用例未跑（本机无可用 device）。

Notes:
- 调查中确认：中心线是 `g30` 的兄弟，不在 30.55 组里。早前把组变换套到中心线会让点数从 45 变成 255（85 → 295），文档表格本身是对的。
- 布局仿射锚在**页方中心**：`e = 0.5 - S·256`、`f = -0.375 + S·256`（`S = 0.525/512`）；锚在页原点会把内容推出页方。

### Phase 7: 模板库预览换成同一份几何

Status: done

Purpose:
- 删掉预览专用的三条合成轨迹，让缩略图与新建文稿画的是同一份内容。

Changes:
- `packages/app/src/template-library/preview-strokes.ts`：改写为"映射 + replay"。`previewLogoStrokes(width, height)` 把 world 数据映射到预览 view 空间（统一缩放 + 居中，FIT = 短边 80%），`populatePreviewStrokes()` 走 `replayStrokes()`；导出 `LOGO_CONTENT_BOUNDS` 供布局与测试读取。原来的直线 / 正弦 / 圆生成代码与常量全部删除。
- `packages/app/src/logo/index.ts`：抽出通用的 `replayStrokes(strokes, sink)`，`replayLogoStrokes()` 变成它的固定入参调用。
- 新增 `docs/adr/0017-template-preview-content.md`：记录"形状是内容、不是材质"与 80% 这个视觉决定。
- 新增 `preview-strokes.test.ts`（5 例）：条数与点数、居中且落在预览框内、统一缩放且不镜像、sink 收到全部点、声明的包围盒与数据一致。

Gate:
- 预览与文稿共用一份几何，预览侧不再有自己的形状常量。
- 映射只做缩放与平移，不镜像、不外推。

Result:
- 浏览器项目中 `preview-strokes.test.ts`（5）、`preview-controller.test.ts`、`logo/replay.test.ts`（3）合计 26 例通过。
- `npm run typecheck --workspace=n1paper-app` 通过；node 项目 58 例通过；`--check` 报 up to date。
- `template-library.test.tsx` 46 例中 5 例失败（真实 SDK 静态图像、三档尺寸探针、WebGPU hover）。**已用 `git stash` 在 HEAD 上复跑同一文件，失败集合完全相同**，是本机无可用 WebGPU 的既有环境问题，不是本次改动引入。

Notes:
- 预览是 4:3，与文稿页方相同，但尺寸小得多，所以不照搬文稿布局常量；两个消费者各自持有自己的映射。
- 测试里"不镜像"用两个轴上首段方向的符号比对，而不是假设某个方向为正——数据里第一段就是向下的。

### Phase 8: 宽度档案落地（分段停靠点）

Status: done

Purpose:
- 让粗细成为可调的参数，而不是把设计稿的 PowerStroke 翻译过来；机制放进采样包，取值留在 App。

Changes:
- `packages/svg-stroke`：`WidthContext` 增加 `progress`（按弧长归一化，起点 0、终点 1），半径赋值改成两趟（先定位置与累计长度，再求半径）；新增 `piecewiseWidth(stops)`（`[progress, width]` 停靠点之间线性插值，越界保持），导出 `WidthStop`。先前的 `linearWidth` 由它取代。
- `packages/app/scripts/logo-source.mjs`：中心线改用 `piecewiseWidth([[0, 4], [0.02, 20], [1, 6]])`；采样从 id 白名单改成「文档里每条 path 按顺序采样」，源文件删掉一段几何不再需要改代码；中心线仍按 `path1` 识别，找不到直接报错。
- 数据重生成：中心线 45 点，半径 0.002051 → 0.010249（在起手小钩内到顶）→ 0.003076；坐标轴与数字 0 仍是 0.002563。

Gate:
- 宽度档案机制在采样包，App 只给几个数，包不认识 Logo。
- 文档里增删或改写几何不需要改 App 代码。
- 提交数据与重新采样一致，`--check` 通过。

Result:
- `npx vitest run --project svg-stroke-node --project app-node` 63 例通过（新增相对位置、分段档案合法性、起手峰位、闭合性跟随文档）。
- 两个包 `typecheck` 通过；`--check` 报 up to date。
- 浏览器与 GPU 用例未跑（本机无可用 device）。

Notes:
- 起手小钩的底在弧长 1.7% 处，所以「细 → 粗」压在前 2%；第一个拐角在 39%，两者不是一回事。
- 粗细的绝对档位未定，对照图由 `tmp/logo-width-variants.mjs` 生成，不入库。
- 用户计划自己修改 `docs/logo/logo.svg`（去掉数字 0），本轮不动源文件。

### Phase 9: 宽度改为按文档墨迹拟合

Status: done

Purpose:
- 粗细不再手调。文档从「位置参考」升级为「墨迹参考」，宽度档案由构建期拟合得出，见 [ADR 0018](../adr/0018-logo-ink-reference.md)。

Changes:
- `packages/app/scripts/logo-source.mjs`：新增覆盖率拟合——文档可见 `d` 折线化后按 `fill-rule:nonzero` 扫描线填充，与「沿中心线扫掠圆」的覆盖比较对称差面积；从 2 个停点开始按 1% 位置网格贪心加点，宽度由加权最小二乘解出，直到面积差 ≤ 0.5%。停点最小间距 2%、上限 24，不达标直接抛错。
- 删掉按路径节点、按弧长的手调宽度逻辑（`CENTRELINE_WIDTH` 及配套测量）。无 `inkscape:original-d` 的路径按自身 `stroke-width` 等宽绘制。
- 隐藏元素（`display:none`、继承 `visibility:hidden`）不参与采样，数字 0 因此不导出。
- 数据重生成：3 条笔画 / 49 点；中心线 46.7 → 19.2 页单位（半径 0.023948 → 0.009821），与文档 PowerStroke 声明的首尾值吻合；坐标轴 0.19619 × 30.58 = 6.00 页单位。
- 测试改为：首尾宽度对齐 `offset_points × scale_width`、宽度不越出文档声明范围、每条等宽路径半径由自身 `stroke-width` 与组缩放推导（替换原先写死 0.002563 的断言）。

Gate:
- 拟合结果与文档的对称差 ≤ 0.5% 参考墨迹面积，不达标构建失败。
- 拟合确定：同一份文档每次得到同一组停点，提交数据与重新拟合一致。
- 构建期成本可接受（实测约 0.4 秒，纯 Node、无浏览器）。

Result:
- `app-node` 12 例、`svg-stroke-node` 55 例通过；两个包 `typecheck` 通过；`--check` 报 up to date；`npm run build --workspace=n1paper-app` 通过。
- 浏览器与 GPU 用例未跑（本机无可用 device）。

## Deferred / Out of Scope

- ~~**粗细的绝对档位**~~：已由 Phase 9 的覆盖率拟合取代——粗细不再是选出来的档位，而是按 0.5% 面积差从文档拟合出来的。
- 非 4:3 画布下的布局表现。
- 布局常量与 Cornell WGSL 里 `0.525` 等字面量的可校验一致性。
- 沿 `beginStroke`/`addStrokePoint` 逐点回放时的 512 点重建成本实测。
- `q/Q/t/T` 等未使用的 path 命令。
- 包的构建产物与发布形态（当前 `exports` 指向 `src/index.ts`，只适合 Vite/vitest 消费）。

## Execution Notes

执行 Agent 必须在完成任何阶段性任务后主动调用 `progress`，将实际结果与下一步原地登记到本 Implementation Plan；进入人工验收前登记 `awaiting-human`，人工验收结束后依据用户反馈再次调用 `progress` 更新状态。每次返回用户前，若有尚未登记的阶段性进展，必须先调用 `progress` 同步。用户也可以手动调用 `/progress`。无实质状态变化时不重复写入。不要求为进度登记中断连续执行或另开 Agent。

- 迭代时用 `npx vitest run --project svg-stroke-node`；交付前跑根 `npm test`（会先构建 SDK debug wasm）与 `npm run typecheck --workspace=svg-stroke`、`npm run typecheck --workspace=n1paper-app`。本机 WebGPU 不可用，`app-browser` 与 `sdk-browser` 的 GPU 用例会失败，那不是本包的回归。
- 浏览器能力探查与本方案的 node 项目无关；不要因为新增 node 项目而调整 `vitest-browser-provider.mjs` 或测试端口。
- `docs/logo/logo.svg` 不修改。App 只在构建期读它（`packages/app/scripts/`），运行期不读；派生数据在 `packages/app/src/logo/logo-strokes.ts`，由 dev 监听与 `prebuild --check` 维持一致。
