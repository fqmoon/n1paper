[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Modal 与全局快捷键的操作边界

## 状态与当前问题

已知问题，按用户决定延后处理。本次鼠标侧键收回 Canvas 范围，不同时改造全局键盘快捷键；侧键行为见 [画布侧键 ADR](../adr/0005-canvas-mouse-history-shortcuts.md)。

当前 modal 的遮罩与焦点管理可以隔离用户直接点击背景控件，但全局快捷键仍可能调用背景 Paper 的操作。例如，Paper 就绪且没有活动 Stroke 或 Workspace 操作时，在设置弹窗的关闭按钮上按 Ctrl/Cmd+Z，当前代码仍会调用背景 Paper 的 Undo；加 Shift 则调用 Redo。Shader Editor 或确认弹窗也没有接入独立的背景命令禁用条件。

此判断依据代码分析；本轮没有新增原生键盘场景的复现验证，不将鼠标侧键验证当作键盘模态隔离的验证。

## 已确认的实现原因

- [App runtime](../../packages/app/src/app-runtime.ts) 在 `window` 捕获阶段处理 Ctrl/Cmd+Z，早于弹窗及其内部控件的目标和冒泡阶段处理。
- 历史命令只检查 Paper 是否存在、是否就绪、Workspace 是否繁忙和 Stroke 是否活动；modal 的打开不改变这些条件。
- 当前键盘路径仅排除 `textarea` 和 `contenteditable` 目标，未依据活动 modal 决定命令归属；不能据此承诺所有输入控件都使用自己的撤销历史。
- [Dialog](../../packages/app/src/components/dialog/Dialog.tsx) 由 Base UI 管理遮罩、焦点与关闭；[OverlayStack](../../packages/app/src/components/overlay/OverlayStack.tsx) 只分配层级。二者没有向全局命令入口提供模态操作边界。

因此，背景控件不必收到点击或键盘事件，背景 Paper 仍可能被直接修改。这不是 CSS 层级或遮罩透明度能够单独解决的问题。

## 后续处理与验收方向

后续应明确全局快捷键与当前活动 modal、文本编辑器之间的命令归属，再选择实现方式，不预设新增全局状态或特定事件拦截方案。

至少需要覆盖：

- 普通 modal、Shader Editor 和确认弹窗打开时，焦点位于按钮、非编辑区域或遮罩，背景 Paper 不被 Undo/Redo 修改。
- 编辑器文本区保留自身的撤销、重做；其他输入控件的语义明确，不能通过统一吞掉所有快捷键破坏编辑。
- 嵌套 modal 只允许当前前台上下文处理相关命令；关闭及退出动画期间的操作边界与实际模态生命周期一致，关闭后恢复背景快捷键。
- 保持 Paper 未就绪、Workspace 繁忙、Stroke 活动和设备丢失时的现有保护，不把普通侧栏或 popover 自动等同于 modal。

验证应使用真实键盘事件检查最终 Paper 和编辑器状态，不能只断言焦点被锁住、遮罩可见或某个 DOM 事件已停止传播。
