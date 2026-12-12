[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Implementation Plan：App 界面多语言 阶段 4a（公共层文案上提）

## Goal

把公共 UI 层仅存的四处自有中文文案改为由业务传入，界面文字一个都不变：

1. 确认弹窗的「取消」「确认」；
2. 数字输入控件的两条 title 兜底（输入态一句、滑块态一句）；
3. 通知关闭按钮的默认文字「关闭」。

做完之后公共层不再有任何界面文案，后续三步（4b 侧栏、4c 模板库、4d Shader 编辑器、阶段 5）只负责把业务侧传入的中文原样串换成字典取词。

决定与阶段划分见 [ADR：App 界面多语言](../adr/0025-app-localization.md) 与 [handoff：App 界面多语言](../handoff/app-i18n.md)。

## Progress

- Current: 三个阶段已实现，等待人工走查（awaiting-human）
- Next: 人工走查四条路径后，进入 4b

## Relevant Intent / Gate / Constraints

Gate（违反即方案不可用）：

- **界面逐字不变**：中英两种语言下，「取消」「确认」、两条数字控件标题、通知关闭按钮的文字与改动前完全一致。这一步只换来源，不改内容。
- **不留第二套默认**：四处都不得保留「没传就用某个内置文案」的路径。可选 + 内置默认等于把中文换个地方放，Gate 上会显示为通过，实际没解决。
- `packages/app/src/components/**` 的 `.tsx` 源码里不再有中文字面量（测试、`README.md`、CSS 注释除外）。
- 字典仍**不进** `packages/app/src/components`：业务在 4a 传入的是现有中文原文，进字典是 4b–5 的事。
- 不改组件几何、变体、busy 语义、按钮组等宽、CSS 与命中范围。

Constraints（仓库既有约定）：

- 改公共组件须先读 [UI 组件接入规则](../../.agents/rules/ui-components.md) 与 [UI Foundation 组件约定](../../packages/app/src/components/README.md)，并覆盖所有业务消费者。
- 测试前读 [测试规则](../../.agents/rules/testing.md)。
- 新建或编辑的源文件带 SPDX 头；代码改动只留工作区，不暂存、不提交。

## Current State

只列会改变本阶段动作的事实（均已现场核对）。

- 四处中文的准确位置：`components/dialog/Dialog.tsx:162`（`kind === 'cancel' ? '取消' : '确认'`）、`components/numeric-control/NumericControl.tsx:350` 与 `:386`（`title` 的两处兜底）、`components/feedback/Feedback.tsx:53`（`dismissLabel = '关闭'`，`:42` 的注释也跟着改）。
- 三个动作按钮的现有形状都 `Omit<..., 'children'>`：`DialogActionButton`、`AlertDialogAction`、`AlertDialogCancel`、`DialogCancel`。也就是说现在调用点**写不进**文字，加必填项不会与 children 撞车。
- 业务调用点共 **12 处，五个文件**：`paper-editor/layer-sidebar.tsx` 2、`paper-editor/current-paper-editor.tsx` 2、`paper-list-panel/paper-list-panel.tsx` 2、`paper-list-panel/workspace-menu.tsx` 2、`template-library/template-library.tsx` 4（含 `DialogCancel` + `DialogActionButton` 那一对）。另有 3 处在包装内部（`Dialog.tsx` 1、`AlertDialog.tsx` 2）。
- `NumericControl` 的 `title?: string` 是**两态共用**的覆盖项：输入态兜底是「输入数字，Enter 确认，Escape 取消」，滑块态兜底是「值（左右拖动调整，滚轮或方向键微调，双击编辑）」，后者内嵌 `fullDecimalValue(value)` 与中文括号。
- `NumericControl` 的消费者只有两个：`toolbar/width-control.tsx` 已自行传 `title`（两态共用一句，不含值），`shared/shader-parameters/shader-params-panel.tsx` 不传，完全依赖两处兜底。
- `components/numeric-control/NumericControl.test.tsx` 有三处把兜底当契约：`200-201`（读态标题含 valuetext 与「双击」）、`205-207`（默认标题逐字断言）、`219`（输入态标题含 valuetext）。
- `Notice` 的业务消费者共 8 处，其中**带 `onDismiss` 的 5 处**：`paper-editor/shader-parameter-recovery-notice.tsx` 1、`paper-editor/current-paper-editor.tsx` 4（五条通知里四条可关闭）。另外 3 处（`shader-editor-window.tsx` 2、`template-library.tsx` 1）不可关闭，不渲染关闭按钮。
- `components/button/Button.press.test.tsx:309` 渲染 `<Notice onDismiss dismissAriaLabel="关闭操作">`，依赖默认的 `关闭`。
- 组件用例需改：`dialog/Dialog.test.tsx`（2 处）、`dialog/AlertDialog.test.tsx`（4 处）、`numeric-control/NumericControl.test.tsx`（setup 与上述三条断言）、`button/Button.press.test.tsx`（1 处）。
- 业务用例按文本点「取消」「确认」的不少（`app-ui.test.tsx`、`paper-list-panel.test.tsx`、`sidebar.test.tsx`、`template-library.test.tsx`、`layer-dock.test.tsx` 等）。它们断言的是**业务传入的原文**，4a 不动业务文案，因此这些用例不改。
- `components/README.md:61` 是契约正文，写着「共用 `DialogActions` 操作区，固定显示"取消"和"确认"」，必须跟着改。

## Technical Direction

- **文字走显式 prop，不走 children。** 这四个包装都经 base-ui 的 `render` 把 props 合并到 `Button` 上，children 要跨「原语 → render 元素」合并一次；合并出错的表现是按钮空着而不报错。显式必填 `label: string` 依赖更少，也把「忘了传」变成编译错误。
- **`NumericControl` 拆成两个必填项**：`editTitle: string` 与 `readTitle(valueText: string): string`。滑块态的句子既含当前值又含中文括号，只有业务能给对句式；用函数形态与字典里「带参消息」的既有形态一致，4d 直接对上一句译文函数。
- **`Notice` 用联合类型只在可关闭时要求文案**：`onDismiss` 存在时 `dismissLabel` 必填，不存在时不接受它。这样不可关闭的三处不必传一串永远不显示的字符串。`dismissAriaLabel` 继续默认取 `dismissLabel`（那是结构关系，不是文案）。
- **不趁机改文案。** 删除确认的按钮仍然写「确认」，不在这步改叫「删除」；那是 4b/4c 的文案决定，混进来就分不清「契约改了」还是「措辞改了」。
- 业务侧这 12 处此时传入的中文原样串，是 4b–5 的迁移对象；4a 结束时不进字典。

## Phases

### Phase 1：确认弹窗按钮文案必填

Status: done

Result: `DialogActionButton` 增加必填 `label`，`DialogCancel` / `AlertDialogAction` / `AlertDialogCancel` 透传；12 处业务调用点传入现有「取消」「确认」原样串；两份组件用例补 `label`，样例文字不变。

Purpose:
- 去掉公共层「固定显示取消和确认」，把这对文字交给业务。

Changes:
- `components/dialog/Dialog.tsx`：`DialogActionButtonProps` 增加必填 `label: string`，按钮文字改用 `label`，`kind` 只保留变体与 busy 样式职责；`DialogCancel` 增加必填 `label` 并透传。
- `components/dialog/AlertDialog.tsx`：`AlertDialogAction`、`AlertDialogCancel` 增加必填 `label` 并透传。
- 12 处业务调用点传入现有原文（「取消」/「确认」），文字、顺序、变体、busy、禁用逻辑都不动。
- `components/dialog/Dialog.test.tsx`、`components/dialog/AlertDialog.test.tsx` 的渲染处补 `label`，用例里的样例文字可保持「取消」「确认」。
- `components/README.md:61` 改成「按钮文案由业务传入，公共层只保证同组等宽与右对齐」。

Gate:
- 四处包装不再有内置文案；漏传即编译失败。
- 中英文界面下所有确认类弹窗的按钮文字与改动前逐字相同。
- 业务用例不做修改即通过（它们按文本匹配的仍是原文）。

Notes:
- `AlertDialogCancel` 的 `variant` 透传与 `AlertDialogAction` 的 `variant="destructive"` 用法保持原样。
- `DialogActions` 的等宽算法依赖按钮内在宽度，文字来源变化不影响它。

### Phase 2：数字控件的两条标题

Status: done

Result: `title?: string` 换成必填 `editTitle` 与 `readTitle(valueText)`；`width-control` 两态传同一句、`shader-params-panel` 读态拼 `${valueText}（…）`，文字与改动前逐字相同；`NumericControl.test` 的「默认标题」用例改为「把格式化后的值传进调用方的句子」。

Purpose:
- 让两条 title 兜底离开公共层，同时保住「滑块态显示当前值」这一现有行为。

Changes:
- `components/numeric-control/NumericControl.tsx`：删除 `title?: string`，改为必填 `editTitle: string` 与 `readTitle(valueText: string): string`；输入态用 `editTitle`，滑块态用 `readTitle(fullDecimalValue(value))`。
- `toolbar/width-control.tsx`：`title="左右拖动调整粗细，双击编辑"` 改为两态各自传入同一句（读态函数忽略 `valueText`），保持现有显示。
- `shared/shader-parameters/shader-params-panel.tsx`：补两态原文，读态为 `${value}（左右拖动调整，滚轮或方向键微调，双击编辑）` 的等价实现，文字与今天完全一致。
- `components/numeric-control/NumericControl.test.tsx`：`setup` 补两个必填项；`205-207` 那条「默认标题」用例改为「使用调用方给的读态句子」，`200-201` 与 `219` 的断言改为对传入句子的断言。

Gate:
- 数字控件在两种语言下 title 文字与改动前逐字相同（含值与括号）。
- 组件不再有「没传 title 时的默认」路径；`title` 覆盖项一并消失，不留两套写法。

Notes:
- 滑块态的括号属文案，不属公共层；英文句式由 4d 定。
- 这条读态函数是 4a 里唯一「业务需要重算值格式化」的地方，`fullDecimalValue` 的输出由组件传入，业务只负责拼句子。

### Phase 3：通知关闭按钮文案

Status: done

Result: `NoticeProps` 改为联合类型——带 `onDismiss` 时 `dismissLabel` 必填、不带时类型上不接受；5 处可关闭通知补 `dismissLabel="关闭"`；`Button.press.test` 补一处。

Purpose:
- 去掉通知关闭按钮的默认「关闭」，并避免给不可关闭的通知传死数据。

Changes:
- `components/feedback/Feedback.tsx`：`NoticeProps` 改为联合类型——带 `onDismiss` 时 `dismissLabel` 必填，不带时不接受该字段；`dismissAriaLabel` 仍默认取 `dismissLabel`；`:42` 的注释同步。
- 5 处带 `onDismiss` 的业务调用点补 `dismissLabel="关闭"`：`shader-parameter-recovery-notice.tsx`、`current-paper-editor.tsx` 四处。
- `components/button/Button.press.test.tsx:309` 补 `dismissLabel`。

Gate:
- 通知关闭按钮的文字与可访问名与改动前一致。
- 不可关闭的三处通知无需该字段，类型上也不允许传。
- 公共层不再有中文默认文案。

Notes:
- 5 处业务调用点的「关闭」在后续阶段换成字典取词；4a 只负责让它显式。

### Phase 4：验证与人工走查

Status: 自动验证 done / 人工走查 awaiting-human

Result: `typecheck` 干净；反向验证成立（删掉一处 `label` 报 `TS2741` 并点名文件，恢复后通过）；`components` 下 `.tsx` 已无中文字面量；组件用例 197 passed；业务侧 `layer-dock` / `layer-sidebar-toggle` / `layer-sidebar-parameters` / `paper-list-panel` / `template-library` / `sidebar` / `app-ui` / `app-boundaries` / `shader-editor` 共 173 + 232 通过，业务用例一条未改。唯一红是既有 GPU 基线（`template-library` 5 条真实 WebGPU 渲染、`workspace-canvas` 1 条 device lost）。

Purpose:
- 确认契约改动没有改掉任何可见文字，也没有留下绕过路径。

Changes:
- 无代码改动。

Gate:
- `npm run typecheck --workspace=n1paper-app` 干净；故意漏传一个 `label` 或 `dismissLabel` 时编译失败，恢复后通过。
- `rg -n '[\x{4e00}-\x{9fff}]' packages/app/src/components --glob '*.tsx' --glob '!*.test.tsx'` 无命中。
- 组件用例通过：`dialog`、`numeric-control`、`feedback`、`button`；业务侧受影响文件（`layer-sidebar`、`layer-dock`、`paper-list-panel`、`template-library`、`app-ui`、`app-boundaries`、`shader-editor` 不涉及本阶段）跑一遍，确认一条都不用改。
- 人工走查：打开任一确认弹窗（清空图层、删除模板、清空工作区）、悬停数字控件与通知关闭按钮，文字与改动前完全相同。

Notes:
- 本机 GPU 类用例的红是既有基线，本阶段不涉及渲染链路，不追。
- 走查只在中文界面做就够：英文界面此时尚未迁移这些文字，没有可对比的第二形态。

## Cross-cutting Changes

- 公共组件契约：`DialogActionButton` / `DialogCancel` / `AlertDialogAction` / `AlertDialogCancel` 的 `label` 必填；`NumericControl` 的 `title` 换成 `editTitle` + `readTitle`；`Notice` 的 `dismissLabel` 在可关闭时必填。
- 业务接线：5 个文件的 12 处动作按钮、2 个数字控件消费者、5 处通知。
- 文档：`packages/app/src/components/README.md` 的确认弹窗段落。
- 测试：4 份公共组件用例补必填项或改断言；业务用例不改。
- 更新说明：没有使用者可观察的变化，不记 changelog。

## Deferred / Out of Scope

- 这 12 处与 5 处的中文进字典：4b（侧栏）、4c（模板库）、4d（Shader 编辑器，含 Shader 确认弹窗那两处）、阶段 5（`paper-list-panel`、`workspace-menu`）。
- 删除类确认按钮是否改用「删除」而不是「确认」：4b/4c 的措辞决定。
- 数字控件读态标题的英文句式与括号形式：4d。
- 公共组件的几何、变体、焦点与命中：本阶段不碰。
- 把字典引入 `components/`：不做，也不做「公共层自带默认词的兜底壳」。

## Execution Notes

- 本 Plan 的目标文件就是本文件。执行 Agent 必须在完成任何阶段性任务后主动调用 `progress`，将实际结果与下一步原地登记到本 Implementation Plan；进入人工验收前登记 `awaiting-human`，人工验收结束后依据用户反馈再次调用 `progress` 更新状态。每次返回用户前，若有尚未登记的阶段性进展，必须先调用 `progress` 同步。用户也可以手动调用 `/progress`。无实质状态变化时不重复写入。不要求为进度登记中断连续执行或另开 Agent。
- 运行测试前读 `.agents/rules/testing.md`：常规入口是仓库根目录 `npm test`，不得与同一项目的另一测试进程并行。本阶段最小可信范围是 `packages/app` 的 `components` 文件族加下列业务用例：`layer-sidebar`、`layer-dock`、`paper-list-panel`、`template-library`、`app-ui`、`app-boundaries`。
- `typecheck` 用 `npm run typecheck --workspace=n1paper-app`；仓库没有 lint 脚本。
- 三个 Phase 可以连续执行，但 Phase 1 结束时不构成完整的面，不要在此处停下让人验收或发布。
