[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Layer 侧栏行点击应激活而非折叠

## 状态与当前问题

已知交互偏差，先记录、暂不处理。展开的 Layer 侧栏里，点击 Layer 行（名称、ID 所在的整条 header）执行的是折叠/展开，激活 Layer 只能靠行左侧那条很窄的轨道；而收起的 Layer rail 里，点击条目本身就是激活。同一个“点 Layer”动作在收起态激活、在展开态折叠，与 Layer rail 和一般列表心智不一致，也容易误触折叠。

## 现状与锚

- 行 header 整体就是折叠开关：[layer-sidebar.tsx](../../packages/app/src/paper-editor/layer-sidebar.tsx) 里 `ListItemRow` 的内容只有一个 `CollapseToggle`（`layer-section-toggle`），chevron 与名称标签都在同一个按钮内，因此点击名称也会折叠。
- 激活只挂在左侧轨道上：[layer-activation-rail.tsx](../../packages/app/src/paper-editor/layer-activation-rail.tsx) 提供独立的 `toggleCollapsed` 之外的第二入口；仅 `acceptStrokes` 为真的 Layer 渲染该轨道，否则是占位空块。
- 收起的 rail 是整体点击激活：[layer-rail.tsx](../../packages/app/src/toolbar/layer-rail.tsx) 用单选组表达激活态。
- 侧栏折叠另有顶部“全部展开/全部折叠”与行 header 的 chevron 两处入口，行为本身有效，问题只在主点击目标语义。

## 预期形态

- 点击 Layer 行主体激活该 Layer，与收起态 rail 一致。
- 只有准确点击 collapsible 箭头（chevron）时折叠/展开；箭头应是独立的按钮与可访问名称，不包含整行标签。
- 左侧激活轨道可保留为状态指示/窄拖拽区域，但不再是激活 Layer 的唯一入口；不改变现有“全部展开/全部折叠”的行为。
- 键盘与可访问性同步：激活入口与折叠入口各自有明确的可访问角色与名称，避免当前折叠按钮名字里包含整行文案导致的混淆。

## 后续处理与验收方向

- 拆开行 header 的点击语义：主体负责激活，箭头单独负责折叠/展开；保留禁用、pending 与不可接受笔画图层（无激活轨道）的现有约束。
- 检查 [layer-dock.test.tsx](../../packages/app/src/paper-editor/layer-dock.test.tsx)、[layer-rail.test.tsx](../../packages/app/src/toolbar/layer-rail.test.tsx)、[layer-sidebar-parameters.test.tsx](../../packages/app/src/paper-editor/layer-sidebar-parameters.test.tsx) 中依赖整行折叠的用例与选择器，按新语义更新。
- 验收：展开态点击 Layer 名称即激活；点 chevron 只折叠/展开且不改变激活层；收起的 Layer rail 行为不变。
