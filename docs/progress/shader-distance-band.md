[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Implementation Plan

## Goal

把 Shader 侧共享笔画距离场 `stroke_distance()` 从**无界最近距离查询**改为**有界查询**：调用方声明自己需要的最大距离 `max_distance`，函数保证「带内精确、带外返回 `max_distance` 常值」。

由此得到两件事：

- 语义正确：局部效果不需要求出无意义的远距离真值（10 为上限时，11 与 47 属于同一等价类）。
- 性能自然收益：BVH 节点下界剪枝阈值从 `9999999.0` 换成 `max_distance`，带外 fragment 在根节点即判定收敛。

不引入新的公开 API 入口，不升 `SHADER_API_VERSION`，不改 wasm / GPU 缓冲布局 / Host 代码。

## Progress

- Current: 未开始
- Next: Phase 1

## Relevant Intent / Gate / Constraints

来自本轮已确认的决策：

- **调用方不给 band 时行为与现状一致**。WGSL 没有默认参数，因此不靠"新增可选参数"实现，而是把已经存在的 `padding` / `fallback` 两个形参（5 个调用点全部传同一值）合并为一个 `max_distance`，其值一直等于调用方自己的效果边界。现有调用点在可观察范围内不变。
- 带内结果**不变或更准**：`max_distance` 只封上界，节点下界大于它的子树不可能隐藏最近点，因此带内 fragment 的结果与无界查询一致；同时合格节点变少，`push_improving_children()` 的栈容量兜底更少触发。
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
- 带宽现状：水性笔/彩虹 `min_radius + 2px` ≈ 2.5px；重影笔影子 `shift + min_radius + 2px`；描边笔 `outline_width + min_radius + 2px`（随描边宽度变宽，收益最小）。重影笔每 fragment 查询两次，绝对收益最大。
- 已存在三处隐式饱和，本方案把它们统一：AABB 外返回 `padding`、初始 `9999999.0`、`segment_bound_cannot_improve()` 里 `min_distance + radius <= 0.0` 的负方向捷径（后者本轮不动）。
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
- 探针选 fragment 而非 compute，是因为真实 ABI 的 group 0/2 布局只声明了 `FRAGMENT|VERTEX` visibility，compute pipeline 会被验证拒绝；fragment 探针可以原样复用 `getStrokeLayout()` / `getSpatialLayout()`，group 1 用空布局占位，group 3 用作测试自己的读写 storage。

## Phases

### Phase 1: 共享块改为有界查询

Status: pending

Purpose:
- 让 `stroke_distance()` 的返回值语义变成 `min(真实最近距离, max_distance)`，并让 BVH/线性两条路径都以 `max_distance` 作为初始剪枝上界。

Changes:
- 在 4 份副本的共享块内做**同一组**逐字相同的编辑：
  - `stroke_distance()` 文档注释改写：返回值是 `min(真实最近距离, max_distance)`；位置超出 AABB 外 `max_distance` 时直接返回 `max_distance`（不再是单独的 `fallback`）；保留「draw bounds 已含保存半径，所以只需补最小宽度增长与 AA 范围」的说明。
  - 签名 `fn stroke_distance(world_position: vec2f, min_radius: f32, max_distance: f32) -> f32`。
  - cull：`if (max(outside.x, outside.y) > max_distance) { return max_distance; }`。
  - `var min_distance = 9999999.0;` → `var min_distance = max_distance;`（其余遍历、剪枝、`return min_distance` 全部不动）。
  - 新增常量 `AA_MARGIN_PX: f32 = 2.0;`（放在「Minimum stroke width」小节旁），注释说明它 = 1px AA padding + 1px derivative guard，且带外饱和值必须让 2×2 quad 完整落在可见带之外（`fwidth` 依赖）。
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
- `consider_stroke_linear()` 里的 `bound_distance > max(*min_distance, 0.0)` 保持原样：传入的 `max_distance` 恒 ≥ 0，该 `max` 只对负的 `min_distance`（墨迹内部）有意义。
- `segment_bound_cannot_improve()` 的负方向捷径本轮不动（见 Deferred）。

### Phase 2: 契约测试（带内精确、带外饱和）

Status: pending

Purpose:
- 用可回读的 f32 直接锁住「`banded == min(exact, band)`」，而不是只靠像素比对（像素比对保不住这次改动：两条渲染路径共用同一个饱和查询，会一起错一起过）。

Changes:
- 在 `packages/sdk/src/bvh-render.test.mjs` 内追加测试，复用该文件已有的 `createScene()` 构树与 `WebGPURenderer` 装配；把 `compareScene()` 里"建 renderer + StrokesGpuObject + SpatialGpuObject + uniforms + writeAabb + sync"的装配部分抽成一个内部 helper 供两条测试共用（仅测试文件内部重构）。
- 探针 shader：`DEFAULT_WGSL_SOURCE` + 追加一段 fragment 入口：
  - 复用 prelude 已有的 `n1_internal_fullscreen_vertex_main`；
  - 每条 query 占一个像素，按 `floor(position.x) + floor(position.y) * width` 取索引；
  - 输入 `array<vec2f>`（world 位置、band），输出 `vec2f`（banded、无界参考值），通过 `@group(3) @binding(0..1)` 的 storage 缓冲读写（fragment 写 storage 在本仓库已有先例：持久缓冲的 group 3）。
- pipeline layout 用显式布局：`[renderer.getStrokeLayout(), 空布局(group1 未被探针静态使用), renderer.getSpatialLayout(), 测试 IO 布局(group3)]`；dispatch 时绑定 4 个 bind group，group 1 绑 `entries: []`。
- 断言：
  1. 每个采样点 `banded === min(exact, band)`（建议用极小 epsilon 比较，两者同路径计算）；
  2. 带内采样点（`exact < band`）的 `banded` 与无界参考逐位一致；
  3. 采样覆盖四类位置：墨迹内部（负距离）、带内、刚越过 band、远带外；以及一个位于整个 AABB 之外的查询（验证 cull 分支返回 `max_distance`）。

Gate:
- 该测试在 `sdk-browser` 项目下真实执行并通过；WebGPU 能力探查照常先执行，失败按规则记录后继续跑完其余用例，不得 skip。
- 不引入新的生产依赖、不改生产代码接口。

Notes:
- 无界参考用同一个 `stroke_distance()` 传一个极大 band（如 `1e9`）取得，因此测试验证的是"同一实现的有界/无界等价性"，这正是契约本身。
- 不能用像素/8-bit 目标编码距离（会量化掉 band 边界的判据），必须走 storage f32 回读。

### Phase 3: 文档与 ADR 对齐、全量验证

Status: pending

Purpose:
- 让"距离查询是有界的"成为写下来的语义，而不是只存在于共享块的注释里；并跑完整验证。

Changes:
- `packages/sdk/src/shader-api.md`：在"读取并绘制笔画"一节补一两句作者可观察语义——距离查询只需要覆盖效果自己的范围，远于该范围的位置不必求出真实距离；`n1_stroke_bounds()` / `n1_draw_bounds()` 可用于跳过远处几何。不新增章节、不提 BVH、不写内部布局。
- `docs/adr/stroke-antialiasing.md`「查询裁剪与 derivative guard」：补一句说明 evaluation bounds 内同样以 `eval_padding` 作为遍历的剪枝上界与带外饱和值（同一数值），因此带内结果与无界查询一致、带外为常值；明确这不改变可见范围与 API。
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

- **负方向饱和与内部提前退出**（`d <= -aa` 即 coverage 饱和、可立即收敛）。需要每个消费者再声明一个下界，把契约从单边变双边；收益集中在粗笔画内部。本轮不做。
- **遍历栈容量 16 项满时静默丢弃子树**：本改动只降低触发概率，不是修复；仍由 `docs/hardening/bvh-traversal-and-benchmark.md` 跟踪。
- **性能门禁与 benchmark**：不做基准测试结论。若需观察，可用 `bvh-render.test.mjs` 现有的手动 `benchmark` 旗标；该基准本身已被登记为不足以支撑真实工作负载结论。
- **把 `stroke_distance()` 提升为 prelude 公开函数 `n1_stroke_distance(...)`**：需要固定 BVH 绑定并升 `SHADER_API_VERSION`，属独立工程。
- **让 shader 作者自行声明 band**：作者没有 BVH 访问权限，也没有公开距离查询，本轮无落点。
- 收益随数据变化（AABB 内、带外 fragment 占比），不承诺倍数；"带内不变、带外等价"才是本轮的承诺。

## Execution Notes

- 执行 Agent 必须在完成任何阶段性任务后主动调用 `progress`，将实际结果与下一步原地登记到本 Implementation Plan（`docs/progress/shader-distance-band.md`）；进入人工验收前登记 `awaiting-human`，人工验收结束后依据用户反馈再次调用 `progress` 更新状态。每次返回用户前，若有尚未登记的阶段性进展，必须先调用 `progress` 同步。用户也可以手动调用 `/progress`。无实质状态变化时不重复写入。不要求为进度登记中断连续执行或另开 Agent。
- Phase 1 的共享块编辑必须逐字应用到 4 个文件；块范围由 `system-shader-templates.test.ts` 的切片规则确定（分隔线到 `return N1StrokeSdf(distance, coverage);\n}`），块外内容（描边 `outline_sdf()`、重影 `ghost_coverage()` 等）不参与一致性断言。
- 测试环境按 `.agents/rules/testing.md`：本机无 `tmp/testing-local.md`，走默认流程；不要并行跑同一项目的两个测试进程；WebGPU 能力探查必须执行，失败后继续跑完本轮再汇总。
- 所有新增测试文件与文档需带 SPDX 头（`.mjs` 用 `//`，`.md` 用 `[//]: # (...)`）。
- 提交前分别运行 SDK 与 App 的 `typecheck`；本仓库没有 lint 脚本。
