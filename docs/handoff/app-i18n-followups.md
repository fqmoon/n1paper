[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Handoff：App 界面多语言的遗留项

## 范围与状态

阶段 1–5 的实现与分段人工验收都已完成，长期结论已并进 [ADR 0025](../adr/0025-app-localization.md)，实施方案留在 [`docs/progress/app-i18n-phase1.md`](../progress/app-i18n-phase1.md) 起的八份文件里。这里记的是收尾时点仍然挂着、彼此独立的三件事，不要求一次处理，也不预设顺序。

## 英文界面的核对没有真正完成

收尾的 Gate 原话是「英文界面走查覆盖全部五段的面，未发现残留中文」，这一条**没有被执行过**。各阶段在实施期分别约过分段验收（模板库、侧栏、Shader 编辑器、通知区、状态行与故障面），但跨段的通看——菜单 → 面板 → 通知 → 故障——一次都没做。

- 机器侧只做到了中文残量清点：`packages/app/src` 非测试代码里剩下的中文只有系统模板名与参数名（内容）、四处内部断言式 `Error`、诊断导出三个文件（见下一条）、以及语言选项的自称标签（`中文` / `English` 各写自己的语言），都在 ADR 的排除项里。锚：`rg --pcre2 '[\x{4e00}-\x{9fff}]' packages/app/src --glob '!*.test.*'`
- 清点覆盖不到的一角是英文表的**函数值**：`messages.test.ts` 的中日韩字符检查只能遍历字符串值与数组项，函数值要伪造参数才能调用，所以「英文表真的译过」在带参文案上只有类型保证，没有内容保证。锚：`packages/app/src/i18n/messages.test.ts`
- 没做的原因是环境：本机没有可靠 WebGPU，完整 App 多数尝试落在启动失败页，这一项只能人工在能起渲染的设备上做。锚：`packages/app` 的既有红基线（10 个渲染类文件）
- 走查顺便要看的还有英文变长：4d 量到的是折行而不是裁切（页脚三个按钮由一行变两行、状态行由一行变两行），按「量到再改」没有动 CSS；之后 5a–5e 新增的面再没有整页量过，窄栏、工具栏与模板卡片在英文下是否仍放得下，只有走查能回答。

做完这一条，收尾才算真的收完。

## 英文界面下的版本说明仍是中文

版本说明面板读的是 App 唯一一份中文 changelog，所以英文界面点开「版本说明」，标题行与底栏是英文，正文仍是中文条目。

这不是漏译，是 [ADR 0025](../adr/0025-app-localization.md) 排除项里的既定决定：更新说明不写两份，理由是面板只复用一份文本。要改的话代价不止一份译文——`CHANGELOG.en.md` 得同时过「版本集合与中文那份对齐」和「词表语言」两道检查，`check-changelog.mjs` 曾经有过的「译文只查形状」分支就是因为绕开这两道门禁被删掉的。背景与取舍见 [发布与更新说明的遗留项](../hardening/release-and-changelog-followups.md) 的「changelog 译文文件」一节。锚：`packages/app/src/release-notes/app-changelog.ts` 的 `?raw` 导入、`scripts/check-changelog.mjs`

## 诊断导出改写（另开）

ADR 0025 定「诊断导出固定英文」，现状相反：`diagnostics/format.ts`、`input/canvas-input.ts` 的行内诊断、`diagnostics/console-capture.ts` 全是中文，且三个用例锁着中文原文。它是**改写措辞**而不是迁移文案，与各段「中文逐字不变」的 Gate 相反，所以在阶段 5 的准备期就摘出去另开，没有随多语言落地。锚：`docs/progress/app-i18n-phase5.md` 的 Deferred / D3

## 不在此文

- 繁体中文与第三种语言、英文界面无残留中文的自动检查脚本：ADR 的非目标，不是待办。
- SDK 的两条中文 ABI 诊断与模板元数据：ADR 的排除项，翻了会坏或本轮不做。
- 布局与断点：只在英文变长真正撞到裁切时做最小处置，处置方式见上面第一条走查。
