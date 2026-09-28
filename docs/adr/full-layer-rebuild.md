[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 架构决策记录 (ADR)：完整 Layer 输入与 Layer 级 full-rebuild

## 状态
完整 Layer 输入的决定继续适用，并取代 [三上下文增量绘制](triple-context.md)。局部 quad 已由累计图像 pipeline 取代；当前按内容和动画 dirty 的最早 Layer 选择累计图像重建后缀。

## 背景与决定
局部增量覆盖不能保证完整 Stroke 集合或随时间变化的材质结果正确，还需要额外的 segment dirty 上下文。Shader 仍一次看到本 Layer 的 history 与未提交 active stroke 的完整输入；取消不污染 history，提交后笔画才进入 history。WASM 只需 history 与 active stroke 两个上下文，不使用 segment dirty AABB 或增量覆盖路径。

当前渲染将 `persistTex` 作为截至本 Layer 的累计图像：内容变化一次性标记最早受影响 Layer，动画层持续标记最早动画 Layer。取两者更早者作为重建起点，之前的累计纹理直接复用；从起点至顶层依次 fullscreen 重建并呈现顶层输出。无 dirty 的请求不创建 GPU frame。Layer 自身的 `_fullRebuildDirty` 暂时保留，但不决定 Paper 的重建起点。静态的参考 draw bounds 为 history AABB，绘制时为 history AABB ∪ active stroke AABB，供 Shader 跳过昂贵的几何计算，不再约束整个 stage 的输出范围。

## 边界
完整输入不表示跨 Layer 共享几何：跨层只传 render-resolution 图像。内置笔画在参考 bounds 外透传前序图像；自定义 Shader 可在其它区域执行 image-space 效果。越界效果的完整 material `influence`、dependency barrier 与像素级局部更新留待后续定义。
