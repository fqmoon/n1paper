[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 图层与画笔面板退出期间内容被替换

## 现有问题

Layer 管理面板与 Brush Popover 在切换 Active Layer 时，都可能在退出动画前先刷新为新 Layer 的内容，导致退出期间展示内容不一致。

### Layer 管理面板

图层面板打开时切换 Active Layer，正在收起的 `layer-popover` 会先更新为新 Layer 的内容，再完成退出动画。用户可以观察到原面板内容在消失前被替换。

Material 入口迁至 Brush Popover 后，这个问题仍存在于 Layer 管理面板。例如，“上移一层”和“下移一层”按钮会根据新 Layer 的位置改变置灰状态；切换前后移动能力不同，就能在收起过程中看到按钮从可用变为置灰，或从置灰变为可用。面板标题中的 Layer 编号、Enable / Disable 文案也会随新 Layer 更新。

### Brush Popover

用户已在真机上复现：打开 Brush Popover 时切换 Layer，画笔面板会先刷新为新 Layer 的参数内容，再播放退出动画。

旧颜色面板同样直接读取 Active Layer，因此这不是新类别的回归。当前参数面板在切层时重挂载，还会丢弃原面板的局部输入草稿；目前没有发现因此向错误 Layer 写入参数的证据。

## 复现方式

### Layer 管理面板

1. 使用至少两个 Layer，打开列表中第一个 Layer 的面板。此时“上移一层”置灰，“下移一层”可用。
2. 点击列表中最后一个 Layer，切换 Active Layer 并关闭原面板。
3. 观察原面板的退出过程：面板尚未消失，“上移一层”已变为可用，“下移一层”已置灰，标题也已换成目标 Layer 的编号。

这个例子中的“第一个／最后一个”指 LayerRail 的显示顺序。退出过渡仅持续 150ms，可通过录屏逐帧观察。

### Brush Popover

1. 使用至少两个 Layer，并为它们设置可区分的 Shader 参数或参数值。
2. 打开当前 Layer 的 Brush Popover。
3. 点击另一个 Layer，切换 Active Layer。
4. 观察画笔面板先刷新为目标 Layer 的参数内容，再播放退出动画。

此现象已由用户在真机上确认。

## 实现依据

### Layer 管理面板

- `packages/app/src/toolbar/layer-rail.tsx` 在点击非 active Layer 时，同一次更新内调用 `onPopoverOpenChange(false)` 和 `paper.layers.activate(layer)`。
- `LayerRail` 始终从 `paper.layers.active` 读取面板数据。`canMoveUp` 根据 `activeLayerIndex > 0` 计算，`canMoveDown` 根据 `activeLayerIndex < layers.length - 1` 计算。
- `LayerPopover` 直接使用这些 props 决定“上移一层”和“下移一层”的 disabled 状态，没有保留退出中的原 Layer 展示数据。
- Base UI 在关闭后保留 Popup，等待 `packages/app/src/toolbar/toolbar.module.css` 定义的 150ms 退出过渡结束，因此退出期间仍挂载的面板会收到新 Active Layer 的数据。
- 关闭时将外层 `triggerId` 设为 `null`，可以保留原触发按钮的退出定位，但不会保留原面板内容。

### Brush Popover

- `packages/app/src/toolbar/brush-popover.tsx` 始终从 `paper.layers.active` 读取 Material、参数定义与当前值，没有保留退出中的原 Layer 展示数据。
- 切换 Layer 后，参数面板标识变化，`ShaderParamsPanel` 随之重挂载并展示新 Layer 的参数。
- Brush Popover 同样使用 `layerPopover` 样式和 Base UI Popup，关闭后仍会挂载到 150ms 退出过渡结束，因此退出期间可能显示新 Layer 的内容。

## 范围与状态

这是 Layer 管理面板与 Brush Popover 退出期间的展示一致性问题；Active Layer 切换与图层移动能力的计算本身符合当前逻辑。记录为待处理的 UI hardening，尚未修复，不在本记录中预设实现方案。

## 颜色子面板随父面板关闭时直接消失

用户观察到：颜色子面板打开时关闭父面板，父面板播放退出动画，颜色子面板则直接消失。

当前源码存在对应的直接卸载路径：`packages/app/src/shared/shader-parameters/shader-params-panel.tsx` 中，颜色控件为 `PopoverRoot` 设置 ``key={`${parentOpen}:${disabled}`}``。父面板关闭使 `parentOpen` 改变，React 会卸载旧 Popover 并创建默认关闭的新实例，原颜色子面板因而没有机会完成退出动画。禁用状态变化也会触发同样的重建机制；该路径尚未单独进行浏览器验证。

可通过打开父参数面板、打开其中的颜色子面板，再执行会关闭父面板的操作，观察两者的退出过程。用户已报告上述现象，本轮仅静态核对源码，未补充浏览器复现。

这与 Dialog 关闭时提前注销层级是两个不同问题：此处是颜色 Popover 被直接卸载；Dialog 问题是退出内容仍挂载，却可能因失去 `z-index` 而被父弹窗遮住。后续处理颜色面板时，需要同时保留父面板关闭或禁用后不能继续修改参数、重新打开时颜色子面板保持关闭的行为。

该问题影响退出动画的连续性，不阻塞当前 Dialog 层级问题的分析，暂记为待处理的 UI hardening，尚未修复。
