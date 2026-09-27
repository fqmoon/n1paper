[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 架构决策记录 (ADR)：完整 Layer 输入与 Layer 级 full-rebuild

## 状态
完整 Layer 输入的决定继续适用，并取代 [三上下文增量绘制](triple-context.md)。原有按 dirty Layer 选择渲染及局部 quad 的部分已由累计图像 pipeline 取代。

## 背景与决定
局部增量覆盖不能保证完整 Stroke 集合或随时间变化的材质结果正确，还需要额外的 segment dirty 上下文。Shader 仍一次看到本 Layer 的 history 与未提交 active stroke 的完整输入；取消不污染 history，提交后笔画才进入 history。WASM 只需 history 与 active stroke 两个上下文，不使用 segment dirty AABB 或增量覆盖路径。

当前渲染将 `persistTex` 作为截至本 Layer 的累计图像：每次 render request 自底向上重建所有 Layer，前一张累计纹理输入下一 Layer，顶层输出直接呈现。dirty 标志可以保留供后续优化，但一期不按 dirty 选择 Layer。每层 fullscreen 绘制；静态的参考 draw bounds 为 history AABB，绘制时为 history AABB ∪ active stroke AABB，供 Shader 跳过昂贵的几何计算，不再约束整个 stage 的输出范围。

## 边界
完整输入不表示跨 Layer 共享几何：跨层只传 render-resolution 图像。内置笔画在参考 bounds 外透传前序图像；自定义 Shader 可在其它区域执行 image-space 效果。越界效果的完整 material `influence` 与 dirty suffix 重建留待后续定义。
