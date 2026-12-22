[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Implementation Plan：Layer 侧栏点击行激活、箭头独立折叠

## Goal

将展开的 Layer Sidebar 中单个 Layer Section 的交互改为：

- 点击 Layer 行标题区域激活该 Layer，与收起态 Layer Rail 的心智一致。
- 点击独立折叠箭头只展开/折叠该 Section，不激活 Layer。
- Eye 继续只切换启用状态，不激活、不折叠。
- 原左侧激活轨道移除点击能力，保留为更窄、居中的非交互激活指示条；左右留白相等。

采用已确认的 A 布局：折叠箭头位于 Header 左侧，标题主体紧随其后，Eye 在最右。布局高度与控件顺序基本不变。

## Progress

- Current: Phase 2 awaiting-human
- Next: 人工验收展开 Layer 侧栏的新交互、窄轨与触摸手感

## Relevant Intent / Gate / Constraints

- Intent：点一行是选择/激活，折叠是独立的结构操作；激活轨道不再承担操作。
- Gate：
  - 行主体（图层序号、效果名及中间空白）点击可激活；折叠箭头单独切换展开状态，二者不互相触发。
  - Eye 保持独立，只切换启用状态。
  - 左侧轨道只是状态指示：不可点击、不进入 Tab 顺序、无 Hover/按下反馈、无覆盖卡片的透明热区扩展；指示条居中且轨道左右留白一致。
  - 轨道收窄为窄列（12px：非激活 3px / 激活 5px 指示条居中，左右间距相等）；卡片相应左移，布局其余部分不变。
  - 交互锁定（pending）时激活入口禁用，与旧轨道一致；折叠与 Eye 的既有禁用约束不被改变。
  - 不接受本层笔画的 Layer 仍没有激活入口与激活指示，只保留折叠、Eye 和参数管理；卡片左缘继续与其他 Layer 对齐。
  - 键盘与读屏：激活按钮与折叠箭头各自独立可达，折叠箭头保留展开/折叠语义与可访问名；折叠时若焦点在面板内，仍回到折叠箭头；不改变既有自动滚动定位逻辑。
  - 触摸：激活区、折叠箭头、Eye 的命中区不重叠；在激活区纵向拖动只滚动侧栏，不触发激活；沿用原生按钮 click 语义，不在 pointerdown 提交。
  - 不新增公共组件、全局状态、SDK/API/persistence 变更；不改 Layer 数据模型与 Shader 参数行为。
  - 新增或编辑文件按仓库要求保留/添加 SPDX 头。

## Current State

- `LayerSection` 在 `packages/app/src/paper-editor/layer-sidebar.tsx` 中把折叠箭头与图层标签包在同一个折叠按钮里，点击标题文字也会折叠；激活由左侧独立的 `LayerActivationRail` 按钮承担。
- 左侧轨道当前由 `layer-activation-rail.tsx` 与 `layer-activation-rail.module.css` 封装的 Button indicator 变体实现：列宽 20px，粗指针下透明热区向卡片内延伸 12px；不接受笔画的 Layer 渲染占位元素。
- `packages/app/src/style.css` 中 Layer Section 网格为 `20px minmax(0, 1fr)`，卡片的左缘和 Header 尺寸依赖这一列；侧栏滚动容器左内边距为 0，由轨道列充当左侧留白。
- 现有测试在 `packages/app/src/paper-editor/layer-dock.test.tsx` 中明确锁定了“标题、Chevron 和标题空白处只折叠”“轨道可点击、可键盘操作、可触摸点击并从轨道纵向滚动”等旧语义；`layer-sidebar-parameters.test.tsx` 也断言折叠按钮的可访问名包含效果名。
- 文档中 `packages/app/src/components/README.md` 记录了旧轨道 20px 布局与粗指针热区契约，`docs/terminology/app.md` 将 Layer Activation Rail 定义为可点击激活入口，`docs/hardening/layer-sidebar-row-click-activate.md` 记录本项待处理。
- 当前已有 `CollapseRoot`/`CollapseToggle`、`ListItemRow`/`ListItemRowButton` 与基础 Button 变体可复用，不需要新增公共层能力。

## Technical Direction

- 保留现有 `CollapseRoot` 管理 Section 展开状态；`CollapseToggle` 只包裹 Chevron 图标，作为独立的图标按钮放在 Header 左侧，沿用现有折叠状态同步与焦点回收逻辑。
- 激活入口改为 Header 内的主体按钮，复用共享行内按钮样式，铺满 Chevron 与 Eye 之间的可用宽度；点击触发原有 `onActivate()`，保留既有 disabled/pending 与目标有效性约束。
- 对于不接受笔画的 Layer，主体区域渲染静态标签而非按钮，避免新增原本不存在的激活入口；折叠箭头与 Eye 保持可用。
- 原激活轨道组件与专用模块样式删除；Section 左侧只渲染非交互指示结构（含不接受笔画时的空占位），用 CSS 完成 12px 窄列、居中指示条与左右等距留白。颜色继续使用现有语义 token（非激活为边框色，激活为控制强调色）。
- Header 顺序固定为“折叠箭头 → 激活主体 → Eye”，DOM 顺序与视觉顺序一致；沿用现有 32px 图标按钮与 40px Header 高度，不引入新的尺寸体系。

## Phases

### Phase 1: 拆分 Header 操作并收窄激活轨道

Status: done
Result:
- 已完成 Header 拆分、轨道改为静态 12px 窄列，并删除旧轨道组件及样式。
- `npm run typecheck --workspace=n1paper-app` 通过。

Purpose:
- 完成用户可观察的交互与布局变化，移除轨道点击语义。

Changes:
- `packages/app/src/paper-editor/layer-sidebar.tsx`
  - 将原单一折叠按钮拆为独立 Chevron 按钮和主体激活按钮；主体按钮仅在层接受笔画时渲染为按钮，否则保留静态标签。
  - 移除 `LayerActivationRail` 引用，改为渲染非交互激活指示/占位；保留原有 Section 状态属性、折叠状态回调、reveal 逻辑和所有既有操作。
  - 给激活按钮设置与折叠箭头区分开的可访问名与当前态语义，使用现有文案键；折叠箭头保留展开/折叠可访问名与 `aria-expanded` / 面板关联。
- 删除 `packages/app/src/paper-editor/layer-activation-rail.tsx` 与 `layer-activation-rail.module.css`（不再有可点击轨道及其粗指针热区扩展）。
- `packages/app/src/style.css`
  - Section 左侧列收窄为 12px，指示条在该列内水平居中、两侧留白相等；保持非激活/激活指示条宽度与颜色语义。
  - 调整 Header 内按钮与主体布局：箭头为独立 32px 图标按钮，主体按钮填满剩余宽度；保留 40px 行高、圆角、展开/折叠过渡与减少动态效果规则。
  - 删除旧轨道 Hover/按下与粗指针 `::after` 热区样式；确认侧栏滚动容器左侧留白与卡片左缘对齐，不接受笔画的层继续无激活指示且卡片左缘一致。
- 不修改 `LayerDock` 状态、Layer 数据、Shader 参数面板或公共组件接口。

Gate:
- 点行主体激活该 Layer；点箭头只折叠/展开；点 Eye 只切换启用状态；在 pending 下主体不可激活。
- 轨道不再可聚焦、不可点击、不呈现交互反馈，也不再有覆盖卡片的透明命中区；指示条左右间距相等。
- 不接受笔画的层保持无激活入口、无激活指示、卡片对齐不变。
- 折叠时焦点回收、激活后自动滚动定位、全展开/全折叠与 Eye 行为不回归。

Notes:
- 轨道宽度与指示条宽度沿用本次确认的 12px / 3px（非激活）与 5px（激活）；实现时若 CSS 需要变量，可只放在业务样式中，不新增公共 API。
- 不把 `LayerActivationRail` 改造成新公共组件；静态指示直接用业务结构表达。

### Phase 2: 更新测试、文档并验证

Status: awaiting-human
Result:
- 已更新 `layer-dock.test.tsx` 与 `layer-sidebar-parameters.test.tsx`，覆盖行主体激活、独立折叠与 Eye、键盘顺序、触摸拖动、静态轨道居中几何、pending 与非接受笔画 Layer。
- 相关 App 浏览器用例 185 项全部通过（`layer-dock`、`layer-sidebar-parameters`、`layer-sidebar-toggle`、`layer-rail`）。
- 已同步 `components/README.md`、`docs/terminology/app.md`、`docs/adr/0008-shader-name.md` 与 `docs/hardening/layer-sidebar-row-click-activate.md`。
- 公共组件复核后修正：折叠箭头改用 `disclosure` 变体并移除业务层底色覆盖；激活按钮的可访问名与可见标题同源（含效果名）；新增交互测试改用稳定元素定位。
Evidence:
- `npx vitest run src/webgpu-capability.test.mjs src/paper-editor/layer-dock.test.tsx src/paper-editor/layer-sidebar-parameters.test.tsx src/paper-editor/layer-sidebar-toggle.test.tsx src/toolbar/layer-rail.test.tsx`：目标用例 185 项全部通过；WebGPU 能力检查因 `OperationError: Instance dropped in popErrorScope` 失败，按本机环境限制记录。
Remaining:
- 人工确认展开 Layer 侧栏的交互、窄轨观感与触摸手感。

Purpose:
- 替换锁定旧交互契约的测试，补齐新语义、几何与触摸回归，并同步文档。

Changes:
- `packages/app/src/paper-editor/layer-dock.test.tsx`
  - 将“标题、Chevron、空白处只折叠”的用例改为：主体区域激活、Chevron 只折叠、Eye 独立；断言彼此不误触发。
  - 删除/改写轨道 Hover、按下、键盘 Tab/Enter/Space、真实触摸点击轨道与从轨道纵向滚动的用例；改为验证静态指示条不进入焦点/不可交互、激活按钮的键盘操作、在激活区触摸点击会激活且纵向拖动只滚动不激活。
  - 更新按钮顺序、Tab 顺序、可访问名、不接受笔画层的激活入口与指示断言；保留“没有激活入口时卡片左缘对齐”的回归保护。
  - 增加/保留指示条居中与左右留白一致的几何断言（可在现有布局几何用例中覆盖），以及折叠焦点回收与自动定位相关既有用例通过。
- `packages/app/src/paper-editor/layer-sidebar-parameters.test.tsx`
  - 按拆分后的 Chevron 可访问名与主体按钮结构调整断言，继续验证参数面板绑定目标与折叠状态。
- 文档同步
  - `packages/app/src/components/README.md`：删除或改写关于 Layer Activation Rail 占宽 20px、粗指针向右扩 12px 的旧实现说明，保留通用 Button indicator 变体与侧栏开关拉片的说明。
  - `docs/terminology/app.md`：更新“图层激活条（Layer Activation Rail）”定义，说明其只表示激活状态、不可点击，激活由行主体完成；保持与图层快速选择条的区别。
  - `docs/hardening/layer-sidebar-row-click-activate.md`：按完成后状态更新记录，关闭已解决的交互偏差；不保留与现状冲突的待办方向。
- 验证
  - 按 `.agents/rules/testing.md` 执行；运行浏览器测试前先检查 `tmp/testing-local.md` 是否给出本机流程。
  - 运行相关 App 测试（`layer-dock`、`layer-sidebar-parameters` 等受影响测试）及 `npm run typecheck --workspace=n1paper-app`。
  - 在真实 Chromium 中验证 280px 侧栏与窄屏：布局高度、指示条居中、卡片左缘、点击区域、键盘 Tab/Enter/Space、触摸点击与纵向滚动、减少动态效果偏好；至少覆盖一个不接受笔画的 Layer 和一个 pending/禁用场景。

Gate:
- 上述测试与 typecheck 通过；若有无法运行的机器限制，按测试规则报告未验证范围，不静默跳过。
- 文档中不再有旧的 20px 可点击轨道或粗指针热区契约残留。
- 未修改与本次目标无关的 hardening 条目或业务行为。

## Cross-cutting Changes

- 无数据、SDK、持久化、公共组件 API 或跨模块状态变更。
- 可访问名与 DOM 按钮顺序变化只影响 Layer Sidebar 自身及其测试；`LayerDock` 的折叠状态集合、自动滚动与确认流程保持不变。
- 交互模型变化需要在 hardening 记录与术语定义中同步，避免旧契约继续指导后续改动。

## Deferred / Out of Scope

- 不处理收起态 Layer Rail 的点击与布局（仍负责快速切换激活层）。
- 不处理其它 hardening 文档中的交互或性能问题。
- 不重新设计侧栏宽度、Header 高度、Eye 行为、Layer 参数面板或 Shader 元数据展示。
- 不新增或调整公共 Button/Collapse/ListItemRow 的变体与尺寸体系。

## Execution Notes

- 目标 Plan 文件：`docs/progress/layer-sidebar-row-activate.md`。
- 执行 Agent 必须在完成任何阶段性任务后主动调用 `progress`，将实际结果与下一步原地登记到本 Implementation Plan；进入人工验收前登记 `awaiting-human`，人工验收结束后依据用户反馈再次调用 `progress` 更新状态。每次返回用户前，若有尚未登记的阶段性进展，必须先调用 `progress` 同步。用户也可以手动调用 `/progress`。无实质状态变化时不重复写入。不要求为进度登记中断连续执行或另开 Agent。
- 新创建或编辑的源文件（包括 Markdown）必须包含对应格式的 SPDX 协议头。
- 修改 App 界面前复核 `.agents/rules/ui-components.md` 与 `packages/app/src/components/README.md`；触摸/键盘断言沿用真实浏览器测试方式，不以静态 DOM 断言替代命中区与滚动验证。
