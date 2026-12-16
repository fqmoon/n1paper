[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 英文 Shader 标题在图层侧栏显示不全

## 状态与范围

用户观察到：英文界面下 Shader 标题（效果名）基本显示不全。当前实现把效果名限制在单行并用省略号截断，英文名称通常比中文长，进入图层侧栏后经常只露出开头；中文界面下同一位置通常能完整显示。

该问题影响显示完整性，不影响参数读取、渲染、图层操作或数据，记录为后续 UI hardening。本次只记录现象与现有约束，未在多种侧栏宽度与全部内置模板下逐项量测。

## 当前实现与锚

- 效果名来自 Shader 源码的 `title` 行，经语言选择后渲染在 [layer-sidebar.tsx](../../packages/app/src/paper-editor/layer-sidebar.tsx) 的 `.layer-section-shader-title`；同一行还要容纳可选的说明帮助入口与模板库、Shader 编辑器两个图标按钮。
- [style.css](../../packages/app/src/style.css) 的 `.layer-section-shader-header` 是可伸缩单行（`display: flex`、`gap: 4px`），`.layer-section-shader-actions` 为 `flex: none` 且靠右；`.layer-section-shader-title` 明确设置 `min-width: 0`、`overflow: hidden`、`text-overflow: ellipsis`、`white-space: nowrap`。注释写的是「名称占剩余宽度并截断，避免把控件挤走」，因此长名称被裁是现有布局的既定行为。
- 侧栏宽度本身受 [style.css](../../packages/app/src/style.css) 的 `--sidebar-width: min(280px, 85cqw)` 与 `--layer-sidebar-width: min(280px, calc(100cqw - 48px))` 限制；窄视口下可用宽度进一步变小。
- 既有用例 [layer-sidebar-parameters.test.tsx](../../packages/app/src/paper-editor/layer-sidebar-parameters.test.tsx) 的 `keeps a long declared name on the single effect row and truncates it beside the entry points` 在 360px 视口下锁定的正是「超长名称应截断且不换行」，并未约束常见英文标题能否被读者认出。
- 元素仍带 `title={name}` 原生提示，图层分组也有包含完整名称的可访问名；但原生提示依赖悬停，且不改变标题在页面上的可见完整性。
- 模板库菜单头走的是另一套样式（`overflow-wrap: anywhere`，可换行），本条只记录图层侧栏效果名这一处；模板库卡片显示的是模板目录名称而非 Shader 标题。

## 为什么暂不修

单行截断是为了给帮助入口和两个操作按钮留出固定位置。英文标题变长是元数据支持多语言后出现的新组合；要完整显示会牵动这一行的布局取舍（换行、占两行、隐藏部分操作或调整侧栏宽度），需要先明确产品上优先保证什么，不宜只在业务样式里局部放宽。ADR 0025 已记下「英文变长真正撞到溢出时做必要处置，不因多语言重排产品布局」的口径。

## 后续处理与验收方向

- 先在典型侧栏宽度与窄视口下列出全部内置英文标题及较长用户自定义标题的实际可见情况，确认截断频率和可接受降级方式。
- 目标是在不丢失操作入口、不造成横向溢出与控件挤压的前提下，让读者能读到完整 Shader 标题；候选手段包括允许省略前保留更多宽度、支持两行显示，或为标题提供触屏可达的完整名称查看方式，本记录不锁定实现。
- 验收需覆盖带/不带说明帮助、带/不带参数面板、英文与中文界面、长名称和窄视口；保留两个入口按钮的命中与焦点行为，并确认键盘与读屏仍能获得完整名称。
- 若改为换行或调整行结构，同步更新上述把「单行省略号」写死的用例，避免测试与新形态冲突。
