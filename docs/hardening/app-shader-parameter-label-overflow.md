[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 英文参数名在图层参数区被截断

## 状态与范围

用户澄清：此前记在 [英文 Shader 标题在图层侧栏显示不全](app-shader-title-english-overflow.md) 里的观察，实际指的是**参数名**被截断。英文界面下，内置模板的参数显示名有相当一部分在图层侧栏参数区显示不全；中文界面只有 SDK 默认参数的 `非激活层不透明度` 一处，即 [ADR 0025](../adr/0025-app-localization.md) 已记为按预期接受的那一处。

该问题影响参数名可读性，不影响参数读取、渲染、图层操作或数据，先记入 hardening，后续处理。测量基于图层侧栏样式与 Chromium 文本宽度；未运行完整 App 流程，也未覆盖模板库外的其它参数面板宽度。

## 当前实现与测量

- 参数行来自 [shader-params-panel.tsx](../../packages/app/src/shared/shader-parameters/shader-params-panel.tsx)，样式在 [shader-params-panel.module.css](../../packages/app/src/shared/shader-parameters/shader-params-panel.module.css)。参数行是两列网格：第一列放参数名（有说明时还包含帮助图标），第二列放控件，间距 `0.5rem`。
- 图层侧栏给参数区设置 `--shader-param-control-width: 7.5rem`，并把左侧内边距设为 8px（[style.css](../../packages/app/src/style.css)）。280px 侧栏下，参数区可用宽度约 218px；第二列取 `min(7.5rem, 50%)` 即约 109px，扣掉列间距后第一列约 101px。
- 参数带说明时，第一列内还有 24px 帮助图标与 4px 间距，参数名实际可用约 **73px**；无说明时可用约 **101px**。73px 与 ADR 0025 之前量到的「可用宽度 73、需要 104」一致。
- 参数名明确设置 `min-width: 0`、`overflow: hidden`、`text-overflow: ellipsis`、`white-space: nowrap`，字号 `0.8125rem`（13px）。
- 英文内置 38 条参数 `label` 中使用无标签英文默认文本的有 **14 条**超过 73px 预算（按 13px Arial 度量；括号内为实需宽度）：
  - Ink Pen：`Inactive Layer Opacity`（128.6px）
  - Outline Pen：`Outline Color`（75.9px）、`Outline Width`（78px）、`Follow Screen`（82.4px）
  - HUD：`Drawing Color`（82.4px）、`Erasing Color`（78.8px）、`Hover Radius`（78.8px）、`Touch Window`（84.5px）、`Follow Contact`（86px）、`Window Size`（75.1px）
  - Ghost Pen：`Projection Color`（92.5px）
  - Rainbow：`Stripe Density`（80.9px）、`Follow Screen`（82.4px）
  - Cornell Box：`Field of View`（74.2px）
  - Grid Paper 与 Falling Leaves 的英文参数名全部放得下；中文只有 `非激活层不透明度`（104px）超过 73px。
- 这些超长参数的说明帮助都存在；有说明时标签的 `title` 是 `description || displayName`，悬停提示给的是说明文本而不是完整参数名，触屏也没有查看完整名称的入口。控件的可访问名仍使用完整参数名。
- 既有用例 [shader-params-panel.test.tsx](../../packages/app/src/shared/shader-parameters/shader-params-panel.test.tsx) 有多处把参数名的单行省略号与截断行为写死；若改为换行或调整列宽，需要同步调整这些用例。

## 为什么暂不修

英文默认文本随 Shader 元数据本地化（[ADR 0026](../adr/0026-shader-metadata-localization.md)）落地后，参数名的实际长度变了；ADR 0025 已留下「内置模板的默认文本（英文）长度要重新核对」的待办，这次实测确认撞线。修法会牵动参数行的布局：允许名称换行、调整控件列宽或帮助图标位置，都会影响行高、命中区域或参数面板的视觉节奏，需要单独处理并覆盖各控件和窄视口，故先记录。

## 后续处理与验收方向

- 目标：在 280px 及更窄的侧栏、带/不带说明、数值/颜色/开关参数下，读者能读到完整参数名，同时不产生横向溢出、不挤压控件、不破坏行对齐。
- 候选手段包括允许参数名两行显示、按控件类型调整第二列宽度（开关不需要与数值框同宽）、把帮助入口移出第一列，或调整内置英文标签的措辞；本记录不锁定实现。
- 验收需覆盖英文与中文界面、全部内置模板参数、长用户自定义标签、窄视口，以及帮助图标、数值拖动/编辑、颜色弹窗和开关的命中与焦点行为。
- 若采用换行或新行结构，同步更新上述写死单行省略号的用例，并确认键盘与读屏仍能获得完整参数名和说明。
