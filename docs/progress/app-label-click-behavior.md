[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Implementation Plan：表单文案与帮助按钮的点击口径

## Goal

统一 App 中“控件文案”的点击语义：

- 文案不激活、聚焦或切换任何关联控件；
- 文案旁有帮助按钮时，点击文案等同于点击该帮助按钮；
- 文案旁没有帮助按钮时，点击文案不产生任何动作。

同时保留控件与帮助按钮各自的可访问名称、描述、键盘与禁用语义。

## Progress

- Current: 全部阶段已完成并自测通过
- Next: 等待人工验收

## Relevant Intent / Gate / Constraints

Intent：

- 点击文案不应操作控件。
- 有帮助按钮时，点击文案等同点击帮助按钮；没有帮助按钮时不发生事情。

Gate：

- 点击任意受影响的文案不得切换开关、改变数值、打开颜色面板/弹出层或使滑块/输入控件获得焦点。
- 有帮助按钮时，文案点击与帮助按钮点击复用同一打开/关闭路径；再次点击文案可关闭已打开的帮助。
- 帮助按钮禁用时，点击文案也不产生动作；帮助关闭逻辑不变。
- 没有帮助按钮的文案不绑定点击动作。
- 控件仍保留可访问名称与描述；帮助按钮仍可独立通过键盘和指针操作；文案本身不成为新的 Tab 停靠点。
- 不通过 `pointer-events: none`、全局阻止点击或业务层重复补丁实现；交互规则放在公共层。
- 不改变现有布局、排版和文案字典取词方式；不改动既有持久化、业务状态与浮层生命周期。

## Current State

与本方案直接相关的现状：

- `packages/app/src/shared/shader-parameters/shader-params-panel.tsx`
  - `ParameterLabel` 对有效参数渲染 `<label htmlFor={controlId}>`，点击文案会激活对应开关、按钮式数值控件或颜色触发器；无效参数才使用 `span`。
  - 颜色面板的 `HEX` 文案也是 `<label htmlFor={controlId + '-hex'}>`。
  - 有描述的参数已渲染 `HelpPopover`，并通过隐藏 `span` 提供 `aria-describedby`。
- `packages/app/src/settings/settings-dialog.tsx`
  - 「手指书写」「停顿变橡皮擦」使用 `<label htmlFor>` 关联两个 `Switch`。
  - 渲染分辨率、速度平滑、位置平滑三个 `Slider` 有帮助按钮；动画帧率没有。
  - 诊断日志文案是 `span` + `HelpPopover` + 导出按钮，目前点击文案无动作。
- `packages/app/src/components/slider/Slider.tsx`
  - 使用 `BaseSlider.Label`；Base UI 在该标签点击时主动聚焦滑块控件。
  - `help` 是任意 `ReactNode`，公共层无法取得帮助按钮的触发引用。
  - Shader 编辑器不透明度滑块通过 `hideLabel` 视觉隐藏标签但保留名称，使用同一公共 `Slider`。
- `packages/app/src/paper-editor/layer-sidebar.tsx`
  - Shader 名称文案旁有帮助按钮，目前点击名称无动作。
- `packages/app/src/components/help/HelpPopover.tsx`
  - 帮助按钮由组件内部渲染，未向外暴露 trigger 引用。
- 现有测试：
  - `shader-params-panel.test.tsx` 以 `label.htmlFor` 与控件 id 一致为断言，并使用 `label` 查找控件。
  - `Slider.test.tsx` 已覆盖可访问名称、键盘、拖动与紧凑布局。
  - 设置面板测试覆盖开关可访问名称、帮助按钮与滑块可访问名称。

## Technical Direction

增加一个公共的“文案 + 可选帮助”组合组件（暂名 `FieldLabel`），作为所有相关文案的唯一交互入口：

- 文案渲染为带稳定 `id` 的非交互文本 `span`，保留调用方现有类名与 `title`。
- 有 `help` 配置时，组件同时渲染 `HelpPopover`，并在文案点击时调用帮助按钮自身的 `click()`，复用 Popover 既有的打开/关闭、禁用、取消和焦点管理，不复制打开状态。
- 没有 `help` 时，文案不绑定点击处理。
- 为了能调用帮助按钮，`HelpPopover` 增加可选的 trigger 引用转发能力。
- 组件不新增布局包裹层，只返回文案与可选帮助按钮片段，避免改变现有 flex/grid 排版。

可访问名称继续由调用方控件持有：

- 原先依赖 `<label htmlFor>` 命名的控件改为 `aria-labelledby` 指向文案 `id`；
- 已有 `aria-label` 的控件保留现有名称策略；
- `aria-describedby` 与隐藏描述节点继续保留；
- `Slider` 改用纯文本标签并把 `aria-labelledby` 传给 `BaseSlider.Root`，移除 `BaseSlider.Label` 的点击聚焦行为。

帮助内容改为结构化描述后，由公共 `FieldLabel` 统一渲染；`HelpPopover` 的现有独立使用方式若仍需要，保持兼容。

## Phases

### Phase 1: 公共文案与帮助交互基础设施

Status: done

Result:
- 新增 `components/field-label/FieldLabel.tsx`，统一文案点击转发帮助按钮；帮助已打开时通过忽略指向文案的外部按压，避免先关闭再被文案重新打开。
- `HelpPopover` 增加可选 trigger 引用与外部按压过滤；`FieldLabel.test.tsx` 覆盖无帮助、有帮助、禁用帮助、真实鼠标/触摸切换及中断手势。

Purpose:

- 在公共层固定“点击文案只可能触发帮助，不触发控件”的交互规则。

Changes:

- 在 `packages/app/src/components/` 增加公共文案组合组件（文案 `span` + 可选 `HelpPopover`），负责：
  - 无帮助时不绑定点击；
  - 有帮助时转发到帮助按钮 click；
  - 保留文案 `id`、类名与 `title`。
- 为 `HelpPopover` 增加可选的 trigger 引用转发；保持现有 `label`、`children`、`container`、`disabled` 行为不变。
- 将新公共入口补充到 `packages/app/src/components/README.md`；必要时同步其样式文件。

Gate:

- 无帮助的文案点击无任何 DOM 副作用。
- 有帮助的文案点击与帮助按钮点击产生相同的打开/关闭结果，禁用帮助时不响应。
- 文案不进入 Tab 顺序，不新增交互控件语义。

Notes:

- 不在业务层直接用 DOM 查询或复制 Popover 状态来触发帮助。

### Phase 2: 公共 Slider 去除标签激活并保留可访问名称

Status: done

Result:
- `Slider` 移除 `BaseSlider.Label`，改用纯文本标签并通过 `aria-labelledby` 命名；帮助改为结构化配置。
- `Slider.test.tsx` 覆盖点击文案不聚焦/不改值、帮助开关与 `hideLabel` 可访问名称。

Purpose:

- 让所有滑块文案不再聚焦滑块，同时保留滑块名称和现有 `help` 能力。

Changes:

- `Slider.tsx` 移除 `BaseSlider.Label`，改用公共文案组件渲染文案；文案节点带 `id`。
- 给 `BaseSlider.Root` 传 `aria-labelledby` 指向文案 `id`。
- 将 `Slider` 的 `help` 接口收敛为可交给公共文案组件渲染的结构化帮助配置；更新帮助渲染位置和布局类名。
- 保留 `hideLabel` 的视觉隐藏行为与可访问名称；保留 `hideValue`、刻度、紧凑外观、取值与拖动行为。
- 更新 `Slider.test.tsx`，补充点击文案不聚焦/不改变值、有帮助时打开帮助、无帮助时无反应的断言。

Gate:

- 滑块仍通过 Tab 可达，可访问名称不变。
- 点击滑块文案不再聚焦 `input`/thumb，不改变值。
- 有帮助时文案点击打开与帮助按钮相同的弹层；无帮助时无动作。
- `hideLabel` 场景仍保留可访问名称。

Notes:

- 不改变 Base UI 滑块的值、键盘步进、轨道命中或现有视觉几何。

### Phase 3: 业务消费者统一迁移

Status: done

Result:
- Shader 参数面板、设置面板、图层侧栏与颜色面板迁移完成；开关用 `aria-labelledby` 命名，颜色 `HEX` 文案改为普通文本。
- 相关测试迁移旧的 `label.htmlFor` 断言，并补充鼠标/触摸点击文案的回归覆盖。

Purpose:

- 将现有 `<label htmlFor>`、`BaseSlider.Label` 及其它“文案 + 帮助按钮”组合迁移到统一口径。

Changes:

- `shader-params-panel.tsx`：
  - `ParameterLabel` 改用公共文案组件，移除有效参数的 `<label htmlFor>` 控件激活；有描述时点击文案打开帮助，无描述时无动作；无效参数行沿用文案 + 错误反馈结构，仍按是否有关联帮助处理。
  - 开关增加 `aria-labelledby` 指向参数文案；数值控件保留现有 `aria-label`；颜色触发器保留现有动作名；参数行保留 `aria-describedby`。
  - 颜色面板的 `HEX` 文案改为普通 `span`，不再关联输入框；输入框继续使用自身 `aria-label`。
- `settings-dialog.tsx`：
  - 两处开关文案改用公共文案组件，并通过 `aria-labelledby` 命名开关。
  - 渲染分辨率、速度平滑、位置平滑三个滑块的帮助改走新的结构化帮助配置；动画帧率不传帮助。
  - 诊断日志文案接公共文案组件：点击文案等同点击旁边帮助按钮，导出按钮与 `aria-describedby` 保持不变。
- `layer-sidebar.tsx`：
  - Shader 名称文案复用公共文案组件，有帮助按钮时点击名称打开帮助；无描述时点击无动作，现有布局与标题截断样式不变。
- 更新相关业务测试：
  - 移除对 `label.htmlFor` 的锁定，改为验证控件 `aria-labelledby`/可访问名称与描述关联；
  - 补充鼠标与触摸点击文案的回归，覆盖开关、数值、颜色、滑块、颜色 `HEX`、诊断日志与图层 Shader 标题；
  - 验证有帮助、无帮助、帮助禁用三种情况。

Gate:

- Shader 参数面板、设置面板和图层侧栏中，点击文案不再触发控件，只按是否存在帮助按钮打开或关闭帮助。
- 所有控件的可访问名称与描述不丢失；帮助按钮仍可独立操作。
- 不改现有业务状态、写入保护、禁用和弹层层级逻辑。

Notes:

- 迁移后保持 `NumericControl` 与颜色弹出器的既有输入/拖动/键盘契约，不重写它们的数值或焦点逻辑。

### Phase 4: 收尾验证与文档同步

Status: done

Result:
- 更新 `components/README.md`，移除已解决的 hardening 记录。
- `npm run typecheck --workspace=n1paper-app` 通过；相关 App browser 测试共 15 个文件、435 个用例通过。
- 同轮 App browser 能力测试因本机 WebGPU `Instance dropped` 失败，属已知环境限制；本次仅为非渲染交互改动。

Purpose:

- 确认公共组件与所有消费者一致，并清理过期说明。

Changes:

- 更新 `packages/app/src/components/README.md` 中公共文案、帮助与 Slider 的交互约定。
- 更新或移除 `docs/hardening/app-label-text-click-activation.md`，避免保留“只记录、待决定”或旧行为描述。
- 运行相关 Vitest browser 项目与 `npm run typecheck --workspace=n1paper-app`；按测试规则执行并记录结果。

Gate:

- 公共层与业务层测试覆盖文案点击的三种分支（帮助、无帮助、禁用帮助）。
- 类型检查通过；现有滑块、设置、Shader 参数与图层侧栏相关测试通过。
- 文档不再描述已移除的 label 激活行为。

Notes:

- 若执行中修改了公共组件契约，复核所有 `HelpPopover` 与 `Slider` 消费者，避免遗漏新的组合点。

## Cross-cutting Changes

- 公共交互契约：文案点击事件只在存在帮助触发引用时生效；不存在帮助时保持普通文本。
- 可访问性关联：从 `<label htmlFor>` 转到 `aria-labelledby`，或保留控件已有的 `aria-label`；不丢失 `aria-describedby`。
- `Slider` 的 `help` 接口会从任意 `ReactNode` 收敛为结构化帮助配置；需要同步所有帮助滑块调用点与相关测试。
- 测试选择器不再依赖 `label.htmlFor`，改用可访问名称、语义属性或稳定控件 id。

## Deferred / Out of Scope

- 不新增键盘可达的文案触发器：键盘用户继续使用已有的独立帮助按钮。
- 不改变现有文案排版、字号、间距与视觉主题；是否为“可点击文案”增加 hover/cursor 提示另行确认。
- 不改动画布输入、Shader 渲染、SDK 参数协议或持久化格式。
- 不重构无关的公共浮层层级、Popover 关闭策略或 Button 反馈。

## Execution Notes

执行 Agent 必须在完成任何阶段性任务后主动调用 `progress`，将实际结果与下一步原地登记到本 Implementation Plan；进入人工验收前登记 `awaiting-human`，人工验收结束后依据用户反馈再次调用 `progress` 更新状态。每次返回用户前，若有尚未登记的阶段性进展，必须先调用 `progress` 同步。用户也可以手动调用 `/progress`。无实质状态变化时不重复写入。不要求为进度登记中断连续执行或另开 Agent。

- 目标 Plan 文件即本文件：`docs/progress/app-label-click-behavior.md`。
- 开始执行前先按测试规则阅读 `.agents/rules/testing.md`；浏览器交互验证优先使用现有 Vitest browser 项目。
- 公共组件与业务消费者需一起验证，不能只在单点通过。
