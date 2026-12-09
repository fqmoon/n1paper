[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# ADR：侧边栏响应式状态与持久化

状态：已批准。当前决定替代原先 Paper Sidebar 按宽窄屏分别保存打开状态的规则。

Paper 与 Layer Sidebar 由 Workspace 统一协调。打开意图与当前呈现方式分离：用户决定打开或关闭，Workspace 根据实际宽度、两侧面板宽度及 Canvas 最小可用宽度分配 Dock，剩余面板使用 Overlay。已有 Dock 优先保留；双 Dock 缩小时保留先进入 Dock 的面板，不设置固定左右优先级。空间来自稳定的 Workspace 宽度，不能以分配后的 Canvas 宽度反过来判断 Dock 能力。

窗口缩放只改变呈现方式，保留打开意图。无法同时显示两个 Overlay 时，只显示最近激活的面板，空间恢复后允许原先暂时隐藏的面板重新出现。用户主动打开另一个 Overlay 会清除被替换 Overlay 的打开意图；主动关闭、Escape 及 Canvas 首次 pointerdown 关闭 Overlay 后，也不会因窗口放大而恢复。Dock 与 Overlay 可以共存，Overlay 的关闭不能影响 Dock。没有菜单打开时，Canvas 首次 pointerdown 关闭 Overlay 时仍被输入边界拦截，避免产生额外笔画；菜单打开时这一下由菜单层接住，见[菜单关闭 ADR](./menu-dismiss.md)。

Paper 继续使用 `n1paper.app.sidebar-open` 保存用户的明确打开意图；Layer 不新增持久化。窗口缩放不写 storage。首次加载时，仅在能容纳 Paper Dock 且存储偏好允许时自动打开 Paper，窄 Workspace 初始保持关闭；此后所有呈现方式共用本次会话的打开意图。storage 不可用时仍允许交互。此取舍保留手机首次加载的完整画布，同时避免旧方案在宽窄屏切换时忽略用户刚刚执行的打开或关闭动作。
