[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 业务 no-op 请求不产生 GPU 帧

## 范围边界

RenderScheduler 第一阶段只负责合并 RAF 请求、管理 continuous source 与限制 continuous 帧率。只要收到普通 render request，现有 `N1Paper._renderOnce()` 仍会创建并提交 GPU frame。

因此，本阶段仅保证没有 pending request 且没有 active continuous source 时不保留 RAF；不保证业务操作没有改变可见结果时不会产生 GPU frame。

例如当前 undo、redo、clear 等操作即使没有实际改变，也可能请求渲染；`_renderOnce()` 也尚未在创建 command encoder 前统一确认是否存在渲染 dirty。

## 后续加固目标

- 业务操作仅在实际改变可见渲染状态时请求普通 render；
- 将 Layer 的 history、preview、view、composite 等渲染 dirty 原因显式化；
- `_renderOnce()` 在创建 command encoder、render pass 或提交 command buffer 前汇总并消费 dirty 状态；
- 没有 dirty 时安全返回，不触发 GPU 工作。

## 验收条件

- 对空历史执行 undo、redo、clear，或提交未改变的 view 更新后，不创建 GPU frame。
- 所有 Layer 均无渲染 dirty 时，不创建 command encoder、render pass，不调用 `queue.submit()`。
- 有效绘制、擦除、历史变更、视图变更、尺寸变更、材质变更和必要的 composite 变化仍各自触发正确的最终画面。
- RAF 合并只作为调度优化，正确性不依赖调用方恰好避免了多余 request。
