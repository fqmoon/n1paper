[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Implementation Plan：App 界面多语言 阶段 4b（图层侧栏）

## Goal

让图层侧栏整体按读者语言显示：侧栏外壳、每个图层的身份与状态、六个操作按钮、效果名回退、帮助浮层名、清空与删除确认，以及侧栏内的图层激活条。

## Progress

- Current: 已完成（含 2026-12-12 人工验收）
- Next: 4c（模板库）

## Relevant Intent / Gate / Constraints

Gate：

- 中文界面下逐字读起来与迁移前相同：键的中文值一律照抄原文，不借迁移改措辞。
- 侧栏两个文件（`layer-sidebar.tsx`、`layer-activation-rail.tsx`）里不再有中文字面量。
- 每句文案有键，中英两表同键同参；漏一条、参数不一致编译失败。
- 字典不进公共组件层；不改布局、断点、字号与浮层几何。
- 英文用词对齐 `docs/terminology/app.md`：Layer Sidebar、Layer Activation Rail、Template Library、Shader Editor。

Constraints：

- 改 App 界面前读 [UI 组件接入规则](../../.agents/rules/ui-components.md) 与 [组件约定](../../packages/app/src/components/README.md)；本阶段不动公共组件。
- 测试前读 [测试规则](../../.agents/rules/testing.md)。
- 源码改动只留工作区，不暂存、不提交。

## Current State

- 侧栏文案集中在 `paper-editor/layer-sidebar.tsx`（24 行中文）与 `paper-editor/layer-activation-rail.tsx`（2 行）；没有中文注释。
- 按钮普遍是「可访问名说清作用于哪个图层 + 短 title 给悬浮提示」的双形态，同一个动作用两条键表达，不能合并。
- 图层身份只由序号与启用状态组成，不含效果名；效果名是另一段拼接（` · ` 分隔符属结构，不译）。
- 图层的效果名与描述来自 Shader 元数据，属**内容**，不译；无效果名时显示的回退词属界面文案。
- 侧栏里的 `Link` / `Unlink` 两个标签本来就是英文，属既有形态；本阶段不动，改写措辞会让中文界面变化。
- 侧栏用例（`layer-dock`、`layer-sidebar-toggle`、`layer-sidebar-parameters`）大量按中文可访问名选择节点，因此「中文值照抄原文」是它们零改动的唯一前提。
- `toolbar/layer-rail.tsx` 与侧栏共用同一套图层身份词，但它属阶段 5；本阶段把词组做成 `layer.*`，阶段 5 直接复用，不另造一套。

## Technical Direction

- 键族用 `layer.*`，按「外壳 / 身份 / 操作 / 确认」分段，不按文件分段：同一个词在图层的第 2 行与确认弹窗里是同一个概念。
- 布尔决定措辞的两处（启用/禁用、展开/折叠）各留**一条函数键**，参数是布尔；中文里没有空格，英文里有，所以拼接留在各语言自己的模板里，不在调用点拼空格。
- 身份与状态合成一条 `layer.labelDisabled`，不把「（已禁用）」做成后缀拼接：英文后缀需要前置空格，写进消息里比留在调用点更不容易错。
- 共享词 `common.cancel` / `common.confirm` 本阶段建立，供所有面的确认弹窗复用；4a 时它们是内联串。
- 帮助浮层名与设置面板同构：`layer.helpLabel(name)`，不在调用点拼「说明」。
- 迁移按整句进行：确认弹窗的标题与正文、按钮的可访问名与 title 各自成句，不留半句内联。

## Phases

### Phase 1：字典两表补 layer 键族

Status: done

Result: `messages.ts` / `messages.en.ts` 各加 36 条 `layer.*` 与 2 条 `common.*`；`Messages` 类型仍由源表派生。

Evidence: `typecheck` 干净；删一条英文键仍报 TS2741（阶段 1 的契约未变）。

Notes:
- 布尔决定措辞的函数必须显式标注返回 `string`，否则推断出中文字面量联合，译文无法赋值；这条已写进源表头注释。

### Phase 2：侧栏接线

Status: done

Result: `layer-sidebar.tsx` 与 `layer-activation-rail.tsx` 全部文案走 `t()`；身份、六个操作、效果回退、帮助浮层名、确认弹窗、侧栏外壳与「全部展开/折叠」「添加图层」都按语言取词；`layerLabel` 由启用状态选 `layer.label` / `layer.labelDisabled`。

Evidence: 两个文件 `rg '[\x{4e00}-\x{9fff}]'` 无命中。

### Phase 3：测试

Status: done

Result: 既有侧栏用例一条未改即通过（中文值照抄原文，按中文名选节点仍成立）；`layer-dock.test.tsx` 末尾新增一条英文用例，用 `initLocale(null, ['en-US'])` 把语言固定住再断言侧栏名、图层名、按钮可访问名与 title、清空确认标题，`finally` 恢复 `zh-CN`。

Evidence: `layer-dock` 90 passed（含新增）；`layer-sidebar-toggle` / `layer-sidebar-parameters` / `i18n` 合计 161 passed；`app-ui` / `app-boundaries` / `sidebar` / `app-tool` 146 passed。

### Phase 4：人工走查

Status: done

Result: 用户在英文界面逐项核过侧栏：标题、图层名与禁用标记、六个操作按钮的 tooltip 与可访问名、效果名回退、帮助圆点、清空与删除确认、激活条、展开/折叠与「Add layer」，均正常（2026-12-12）。

Gate:
- 英文界面下：侧栏标题、三个图层的名与禁用标记、六个操作按钮的悬浮提示与可访问名、效果名缺失时的回退词、清空/删除确认的标题与正文全部为英文，无截断或挤压。
- 中文界面下逐字与迁移前相同。

Notes:
- 英文按钮 tooltip 变长（`Duplicate layer`、`Open Template Library for layer 2`），值得看一眼窄视口下的按钮排布是否仍等宽不换行。

## Cross-cutting Changes

- 字典：新增 36 条 `layer.*` 与 2 条 `common.*`；源表头补一条「条件式消息要显式标注返回 `string`」的说明。
- 界面：`paper-editor/layer-sidebar.tsx`、`paper-editor/layer-activation-rail.tsx`。
- 测试：`paper-editor/layer-dock.test.tsx` 新增一条英文用例；其余零改动。
- 更新说明：没有使用者可观察的中文变化；英文是新增能力，随整个多语言一起记，不单独记 changelog。

## Deferred / Out of Scope

- `toolbar/layer-rail.tsx`（图层快速选择条）与工具栏其余文案：阶段 5，复用同一批 `layer.*` 键。
- 侧栏里的 `Link` / `Unlink` 措辞：既有英文标签，改写会改变中文界面，不在本阶段。
- 效果名、参数名与描述（Shader 元数据）：内容，不译。
- Shader 参数面板里的两条 title（`editTitle` / `readTitle` 的中文原样串）：属 4d。
- 公共组件、布局与断点：本阶段不碰。

## Execution Notes

- 本 Plan 的目标文件就是本文件。执行 Agent 必须在完成任何阶段性任务后主动调用 `progress`，将实际结果与下一步原地登记到本 Implementation Plan；进入人工验收前登记 `awaiting-human`，人工验收结束后依据用户反馈再次调用 `progress` 更新状态。每次返回用户前，若有尚未登记的阶段性进展，必须先调用 `progress` 同步。用户也可以手动调用 `/progress`。无实质状态变化时不重复写入。不要求为进度登记中断连续执行或另开 Agent。
- 测试入口：`npx vitest run --project app-browser <路径>`，不要走 `npm test`（它的 `pretest` 会把 SDK dist 变成 debug，而本机站点直接指向这份 dist）。
- `typecheck` 用 `npm run typecheck --workspace=n1paper-app`；仓库没有 lint 脚本。
- 本机没有可靠 WebGPU：`template-library` 的真实渲染用例与 `workspace-canvas` 的读回用例是本机既有红，不当作回归。
