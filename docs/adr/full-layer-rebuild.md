[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 架构决策记录 (ADR)：完整 Layer 输入与 Layer 级 full-rebuild

## 状态
已批准 (Approved)；取代 [三上下文增量绘制](triple-context.md)。

## 背景与决定
局部增量覆盖不能保证完整 Stroke 集合或随时间变化的材质结果正确，还需要额外的 segment dirty 上下文。改为只对需要更新的 Layer 清空并重建 `persistTex`：Shader 一次看到 history 与未提交 active stroke 的完整输入；静态时 render bounds 为 history AABB，绘制时为 history AABB ∪ active stroke AABB。取消不污染 history，提交后笔画才进入 history。

保留 dirty Layer 调度与纹理缓存，不等于每帧重建所有 Layer。WASM 只需 history 与 active stroke 两个上下文，不再使用 segment dirty AABB 或增量覆盖路径。

## 边界
完整输入不等于画布全域绘制；超出 SDF render bounds 的材质效果需要后续定义 material `influence`。transient copy 优化、viewer 只重建变化 Layer 均不属于本决策。
