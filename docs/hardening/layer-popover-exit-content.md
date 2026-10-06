[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 图层面板退出期间的内容一致性

## 状态与范围

用户观察到：图层面板打开时切换 Layer，正在收起的 `layer-popover` 会立即显示新 Layer 的内容，再完成退出动画。记录为后续 UI hardening，本次不修改实现。

颜色入口在收起时提前卸载、导致面板高度跳变的问题已修复；本记录关注退出期间显示的 Layer 身份与内容，不重复处理该布局问题。

## 当前行为与代码依据

- `packages/app/src/toolbar/layer-rail.tsx` 在点击非 active Layer 时，同一次更新内调用 `onPopoverOpenChange(false)` 和 `paper.layers.activate(layer)`。
- `LayerRail` 始终从 `paper.layers.active` 读取面板数据，并将 Layer 编号、颜色、enabled 状态、移动与删除能力传给 `LayerPopover`，没有区分当前 active Layer 与正在退出的面板所展示的 Layer。
- Base UI 在关闭后保留 Popup，等待 `packages/app/src/toolbar/toolbar.module.css` 定义的 150ms 退出过渡结束。因此，退出期间仍挂载的 Popup 会收到新 active Layer 的数据。
- 当前关闭时将外层 `triggerId` 设为 `null`，保留原触发按钮的退出定位；嵌套颜色 Root 通过 `key` 切换重置，颜色弹窗立即关闭。定位保留与内容保留是不同问题。

## Hardening 目标

切换 Layer 时，退出中的图层面板继续展示原 Layer 的内容，直至动画完成并卸载；新 Layer 的内容在其面板重新打开时显示。图层激活与画布行为仍应立即生效，不因面板退出动画而延迟。

## 约束与验收

- 使用编号、颜色、enabled 状态和移动能力不同的两个 Layer，逐帧检查退出中的面板不会提前显示目标 Layer 的内容。
- 退出期间保留原触发按钮的定位与完整布局；颜色弹窗随主面板关闭，重新打开后默认关闭。
- 覆盖退出动画结束前立即重新打开面板，以及连续快速切换 Layer；打开的面板必须展示对应 Layer 的最新数据，不残留旧内容。
- 删除 Layer 仍保持现有的立即卸载行为，避免引用已移除的 anchor；Paper 替换时也不能残留旧对象或误操作旧 Layer。
- 谨慎增加状态，SDK 仍是 Layer 数据的来源；若需要保留退出展示数据，应限定生命周期，不形成长期维护的第二份 Layer 状态。

不预先指定实现方案；后续需明确退出展示数据的保留边界，以及快速关闭、重新打开、删除和 Paper 替换时的清理行为。
