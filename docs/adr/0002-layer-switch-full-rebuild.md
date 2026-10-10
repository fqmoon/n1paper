[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# ADR：切层从第 0 层开始重建

切换激活 Layer 时，SDK 从物理下标 0 开始重建合成链，绘制时仍跳过 disabled Layer。任意 Layer 的 Shader 都可以读取全局 `n1_active_layer_index()`，因此切层可能改变所有 enabled Layer 的输出；当前没有描述或追踪 Shader 对激活下标的依赖，不能证明旧层、新层之前的缓存仍然有效。

## 原因与取舍

默认 Stroke Shader 只比较当前 Layer 与激活 Layer 的下标，切层时仅旧层和新层的自身外观变化。对于这种已知依赖，可以从两者下标的较小值开始重建。但自定义 Shader 可以直接根据激活下标改变背景颜色：即使在第 5、6 层之间切换，第 0 层的输出也可能变化。切层过渡时长声明只决定刷新需求，不限制 Shader 对激活下标的使用；未声明切层动画也不能作为复用缓存的依据。

每层 `persistTex` 保存截至该层的累计图像，后续 Layer 可以读取 previous color。一旦较低层输出变化，它之后的累计缓存也必须重建。因此选择从 0 开始，以额外绘制成本保证任意合法 Shader 的结果正确。

## 当前实现与优化边界

切层入口调用 `invalidateFrom(0)`；重复激活当前 Layer 不触发这项失效。LayerCompositor 的成功提交采样记录也包含 `activeLayerIndex`，判断切层稳定状态时要求它与当前值一致，因此未参与切换的较低层也可能进入后续过渡帧的重建范围。这是当前保守缓存策略的成本。

若要缩小重建范围，需要先建立可靠的 Shader 依赖声明或分析机制，证明可复用前缀不受激活下标变化影响，并同步调整稳定状态的缓存判断。仅把切层入口改成 `min(旧层下标, 新层下标)` 会破坏上述自定义 Shader 的行为。

相关依据：[Layer 级 full-rebuild](full-layer-rebuild.md)、[Shader 激活状态 API](../../packages/sdk/src/shader-api.md#激活状态与过渡效果)、[切层入口](../../packages/sdk/src/n1paper.ts)、[合成缓存判断](../../packages/sdk/src/layer-compositor.ts)。现有回归测试见 [n1paper-full-rebuild.test.mjs](../../packages/sdk/src/n1paper-full-rebuild.test.mjs) 中的“激活切换和激活下标变化使底层缓存失效，重复激活保留时间”。
