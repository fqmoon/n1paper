[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Stroke 取消语义待办

## 状态与范围

记录为后续 hardening。本轮 SDK Draw / Erase runtime 拆分保留现有取消行为，不实现擦除回滚，也不调整 App/Input 的取消策略。

本轮已确认的接口方向是保留统一的 Stroke 生命周期，由开始时的工具类型选择 Draw 或 Erase；工具类型不再由 Brush 表达。统一入口不代表两种操作的取消语义已经一致。

## 当前问题

`cancelStroke()` 对两种操作的行为不同：

- Draw：放弃尚未提交的新笔画，不新增历史记录。
- Erase：调用 `Layer.eraseEnd()`，flush 已发生的擦除；有命中时提交一个历史操作，而不是恢复手势开始前的内容。

因此，调用方不能把“取消”统一理解为撤销当前手势。当前 App 在 pointer cancel、双指切换和输入 reset 等场景调用取消；`N1Paper.destroy()` 也会取消活动手势。后续改变语义时，需要一起审查这些调用场景。

## 后续需要明确的契约

- “取消”是否应对 Draw / Erase 都表示回滚整个未完成手势。
- 若保留擦除提交行为，如何在公开契约中明确表达，避免调用方误以为已回滚。
- 取消对文稿内容、Undo/Redo、内容变更事件、渲染失效和交互锁的影响。

这些决策尚未确认；本记录不预先指定回滚实现或新 API。

## 实现约束与风险

- 擦除在采样期间已经修改历史笔画的 `erased_at`，结束时才 flush timeline。
- 在已有 redo 分支时，首次有效擦除还会清理旧分支。仅在结束后调用一次 Undo，不能保证恢复手势前的完整历史状态。
- 如果未来选择真正回滚，需要恢复内容及历史分支，并同步 GPU 数据和边界；不能只清空上一擦除点或释放交互锁。
- 生命周期异常恢复属于相关但独立的事项，见 [SDK 输入防护待办](sdk-input-validation.md)。

## 后续验收范围

在取消契约确认后，覆盖：

- Draw 取消、有效 Erase 取消、空 Erase 取消。
- 已有 redo 分支时取消擦除后的历史状态。
- pointer cancel、双指切换、输入 reset 和销毁中的取消行为。
- 取消后的内容、事件、画面及交互锁与确认的契约一致；下一手势不连接上一擦除 segment。
