[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 连续渲染的图层选择性 GPU 工作

## 范围边界

RenderScheduler 第一阶段允许每个 Layer 独立持有或释放 continuous source。只要任一 source 活跃，Scheduler 就可在其帧率限制下请求全局渲染帧；没有 source 的 Layer 不会维持 RAF 链。

这不等价于“动画帧只执行持有 source 的 Layer”。当前 `N1Paper._renderOnce()` 会遍历全部 Layer、调用各自的渲染路径并统一 composite。因此，第一阶段不能保证没有动画的 Layer 在其他 Layer 的动画帧中不产生 GPU 工作。

## 后续加固目标

当动态 Shader 或其他按 Layer 变化的连续内容接入时，需要在渲染层实现选择性工作集：

- 为每个 Layer 区分 history、preview、view、composite 与 time-dependent 的渲染原因；
- 仅重绘受当前原因影响的持久纹理；
- 保持任一 view 变化、图层顺序或 opacity 等跨 Layer 依赖下的正确 composite 结果；
- 只有在成功编码并提交相关 GPU 工作后才消费对应 dirty 状态；
- 无 Layer dirty 且无须最终 composite 时，不创建 encoder、render pass 或提交 command buffer。

## 验收条件

- 仅 Layer 1 的 time-dependent 状态变化时，Layer 2 不重绘其持久纹理。
- Layer 1 的动画结果、Layer 2 的静态内容、opacity 与图层顺序的最终合成结果正确。
- 任一 Layer 的 view 变化仍会按 persist texture 的屏幕坐标依赖，重绘所有必要图层。
- 没有实际渲染 dirty 时，即使存在业务 no-op 请求，也不产生 GPU frame。
