[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Implementation Plan：App 界面多语言 阶段 3（设置面板与帮助）

## Goal

让设置面板整体按读者语言显示，具体三件事：

1. 设置面板全文案进字典：外壳标签、四个分区标题、五个控件名、两条开关与三条滑杆、诊断区；
2. 帮助说明的长句进字典，含句子里嵌入的默认值常量与「自动档当前百分比」这类数值；
3. 唯一写死的数字格式随 locale。

决定与阶段划分见 [ADR：App 界面多语言](../adr/0025-app-localization.md) 与 [handoff：App 界面多语言](../handoff/app-i18n.md)。复数不属本阶段（按 handoff 已改，跟阶段 4 的编辑器一起做）。

## Progress

- Current: 阶段 3 已完成（含人工验收）
- Next: 阶段 4——侧栏、编辑器、模板库；公共层三处文案上提；唯一那句复数

## Relevant Intent / Gate / Constraints

Gate（违反即方案不可用）：

- 语言仍是**启动参数**：不新增 provider、context、订阅，不新增「当前语言」以外的状态。
- 阶段结束时设置面板里**没有一句中文文案**，也**没有写死的 locale**。「zh-CN」在设置面板里只允许作为语言选项的取值出现，不得再出现在 `Intl` 构造参数里。
- 每句文案都有键，中英两表同键同参：漏一条、参数不一致必须编译失败（沿用阶段 1 立下的契约，这是整条方案唯一不能妥协的假设）。
- 英文用词沿用 `docs/terminology/app.md` 已固定的英文名（Render Resolution、Position Smoothing、Thickness Smoothing、Smoothing Strength、Finger Drawing、Hold to Erase），不另造一套同义词。
- 字典不进 `packages/app/src/components`；本阶段不改公共组件的契约与几何。
- 本阶段只换字，不调布局、断点、字号。英文变长的溢出到阶段 4 撞到再处置，不预先削控件。

Constraints（仓库既有约定）：

- 测试前读 `.agents/rules/testing.md`；`.agents/rules/ui-components.md` 只在真的碰到公共组件或浮层几何时适用，本阶段预计不动它们。
- 新建或编辑的源文件带 SPDX 头；代码改动只留工作区，不暂存、不提交。

## Current State

只列会改变本阶段动作的事实（均已现场核对）。

- `packages/app/src/settings/settings-dialog.tsx` 的 32 行含中文，全部是文案，没有中文注释。语言分组（`settings.interface.title`、`settings.language.title`、`settings.language.failed`）在阶段 1 已进字典，本阶段不重做。
- 外壳三处 aria：`DialogContent` 的 `aria-label="设置"`、`DialogClose` 的 `aria-label="关闭设置"`、`DialogBody` 的 `aria-label="设置内容"`；另加 `DialogTitle` 的「设置」正文。分区标题四个：界面、渲染、输入、诊断。
- 控件名五个：渲染分辨率、动画帧率、粗细平滑强度、位置平滑强度、诊断日志；两条开关的名字走 `settingLabel('fingerDrawing' | 'holdToErase')`，已进字典且被快捷键说明引用，不得改名。
- 帮助浮层六处。两条开关的 aria 名已经走 `t('setting.helpLabel', name)`；其余四条（渲染分辨率、粗细平滑、位置平滑、诊断日志）把「…说明」硬编码了四次。
- 三处长句里嵌着**不参与翻译的数值**：两条平滑说明里的默认值常量（`DEFAULT_SPEED_SMOOTHING_STRENGTH`、`DEFAULT_POSITION_SMOOTHING_STRENGTH`），渲染分辨率说明里的自动档百分比。
- 数字与档位格式分散在三处：`formatSmoothingStrength` 的 `'0（关闭）'`、两条滑杆的 `ariaValueText`（「关闭粗细平滑」「关闭位置平滑」）、`formatResolution` 的「自动（当前 N%）」以及 `formatTick` 的「自动」。
- `frameRateOptions` 是**模块级**常量表，含 `'关闭'`、`'无限制'` 两条文案和 `'15 FPS'` 这类语言无关的读数。
- 数字格式写死一处：`new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })`。
- 语言选项的中文名与 `English` 是**数据不是文案**（各自用母语自称），保持不进字典。
- 测试面：`settings-dialog.test.tsx` 有 50 行中文（含用例名、断言与档位表里的「自动」）；`app-ui.test.tsx` 有六处用 `aria-label="设置"` 选弹窗、两处断言 `aria-valuetext` 为「关闭粗细平滑」「关闭位置平滑」；`app-boundaries.test.tsx` 一处点 `aria-label="关闭设置"`。`components/feedback/Feedback.test.tsx` 里的「诊断日志已下载」是公共组件用例的样例文字，与设置面板无关。
- `settings-dialog.test.tsx` 已经 import 了 `t` 与 `settingLabel`，改断言有现成手段。`initLocale(null, ['en-US'])` 可在用例内把语言固定成英文，用完在 `finally` 恢复成 `zh-CN`。
- 中文用例名沿用现状，不因为迁移文案而改名（用例名不是界面文案）。

## Technical Direction

- **键族分工。** 界面外壳与分区标题用 `settings.*`（如 `settings.title`、`settings.close`、`settings.body`、`settings.section.rendering`）；每个控件名用已有的 `setting.<name>.label` 族继续扩（`setting.renderResolution.label`、`setting.frameRate.label`、`setting.speedSmoothing.label`、`setting.positionSmoothing.label`、`setting.diagnosticsLog.label`）。只有被别处引用的两条留在 `SETTING_LABEL_KEYS` 里，其余在调用点直接 `t()`——把「被引用」当成进映射表的条件，不把映射表当设置项总目。
- **帮助浮层的 aria 名统一走 `t('setting.helpLabel', name)`。** 四条硬编码的「…说明」是同一句式的四次抄写，英文里更要命（`Render Resolution help` 与 `Render resolution explanation` 会分叉）。把控件名经 `t()` 取到，再传给已有键。
- **模块级表只留 value，文案在渲染期算。** `initLocale()` 在 `render` 之前调用，而模块求值比它更早：今天在模块顶层写 `t()` 会把语言钉死在导入那一刻的默认值上，表现为「切到英文后档位名还是中文」。所以 `frameRateOptions` 退化为取值表，标签在组件内按取值派生。
- **带参消息用函数，不用占位语法。** 平滑默认值、自动档百分比都进签名，译文函数接受同样的参数；译文里不需要的参数也保留形参，调用点不因语言而变。
- **数字格式跟随启动参数，不跟随组件 props。** 用 `currentLocale()` 取 `Intl.NumberFormat`，`locale` prop 只负责「语言分组当前选中哪个」。两者今天恒等，但单一数据来源是启动参数，不该由展示状态派生格式化。百分比保留字面 `%` 与既有写法 `${n}%`，不改用 `Intl` 的 percent style：那会引入按 locale 变化的空格与不换行空格，而中英都写 `60%`。
- **测试改断言，不改用例名。** 期望值一律从 `t()` 取；参数化档位表里的「自动」改为在用例内取值。英文侧不新增「测试专用开关」，用 `initLocale` 把语言固定住再断言，这与阶段 1 的做法一致。

## Phases

### Phase 1：源表与英文表补键

Status: done

Result: `messages.ts` / `messages.en.ts` 各加 33 条设置面板键（外壳、分区、控件名、六段帮助、档位与读数、两条带参消息）；已有键未改名，`SETTING_LABEL_KEYS` 未动。
Evidence: `typecheck` 干净。

Purpose:
- 先把文案的键与英文用词定下来，此时不改行为，面板显示不变。

Changes:
- `src/i18n/messages.ts` 新增设置面板的键族：外壳三条 aria、`DialogTitle` 一条、四个分区标题、五个控件名、六段帮助正文、档位与读数的短语（关闭 / 无限制 / 自动 / 0（关闭）/ 关闭粗细平滑 / 关闭位置平滑 / 导出 / 诊断日志已下载），以及两条带参消息（平滑说明的默认值、自动档当前百分比）。
- `src/i18n/messages.en.ts` 补同键译文，用词对齐 `docs/terminology/app.md`；术语表没有的两条（动画帧率、诊断日志）取 `Frame Rate`、`Diagnostics Log`。
- 帮助正文在源表里保留原句式（含默认值位置），不重写中文措辞。
- `SETTING_LABEL_KEYS` 不动。

Gate:
- 两份表键集合一致、参数签名一致，`typecheck` 通过（删任一条英文键即 TS2741）。
- 已有键不改名，`setting.*.label` 与 `setting.helpLabel` 的现有消费者（快捷键说明、帮助浮层）行为不变。

Notes:
- 这一步结束时字典里存在还没有人用的键，这是有意的中间态，但不得跨阶段停留：Phase 2 必须紧接着做。
- 英文用词一次定死，后面改词要同时改两处并重跑走查。

### Phase 2：设置面板接线

Status: done

Result: `settings-dialog.tsx` 全部文案走 `t()`；四条硬编码的「…说明」统一为 `t('setting.helpLabel', name)`；`frameRateOptions` 退化为 `frameRateValues` 取值表，标签与读数在渲染期取词；`formatSmoothingStrength` 停产，改为组件内 `formatStrength`。
Evidence: 设置面板里唯一剩的中文字面量是语言选项的「中文」（数据，按判据不进字典），其余无命中。
Deviation: 数字格式（原 Phase 3）与这里同处一行，一并改掉，没有单独留中间状态；本阶段 Gate 那句「无中文字面量」按上述一条例外读。

Purpose:
- 把设置面板的每一句文案换成取词，面板在英文下不再露中文。

Changes:
- `settings-dialog.tsx`：外壳三处 aria 与标题、四个分区标题、五个控件名、六段帮助正文与 aria 名、档位读数、平滑读数与两条 `ariaValueText`、导出按钮与下载提示，全部换成 `t()`；帮助浮层统一 `t('setting.helpLabel', name)`。
- `frameRateOptions` 退化为取值表；档位标签在组件内按取值派生（`off` / `display` 取词，其余 `15 FPS` 这类直接拼）。
- `formatSmoothingStrength` 与 `formatResolution` 的文案改为取词，函数本身保持纯函数（接受取好的词或返回已取词的字符串，由组件决定）。

Gate:
- `rg -n '[\x{4e00}-\x{9fff}]' packages/app/src/settings/settings-dialog.tsx` 无命中。
- 面板结构、可访问名语义、控件顺序与阶段 2 结束时完全一致；中文下逐字读起来与迁移前相同。
- 不新增状态，不改变语言分组的切换行为与失败提示。

Notes:
- 迁移按「整句」进行：`需开启“…”` 那类句式在半句迁移时会露出两种语言，同样适用于本阶段的「0 关闭平滑，默认 N」——中文句式里的这段不能留成常量。
- 模块级 `t()` 是本阶段唯一的隐性错误源（见 Technical Direction），review 时专门看一眼有没有在顶层取词。

### Phase 3：数字格式随语言

Status: done

Result: `Intl.NumberFormat` 的 locale 取自 `currentLocale()`，`maximumFractionDigits: 2` 与字面 `%` 保持。
Evidence: 同上；中英两种语言下 `71.43` 等读数一致。

Purpose:
- 去掉最后一处写死的 locale。

Changes:
- `Intl.NumberFormat` 的 locale 参数改为 `currentLocale()`，其余选项（`maximumFractionDigits: 2`）不变。
- 百分比仍拼字面 `%`。

Gate:
- 设置面板里不再出现写死的 locale 字面量；中英两种语言下自动档百分比读数一致（`80.99` 不变成 `80,99`）。

Notes:
- 这一处与文案无关，单独成阶段是为了让「格式随 locale」与「文案进字典」两件事各自可核。

### Phase 4：测试断言与类型检查

Status: done

Result: `settings-dialog.test.tsx` 的界面文案断言改从 `t()` 取；参数化档位表用 `'auto'` 作哨兵、断言处映射成字典里的词；新增一条英文用例（`initLocale(null, ['en-US'])`，finally 恢复 `zh-CN`）；`app-ui.test.tsx` 的弹窗选择器、两处 `aria-valuetext`、帧率档位读数与 `0（关闭）` 读数改取词；`app-boundaries.test.tsx` 的关闭入口选择器改取词并加 `t` 导入。
Evidence: `typecheck` 干净；`settings` + `i18n` 5 文件 168 passed；`app-ui` + `app-boundaries` 2 文件 103 passed；改完后 `app-ui` 单跑 81 passed。未跑全量 browser 套件：GPU 类失败是本机既有基线，本阶段不涉及渲染链路。

Purpose:
- 让断言跟着字典走，并确认类型契约仍然拦得住漏译。

Changes:
- `settings-dialog.test.tsx`：50 行中文断言改为从 `t()` 取期望；参数化档位表里的「自动」改为用例内取值；补一条英文用例，用 `initLocale(null, ['en-US'])` 固定语言后断言分区标题、控件名与一条帮助正文，用完在 `finally` 恢复。
- `app-ui.test.tsx`：六处 `aria-label="设置"` 选择器改为按 `t('settings.title')` 构造；两处 `aria-valuetext` 期望改为取词。
- `app-boundaries.test.tsx`：`[aria-label="关闭设置"]` 改为取词。
- 不新增「测试专用」开关或状态。

Gate:
- `npm run typecheck --workspace=n1paper-app` 干净；故意删一条英文键时编译失败。
- 相关用例在中文与英文下都通过；`settings-dialog.test.tsx` 里不再有界面文案的中文字面量（用例名除外）。

Notes:
- 全量 browser 用例里 GPU 类失败是本机既有基线（46 条，`WebGPU device has lost`），不当作回归查。
- 除上述三份测试文件外，若还有按中文名断言的用例，按同一判据改，不从字典外绕过。

### Phase 5：人工验收

Status: done

Result: 用户在英文界面下切换中英文走查设置面板，确认「设置面板是正常的，完整的」（2026-12-10）。分区标题、控件名、帮助浮层、档位与读数、诊断区均按语言显示，未出现截断或溢出。

Purpose:
- 确认英文设置面板读得通、放得下。

Changes:
- 无代码改动，只有走查清单与结论。

Gate:
- 英文界面下设置面板：四个分区标题、五个控件名、六段帮助、档位与读数、诊断区全部为英文，无残留中文，无截断或重叠。
- 360×800 与矮视口两条既有布局用例仍然通过（英文变长若真的顶破，按 handoff 交阶段 4 处置，本阶段不改布局）。

Notes:
- 英文质量按惯例人工走查 + 清单，不写脚本。

## Cross-cutting Changes

- 字典：`src/i18n/messages.ts` 与 `messages.en.ts` 新增设置面板键族；已有键不改名。
- 界面：`src/settings/settings-dialog.tsx` 是唯一改动的业务文件；无公共组件改动。
- 测试：`settings/settings-dialog.test.tsx`、`app-ui.test.tsx`、`app-boundaries.test.tsx` 三份的断言改从字典取。
- 文档：handoff 阶段 3 一行已改（复数移出）；完成后把结果并进 handoff 状态，不重写 ADR。
- 更新说明：本阶段没有使用者可观察的行为变化（中文界面读起来逐字相同），不记 changelog。

## Deferred / Out of Scope

- 唯一那句复数的计数句子（Shader 参数恢复提示）：属 `paper-editor` 的面，跟阶段 4 的编辑器一起做。
- 两处顿号拼接列表改 `Intl.ListFormat`：阶段 5。
- 公共层三处自有文案（确认弹窗按钮、数字输入框两条 title 兜底）上提给业务：阶段 4。
- 打开设置面板的入口本身（侧栏菜单项的 aria 名）：非本阶段的面。
- 侧栏、编辑器、模板库、工具栏、应用菜单、操作说明、更新说明、通知与状态的其余文案。
- Shader API 文档链接跟随语言、`verify-dist` 断言放宽：阶段 5。
- SDK 中文 ABI 诊断、PWA manifest、诊断导出内容本身（固定英文）。
- 不写「英文界面无残留中文」的自动检查脚本。

## Execution Notes

- 本 Plan 的目标文件就是本文件。执行 Agent 必须在完成任何阶段性任务后主动调用 `progress`，将实际结果与下一步原地登记到本 Implementation Plan；进入人工验收前登记 `awaiting-human`，人工验收结束后依据用户反馈再次调用 `progress` 更新状态。每次返回用户前，若有尚未登记的阶段性进展，必须先调用 `progress` 同步。用户也可以手动调用 `/progress`。无实质状态变化时不重复写入。不要求为进度登记中断连续执行或另开 Agent。
- 运行测试前读 `.agents/rules/testing.md`：常规入口是仓库根目录 `npm test`，不得与同一项目的另一测试进程并行。本阶段最小可信范围是 `packages/app` 的 `settings`、`i18n` 两个文件族加 `app-ui` / `app-boundaries` 两份集成用例。
- `typecheck` 用 `npm run typecheck --workspace=n1paper-app`；仓库没有 lint 脚本。
- 本机没有可靠的 WebGPU：渲染读回类用例的红与本阶段无关，不要为了让它们变绿改测试或环境。
- Phase 1 与 Phase 2 之间不构成完整的面，中间不要让人验收或发布。
