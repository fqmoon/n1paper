[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 待决策：BrushMaterial 的渲染作用域与 drawing 合成语义

## 状态

待决策。此问题必须在 Render Time 与 continuous render 接入 BrushMaterial 前确定。

## 已验证的现状

一个逻辑 Layer 当前只有一张 `persistTex`，但 active stroke 期间由两份互不相同的输入分次写入：

- **history**：`_wasmCtx` 中已提交的 Stroke；
- **drawing**：`_wasmDrawingCtx` 中当前未提交的完整 Stroke。

`_wasmSegmentCtx` 不提供 Shader 的 Stroke 数据；它仅给 drawing pass 提供最新 segment 的 dirty AABB。三上下文 ADR 选择该设计，以避免每次输入都 rasterize 整条 active stroke 的完整 AABB。

因此，drawing 时 BrushMaterial 实际被分别用于 history 与 drawing 输入。Shader 没有公开方式辨别这两次调用，也不能取得二者合并后的统一 Stroke 集合。当前增量路径依赖旧 `persistTex` 保留：只在 dirty AABB 内重新计算完整 active stroke。

这与现役 Shader API v5 中“`n1_stroke_count()` 返回当前 draw 可访问的 Stroke 数量”和“`n1_draw_bounds()` 是当前 draw 的宿主参考 bounds”相符；本文保留对 Material render scope 的待决策讨论，不据此新增公开约束。v5 Point 只提供 position 与 radius，不依赖旧 Point 的原始输入字段。

## 问题

若 BrushMaterial 被理解为完整逻辑 Layer 的 renderer，正确结果应为：

```text
F(history ∪ drawing)
```

当前 drawing 路径实际得到的是：

```text
F(history) 再写入 F(drawing)
```

二者只有在 Material 的输出可按这两个输入分区顺序合成时才等价。

例如，用户 Shader 若输出纸张背景、Layer 级网格、全体 Stroke 的距离场、全体 Stroke 的联合 bounds 效果，或其他依赖完整集合的结果，history 与 drawing 分次执行会重复、缺失或局部覆盖该结果。drawing pass 仅覆盖 segment dirty AABB 时，问题更明显。

Render Time 会使这个隐含前提变为正确性问题：只要 Shader 的旧 coverage 会随时间变化，dirty AABB 外的 `persistTex` 像素就不能默认继续有效。若 Layer 在 drawing 中启用 continuous source，完整重建还需要同时处理 history 与 active stroke。

## 待确认的公开语义

后续若要明确现役 Material 的渲染作用域，需要在公开语义中选择以下其一：

### 方案 A：BrushMaterial 是可分次合成的 Stroke/Draw Shader

BrushMaterial 不承诺一次调用看见完整逻辑 Layer。其输出必须可以在 history 与 drawing 输入分次执行、按既有顺序写入同一 Layer texture 后得到正确结果。

后果：

- 纸张背景、Layer 级网格、跨 history/drawing 的全局笔画效果不属于 BrushMaterial；
- 静态 drawing 继续使用 segment dirty AABB；
- 启用 continuous source 的 Layer 在每个实际 render frame 重建：clear 后完整绘制 history，再完整绘制 active drawing；
- 该重建只对可分次合成的 Material 正确；
- 若选此方案，现役 Shader API 应明确此限制，不能把 `n1_stroke_count()` 表述为完整 Layer 的 Stroke 数量。

### 方案 B：BrushMaterial 是完整逻辑 Layer Renderer

每次 Shader 调用都必须看见 `history ∪ drawing` 的统一 Stroke 集合，并得到完整 Layer 的结果。

后果：

- 可支持纸张背景及 Layer 级全局效果；
- drawing 时需要统一的 GPU 输入，不能再把 history 与 active stroke 作为两个对 Shader 不可见的独立调用；
- 通用 Shader 下 segment dirty AABB 不能作为正确性前提；
- 三上下文 ADR 的局部增量 drawing 路径需要重新设计或仅保留给另一个受限 Shader 类型；
- 此方案超出 Render Time Phase 的改动范围。

### 方案 C：后续拆分 Shader 作用域

维持 BrushMaterial 的 Stroke/Draw 语义，同时在未来另行引入 Layer、scene 或 composite 级 Shader，以承载纸张背景和全局效果。

该方案不能单独回答当前 BrushMaterial 的行为；仍须先在 A 与 B 中为现有 API 定义语义。

## 建议

建议本轮选择 **方案 A**，并把方案 C 记录为未来扩展方向。

理由：当前 BrushMaterial 的数据、一次 `draw(4)` 的执行模型、三上下文 ADR 和 segment dirty AABB 都已围绕可增量合成的 Stroke 绘制构建。将其改为完整 Layer Renderer 会同时改变输入模型、preview 架构与性能边界，不应隐藏在 Render Time Phase 内。

选择 A 的代价必须作为公开 ABI 约束承担，而非仅作为 renderer 私有实现细节：BrushMaterial 不可用于 Layer-wide background 或依赖完整 Layer Stroke 集合的效果。若产品需要这些能力，应通过后续独立的 Layer/scene/composite Shader 设计提供。

## 对 Render Time Phase 的影响

在 A 被确认前，不应把 continuous source 接入 BrushMaterial 的 rendering path。

确认 A 后，Phase 2 的 dynamic Layer 规则应为：

- 非 drawing：clear `persistTex` 后完整重绘 history；
- drawing：clear `persistTex` 后完整重绘 history，再以完整 active-stroke AABB 绘制 drawing；
- 无 active continuous source：保留现有 history/drawing 增量路径及 segment dirty AABB；
- 任一启用了 source 的 Layer 的普通 drawing request 也走上述动态重建路径，避免输入帧与动画帧使用不同时间语义。

这不是 selective redraw；选择性工作集、缓存与 dirty reason 的细化仍由后续阶段处理。

## 决策验证场景

无论选择哪种方案，决策应至少能解释以下场景：

1. 一条 history Stroke 与一条 active Stroke 同时存在，Shader 输出 Layer-wide 背景；
2. Shader 的 coverage 随 `n1_time()` 收缩、位移或使用 `discard`；
3. active Stroke 在连续帧之间没有新输入，但其视觉结果仍随时间变化；
4. 普通 drawing request 绕过 FPS gate 后，history、active stroke 与 Render Time 是否属于同一个画面状态；
5. active Stroke 结束后从 drawing 合并到 history，最终画面是否发生非预期跳变。

方案 A 应将第 1 项明确判定为不受支持；方案 B 则必须使第 1 项得到正确的完整 Layer 结果。

## 相关记录

- [三上下文架构](../adr/triple-context.md)：当前 drawing/history 分离及 segment dirty AABB 的已批准理由。
- [连续渲染的图层选择性 GPU 工作](../hardening/render-scheduler-layer-selective-rendering.md)：continuous source 接入后需要处理的 Layer 级时间依赖。
- [JS 渲染 Dirty 调度重构](js-render-dirty-scheduler.md)：后续 history、preview、view、composite 与 time-dependent 工作集的方向。
- [Shader API v5](../../packages/sdk/src/shader-api.md)：现役 Stroke、draw bounds 与 Shader 输入接口。
