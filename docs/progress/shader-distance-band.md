[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Implementation Plan

## Goal

把 Shader 侧共享笔画距离场 `stroke_distance()` 从**无界最近距离查询**改为**有界查询**：调用方声明自己需要的最大距离 `max_distance`，函数保证「带内给出真实距离、带外返回 `max_distance` 常值」。墨迹内部受既有负方向捷径影响，本次不动，因此那里只保证 coverage 与现状一致。

由此得到两件事：

- 语义正确：局部效果不需要求出无意义的远距离真值（10 为上限时，11 与 47 属于同一等价类）。
- 性能收益：BVH 节点下界剪枝阈值从 `9999999.0` 换成 `max_distance`。收益落在「在图层矩形内、但离墨迹较远」的片段上——它们今天要付出接近全遍历的代价，求出一个随即被 AA 边缘丢弃的远距离值。门外的片段不受影响：它们在门那一行就已返回，从不进入遍历。

不引入新的公开 API 入口，不升 `SHADER_API_VERSION`，不改 wasm / GPU 缓冲布局 / Host 代码。

收益口径：不承诺倍数。可观察收益只出现在「矩形内有大量空白」的图层（跨屏斜线、两团分居对角、留白多的草图），布局紧实的图层几乎没有变化。重影笔每 fragment 查两次，绝对收益最大；描边笔的 band 随描边宽度增长，宽描边几乎无收益。

## Progress

- Current: Phase 1–3 已实现，全量测试与两处 typecheck 通过；等待人工验收
- Next: 人工验收后提交（改动仍在工作区）

## Relevant Intent / Gate / Constraints

来自本轮已确认的决策：

- **合并的取舍**：带外返回的那个数不是距离，是「这里没有我要的信息」的哨兵；而哨兵只在搜索范围之外才成立，所以两个值必须相等。报得比范围近，等于在带外伪造一个近距值（效果被画到没内容的地方）；报得比范围远，交界处数值跳变（接缝）。不等组合里没有正确用法，剩下的只是「两个都远大于效果范围」那种纯浪费，而它用合并后的形式传一个更大的数同样能表达。距离范围真正无限的效果（把距离原样映射成颜色）只能传一个极大的 `max_distance`，此时剪枝失效、退回每像素全遍历，与现状一致。这是能力的上界，不是回归。
- **调用方不给 band 时行为与现状一致**。WGSL 没有默认参数，因此不靠"新增可选参数"实现，而是把已经存在的 `padding` / `fallback` 两个形参（5 个调用点全部传同一值）合并为一个 `max_distance`，其值一直等于调用方自己的效果边界。现有调用点在可观察范围内不变。
- 带内结果**不变或更准**：`max_distance` 只封上界，节点下界大于它的子树不可能隐藏最近点，因此带内 fragment 的结果与无界查询一致；同时合格节点变少，`push_improving_children()` 的栈容量兜底更少触发。那个兜底是「十六格栈装不下时两个孩子都不推」，整棵子树被静默丢弃、返回值偏大；阈值无界时两个孩子几乎总是同时合格，正是它最容易触发的条件。所以「更准」有具体机制，不是泛指。
- 保持现状的外观：本改动不改变任何像素（带外 coverage 恒为 0）。不新增参数控件、不改元数据块、不改 shader 源码里的参数声明。
- 不做公开 API：`stroke_distance()` 继续以共享块形式复制在 4 个 shader 源码里；不把 BVH 相关的 `n1_internal_*` 提升为公共契约。

来自仓库既有约束：

- 共享块在 4 个文件中**必须逐字节相同**，由 `packages/app/src/templates/system-shader-templates.test.ts`（"水性笔、彩虹、重影笔与描边笔共享逐字节相同的笔画距离场块"）强制；块范围 = 分隔线 `// ====` 到 `return N1StrokeSdf(distance, coverage);\n}`。
- Shader API 版本维持 18；`packages/sdk/src/shader-api.md` 是面向作者的指南，只写作者可观察语义（本方案只加一两句，不新增章节，不写内部资源布局）。
- 新建/编辑 `.js`/`.mjs`/`.md` 必须带 SPDX 头；没有 lint 脚本，各包用 `typecheck`。
- 测试按 `.agents/rules/testing.md`：本机不存在 `tmp/testing-local.md`，走默认流程；常规入口是根 `npm test`；WebGPU 能力探查必须执行、失败后继续跑完本轮再统一报告；不得 skip GPU 用例。

## Current State

已核对的仓库现状：

- 共享块有 4 份副本：`packages/sdk/src/rollerball-pen.wgsl`（= SDK 默认 shader，经 `?raw` 成为 `DEFAULT_WGSL_SOURCE`）、`packages/app/src/shaders/rainbow.wgsl`、`ghost-pen.wgsl`、`outline-pen.wgsl`。其余 app shader（`grid-paper`、`falling-leaves`、`pointer-ring`、`persist-cornell-box`）不读笔画，无影响。
- `stroke_distance(world_position, min_radius, padding, fallback)` 现状：AABB 外 `return fallback`；AABB 内 `var min_distance = 9999999.0`；BVH/线性两条路径都以 `min_distance` 为剪枝阈值。**唯一的"无界"痕迹就是那个初始值**——节点下界计算、剪枝比较、线性兜底判断都已存在。
- 5 个调用点全部把同一数值传给 `padding` 与 `fallback`：`stroke_sdf()` 内的 `padding`（在共享块内，4 份都有）、`ghost-pen` 的 `shadow_padding`、`outline-pen` 的 `padding`（后两者在块外）。
- 门的位置与性质：`stroke_distance()` 开头的 draw bounds 矩形判断（L∞ 度量，阈值 `padding`）是**唯一**的空间守卫，写在共享块内的 WGSL 源码里。Host 只把 `n1_draw_bounds()` 的四个浮点写进一个 16 字节 uniform，不做任何过滤；管线没有 scissor、没有局部 draw（`docs/adr/0004-fullscreen-layer-shader.md`）。作者自己写的 shader 不会自动获得这道门，要按边界自己写。
- 代价模型：全屏片元意味着画布每个像素都进片元入口，`fwidth(distance)` 的契约又禁止在求导前按位置跳过，所以不存在「离得远就不查询」。门内阈值是**相对量**（初始 `9999999.0`），代价随「离墨迹的距离」单调上升，最空旷处接近全遍历；而门内远离墨迹求出的精确值，随即被 1px 量级的 AA 边缘判成零 coverage。门是这套代码里唯一存在**绝对阈值**的地方，门内没有。
- 带宽现状：水性笔/彩虹 `min_radius + 2px` ≈ 2.5px；重影笔影子 `shift + min_radius + 2px`；描边笔 `outline_width + min_radius + 2px`（随描边宽度变宽，收益最小）。重影笔每 fragment 查询两次，绝对收益最大。
- 已存在三处隐式饱和：AABB 外返回 `padding`、初始 `9999999.0`、`segment_bound_cannot_improve()` 里 `min_distance + radius <= 0.0` 的负方向捷径。前两处语义相同（都是「太远就不再求真值」），本方案把它们合并为同一个值；第三处是双边饱和的另一半，本轮不动。
- `docs/adr/stroke-antialiasing.md`「查询裁剪与 derivative guard」已定义：evaluation bounds = visible bounds + 1px derivative guard（合计外扩 2.5px），界外使用有限正距离 `eval_padding`，且导数保护把 fallback 与可见 AA 边缘隔开。本改动只是把这套已在界外生效的语义延伸到界内，属于 ADR 已有方向的补齐。
- 测试侧可复用的基础设施：`packages/sdk/src/bvh-render.test.mjs` 已有 `createScene()`（手工构 stroke/segment BVH 并上传真实 ABI 缓冲）与 `WebGPURenderer` + `StrokesGpuObject` + `SpatialGpuObject` 装配；`stroke-sdf.test.mjs` 已有「把生产源码 + 测试探针一起编译、用 storage buffer 回读 f32」的范式。
- `WebGPURenderer.getStrokeLayout()`（group 0）与 `getSpatialLayout()`（group 2）是公开的，但其 `visibility` 都只含 `FRAGMENT|VERTEX`，**不能**直接用于 compute pipeline；`_uniformLayout`（group 1）与 `_stageLayout`（group 3）没有公开 getter。探针因此必须走 fragment 入口（见 Phase 2）。
- `docs/hardening/bvh-traversal-and-benchmark.md` 已登记 16 项遍历栈满时静默丢弃子树的问题；本方案只降低其触发概率，不作为修复。

## Technical Direction

**沿用共享块、合并参数、把 band 同时用作剪枝阈值与饱和值；用 fragment 探针测试契约。**

选择理由：

- 共享块已经是这份距离场的唯一实现，把它改成有界查询不需要任何新机制：节点下界、剪枝比较、线性兜底判断都已按变量 `min_distance` 工作。
- 合并 `padding`/`fallback` 让 band 只有一个来源，避免出现"cull 宽度与饱和值不一致"的新错误；签名反而变短，5 个调用点里 2 个只需删掉重复实参。
- 不做 prelude 公开函数：`rollerball-pen.wgsl` 直接读 `n1_internal_*`，把它变成公共契约要固定 BVH 绑定并升 API 版本，收益只是去掉 4 份副本，属另一个工程。
- 探针选 fragment 而非 compute：bind group 与 layout 的兼容要求条目完全一致（包括 `visibility`），所以测试无法给 group 0/2 另建一套含 `COMPUTE` 的布局去配 renderer 产出的 bind group，compute pipeline 会被验证拒绝；fragment 探针可以原样复用 `getStrokeLayout()` / `getSpatialLayout()`，group 1 用空布局占位，group 3 用作测试自己的读写 storage。

## Phases

### Phase 1: 共享块改为有界查询

Status: done

Purpose:
- 让 `stroke_distance()` 的返回值语义变成 `min(真实最近距离, max_distance)`，并让 BVH/线性两条路径都以 `max_distance` 作为初始剪枝上界。

Changes:
- 在 4 份副本的共享块内做**同一组**逐字相同的编辑：
  - `stroke_distance()` 文档注释改写：返回值是 `min(真实最近距离, max_distance)`；并写明带外返回的那个值不是距离，是「超出范围、没有信息」的哨兵，调用方看到它只能当零贡献处理——这条是合并形参的依据，也是这条契约的唯一出处。位置超出 AABB 外 `max_distance` 时直接返回 `max_distance`（不再是单独的 `fallback`）；保留「draw bounds 已含保存半径，所以只需补最小宽度增长与 AA 范围」的说明。
  - 签名 `fn stroke_distance(world_position: vec2f, min_radius: f32, max_distance: f32) -> f32`。
  - cull：`if (max(outside.x, outside.y) > max_distance) { return max_distance; }`。
  - `var min_distance = 9999999.0;` → `var min_distance = max_distance;`（其余遍历、剪枝、`return min_distance` 全部不动）。
  - 新增常量 `AA_MARGIN_PX: f32 = 2.0;`（放在「Minimum stroke width」小节旁），注释说明它 = 1px AA padding + 1px derivative guard，且带外饱和值必须让 2×2 quad 完整落在可见带之外（`fwidth` 依赖）。与 ADR 的数值对齐：它加上 `min_radius`（0.5px 半径增长）正好等于 `stroke-antialiasing.md` 的 evaluation bounds 外扩 2.5px，因此带外饱和值就是 evaluation bounds 本身——Phase 3 补的那句话以此为依据。
  - `stroke_sdf()` 内改为 `let max_distance = min_radius + AA_MARGIN_PX * pixel_size;` 并三参调用。
  - 共享块顶部 caller contract 增加一条：`max_distance` 必须 ≥ 下游对 `distance` 的最大偏移 + AA fringe；带外只保证常值 `max_distance`。
- 块外的两个调用点：`ghost-pen.wgsl` 的 `shadow_padding`（改名表达语义，如 `shadow_max_distance`）、`outline-pen.wgsl` 的 `padding`（其 `outline_sdf()` 内），都改为 `...+ AA_MARGIN_PX * pixel_size` 并三参调用。
- 不保留旧四参签名（避免无人调用的死代码），不新增任何参数声明或元数据。

Gate:
- 4 份共享块逐字节相同（`system-shader-templates.test.ts` 通过）；`stroke_sdf(` 定义唯一、入口调用次数断言不变；描边笔 `let distance = stroke_distance(` 出现次数仍为 2。
- `SHADER_API_VERSION` 仍为 18，无 TS/wasm/ABI 变更。
- 带内结果与改动前一致：由已有 GPU 回归（`bvh-render.test.mjs` 的 BVH vs brute 像素比对、`render-pipeline.test.mjs`、app `paper-background-render.test.mjs`）守住。

Notes:
- 编辑顺序建议以 SDK 的 `rollerball-pen.wgsl` 为源，改完后把块整段复制到另外 3 份，避免逐点手改产生漂移。
- 门沿用的 `max(outside.x, outside.y)` 是 L∞ 方框带，比欧氏距离更宽松（多放行角落），这是刻意的保守；不要顺手改成欧氏。
- `consider_stroke_linear()` 里的 `bound_distance > max(*min_distance, 0.0)` 保持原样：传入的 `max_distance` 恒 ≥ 0，该 `max` 只对负的 `min_distance`（墨迹内部）有意义。
- `segment_bound_cannot_improve()` 的负方向捷径本轮不动（见 Deferred）。

### Phase 2: 契约测试（墨迹外带内精确、带外饱和）

Status: done

Purpose:
- 用可回读的 f32 直接锁住「墨迹外 `banded == min(exact, band)`」，而不是只靠像素比对（像素比对保不住这次改动：两条渲染路径共用同一个饱和查询，会一起错一起过）。墨迹内部只能锁 coverage，原因见下面的「墨迹内部」那一条。

Changes:
- 在 `packages/sdk/src/bvh-render.test.mjs` 内追加测试，复用该文件已有的 `createScene()` 构树与 `WebGPURenderer` 装配；把 `compareScene()` 里"建 renderer + StrokesGpuObject + SpatialGpuObject + uniforms + writeAabb + sync"的装配部分抽成一个内部 helper 供两条测试共用（仅测试文件内部重构）。
- 探针 shader：`DEFAULT_WGSL_SOURCE` + 追加一段 fragment 入口：
  - 复用 prelude 已有的 `n1_internal_fullscreen_vertex_main`；
  - 每条 query 占一个像素，按 `floor(position.x) + floor(position.y) * width` 取索引；
  - 输入 `array<vec2f>`（world 位置、band），输出单个 f32（带界查询的 `distance`），通过 `@group(3) @binding(0..1)` 的 storage 缓冲读写（fragment 写 storage 在本仓库已有先例：持久缓冲的 group 3）。
  - 同一个探针跑两次，共用全部生产代码：一次是带 BVH 的有界查询（被测值），一次是 `setUseBvhForDebug(false)` + 极大 band（参考值）。不自己重写一遍距离数学，避免探针与生产实现各自漂移。
- pipeline layout 用显式布局：`[renderer.getStrokeLayout(), 空布局(group1 未被探针静态使用), renderer.getSpatialLayout(), 测试 IO 布局(group3)]`；dispatch 时绑定 4 个 bind group，group 1 绑 `entries: []`。
- 断言（**墨迹外的采样点才比较距离数值**）：
  1. 真实距离 ≥ 0 的采样点：`banded` 与线性全扫描参考逐位一致，且等于 `min(exact, band)`；
  2. 刚越过 band 与远带外的采样点：`banded === band`；位于整个 AABB 之外的查询同样返回 `band`（验证 cull 分支）。
- 采样覆盖：墨迹外贴近边缘、带内、刚越过 band、远带外，以及整层 AABB 之外。真值取回后先由 CPU 侧算一次，避免用 GPU 结果自证。
- 墨迹内部（真实距离 < 0）的采样点**不**断言距离数值相等，只断言 coverage 与参考一致。原因是既有两条负方向捷径（`segment_bound_cannot_improve()` 的 `min_distance + radius <= 0.0`，以及线性路径把阈值取成 `max(min_distance, 0.0)`）在已进入墨迹内部后会跳过更深的候选，两条路径都会偏大，且偏得不一样。这是 Deferred 里登记的双边饱和缺口，不属于本方案要锁的契约；把它写进断言会让本轮改动看起来在修一个它没打算修的问题。

Gate:
- 该测试在 `sdk-browser` 项目下真实执行并通过；WebGPU 能力探查照常先执行，失败按规则记录后继续跑完其余用例，不得 skip。
- 不引入新的生产依赖、不改生产代码接口。

Notes:
- 无界参考**不能**用同一个 `stroke_distance()` 传一个极大 band（如 `1e9`）取得：band 极大时两个孩子几乎总是同时合格，16 格栈最容易溢出，而溢出兜底是「两个孩子都不推」，子树被静默丢弃，参考值自身会偏大——正确的有界实现反而会被判失败。参考改为强制线性全扫描（`SpatialGpuObject.setUseBvhForDebug(false)` 已有该测试开关），该路径没有栈。
- 反过来，被测的有界查询也必须放在小场景里：场景要小到 16 格栈永不溢出，否则断言会因这个既有缺陷偶发失败，且失败原因与 band 无关。
- 实现偏差（已落地）：测试 IO 不能用 group 3 的 binding 0..1——prelude 已声明 previous image、sampler 与 stage uniform；探针改用 binding 3（只读）与 4（读写），每条查询存成 vec4f（位置 + band）。
- 实现偏差（已落地）：墨迹内部不断言 coverage，而是取一个单段/浅内部的采样点断言与参考位相等（那些点上两条负方向捷径都不会触发）。断言 coverage 需要在探针里重建 quad 邻域导数，得不偿失。
- 不能用像素/8-bit 目标编码距离（会量化掉 band 边界的判据），必须走 storage f32 回读。

### Phase 3: 文档与 ADR 对齐、全量验证

Status: done

Purpose:
- 让"距离查询是有界的"成为写下来的语义，而不是只存在于共享块的注释里；并跑完整验证。

Changes:
- `packages/sdk/src/shader-api.md`：「读取并绘制笔画」一节已经写了边界「可用于跳过远处的几何查询……如果加宽、发光或偏移，需要自行扩张查询范围」。本方案补的是另一半：查询范围只需覆盖效果自己的范围，更远的位置不必求出真实距离。措辞要让作者看出这是他自己写的查询的范围（SDK 不施加任何裁剪），并且用「超出查询范围就没有信息」的说法，不要写成「最大距离」——那个返回值是哨兵，不是距离。不新增章节、不提 BVH、不提内部函数名、不写内部布局。
- `docs/adr/stroke-antialiasing.md`「查询裁剪与 derivative guard」：补一句说明 evaluation bounds 内同样以 `eval_padding` 作为遍历的剪枝上界与带外饱和值（同一数值），因此墨迹外的带内结果与无界查询一致、带外为常值；明确这不改变可见范围与 API。
- 验证：`npm run typecheck --workspace=n1paper`、`npm run typecheck --workspace=n1paper-app`，以及根 `npm test`（`app-browser` / `app-node` / `sdk-browser` / `sdk-node` / `svg-stroke-node`）。

Gate:
- 全量测试结果按 `.agents/rules/testing.md` 统一报告；GPU 能力探查结果单独说明。
- 文档不违反"shader-api.md 只写作者可观察语义"的约定。

Notes:
- 若根 `npm test` 因浏览器 session 或环境问题无法完成，按规则报告部分结果与未执行范围，不改测试配置、不加绕过参数。

## Cross-cutting Changes

- 共享块的调用契约从"返回最近距离"变为"返回 clamp 后的距离"，4 份副本必须同步；块顶部 caller contract 注释是这条契约的唯一出处。
- `AA_MARGIN_PX` 让"1px AA padding + 1px derivative guard"第一次成为具名常量，Phase 3 的 ADR 段落与它对应。
- 不涉及：Shader API 版本、prelude、wasm 导出、`StrokesGpuObject` / `SpatialGpuObject` 布局、Host 侧裁剪、CPU 橡皮擦命中、持久化格式。

## Deferred / Out of Scope

- **负方向饱和与内部提前退出**（`d <= -aa` 即 coverage 饱和、可立即收敛）。需要每个消费者再声明一个下界，把契约从单边变双边；收益集中在粗笔画内部。本轮不做——因此带内精确只在墨迹外成立，Phase 2 的数值断言也因此止于墨迹边界。
- **遍历栈容量 16 项满时静默丢弃子树**：本改动只降低触发概率，不是修复；仍由 `docs/hardening/bvh-traversal-and-benchmark.md` 跟踪。Phase 2 要求被测场景小到永不触发它，并因此不能用极大 band 取参考值。
- **性能门禁与 benchmark**：不做基准测试结论。若需观察，可用 `bvh-render.test.mjs` 现有的手动 `benchmark` 旗标；该基准本身已被登记为不足以支撑真实工作负载结论。
- **把 `stroke_distance()` 提升为 prelude 公开函数 `n1_stroke_distance(...)`**：需要固定 BVH 绑定并升 `SHADER_API_VERSION`，属独立工程。
- **让 shader 作者自行声明 band**：作者没有 BVH 访问权限，也没有公开距离查询，本轮无落点。注意：门（draw bounds 矩形判断）现在是纯 shader 源码，作者自己写的 shader 不会自动获得，需自己按边界写。

## Execution Notes

- 执行 Agent 必须在完成任何阶段性任务后主动调用 `progress`，将实际结果与下一步原地登记到本 Implementation Plan（`docs/progress/shader-distance-band.md`）；进入人工验收前登记 `awaiting-human`，人工验收结束后依据用户反馈再次调用 `progress` 更新状态。每次返回用户前，若有尚未登记的阶段性进展，必须先调用 `progress` 同步。用户也可以手动调用 `/progress`。无实质状态变化时不重复写入。不要求为进度登记中断连续执行或另开 Agent。
- Phase 1 的共享块编辑必须逐字应用到 4 个文件；块范围由 `system-shader-templates.test.ts` 的切片规则确定（分隔线到 `return N1StrokeSdf(distance, coverage);\n}`），块外内容（描边 `outline_sdf()`、重影 `ghost_coverage()` 等）不参与一致性断言。
- 测试环境按 `.agents/rules/testing.md`：本机无 `tmp/testing-local.md`，走默认流程；不要并行跑同一项目的两个测试进程；WebGPU 能力探查必须执行，失败后继续跑完本轮再汇总。
- 所有新增测试文件与文档需带 SPDX 头（`.mjs` 用 `//`，`.md` 用 `[//]: # (...)`）。
- 提交前分别运行 SDK 与 App 的 `typecheck`；本仓库没有 lint 脚本。
