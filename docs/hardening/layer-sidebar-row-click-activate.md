[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Layer 侧栏行点击激活与独立折叠箭头

## 状态与结果

已实现并关闭。展开的 Layer 侧栏里，点击行主体激活该 Layer；折叠箭头独立放在 Header 左侧，只切换展开/折叠；左侧激活轨道收窄为居中的静态指示条，不再承担点击或键盘操作。收起的 Layer 快速选择条行为不变。

## 原问题

展开的 Layer 侧栏里，点击 Layer 行（名称、编号所在的整条 header）原本执行折叠/展开，激活 Layer 只能靠行左侧那条很窄的轨道；而收起的 Layer rail 里，点击条目本身就是激活。同一个“点 Layer”动作在收起态激活、在展开态折叠，与 Layer rail 和一般列表心智不一致，也容易误触折叠。

## 当前实现

- 行 Header 依次为独立的折叠箭头按钮、主体激活按钮和 Eye。主体区域承载图层编号与效果名，点击即激活；仅接受自身笔画的 Layer 渲染该按钮，不接受笔画的 Layer 保留静态标签，不新增激活入口。
- 折叠箭头使用自己的按钮与可访问名，只负责展开/折叠；Eye 继续只切换启用状态，二者均不触发激活。
- 左侧激活轨道保留为静态指示条：12px 窄列内居中，左右留白相等；不可点击、不可聚焦、无 Hover/按下反馈，也不再向卡片内扩展粗指针热区。非激活轨道与激活轨道使用不同的指示条宽度和颜色。
- 交互锁定、pending 禁用、折叠时面板内焦点回收、自动滚动定位以及顶部“全部展开/全部折叠”保持原有行为。

## 验收依据

- [layer-dock.test.tsx](../../packages/app/src/paper-editor/layer-dock.test.tsx) 覆盖行主体激活、折叠箭头与 Eye 相互独立、键盘顺序与可访问名、真实触摸点击与纵向滚动取消、静态轨道几何居中与不参与命中、pending 与非接受笔画 Layer 约束。
- [layer-sidebar-parameters.test.tsx](../../packages/app/src/paper-editor/layer-sidebar-parameters.test.tsx) 验证承载可见标题的激活入口按可见文本命名（含效果名），其余操作按钮按图层编号命名，并验证折叠按钮的可访问名与参数目标绑定。
- 术语定义与公共组件说明已同步移除“可点击的 20px 轨道与粗指针热区”旧契约。
