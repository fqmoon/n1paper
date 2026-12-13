[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Implementation Plan：App 界面多语言 阶段 4c（模板库）

## Goal

让模板库整面按读者语言显示：模板库弹窗外壳、三个分组与空态、卡片菜单、另存与重命名弹窗、删除确认、预览状态与预览失败/警告，以及预览控制器的界面句子。系统模板名维持现状（不译）。

## Progress

- Current: Phase 6（走查发现挡位标签被裁切，已按 S / M / L 修正，待复验）
- Next: 用户复核英文界面档位组；通过后本阶段 done，4d 开始

## Relevant Intent / Gate / Constraints

Gate（来自 `docs/handoff/app-i18n.md` 的 4c 小节，按 2026-12-12 的决定修正口径）：

- 中文界面下逐字读起来与迁移前相同：键的中文值一律照抄原文，不借迁移改措辞。
- `template-library/template-library.tsx` 与 `template-library/preview-controller.ts` 的**非测试代码**里不再有中文字面量。
- 每句文案有键，中英两表同键同参；漏一条、参数不一致编译失败。
- 系统模板名与用户模板名仍按原样显示（见 Current State 的「系统模板名不译」）。
- 字典不进公共组件层；不改布局、断点、字号与浮层几何。英文变长撞上溢出时先记录，本阶段不预先改布局。

Constraints：

- 改 App 界面前读 [UI 组件接入规则](../../.agents/rules/ui-components.md) 与 [组件约定](../../packages/app/src/components/README.md)；本阶段不动公共组件（4a 已完成契约上提）。
- 测试前读 [测试规则](../../.agents/rules/testing.md)。
- 源码改动只留工作区，不暂存、不提交。

## Current State

- 中文面：`template-library.tsx` 28 行、`preview-controller.ts` 13 行，合计 41 行；本目录其余文件（`index.ts`、`library-preferences.ts`、`library-scroll-anchor.ts`、`preview-strokes.ts`、`preview-tiers.ts`、`types.ts`）无中文。
- **系统模板名不译**（2026-12-12 用户决定）。名字有两份独立数据、靠人工对齐，且有一条用例锁定一致：模板目录的 `name`（卡片上显示）与 Shader 源码首行的 `title name=`（点开菜单时现扫，菜单头显示）。译卡片会把同一张卡片变成两种语言，还与侧栏里同源的效果名冲突；而 Shader 元数据属内容、参数名与描述也不译，这是 4b 已验收的边界。因此 handoff 原来那句「只做显示翻译不迁移」作废，改为不译（Phase 5 落地）。
- 两张**模块顶层中文值表**：`GROUP_TITLES`（我的模板 / 系统预置 / 实验功能）与 `GROUP_EMPTY_TEXT`（三条空态）。`initLocale()` 在 render 前执行，模块求值更早，直接在这两张表里调取词会把语言钉在导入那一刻。
- `TemplateNameDialog` 的 `inputLabel = '模板名称'` 是默认参数，调用时才求值，因此可以在默认参数里取词。
- 预览状态是**缓存出来的数据**：`PreviewImage` 的「生成中… / 预览不可用」在渲染期算；`PreviewController` 的 `entry.warning`、`this.failure` 在失败或出帧时把整句定死，之后不再重取。语言切换靠 reload，所以成立，但不要在渲染期对已生成的字符串再取一次词。
- 4a 已把 `DialogCancel` / `DialogActionButton` / `AlertDialogCancel` / `AlertDialogAction` 的 `label` 变成必填；本阶段只是把传入的中文原文换成 `t()` 取词，形态不变。`common.cancel` / `common.confirm` 已存在，直接复用。
- 删除确认的两处同句式：本目录 `删除“{模板名}”？`，阶段 5 的 `paper-list-panel` 也有 `删除“{文稿名}”？`。本阶段只动前者，体例决定写进 Deferred 供阶段 5 沿用。
- 既有用例大量按中文文本与中文可访问名选节点（`template-library.test.tsx` 31 处、`app-ui.test.tsx` 20 处、`app-boundaries` 3 处、`layer-dock` 3 处、`shader-editor-window` 3 处），因此「中文值照抄原文」是它们零改动的唯一前提。
- 本机没有可靠 WebGPU：`template-library` 的真实渲染用例与 `workspace-canvas` 的读回用例是既有红基线，不当作回归。

## Technical Direction

- 键族用 `template.*`，按「弹窗外壳 / 分组 / 卡片与菜单 / 命名弹窗 / 删除确认 / 预览」分段，不按文件分段：同一个词在不同高度上是同一个概念。
- 带不可译内容的句子一律做成函数键，内容作为参数传入，不在调用点拼串：卡片菜单与操作的可访问名、分组网格的可访问名、删除确认标题、预览失败与警告。模板名进入参数位，但**值本身不译**。
- 提示类句子把整句交给消息函数：`template.preview.failure(detail)`、`template.preview.unavailableDetail(detail)` 由消息负责冒号与语言习惯，调用点只提供详情。编译失败那条把 `diagnostics` 作为参数传入，换行的取舍留在消息里，保持现有 `\n` 语义。
- 两张常量值表改成**键表**（存 `TextMessageKey` 而不是中文值），渲染期取词；在表里留下任何中文字面量都说明取词时机错了。类型系统不会拦住这一点，要靠 Phase 2 的 Gate 核对。
- 条件决定措辞的消息显式标注返回 `string`（源表头已有此约定），否则推断出中文字面量联合、译文无法赋值。
- 引号与标点体例分两类，本阶段执行第一类：**引用用户内容 → 去引号、ASCII 标点**（中文值照抄，含中文弯引号与全角问号；英文为 `Delete ${name}?`）。第二类「引用需照抄的字面量 → 保留弯引号」由阶段 5 的 `workspace-menu` 执行，本阶段不动它。
- 不译清单：模板名（系统与用户）、源码扫描出的 name 与 description、`Shader API {n}` 这类标识、运行时错误详情、`console.error` 里的英文诊断。
- 我们自己写给用户看的解释仍进字典，即使它经由 `Error` 传递（`预览设备已丢失` 属此类）；断言式内部不变量失败的 `Error` 文案（`没有有效的暂停帧`、`预览会话已结束`）算详情，不译，并在 Notes 里写明它会以中文出现在英文界面的失败行里。

## Phases

### Phase 1：字典两表补 template 键族

Status: done

Result:
- `messages.ts` / `messages.en.ts` 各加 36 条 `template.*`；分组列表可访问名原计划用 `${title}列表` 一条函数键，实际拆成 `template.group.list.user|system|experimental` 三条——英文按标题拼接会得到 `My Templates templates`，拆开后两侧各自成句。
- 未新增 `common.*`，确认/取消复用已有的 `common.cancel` / `common.confirm`。

Evidence: `typecheck` 干净；临时删掉英文表一条键后报 TS2741 并点名 `'template.applying'`，恢复后通过。

Purpose:
- 先把这条面的词定下来，后面两步只做接线。

Changes:
- `src/i18n/messages.ts` 与 `src/i18n/messages.en.ts` 各加 36 条 `template.*`，不新增 `common.*`（复用 `common.cancel` / `common.confirm`）。
- 建议键与中文值（中文值必须逐字照抄，锚点在右列）：

| 键 | 中文值 | 锚点 |
| --- | --- | --- |
| `template.library.label` | 模板库 | `template-library.tsx:429,652,654` |
| `template.library.close` | 关闭模板库 | `:670` |
| `template.group.user` / `.system` / `.experimental` | 我的模板 / 系统预置 / 实验功能 | `:285-287` |
| `template.group.empty.user` / `.system` / `.experimental` | 尚未保存模板 / 暂无系统预置 / 暂无实验模板 | `:292-294` |
| `template.group.listAria` | (title) => `${title}列表` | `:452` |
| `template.card.menuAria` | (name) => `${name} 的菜单` | `:463` |
| `template.card.actionsAria` | (name) => `${name} 操作` | `:471` |
| `template.action.apply` / `.rename` / `.delete` | 应用 / 重命名 / 删除 | `:476,479,482` |
| `template.applying` | 应用中… | `:430` |
| `template.appliedFallback` | 模板已应用，但目标 Layer 的 Shader 编译失败，已使用默认渲染。 | `:434` |
| `template.preview.pending` | 生成中… | `:259` |
| `template.preview.unavailable` | 预览不可用 | `:259` |
| `template.preview.tierGroupAria` | 预览大小 | `:658` |
| `template.preview.tier.small` / `.medium` / `.large` | 小 / 中 / 大 | `:666-668`（各两处：aria 与文字） |
| `template.dialog.saveAs.title` | 另存为模板 | `:205` |
| `template.dialog.rename.title` | 重命名模板 | `:213` |
| `template.nameField` | 模板名称 | `:92` |
| `template.nameRequired` | 请输入模板名称。 | `:189` |
| `template.error.unknown` | 操作失败，发生未知错误 | `:60` |
| `template.delete.title` | (name) => `删除“${name}”？` | `:531` |
| `template.delete.description` | 此操作无法撤销。 | `:532` |
| `template.preview.failure` | (detail) => `预览失败：${detail}` | `preview-controller.ts:192` |
| `template.preview.unavailableDetail` | (detail) => `预览不可用：${detail}` | `:305` |
| `template.preview.deviceLost` | 预览设备已丢失 | `:83` |
| `template.preview.apiMismatch` | (templateApi, currentApi) => `模板 Shader API ${templateApi} 与当前 API ${currentApi} 不一致。` | `:281` |
| `template.preview.compileFailed` | (diagnostics) => `预览 Shader 编译失败，使用默认渲染。` + 有诊断时换行接诊断 | `:286` |

- 英文取值对齐既有英文表的用词：`Template Library`（与 `layer.openTemplateLibrary` 已有的 `Open Template Library` 一致）、`Shader`、`Layer` 保持原样；分组名建议 `My Templates` / `Built-in` / `Experimental`，措辞可在人工验收时微调，但必须在这一阶段定下来，不留待执行中改。

Gate:
- 中英两表键集合相同、同键同参；`typecheck` 干净。
- 中文值与本表逐字一致（后续用例零改动的前提）。

Notes:
- 条件措辞（`预取 pending` 与 `unavailable` 不是条件句，但若有拼接）一律显式标注返回 `string`。
- 不要在源表的键注释里写「4c」这类阶段名，键要在阶段结束后长期有效。

### Phase 2：模板库面板与弹窗接线

Status: done

Result:
- `GROUP_TITLES` / `GROUP_EMPTY_TEXT` 改为 `GROUP_TITLE_KEYS` / `GROUP_EMPTY_KEYS` / `GROUP_LIST_KEYS` 三张键表（`Readonly<Record<TemplateLibraryGroup, TextMessageKey>>`），标题在分组映射里渲染期取词。
- 卡片菜单与操作的可访问名、分组网格名、删除确认标题都走函数键，模板名作参数；三条菜单项、`应用中…`、回退警告、命名弹窗的标题/输入标签/空名报错、删除确认正文与两个动作按钮全部取词。
- `describeError` 的兜底句改为 `t('template.error.unknown')`（函数留在模块作用域，取词在调用时）。

Evidence: 该文件非测试代码 `rg '[一-鿿]'` 无命中。

Purpose:
- `template-library.tsx` 零中文，中文界面逐字不变。

Changes:
- `GROUP_TITLES` / `GROUP_EMPTY_TEXT` 改为**键表**，分组标题在渲染期取词；`aria-label` 与 `${title}列表` 由同一处计算出的标题派生。
- 卡片与菜单：菜单触发器与菜单容器的可访问名走函数键，模板名作参数；三个菜单项、`应用中…`、回退警告句进字典。
- 两个命名弹窗：标题、`inputLabel` 默认参数、空名报错、两个动作按钮走字典（`common.cancel` / `common.confirm`）。
- 删除确认：标题走函数键（中文照抄含弯引号），正文进字典，两个动作按钮同上。
- 弹窗外壳：`section` 与 `DialogContent` 的可访问名、`DialogTitle`、预览大小分组名、三个档位（aria 与文字同一键）、关闭按钮。
- `describeError` 的兜底句走 `template.error.unknown`（函数留在模块作用域，取词发生在调用时）。

Gate:
- 文件内 `rg '[\x{4e00}-\x{9fff}]'` 只剩注释以外为零（注释如为中文，一并改英文）。
- 中文界面下：分组标题与空态、卡片菜单、三个弹窗、预览大小与关闭按钮的文字与改动前逐字相同。
- 公共组件调用点只换 `label` 的取值来源，不新增/删除/改形态。

Notes:
- 档位文字与 `aria-label` 是同一句词的两个位置，用同一个键，不要拆成两条。
- 常量表只存键：字符表里出现任何中文字面量都说明取词时机错了。

### Phase 3：预览控制器接线

Status: done

Result:
- 出帧路径两条警告（API 版本不一致、编译失败）与失败路径两条前缀改为 `t(...)`；诊断串与换行仍由消息负责，调用点只传 `diagnostics` / `describeError` 的结果。
- `预览设备已丢失` 进字典（作者写的用户解释）；两条断言式内部 `Error`（`没有有效的暂停帧`、`预览会话已结束`）按计划保留中文。

Evidence: 该文件非测试代码只剩上述两条内部 `Error` 中文，为本计划登记的例外。

Purpose:
- `preview-controller.ts` 零中文，失败与警告的外壳按语言生成，详情保持原样。

Changes:
- 出帧路径的两条警告（API 版本不一致、编译失败）与失败路径的两条前缀（`预览失败：` / `预览不可用：`）走函数键；`预览设备已丢失` 走字典。
- 诊断串拼接与换行留在消息里；调用点只把 `diagnostics`、`describeError` 的结果当参数传。
- 两条断言式内部 `Error`（`没有有效的暂停帧`、`预览会话已结束`）保持中文不动。

Gate:
- 文件内非测试代码无中文字面量（两条内部 `Error` 是已登记的例外，需要在 Gate 里点名，不能靠肉眼放过）。
- 英文界面下失败行形如 `Preview failed: …`，详情部分可以是中文（运行时或内部串）；中文界面下逐字与现在相同。

Notes:
- 生成即定句，之后不再重取词：语言切换靠 reload，这里不需要订阅或失效机制。若将来引入运行期切换，这条是必须修改的锚点，写进 Deferred。
- `entry.warning` 与 `this.failure` 是数据，渲染期不要再取一次词，否则会出现「外壳重译、详情重译」两套时机。

### Phase 4：测试与自动验证

Status: done

Result:
- 既有用例未改一条即通过（中文值逐字照抄，按中文文本与可访问名选节点仍成立）。
- 新增一条英文用例 `英文界面下模板库按英文取词`：固定 `en-US` 后断言弹窗名与标题、预览大小分组与三个档位、关闭按钮、两个分组标题、卡片菜单与操作的可访问名、三项菜单文字、重命名弹窗标题与输入框名、删除确认标题与正文与两个按钮，`finally` 恢复 `zh-CN`。

Evidence: `src/template-library/template-library.test.tsx` 43 passed / 5 failed（5 条全部是「真实 WebGPU…」既有红基线）；`preview-controller.test.ts` 18 passed；`src/i18n` + `app-ui` + `app-boundaries` + `layer-dock` + `shader-editor-window` 合计 246 passed；`typecheck` 干净。

Notes:
- 英文档位 `Small` / `Medium` / `Large` 在模板库头部紧凑横排里尚未目视确认，留给人工走查——第一轮走查已确认放不下，见 Phase 6 的处置（改为可见 S / M / L）。

Purpose:
- 证明中文界面不变、英文界面成立。

Changes:
- 既有用例：不修改。中文值照抄原文，按中文文本与可访问名选节点仍成立；这一步本身就是「文案没变」的机器证据。
- 新增一条英文用例：`initLocale(null, ['en-US'])`，`finally` 恢复 `zh-CN`；断言分组标题与空态、卡片菜单的可访问名与三项动作、另存/重命名弹窗标题与必填报错、删除确认标题与正文、预览大小分组与三个档位、关闭按钮。
- 若英文用例需要预览状态，用已在测的控制器状态注入，不为测试给组件加开关。

Gate:
- `npm run typecheck --workspace=n1paper-app` 干净。
- `npx vitest run --project app-browser src/template-library` 通过；`app-ui`、`app-boundaries`、`layer-dock`、`shader-editor-window` 回归通过。
- 反向验证一次：临时删掉一条英文键，`typecheck` 报 TS2741 并点名缺的键，恢复后通过。

Notes:
- 真实渲染用例在本机是既有红，按基线判读；不要为了变绿去改这些用例。
- 英文变长后看一眼模板库头部（预览大小 + 三个档位 + 关闭按钮）的紧凑横排是否换行或挤压，撞到就记录，不在本阶段改布局。

### Phase 5：文档口径对齐

Status: done

Result:
- `docs/handoff/app-i18n.md` 的 4c 小节改为「系统模板名不译」并补理由（两份数据、卡片内混排、与侧栏同源效果名冲突、Shader 元数据属内容与参数名同口径）；阶段表 4c 一行标 ✅；状态段改为 4c 实现与自动验证已完成、待人工走查，并把 4c 实施方案加进链接列表。

Evidence: 同一文件内不再有「只做显示翻译」与「仍按原样显示」并存的矛盾。

Purpose:
- 把「系统模板名不译」和两类引号体例写进长期文档，避免阶段 5 与后来的读者按旧说法推。

Changes:
- `docs/handoff/app-i18n.md` 4c 小节：删掉「系统模板名只做显示翻译不迁移」，改为不译，并补一句理由（模板名与描述属 Shader 内容，与参数名同一口径，4b 已按此验收）；阶段表那一行不变（「不做：系统模板名迁移」仍然对）。
- 同一文件状态段：4c 完成后把「4c、4d 未开始」改成 4c 已完成并链到本文件。
- 本文件 Deferred 段落下两类引号体例，供阶段 5 直接沿用。

Gate:
- handoff 与 ADR、与 4b 的验收结论不再互相否定。

Notes:
- 不改 `docs/dev/guide.md` 与 ADR 正文：ADR 只在阶段全部完成后统一并结论（handoff 已写明）。

### Phase 6：人工走查

Status: awaiting-human

Result:
- 第一轮走查（2026-12-12）发现英文档位组放不下：36px 的选项盒里 `Medium` 的文字实测 40px，被裁掉 6px；`Small` / `Large` 恰好 34px，零余量。
- 处置按用户选择定为**短标签**：可见文字用 `S` / `M` / `L`（`template.preview.tier.short.*`），完整词保留在可访问名与 `title` 里（`template.preview.tier.*`）。CSS 回到固定 `36×28`，头部不换行、标题不被挤压，几何与中文界面一致。
- 曾试过的另一条（选项宽度跟文字 + 头部允许换行）已撤回：英文在 360px 下需要 340px 而内容区只有 326px，头部会变成两行。

Remaining:
- 用户复核英文界面档位组：三个选项显示 S / M / L，悬浮提示与读屏名是 Small / Medium / Large，头部仍单行。

Changes:
- 无代码改动；依据走查结果回到 Phase 1–3 修文案或布局。

Gate（英文界面）:

逐项清单（走查按这张表过，中英文各过一遍）：

| # | 位置与操作 | 英文界面应看到 | 中文界面应看到 | 判据 |
| --- | --- | --- | --- | --- |
| 1 | 图层侧栏的「打开模板库」按钮 | Open Template Library（4b 已验收，仅确认入口） | 打开模板库 | 入口文案不回归 |
| 2 | 打开模板库后的标题与关闭按钮 | Template Library / Close Template Library（读屏名） | 模板库 / 关闭模板库 | 标题不截断 |
| 3 | 头部档位组（本轮返工点） | 三个选项可见 S / M / L；悬浮提示与读屏名是 Small / Medium / Large（Preview size） | 小 / 中 / 大 | 头部仍单行，选项内文字不裁切；手机窄屏（约 360px）再看一次 |
| 4 | 两个分组标题（未保存模板时才有第三个） | My Templates / Built-in（有实验模板时 Experimental） | 我的模板 / 系统预置 / 实验功能 | 分组可折叠，标题不被截断 |
| 5 | 空态（删光用户模板后看 user 组；无实验模板时 experimental 组整组不出现） | No saved templates yet / No built-in templates | 尚未保存模板 / 暂无系统预置 | 只在对应分组为空时出现 |
| 6 | 卡片本身 | 模板名保持原文（系统模板仍是「水性笔」「网格纸」等中文名）；读屏名为 `Menu for {名字}` | 与现在逐字相同，读屏名为 `{名字} 的菜单` | 模板名不译，这是已定的内容边界 |
| 7 | 点开卡片菜单 | 菜单可访问名 `{名字} actions`；菜单头是 `Shader API n` 与源码里的中文名、中文描述 | 与现在逐字相同（`{名字} 操作`） | 菜单头的元数据属内容，仍是中文，这是预期 |
| 8 | 菜单三项 | Apply / Rename / Delete（Rename 与 Delete 只在用户模板上出现） | 应用 / 重命名 / 删除 | 系统模板只有 Apply |
| 9 | 应用模板时的状态行与回退警告 | Applying…；若该 Layer 编译失败则出现英文回退句 | 应用中… / 模板已应用，但目标 Layer 的 Shader 编译失败… | 状态行只在应用期间出现 |
| 10 | 用户模板 → Rename | Rename Template；输入框读屏名 Template name；清空后出现 Enter a template name.；Cancel / Confirm | 重命名模板 / 模板名称 / 请输入模板名称。 / 取消 / 确认 | 回车提交、Escape 关闭、焦点回到卡片 |
| 11 | Shader 编辑器 → 另存为模板 | Save as Template；其余同第 10 行 | 另存为模板 | 入口仍显示「另存为模板」（属 4d），弹窗标题属 4c |
| 12 | 用户模板 → Delete | 标题 `Delete {名字}?`（名字不加引号）；正文 This cannot be undone.；Cancel / Confirm | 标题「删除“{名字}”？」，正文 此操作无法撤销。 | 删除后焦点回到模板库，列表里该卡片消失 |
| 13 | 预览状态（需要 GPU，本机服务不可靠，能在真机看更好） | 生成中显示 Generating…；失败显示 Preview unavailable | 生成中… / 预览不可用 | 卡片上的状态文字不截断 |
| 14 | 预览失败行（同上，可能需要人为制造） | 形如 `Preview failed: <详情>`；详情可以是中文（运行时或内部串） | 与现在逐字相同 | 外壳英文、详情原样，这是已登记的边界 |
| 15 | 整体中文对照 | — | 以上所有位置逐字与迁移前相同 | 中文是本阶段的回归基线 |

不属于本阶段的两条已知边界：SDK 的两条中文 ABI 诊断、Shader 参数名与描述，英文界面下仍是中文。

Notes:
- 本机的模板库真实渲染用例本来就红，人工走查在用户的设备上做，不依赖本机 GPU。

## Cross-cutting Changes

- 字典：新增 39 条 `template.*`；复用 `common.cancel` / `common.confirm`；源表头不需要新约定（返回类型那条已存在）。
- 界面：`template-library/template-library.tsx`、`template-library/preview-controller.ts`。
- 测试：`src/template-library` 新增一条英文用例；既有用例零改动。
- 文档：`docs/handoff/app-i18n.md` 的 4c 小节与状态段。
- 更新说明：没有使用者可观察的中文变化；英文是新增能力，随整个多语言一起记，不单独记 changelog。

## Deferred / Out of Scope

- 系统模板名与用户模板名：不译、不迁移，按原样显示。
- 模板菜单头里的 name 与 description（源码扫描的 Shader 元数据）：内容，不译。
- 两条断言式内部 `Error`（`没有有效的暂停帧`、`预览会话已结束`）：作为详情保留中文，英文界面里会连同 `Preview failed:` 出现。
- `paper-list-panel` 的 `删除“{文稿名}”？`（阶段 5）：沿用本阶段的引号体例第一类，去引号 + ASCII 标点；`paper-list-panel.test.tsx` 有一条断言锁中文原文，届时随迁移一起改。
- `workspace-menu` 的输入确认（阶段 5）：体例第二类，保留弯引号；token 进字典并且**显示与比较同源**，比较建议放宽为 trim + 大小写不敏感（会改变「前导空格不放行」的现有行为，需同步改用例）。
- `Shader API {n}` 标识、运行时错误详情、`console.error` 的英文诊断：不译。
- 公共组件、布局、断点、字号、浮层几何：不碰；英文变长撞到溢出时只记录。
- 运行期切换语言（不 reload）：不在本轮方案内，若将来引入，Phase 3 的「生成即定句」是必须重做的锚点。

## Execution Notes

- 本 Plan 的目标文件就是本文件。执行 Agent 必须在完成任何阶段性任务后主动调用 `progress`，将实际结果与下一步原地登记到本 Implementation Plan；进入人工验收前登记 `awaiting-human`，人工验收结束后依据用户反馈再次调用 `progress` 更新状态。每次返回用户前，若有尚未登记的阶段性进展，必须先调用 `progress` 同步。用户也可以手动调用 `/progress`。无实质状态变化时不重复写入。不要求为进度登记中断连续执行或另开 Agent。
- 测试入口：`npx vitest run --project app-browser <路径>`，不要走 `npm test`（它的 `pretest` 会把 SDK dist 变成 debug，而本机站点直接指向这份 dist）。
- `typecheck` 用 `npm run typecheck --workspace=n1paper-app`；仓库没有 lint 脚本。
- 本机没有可靠 WebGPU：`template-library` 的真实渲染用例与 `workspace-canvas` 的读回用例是本机既有红，不当作回归。
- 迁移顺序固定为「字典 → 面板与弹窗 → 预览控制器 → 测试 → 文档 → 人工走查」：先补键再接线，接线期间中文值不变，因此每一步都可独立用 typecheck 与既有用例判读。
