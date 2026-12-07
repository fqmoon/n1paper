[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# ADR：Layer-local 激活状态与切层后缀重建

## 状态

本决策修订并取代本 ADR 原先的“切层从第 0 层开始重建”决定，自 Shader API v10 起适用。

## 背景

API v9 公开 `n1_active_layer_index()`，任意 Layer 的 Shader 都能根据全局激活下标改变输出。即使只切换上层，低层也可能受影响，因此原先必须从物理下标 0 重建，并在成功采样中记录全局 active index。动画时长声明仅描述调度需求，不能证明 Shader 不依赖全局激活状态。

## 决定

API v10 移除 `n1_active_layer_index()`，使用 `n1_layer_is_active() -> bool`，只公开当前 Layer 的激活状态。不保留等价 alias，也不引入 Shader 依赖分析或声明系统。GPU 不再接收全局 active index，Stage Uniform 在原 byte 4 空位携带当前 Layer 的 0/1 激活值，大小及其它字段 offset 不变。

LayerManager 继续以 activeId 为唯一激活状态来源，切层只更新旧、新激活 Layer 的 stateChangedAtUs；重复激活不重新计时或产生内容失效。切层内容失效起点为 `min(oldIndex, newIndex)`。LayerCompositor 的成功采样改为记录各 Layer 的 isActive，并继续验证参数 identity、时间戳、物理下标与稳定时间窗口。

保留 `n1_layer_index()`，因为物理下标变化可由结构操作确定；重排从移动前后下标的较小值失效，无须因 active index 改变退回 0。添加、删除和复制沿用现有正确且可能保守的失效范围，本次不全面优化。

## 合成与动画边界

每层 persistTex 保存截至该层的累计图像，后续 Shader 可读取 previous color。因此从失效起点到末尾仍按顺序重建 enabled Layer，仅复用有效前缀，不能只重绘旧、新两个 Layer。

保留全 enabled Layer 的动画需求扫描。实际重绘起点为内容失效与动画需求中更早者；低层仍有 continuous、未结束过渡或待提交稳定帧时，仍会从低层重建。只有完整合成且 endFrame 提交成功才记录采样；渲染失败保留需求，快速切层以最新本地状态和时间戳为准。最终稳定帧成功且无其它需求后释放连续调度。

## 兼容性

这是有意的 Shader API 不兼容变更。旧表达式 `n1_layer_index() == n1_active_layer_index()` 应迁移为 `n1_layer_is_active()`，其它依赖全局激活身份的 Shader 需重新设计。

PAPER / LAYER 容器格式不变。v10 当时采用保留源码、报告 Shader API 版本差异并按当前 ABI 编译的路径；该路径已被 [v12 参数运行时决定](shader-configurable-parameter-naming.md#api-v12-更新参数运行时与持久化)及 [Material v4 读取边界](paper-file-format.md#material-v4-读取边界更新)取代。

当前只接受 Material v4。格式被接受的文件若 Shader API 版本不匹配，保留源码、报告差异，直接使用默认 Shader，不尝试编译或恢复保存的参数值；API 一致时才按当前 ABI 编译，调用已移除函数则产生编译诊断并 fallback。不自动重写源码或迁移旧颜色，runtime 私有命名空间不属于兼容 contract。

相关依据：[Layer 级 full-rebuild](full-layer-rebuild.md)、[Shader 激活状态 API](../../packages/sdk/docs/shader-api.md#active-state-and-transition-effects)、[切层入口](../../packages/sdk/src/n1paper.ts)、[合成缓存判断](../../packages/sdk/src/layer-compositor.ts)。回归覆盖位于 n1paper-full-rebuild、layer-switch-animation、render-pipeline 与 layer 测试。
