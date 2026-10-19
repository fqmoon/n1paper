[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Popover 退出内容与颜色浮层生命周期

## 状态

按 `af70fc0` 的实现复核：

| 问题 | 状态 | 依据 |
| --- | --- | --- |
| 旧 Layer 管理 Popover 切层时替换退出内容 | 已关闭：组件删除后不再适用 | `layer-popover.tsx`、`layer-menu.tsx` 已删除，Rail 只负责快速选择、Link / Unlink 与 Add Layer |
| 旧 Brush 参数 Popover 切层时替换退出内容 | 已关闭：组件删除后不再适用 | `layer-params-popover.tsx` 已删除，Brush / Eraser 为普通工具按钮，Material 参数管理位于 Layer Sidebar |
| 共享颜色 Popover 随父区域关闭或禁用直接卸载 | 待处理 | `ShaderParamsPanel` 仍通过 key 变化或随所属区域卸载来销毁颜色浮层 |

前两项因旧业务组件移除而关闭，不再是待处理技术债，也不要求重新引入组件或修复其退出动画。第三项属于仍在使用的共享组件，需要独立保留。

## 已关闭：旧业务面板退出内容被替换

旧实现中，Layer 管理面板与 Brush 参数面板从 Active Layer 读取展示数据；切换 Layer 与关闭面板发生在同一次更新内，退出中的 Popup 可能先显示新 Layer 的标题、操作可用状态或参数值。此现象曾由用户在真机上复现。

删除旧业务 Popover 后，原复现入口、打开状态、锚点和退出样式均已移除，原复现步骤不再适用。当前 [LayerRail](../../packages/app/src/toolbar/layer-rail.tsx) 点击非激活层直接激活，重复点击当前层不操作；[Toolbar](../../packages/app/src/toolbar/toolbar.tsx) 只切换工具。Sidebar 的每个 Section 绑定自己的 Layer，Shader Editor 和模板库保留入口对应的显式目标。

## 待处理：共享颜色 Popover 随父区域关闭或禁用直接卸载

### 当前实现依据

[共享参数面板](../../packages/app/src/shared/shader-parameters/shader-params-panel.tsx) 中，颜色控件仍为 `PopoverRoot` 设置 ``key={`${parentOpen}:${disabled}`}``。`parentOpen` 或 `disabled` 变化会重建颜色 Popover，旧浮层因此不能完成正常的退出过渡。

现有消费者包括：

- [Layer Sidebar](../../packages/app/src/paper-editor/layer-sidebar.tsx)：Section 折叠完成、Layer 移除或 Sidebar 关闭时会卸载参数区域，颜色浮层随之销毁；交互锁定会更新共享面板的 `disabled`。
- [Shader Editor 参数区域](../../packages/app/src/shader-editor/shader-editor-parameters.tsx)：通过 `parentOpen={active}` 与 `disabled` 传递所属区域的可交互状态，保留了 key 变化触发的卸载路径。

这些路径没有随旧业务 Popover 删除而消失。是否需要保留完整退出动画，仍应在当前消费者中单独评估。

### 证据与复核范围

旧父面板存在时，用户已报告颜色子面板直接消失。当前源码仍能确认直接卸载路径；本次仅做静态复核，没有将旧真机复现当作 Sidebar 或 Shader Editor 当前动画行为的完整验证。

后续应在 Sidebar 与 Shader Editor 中分别打开颜色浮层，检查关闭所属区域、折叠 Section、目标移除及交互锁定时的退出过程。组件卸载时立即消失与仍挂载但失去 OverlayStack 层级是不同问题，需要分别定位。

### 后续处理边界

- 若保留退出动画，关闭、禁用或目标失效后仍不得继续写入参数。
- 重新打开所属区域时，颜色浮层保持关闭，旧拖动与局部草稿不能恢复到新目标。
- 保留显式 Layer / Material 绑定及过期结果保护。
- 本记录不要求重构通用 Popover、改变颜色交互或恢复旧业务入口。
