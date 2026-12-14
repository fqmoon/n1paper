[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Implementation Plan：App 界面多语言 阶段 5（收尾）

## Goal

把剩下的界面面全部按读者语言显示：常驻外框、Paper 列表与工作区菜单、信息入口（应用菜单 + 操作说明 + 更新说明）、通知区、状态线与故障面。每段仍是一个完整的面：中文逐字不变，英文可走查。

阶段划分见同目录下的各阶段实施方案，决定见 [ADR：App 界面多语言](../adr/0025-app-localization.md)；本文是阶段 5 的实施方案，含准备段（口径与机制）的结论。

## Progress

- Current: Phase 6（收尾）文档与版本条目已完成，英文全量走查 awaiting-human
- Next: 跨段走查英文界面（菜单 → 面板 → 通知 → 故障），确认无残留中文后收尾结束

## Relevant Intent / Gate / Constraints

Gate（每段共通，段内另有增补）：

- 中文界面下逐字读起来与迁移前相同：键的中文值一律照抄原文，不借迁移改措辞。
- 段内非测试代码不再有界面中文字面量；例外按段登记，不译的只有内容、运行时详情与断言式内部 `Error`。
- 每句文案有键，中英两表同键同参；漏一条、参数不一致编译失败。
- 字典不进公共组件层；不改布局、断点、字号与浮层几何，除非英文变长真的撞到裁切（先量，量到再改，改了报告选择器与前后可容纳量）。
- 英文用词对齐 `docs/terminology/app.md`。

Constraints：

- 改 App 界面前读 [UI 组件接入规则](../../.agents/rules/ui-components.md) 与 [组件约定](../../packages/app/src/components/README.md)；公共组件契约在 4a 已上提完毕，阶段 5 不再动公共组件。
- 测试前读 [测试规则](../../.agents/rules/testing.md)。
- 源码改动只留工作区，不暂存、不提交。

## Current State

变化传播范围：**逐段局部，不走 `impact`**。每段只动自己路径上的文案、键表与用例；没有数据迁移、没有 public contract 变化；唯一的持久化影响是生成名格式（见 Technical Direction 的 D4），也是单点。四段之外的边界都已闭合：公共组件契约 4a 上提完毕、Shader API 文档随语言 4d 完成、`verify-dist` 不再需要改动。

界面中文残量（非测试代码的中文行，按段归位，合计 131 行）：

| 段 | 文件 | 行数 |
| --- | --- | --- |
| 5a | `toolbar/toolbar.tsx` 8、`toolbar/layer-rail.tsx` 7、`toolbar/width-control.tsx` 2、`sidebar/sidebar.tsx` 5、`paper-editor/layer-sidebar-toggle.tsx` 1 | 23 |
| 5b | `paper-list-panel/workspace-menu.tsx` 12、`paper-list-panel/paper-list-item-menu.tsx` 7、`paper-list-panel/paper-list-panel.tsx` 6、`paper-list-panel/paper-list-item.tsx` 1、`paper-workspace/use-paper-workspace.ts` 1 | 27 |
| 5c | `input-guide/input-guide-catalog.ts` 20、`sidebar/app-menu.tsx` 10、`release-notes/release-notes-panel.tsx` 8、`input-guide/input-guide-panel.tsx` 4 | 42 |
| 5d | `paper-editor/current-paper-editor.tsx` 15、`paper-editor/shader-parameter-recovery-notice.tsx` 9、`app-runtime.ts` 4 | 28 |
| 5e | `app.tsx` 6、`paper-status-panel.ts` 4、`app-error-boundary.tsx` 1 | 11 |

不属上面五段、也不属任何界面的中文（不迁）：

- `diagnostics/format.ts` 23、`input/canvas-input.ts` 5、`console-capture.ts` 2：诊断导出内容，口径见 D3。
- `templates/system-shader-templates.ts` 的模板名、`preview-controller.ts` 的两条断言式内部 `Error`：已登记的不译项。
- `settings/app-settings.ts`、`paper-editor/paper-canvas.tsx`、`boot.ts` 只有中文注释，不是文案。
- `settings/settings-dialog.tsx` 的 `中文` / `English`：语言自名，译了反而错位（源码注释已写明）。

五个会改变实施动作的现场事实：

- **`paper-editor/layer-sidebar-toggle.tsx:206` 是 4b 的漏项。** 展开/折叠的可访问名仍在文件里，而 4b 已宣布完成、且它的用例 `layer-sidebar-toggle.test.tsx:184/200/355` 至今按中文名断言。它属于 5a，不另开一段。
- **`current-paper-editor.tsx:286` 用 `[aria-label="画笔"]` 反查工具栏按钮。** 5a 一改工具栏的可访问名，这个选择在英文界面下就静默失效，而「中文逐字不变」的 Gate 测不出来。谁改标签谁负责消费者。
- **`sidebar/app-menu.tsx` 的 `APP_MENU_LABEL` 是模块顶层常量**，被 `sidebar.test.tsx` 与 `app-boundaries.test.tsx` 当选择器用（13 处）。取词必须发生在渲染期，常量形态不可能保留 —— 同 4d 的 `shaderApiHelpUrl` 教训。
- **`app-runtime.ts` 的四条没有归属。** 兜底错误句、两条自动保存跳过、一条加载失败，都是事件期产生、在通知区渲染，归 5d：5d 与 5e 的界线是「谁渲染」，不是「谁产生」。
- **`操作失败，发生未知错误` 已有三条实例**：`template.error.unknown`（4c）、`current-paper-editor.tsx:71`、`app-runtime.ts:43`。

## Technical Direction

总体路线：五段都是机械复制已通的取词路径（React 渲染期取词、非 React 在调用/事件时取词、数组值、随包文档跟随语言），**不新增机制层**。键族按「面」分，沿用 `layer.*` / `template.*` / `shader.*` / `param.*` 的粒度；共享整句进 `common.*`。

### D1 同句多键：按「整句 / 片段」分，不按条数

- **整句**且语义与面无关的，收到 `common.*`，已有调用点改指过去（纯键移动，值不变，用例零改）：`操作失败，发生未知错误` 提为 `common.errorUnknown`，删掉 `template.error.unknown`。
- **片段**不收敛：`X 说明`（`setting.` / `layer.` / `param.helpLabel` 三条）与「关闭 X 面板」（`settings.close`、`template.library.close`、`shader.window.close`、`param.color.close`）各自保留。片段的英文词序与冠词随名词走，收敛只省几行，代价是动两个已验收的面与它们的用例。阶段 5 新增的面按同一判据：先看已有键是不是整句，是整句就复用，是片段就自己写一条。
- **同一面内重复**一律复用一条键：5d 的五处通知关闭标签收成 `notice.dismiss`。
- 不因「字面相同」收敛。判据是语义与边界，不是文本相等。

### D2 列表拼接：交回各语言的消息函数，不引 `Intl.ListFormat`

两处顿号拼接（`current-paper-editor.tsx:448/454`）做成**接收数组的函数键**，连接方式写在各自的值里：中文 `、`，英文 `, ` 与末项 ` and `。已验证 `Intl.ListFormat` 不是 drop-in（中文会从 `A、B、C` 变成 `A、B和C`，`unit` 在中文下不给分隔符），直接换会改掉中文输出并打掉锁着它的用例。

推论：不建通用格式化入口（见 M1）。分隔符不进字典，它是消息体内的一部分，调用点只交出条目。

### D3 诊断导出：本轮不做，另开

ADR 0025 决定诊断导出固定英文、不随界面语言。现状相反：三个文件全中文，且三个用例锁着中文原文（`format.test.mjs`、`console-capture.test.mjs`、`app-diagnostics-archive.test.mjs`），其中 `input/canvas-input.ts` 的行内诊断还在输入热路径上。做它是**改写措辞**，不是迁移文案，与阶段 5 每段「中文逐字不变」的 Gate 相反；混进来会让「文案迁错」与「措辞改写」两类回归分不清，和 4a 单独成段的理由同源。

因此从阶段 5 摘出，登记在 Deferred。ADR 的结论不变，偏差明确记着，不假装已经符合。

### D4 生成名：按 ADR 0025 落地，不再是待定项

ADR 已定「自动生成的名称一律只含数字与分隔符、文稿名与模板默认名统一成紧凑时间戳、两处共用一处生成」。现状三点：

- 文稿默认名已符合：`paper-workspace.ts:70` 用 `formatLocalName` 产出 `20260101_1234`。
- 模板默认名仍是 `未命名 2026-01-01 12:34`（`current-paper-editor.tsx:74`）：改成同一紧凑格式，去掉「未命名」。
- 副本名仍是 `${source.name} 副本`（`use-paper-workspace.ts:214`）：改成 `${source.name} copy`（固定英文短词，不翻译、不带时间；用户 2026-12-13 定）。

共用一处生成：把 `formatLocalName` 从 `paper-workspace.ts` 提出来，文稿默认名与模板默认名都调它，不再各写一份 pad 逻辑（副本名不用它，用固定后缀）。使用者可观察，进 CHANGELOG 一条。落点在 5b（副本名）与 5d（模板默认名），格式口径在这里定死。

### M1 格式化入口：不补

阶段 5 范围里没有它会服务的调用点：唯一的数字格式化已在阶段 3 跟随 locale，诊断导出是固定英文（D3），列表拼接归消息函数（D2），5d 的两处计数在消息体内用 `Intl.PluralRules` 即可。等出现第二处独立的数字或日期格式化需求再抽，避免造一层没有消费者的机制。

### M2 `messages.en` 的「值不是中文」检查：已补

`packages/app/src/i18n/messages.test.ts` 新增一条用例，遍历英文表的字符串值与数组项，出现中日韩字符即失败。它替代不了类型系统（值抄错一个语言，类型仍然通过），是「英文表真的译过」的运行时半边。

已知覆盖缺口写进用例注释：函数值（184 条键里的 46 条）无法在不伪造参数的前提下调用，看不出来；这一部分靠每段 Gate 的 grep 与人工走查。

### M3 可访问名规则：已从方案文档移入长期规则

`.agents/rules/ui-components.md` 新增「文案与可访问名」一节，把 4b/4c/4d 三条先例抽成四条规则：可访问名进字典、不可译内容只作参数、布尔措辞写成一条函数键、可访问名不当跨组件选择器。规则原文见该文件，不在此重复。

## Phases

### Phase 0：准备（口径与机制）

Status: done

Purpose：把会回改已验收面的四条口径定下来，把每段 Gate 依赖的机制补齐，让后面五段可以机械执行。

Changes：
- 口径 D1–D4 与机制处置 M1–M3 写进本文的 Technical Direction。
- `packages/app/src/i18n/messages.test.ts` 新增「英文表无源语言残留」用例（M2）。
- `.agents/rules/ui-components.md` 新增「文案与可访问名」一节（M3）。
- `docs/handoff/app-i18n.md` 的状态段、阶段表 5 行与阶段 5 小节同步口径与三件现场事实。

Gate：
- `npm run typecheck --workspace=n1paper-app` 干净。
- 新增用例在字典改动后能失败（把一条英文值换成中文即红）。

Notes：
- 该用例的浏览器执行在 Phase 1 补齐：`i18n/messages` 5 passed（含新增一条）。开工前的等价核对（一次性 node 脚本，跑完即删）曾用同一谓词扫过英文表：184 条键、46 条函数值跳过、命中 0 条。
- M1 是「判断为不补」，不是遗漏：若 5d 出现第二处独立的格式化需求，回本文改这条。

### Phase 1：5a 常驻外框

Status: done（2026-12-13 人工验收通过）

Purpose：把常驻可见的外框整体按语言显示，并给后面各段定下图标按钮与带参可访问名的写法。

Changes：
- `toolbar/toolbar.tsx`、`toolbar/layer-rail.tsx`、`toolbar/width-control.tsx`、`sidebar/sidebar.tsx`、`paper-editor/layer-sidebar-toggle.tsx`（4b 漏项）全部进字典：新增 `toolbar.*` 7 条、`sidebar.*` 5 条、`layer.rail.*` 4 条、`layer.sidebar.toggle` 1 条。
- 图层身份复用 `layer.label` / `layer.labelDisabled`，图层栏不再自己拼「（已禁用）」；添加图层复用 `layer.add`。
- `layer-sidebar-toggle` 与 `sidebar.tsx` 的展开/折叠是**两个入口、两套措辞**：左侧栏是「收起侧栏 / 打开侧栏」，图层侧栏是「关闭图层侧栏 / 打开图层侧栏」，中文动词本就不同（收起 vs 关闭）。不收成一条函数键，各写一对。
- `current-paper-editor.tsx:286` 的画笔反查改为 `[role="toolbar"] [data-selection-item][data-value="draw"]`，不再读可访问名。
- `Link` / `Unlink` 保持既有英文：改它会让中文界面变化。

Gate：
- 段内非测试代码无界面中文字面量。
- 工具项的选择不依赖可访问名：英文界面下稳定选择仍取到画笔项；关闭编辑器后的焦点落点是同一条链上的下一站，第三站（画笔）的行为见 Notes。
- 工具栏、图层栏、侧栏外壳三处在英文下不裁切；`toolbar` 是一行定宽容器，已量。

Result：
- 英文界面人工走查通过：工具栏三个按钮与两个工具名、粗细控件提示、图层栏空态与禁用标记、侧栏外壳四个入口、图层侧栏拉片的两种措辞均正常（2026-12-13）。

Evidence：
- `npm run typecheck --workspace=n1paper-app` 干净；五个源文件无中日韩字符。
- 六个测试文件同轮 155 passed：`i18n/messages` 5、`toolbar` 35、`layer-rail` 36、`sidebar` 30、`layer-sidebar-toggle` 26、`app-boundaries` 23。
- 既有中文用例零改动即通过；每文件新增英文用例一条。`toolbar` 与 `sidebar` 两条在 360 宽下断言 `scrollWidth <= clientWidth`，实测不裁切，未动 CSS。

Remaining：无。

Notes：
- 「关闭后焦点落回画笔」收窄为「工具项按稳定值可选」：打开 Shader 编辑器会收起图层侧栏，关闭时焦点走的是链上第二站（Dock 拉片），第三站（画笔）只在 Dock 被卸载时发生，而那时编辑器也一并卸载。`app-boundaries` 新增用例固定了第二站与稳定选择器，第三站作为未覆盖路径登记。
- 本机没有 Chrome：浏览器用例通过外部 Playwright server 跑（`chromium.launchServer({ channel: 'chromium', headless: true, args: ['--enable-unsafe-webgpu'] })`，再用 `N1PAPER_PW_ENDPOINT` 交给 Vitest）。该 server 连过几轮后不再建页，表现为 iframe 初始化超时；每轮测试重启一次，与改动无关。
- 跑 `app-boundaries` 前需要 SDK 的 debug 产物（根 `npm test` 的 `pretest` 会做）：缺 `packages/sdk/dist/shader-api.zh.md` 时 `app.tsx` 的动态导入失败。
- `layer-sidebar-toggle.test.tsx:184/200/355`、`layer-dock.test.tsx:300/342` 按中文名断言，中文值照抄原文即零改动。
- 本段是全阶段的写法样板：双形态（可访问名 + 短 `title`）、带参可访问名、布尔措辞，都在这里定一次。

### Phase 2：5b Paper 列表与工作区菜单

Status: done（2026-12-14 人工验收通过）

Purpose：Paper 列表、条目菜单与工作区菜单整体按语言显示；顺带落地生成名口径。

Changes：
- `paper-list-panel/*` 四个文件（26）与 `use-paper-workspace.ts:214` 的副本名。
- 阶段 5 唯一的行为改动在这里，且是两条：清空工作区的确认 token（比较对象从字面量改为与提示同一键取词，因此英文界面要输入英文词；trim 与不可粘贴等既有行为不变），以及副本命名按 D4。
- 清空确认的引号体例按 4c 定的第二类：引用需照抄的字面量保留弯引号（中文 `请输入“清空工作区”以确认。` 照抄；英文用同一套引号体例）。
- Paper 名是用户内容，只作参数，不译。

Gate：
- 段内非测试代码无界面中文字面量；清空按钮的禁用条件与提示语同源（同一个键），不允许一处取词一处字面量。
- 中文界面下清空确认的三个元素（标题、正文、输入框名）与迁移前逐字相同。

Notes:
- `use-paper-workspace.test.tsx:1247` 的副本名断言随 D4 更新，是本段唯一登记的既有用例改动。
- `paper-list-panel.test.tsx` 用 28 行中文选择节点，中文值照抄原文即零改动。

Result:
- 五个源文件全部取词，段内非测试代码已无中文：`paper-list-panel.tsx`、`paper-list-item.tsx`、`paper-list-item-menu.tsx`、`workspace-menu.tsx`、`use-paper-workspace.ts`。新增键族 `paper.*`（9 条）与 `workspace.*`（10 条）。
- D1 在段内触发一次收敛，比 Cross-cutting 多出三条公共键：`common.rename`、`common.delete`、`common.irreversible`。判据是同句且语义不随面变——模板库的「重命名 / 删除 / 此操作无法撤销。」与 Paper 列表一字不差，模板库三处调用点改指过去（值不变，用例零改），删掉 `template.action.rename`、`template.action.delete`、`template.delete.description`。不收敛的反例同段可见：`paper.item.menuAria` 与 `template.card.menuAria` 都是「X 的菜单」，属片段，各自保留。
- 清空确认的提示句做成接 token 的函数键，token 另有一条键；正文引用、输入框规则与禁用条件同源，英文界面要打英文词（不再是字面量比较）。trim 与不可粘贴的既有行为未动。
- 副本命名落地 D4：`formatLocalName` 从 `paper-workspace.ts` 提到 `paper-workspace/local-name.ts`，文稿默认名（与 5d 的模板默认名）共用；副本名从 `源名 副本` 改为 `源名 copy`。后缀是代码里的固定英文短词，不进字典——它不参与本地化，因此也不触发「用哪种语言」的问题。ADR 0025 的生成名一段已同步改成这个口径（原文要求「只含数字与分隔符」）。

Evidence:
- `npm run typecheck --workspace=n1paper-app` 干净。
- 段内单项目用例：`paper-list-panel` 18、`use-paper-workspace` 34，同轮 52 passed（含新增两条英文用例）。模板库、`messages`、`paper-workspace` 一并跑过：134 passed，5 红全在 `template-library.test.tsx` 的真实渲染用例（canvas 宽 168/252/336 拿到 0/1、像素读回全 0）。
- 全量 `app-browser`：95 文件 1595 条，46 failed / 1549 passed，红的 10 个文件与既有 GPU 基线逐条对应；新跑出的唯一非 GPU 红已修（见 Notes）。

Remaining:
- 无。

验收：
- 2026-12-14 本机站点重建后用户走查通过。副本名按用户口述定为「原名 + copy」而非紧凑时间戳，ADR 0025 的生成名一段已同步改（原文要求「只含数字与分隔符」），改动面见 D4 与本段 Result。

Notes（执行期新增）：
- **5a 的英文用例在 5b 后失效过一次**：`app-boundaries` 的 `renderReadyApp` 用 `[aria-label$="的菜单"]` 数 24 条列表条目当「就绪」信号，走进英文渲染时该后缀已被迁走，等待直接超时。已改为按 `[data-paper-id]` 计数（列表条目本就带稳定标识），与 5a 定下的「选择不依赖可访问名」同一条规则。这是 Cross-cutting 里「只有两处测试必改」之外的第二处，属于消费者归属，不是新口径。
- 模板库的 5 条红不是本段引入：它们跑真实渲染与读回，与本机 GPU 基线同因；本段只动了模板库的三个标签键。

### Phase 3：5c 信息入口

Status: done（2026-12-14 人工验收通过）

Purpose：应用菜单、操作说明与更新说明三者同步按语言显示，避免「英文菜单点开中文面板」。

Changes：
- `sidebar/app-menu.tsx`（10）、`input-guide/input-guide-catalog.ts`（20）、`input-guide/input-guide-panel.tsx`（4）、`release-notes/release-notes-panel.tsx`（8）。
- 菜单项「版本说明」「操作说明」与两个面板的标题**取同一条键**（设置项名称的先例）；面板的关闭名与正文区名各自成句，按 D1 不做 `关闭{标题}` 模板。
- `APP_MENU_LABEL` 由模块顶层常量改为渲染期取词；按它选节点的 13 处测试改用稳定选择或取值函数。
- 操作说明的词表（`鼠标左键`、`单指拖动`、`鼠标滚轮` 等）进字典；`⌘` / `Ctrl` 与 `+` 连接符不译。
- 更新说明只迁外壳：标题、关闭名、正文区名、空态、`之前用的是 {版本}`、`查看全部更新记录`。正文仍是同一份中文，不写两份（ADR 排除项）。

Gate：
- 菜单项与面板标题在中文与英文下都逐字相同（既有断言锁着它们同源）。
- 词表在 360 宽下两列布局不破；英文键名变长先量后改。

Notes：
- 模块顶层不能取词是 4d 已经踩过的坑，本段是第二次；`APP_MENU_LABEL` 的形态由它决定。
- `input-guide-catalog.ts` 是三段里唯一带数据结构的文件：`name` 与 `keys` 都是文案，`setting.name` 是指向设置项名称的键引用，不是文案。

Result:
- 三个面全部取词：应用菜单（含项目地址外链）、操作说明两列词表、版本说明外壳。新增键族 `appMenu.*`（6）、`inputGuide.*`（2）、`guide.intent.*`（6）、`guide.input.*`（12）、`releaseNotes.*`（5）。
- 菜单项与面板标题共享一条键（`appMenu.releaseNotes` / `appMenu.inputGuide`），关闭名与正文区名各写成句（`inputGuide.close` / `inputGuide.body`、`releaseNotes.close` / `releaseNotes.body`），没有 `关闭{标题}` 模板。
- `APP_MENU_LABEL` 与另两份标题常量一同删除，取词改在渲染期；两处测试文件的选择器改成稳定类名 `.sidebar-header-menu`（与 5a 的英文用例同一种，不是可访问名）。
- **操作说明的词表从字符串数组改成带类型的 token 数组**：`{ message }` 走字典，`{ text }` 是键帽（`Z` / `Shift` / `⌘` / `Ctrl`），由目录声明哪一种是哪一种，面板不猜。意图名也从字面量改成键。这是本段唯一的结构改动。

Evidence:
- `npm run typecheck --workspace=n1paper-app` 干净；段内四个源文件的非注释中文为零。
- `sidebar` 31、`app-boundaries` 23、`input-guide-panel` 7、`release-notes` 共 101 条：首轮 1 红是自己新写用例的断言写错（对数组用了字符串的匹配），改完 101 passed。
- 全量 `app-browser`：95 文件 1597 条，46 failed / 1551 passed，红的 10 个文件与基线逐条一致（新增 2 条是本段的英文用例）。
- App 已重建并上线，本机站点 200，首页与 `dist/index.html` 一致。

Remaining:
- 无。

验收：
- 2026-12-14 站点重建后用户走查通过（顶栏应用菜单三项、操作说明两列词表、版本说明外壳）。

Notes（执行期新增）：
- 既有中文断言的改动集中在两处，都在预期内：`input-guide-panel.test.tsx` 因目录变成 token 而要改（断言从 `intent.name` 改为 `t(intent.name)`，词形检查改为 `tokenText`），以及该文件的英文用例原本按中文标题选弹窗（原本面板标题不随语言走），现已改为按 role 选。版本说明与侧栏的既有中文用例零改动。

### Phase 4：5d 通知区

Status: done（2026-12-14 人工验收通过）

Purpose：六条通知、参数恢复提示与运行时错误文案整体按语言显示，含两处计数与两处列表。

Changes：
- `current-paper-editor.tsx` 的通知切片（`shaderConfirmation` 之外的通知区标签、四条 Notice、两处列表、兜底错误句、模板版本不兼容提示）、`shader-parameter-recovery-notice.tsx`（9）、`app-runtime.ts`（4）。
- 五处通知关闭标签收成 `notice.dismiss`；`操作失败，发生未知错误` 改指 `common.errorUnknown`（D1）。
- 参数恢复提示的两个计数各自选择词形：图层数与项数在英文里的单复数可能不同，两条函数键内各自 `Intl.PluralRules`，中文值照抄原文，不因引入词形而改中文。
- 两处顿号列表按 D2 做成接收数组的函数键。
- 模板默认名按 D4 改成紧凑时间戳并复用共享生成函数。
- `Layer N`、`Shader API v{n}` 这类由内容派生的标识不译；宿主错误串（`deviceLostSaveState.message`、`warning.message`）是运行时详情，作参数。

Gate：
- 段内非测试代码无界面中文字面量，登记的例外只有 `:307` 的断言式内部 `Error`（它会以中文出现在英文界面的失败行里，属详情）。
- 中文界面下四条通知、参数恢复提示与模板版本不兼容提示的文字与迁移前逐字相同。

Notes：
- 与 5e 分开的理由见 handoff：跨的边界不同，混在一起出错时无法定位层，走查也要造两种状态。
- 英文通知普遍更长，通知区在窄视口下先量再改。

Result:
- 三个源文件全部取词：`current-paper-editor.tsx` 的通知切片、`shader-parameter-recovery-notice.tsx`、`app-runtime.ts`。新增 `notice.*` 键族 27 条与 `paper.loadFailure.*` 2 条、`template.warning.incompatible`，并把 `操作失败，发生未知错误` 提为 `common.errorUnknown`（删掉 `template.error.unknown`，三处调用点改指过去）。
- 五处通知的关闭名收成 `notice.dismiss`，各自的「关闭什么」另有一条键；正文区名、两个计数、两个列表、详情展开与参数恢复的四组动作/原因全进字典。
- 两个顿号列表按 D2 做成收数组的键：调用点交出已完成条目的数组，分隔符写在值里（中文 `、`，英文 `, ` 与末项 ` and `）。
- 参数恢复的两个计数在英文值内各自用 `Intl.PluralRules`，中文值照抄原文，词形没有回流到调用点。
- 模板默认名按 D4 改成紧凑时间戳，复用 `paper-workspace/local-name.ts` 的同一处生成，`未命名` 前缀随之消失。
- 参数恢复条目仍保留两个强调元素（动作与参数名），只把标点（参数名后的冒号、SDK 详情的括号）交给字典——扁平化成一条消息会丢掉加粗。

Evidence:
- `npm run typecheck --workspace=n1paper-app` 干净；三个源文件的非注释中文为零，仅剩登记的断言式内部 `Error`（`current-paper-editor.tsx:310`）。
- 新增 `shader-parameter-recovery-notice.test.tsx`（3 条：英文词形、单数、列表分隔），单跑 3 passed。
- `app-ui`、`template-library`、`app-boundaries` 一轮：177 passed，5 红全在模板库真实渲染用例（canvas 宽 168 拿到 1、读回全 0），与既有基线同因。
- 全量 `app-browser`：96 文件 1600 条，46 failed / 1554 passed，红的 10 个文件与基线逐条一致。

Remaining:
- 无。

验收：
- 2026-12-14 用户验收通过。走查覆盖英文界面下的通知区与参数恢复提示；仅开发构建才能造出的两个故障态（加载失败覆盖、设备丢失页的两条自动保存跳过）以 `app-ui` 的自动化断言为准。

Notes（执行期新增）：
- 既有中文用例零改动即全过：`app-ui` 锁着这些句子的原文与可访问名，中文值照抄就通。

### Phase 5：5e 状态线与故障面

Status: done（2026-12-14 人工验收通过）

Purpose：状态行与两个整页故障面按语言显示；这是最后一块渲染期文案。

Changes：
- `paper-status-panel.ts`（4）：正在保存/已保存、正在加载/已加载、联动开关的两条提示。
- `app.tsx`（6）：设备丢失页的三句（含自动保存三种状态）与工作区加载行。
- `app-error-boundary.tsx`（1）：错误边界的「请刷新页面后重试」。

Gate：
- 三处无界面中文字面量；错误边界在英文下仍能捕获并渲染（它的取词路径不许依赖渲染期之外的上下文）。
- 中文逐字不变。

Notes：
- 错误边界是「渲染已经失败」时的取词：只能读已解析的语言，不能读组件状态，这是它与其余段唯一的写法差异。
- 两个整页故障面英文更长，窄屏先量后改。

Result:
- 三处全部取词：`paper-status-panel.ts` 的状态表与联动提示、`app.tsx` 的设备丢失页四句与工作区加载行、`app-error-boundary.tsx` 的退出口。新增 `status.*`（6）、`deviceLost.*`（5）、`workspace.loading`、`appFailure.retry`。
- 状态表改成键表（不是句子表）：模块加载早于语言解析，存句子等于在导入时取词；`t()` 改在事件到达时调，这是它作为 DOM 呈现器的必然形状。
- 错误边界直接调 `t()`：只读已解析的语言，不依赖组件状态，所以渲染失败时仍能按当前语言出退出口。
- `deviceLostSaveState.message` 仍作参数：那两句已经在 5d 进字典，这里只包了「自动保存失败：{detail}」的外层。

Evidence:
- `npm run typecheck --workspace=n1paper-app` 干净；三处非注释中文为零（`app-error-boundary.tsx` 只剩 `describeBootError` 的运行时详情）。
- `paper-status-panel`、`app-error-boundary`、`app-ui` 一轮 92 passed（含新增两条英文用例）。
- 全量 `app-browser`：96 文件 1602 条，46 failed / 1556 passed，红的 10 个文件与基线逐条一致。

Remaining:
- 无。

验收：
- 2026-12-14 用户验收通过（状态行、联动提示、设备丢失页、工作区加载行；渲染失败页的英文由新增用例锁住）。

### Phase 6：收尾

Status: awaiting-human（文档与版本条目已完成；英文全量走查待人工）

Purpose：把长期结论归位，删掉脚手架。

Changes：
- 全量英文走查：按段各自已约人工验收，这里只补跨段的一次通看（菜单 → 面板 → 通知 → 故障）。
- CHANGELOG 两条：多语言能力本身；生成名格式统一（使用者可观察）。
- 长期结论并进 ADR 0025 后删掉 handoff：状态改「已实现」，把「三个面各有各的取词」「同句收敛的判据」「列表与词形归消息体内」并入决定段；校准「公共层三处自有文案」为四处（4a 实际做的事）。
- `docs/dev/guide.md` 的 ADR 索引补 0025 一行。

Gate：
- 英文界面走查覆盖全部五段的面，未发现残留中文（模板元数据、诊断原文与已登记例外除外）。
- ADR 0025 与最终实现一致；handoff 已删除，索引无死链。

Result:
- ADR 0025：状态改「已实现于 App 0.52.0」；「公共层三处自有文案」校准为四处并补上提半径（12 个业务调用点）；新增「同一句话只写一条键」一节（判据是整句 / 片段，不是字面相同）；「三个面各有各的取词」补上取词时机（React 渲染期、非 React 事件期、错误边界只读已解析的语言）；列表连接符与数词词形写进消息体内，并明说不建通用格式化入口；「相关记录」改成各阶段实施方案，handoff 原文留 git 取回锚点。
- CHANGELOG：`packages/app/CHANGELOG.md` 加 `## 0.52.0 (2026-12-14)`，两条（界面支持英文；生成名统一，含模板默认名与副本名）。版本随之 bump 到 0.52.0（`packages/app/package.json` 与 `package-lock.json` 各一处），`npm run verify:changelog` 输出 `changelog ok: n1paper-app@0.52.0, n1paper@0.50.1`。
- handoff 已删（`docs/handoff/app-i18n.md`）。八处 Markdown 链接改指 ADR 0025 与同目录实施方案：`app-i18n-phase1/2/3/4a/5.md` 五处、ADR 两处（状态段与相关记录）；现在 `rg '\.\./handoff/app-i18n\.md'` 零命中。正文里以路径形式提到 handoff 的几处保留原样，它们是当时的执行记录，不是链接。
- `docs/dev/guide.md` 的 ADR 索引不必再动：0025 那一行在 `96376fc` 建 ADR 时已补，计划里「索引缺一行」是过期待办。
- `docs/hardening/release-and-changelog-followups.md` 的「现为 0.51.0」改为 0.52.0，与本版号对齐。

Evidence:
- 非测试源码的中文清点：`packages/app/src` 里带中文的文件只剩系统模板名（内容）、内部断言式 `Error`（4b/4c 已登记）、诊断导出三个文件（D3 另开）、以及语言选项标签（`中文` / `English` 各自写自己的语言，属刻意不译）。
- `npm run verify:changelog` 通过（见上）。
- 死链扫描：`rg '\.\./handoff/app-i18n\.md' -g '*.md'` 零命中。

Remaining:
- 英文全量走查：按段各已约过，这里只补跨段一次通看（菜单 → 面板 → 通知 → 故障）。本机没有可靠 WebGPU，完整 App 多数尝试落在启动失败页，所以这一项只能人工在能起渲染的设备上做。这条 Gate 因此**没有真正核对过**，与另外两件遗留项一起记在 [`docs/handoff/app-i18n-followups.md`](../handoff/app-i18n-followups.md)。

Notes：
- 删 handoff 是这套脚手架的预定终点：计划留着会和新实现打架。

## Cross-cutting Changes

- **字典**：新建 `common.errorUnknown` 与 `notice.dismiss`；两处列表函数键；5c 三条标题同源键（版本说明、操作说明各一条被菜单与面板共用）。删除 `template.error.unknown` 一处。
- **测试**：受影响且必须改的有三处——5b 的副本名断言（D4）、5b 修正的 `app-boundaries` 就绪信号（原来按可访问名数条目）、5c 的 `APP_MENU_LABEL` 相关选择器（13 处）。其余各段靠「中文值照抄原文」保持既有用例零改动，每段另加英文用例。
- **文档**：handoff 状态随各段推进；ADR 0025 与 `docs/dev/guide.md` 索引在 Phase 6 一次改完；CHANGELOG 两条。
- **公共组件**：不改。4a 的契约（文案由业务传入）在本阶段继续作为前提。
- **构建**：`verify-dist` 不改（4d 已按语言断言）。

## Deferred / Out of Scope

- **诊断导出改写**（D3）：`diagnostics/format.ts`、`input/canvas-input.ts` 的诊断行、`console-capture.ts` 与锁中文的三个用例。另开任务，不随阶段 5。
- 模板元数据（模板名、参数名与描述）与 Shader 源码里的中文注释：内容，不译。
- 更新说明的正文本体：不写两份。
- 布局与断点：只在英文变长真正撞到裁切时做最小处置。
- 公共组件：契约 4a 已上提完毕，本阶段不再动。
- 繁体中文、第三种语言、「英文界面无残留中文」的自动检查脚本：非目标（ADR 已写）。
- ADR 0025 的状态段与「三处」的措辞：留给 Phase 6 一次改完，准备段不动。

## Execution Notes

- 本 Plan 的目标文件就是本文件。执行 Agent 必须在完成任何阶段性任务后主动调用 `progress`，将实际结果与下一步原地登记到本 Implementation Plan；进入人工验收前登记 `awaiting-human`，人工验收结束后依据用户反馈再次调用 `progress` 更新状态。每次返回用户前，若有尚未登记的阶段性进展，必须先调用 `progress` 同步。用户也可以手动调用 `/progress`。无实质状态变化时不重复写入。不要求为进度登记中断连续执行或另开 Agent。
- 每段收尾三件事：`npm run typecheck --workspace=n1paper-app` 干净；段内路径的单项目用例；一次全量并归因新增失败。工作区不暂存不提交，无法靠每段一个提交分界。
- 测试入口：`npx vitest run --project app-browser <路径>`，不要走 `npm test`（它的 `pretest` 会把 SDK dist 变成 debug，而本机站点直接指向这份 dist）。
- 本机没有可靠 WebGPU：渲染类用例与 `webgpu-capability` 是既有红基线，不当作回归。
- 仓库没有 lint 脚本。
- 人工走查按段约，不攒到最后。
