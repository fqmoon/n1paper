[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Implementation Plan：App 界面多语言 阶段 4d（Shader 编辑器）

## Goal

让 Shader 编辑器整面按读者语言显示：编辑窗（状态行、警告与诊断、页签与关闭、页脚动作）、不透明度控件、参数面板（含侧栏复用的那半）、覆盖/丢弃未应用更改的两条确认弹窗。同时把「Shader API 帮助链接跟随界面语言」提前到本阶段完成。

## Progress

- Current: 4d 完成（Phase 1–5 全部 done）
- Next: 阶段 5 开工前先落 `docs/progress/app-i18n-phase5.md`

## Relevant Intent / Gate / Constraints

Gate：

- 中文界面下逐字读起来与迁移前相同：键的中文值一律照抄原文，不借迁移改措辞。
- `shader-editor/*` 与 `shared/shader-parameters/*` 的非测试代码里不再有中文字面量。已登记的例外只有标记，不译：诊断行首的 `Shader ABI runtime`、`warning.message` 与 `diagnostic.message` 这类运行时详情。
- `paper-editor/current-paper-editor.tsx` **不按文件判**：本阶段只要求 `shaderConfirmation` 那一个弹窗（标题、描述、两个动作按钮）无中文，同文件其余中文留在阶段 5，清单见 Current State。
- 帮助链接在两种语言下各自打开对应语言的文档；产物里每种语言恰好一份 Shader API 文档，且各自与 SDK 的同名文件逐字相同。
- 若为容纳更长译文动了 CSS：改动必须是最小改动，并在 Progress 里报告「改了哪个选择器、改前的可容纳量与实际需要量、改后值」，不许只写「调了一下」。

Constraints：

- 改 App 界面前读 [UI 组件接入规则](../../.agents/rules/ui-components.md) 与 [组件约定](../../packages/app/src/components/README.md)。公共组件的契约在 4a 已经上提完毕，本阶段不再动公共组件。
- 测试前读 [测试规则](../../.agents/rules/testing.md)。
- 源码改动只留工作区，不暂存、不提交。
- 不预设布局改动：先量，量到裁切再改，改后必须报告。

## Current State

变化传播范围：**明显局部**，不走 `impact`。传播到的只有三类——`shader-editor/*` 与 `shared/shader-parameters/*` 的文案、`current-paper-editor.tsx` 的一个弹窗、以及帮助链接背后的一份资源选择与一条构建断言。没有数据迁移、没有持久化路径、没有公共组件契约变化（4a 已上提完毕）。两个需要确认的结构点已现场核过：`shader-params-panel.tsx` 是侧栏与编辑器共用的同一个面；`verify-dist` 的「恰好一份」会在帮助链接分语言后立刻失败。

- 中文面：`shader-editor-window.tsx` 28 行、`shader-editor-opacity-control.tsx` 5 行、`shader-editor-parameters.tsx` 2 行、`shared/shader-parameters/shader-params-panel.tsx` 11 行，加 `current-paper-editor.tsx` 的 `shaderConfirmation` 一处（4 行）与 `shader-editor-session.ts` 的 1 行。
- **`shader-params-panel.tsx` 是共享面**：侧栏（4b 已验收）与编辑器各消费一次，所以它的文案进字典会让侧栏的参数区跟着变；这是同一个面的两处渲染，不是越界。
- **不可达的丢弃草稿句**（2026-12-13 用户决定删除）：`shader-editor-session.ts:89` 的 `'WGSL 草稿尚未应用，确定丢弃并继续吗？'` 在产品里不可达 —— `app.tsx:53` 用空 options 建 session，脏草稿关闭走的是 `current-paper-editor.tsx:399-403` 的 `shaderConfirmation`。处置是把 `confirmDiscard?(message: string)` 改成无参 `confirmDiscard?(): boolean`，一并删掉那条文案；`shader-editor-session.test.ts` 只断言调用次数，零改动。
- **`current-paper-editor.tsx` 的切片**：本阶段只迁 `shaderConfirmation`（`:506-511`）的标题、描述与两个按钮（按钮复用 `common.cancel` / `common.confirm`）。同文件留给阶段 5 的中文：`:424-425` 的加载失败、`:426` 通知区名、`:431/439/444/450` 四条 Notice 的关闭标签与正文、`:447/453` 两处顿号拼接、`:70` 的兜底错误句、`:75` 的未命名文稿名、`:285` 选「画笔」按钮的选择器、`:306` 内部 Error、`:363` 版本不兼容提示。
- **「应用失败」现在会重复一次**：`describeApplyError` 无消息时返回 `应用失败，发生未知错误`（`:55`），而状态行是 `应用失败：{detail}`（`:182`），两处拼起来读作「应用失败：应用失败，发生未知错误」。本阶段照抄两处原文，不改措辞，这条重复作为已知问题留给措辞决定。
- **模块顶层不能取词或选语言**：`shaderApiHelpUrl` 现在是模块顶层 `import ... 'n1paper/shader-api.zh.md?url&no-inline'`（`:16`），语言要等 `initLocale()` 才定。取值必须发生在渲染期，同 4c 的键表教训。
- **`verify-dist.mjs:33-40` 会先红**：它断言产物里 `shader-api*` 恰好一份、且逐字等于 SDK 的 `shader-api.zh.md`。帮助链接一旦按语言各引一份，这条立刻失败。SDK 侧两份文档早就都发了（`packages/sdk/dist/shader-api.md` 与 `.zh.md`，package exports 也都有），App 侧不需要新的产物。
- 既有用例大量按中文选节点：`shader-editor-window.test.tsx` 44 行、`shader-params-panel.test.tsx` 36 行（含 `[aria-label$="说明"]` 这种后缀选择器）、`app-ui.test.tsx` 157 行、`app-boundaries.test.tsx` 45 行。「中文值照抄原文」是它们零改动的唯一前提。
- 帮助链接的现有断言（`shader-editor-window.test.tsx:323-345`）会 `fetch` 链接并逐字比对中文文档。中文界面下结论不变；英文用例只断言文件名，不去 fetch 整篇。
- 本机没有可靠 WebGPU：渲染类用例与 `webgpu-capability` 是既有红基线，不当作回归。

## Technical Direction

- 两个键族按「所描述的东西」分，不按文件分：`shader.*` 给编辑窗、不透明度控件与编辑器侧参数接线（状态、警告、诊断、页脚动作、两条确认弹窗）；`param.*` 给参数面板本身（帮助浮层名、数字与颜色控件的提示、空态、分组名、无效值）。参数面板是共享面，用它自己的族，编辑窗引用 `param.empty` 是可以接受的跨界，因为两者描述的是同一件事。
- 带不可译内容的句子一律做成函数键，内容作参数：状态行的失败句、诊断位置、警告行号、颜色控件那七处「名字 + 后缀」、不透明度的百分比。调用点只提供内容，标点与语序归消息。
- 条件决定措辞的消息显式标注返回 `string`（源表头已有约定），否则推断出中文字面量联合、译文无法赋值。
- 诊断位置做成一条函数键：无行号时返回 `Shader ABI runtime`（原样，不译），有行号时 `第 {n} 行[，第 {m} 列]：`。冒号归消息，不在调用点拼。
- 不译清单：`Shader Editor` 标题、`WGSL`、`HEX`、`Shader API`、`Layer`、`Brush Material`、`Shader ABI runtime`、诊断与警告的 `message`、参数名与描述、`console` 诊断。
- 帮助链接：在一个独立模块里同时 `import` 两份文档的 URL，导出 `shaderApiHelpUrl()`，内部按 `currentLocale()` 返回。渲染期调用，不在模块顶层调用。构建检查从「恰好一份」改成「每种语言恰好一份、各自与 SDK 同名文件逐字相同、两份都被 JS 引用」，这不是放宽而是换成更准的断言（ADR 0025 已是这个口径）。
- 溢出：先写一条在 360×800 下量页脚与页头 `scrollWidth` / `clientWidth` 的用例，量到裁切再动 CSS。预案按 4c 的先例：优先让容器容纳（换行、压缩状态行占比），其次可见文字用短标签、完整词留在 `aria-label` 与 `title`。任何 CSS 改动都要按 Gate 的口径报告。

## Phases

### Phase 1：字典两表补 shader / param 键族，删掉不可达的丢弃草稿句

Status: done

Result:
- 中英两表各加 31 条 `shader.*` 与 12 条 `param.*`；`shader-editor-session.ts` 的 `confirmDiscard?(message: string)` 改成无参、删掉那句中文字面量，`requestClose` 行为不变。
- 与计划的三处偏差：`shader.parameters.failed` 落在 `shader-editor-parameters.tsx`（计划表里挂在 window 下的同类键没问题，但 `参数修改失败` 只有这一处）；`param.unavailable` 的两处锚点是 `shader-editor-window.tsx` 与 `shader-editor-parameters.tsx`，不是面板本身；`session.test.ts` 的 mock 类型随签名改了一行（计划说零改动，实际仅此一处类型声明）。

Evidence: `typecheck` 干净。

Purpose:

- 先把这一面的词定下来，后面几步只做接线；顺便把 session 里那句不可达文案删掉。

Changes:

- `shader-editor-session.ts`：`confirmDiscard?(message: string)` 改无参，删掉 `:89` 的中文字面量；`requestClose` 的判定不变（无策略时仍然拒绝）。
- `src/i18n/messages.ts` 与 `messages.en.ts` 各加下表键，中文值逐字照抄。

| 键 | 中文值 | 锚点 |
| --- | --- | --- |
| `shader.apply.unknownError` | 应用失败，发生未知错误 | `shader-editor-window.tsx:55` |
| `shader.apply.failed` | (detail) => `应用失败：${detail}` | `:182` |
| `shader.status.applying` | 正在应用… | `:184` |
| `shader.status.dirtyFallback` | 当前已应用版本正在使用默认渲染；有未应用更改 | `:186` |
| `shader.status.dirty` | 有未应用更改 | `:188` |
| `shader.status.fallback` | 已应用，但正在使用默认渲染 | `:190` |
| `shader.status.applied` | 已应用 | `:191` |
| `shader.window.close` | 关闭 Shader Editor | `:232` |
| `shader.pane.code` | 代码 | `:243` |
| `shader.help.link` | Shader API 帮助（在新标签页打开） | `:251-252` |
| `shader.draft.label` | WGSL 草稿 | `:257` |
| `shader.warnings.region` | Shader 参数警告 | `:273` |
| `shader.warnings.unknown.title` | 已应用的 Shader 有未知参数 | `:276` |
| `shader.warnings.unknown.body` | 这些参数已忽略，其余声明仍正常处理。 | `:277` |
| `shader.warnings.unknown.line` | (line, message) => `第 ${line} 行：${message}` | `:280` |
| `shader.warnings.compile.title` | 已应用，但 Shader 编译失败 | `:289` |
| `shader.warnings.compile.body` | Layer 正使用默认渲染。请修正 WGSL 后再次应用。 | `:290` |
| `shader.diagnostics.region` | Shader 编译诊断 | `:292` |
| `shader.diagnostics.where` | (line, column) => 有行号 `第 ${line} 行[，第 ${column} 列]：`，无行号 `Shader ABI runtime` | `:295` |
| `shader.pane.parameters` | 参数 | `:313` |
| `shader.parameters.stale` | 参数对应已应用版本，应用草稿后更新参数声明 | `:318` |
| `shader.footer.saveTemplate` | 另存为模板 | `:363` |
| `shader.footer.saveTemplateUnavailable` | 需要由当前 Brush Material 提供 Shader API version | `:360` |
| `shader.footer.apply` | 应用 | `:373` |
| `shader.footer.applying` | 应用中… | `:373` |
| `shader.parameters.failed` | (detail) => `参数修改失败：${detail}` | `shader-editor-parameters.tsx:113` |
| `shader.opacity.hold` | 按住查看画布 | `shader-editor-opacity-control.tsx:150` |
| `shader.opacity.holdTitle` | (percent) => `按住查看画布，松手恢复到 ${percent}%` | `:151` |
| `shader.opacity.dragHint` | (min) => `向左拖入空槽临时查看，松手回到 ${min}%` | `:174` |
| `shader.opacity.label` | 不透明度 | `:183` |
| `shader.opacity.peekValue` | (percent) => `正在查看画布，松手恢复到 ${percent}%` | `:192` |
| `shader.confirm.overwrite.title` | 覆盖未应用的 Shader 更改？ | `current-paper-editor.tsx:506` |
| `shader.confirm.overwrite.body` | 应用模板将覆盖当前 Shader Editor 的未应用更改。 | `:507` |
| `shader.confirm.discard.title` | 丢弃未应用的 Shader 更改？ | `:506` |
| `shader.confirm.discard.body` | 关闭 Shader Editor 将丢弃尚未应用的 WGSL 草稿。 | `:507` |
| `param.helpLabel` | (name) => `${name}说明` | `shader-params-panel.tsx:113` |
| `param.numeric.editTitle` | 输入数字，Enter 确认，Escape 取消 | `:157` |
| `param.numeric.readTitle` | (valueText) => `${valueText}（左右拖动调整，滚轮或方向键微调，双击编辑）` | `:158` |
| `param.color.edit` | (name) => `编辑 ${name}` | `:191` |
| `param.color.current` | (value) => `当前颜色 ${value}` | `:191-192`（aria-description 与隐藏 span 同一句） |
| `param.color.popover` | (name) => `${name} 颜色面板` | `:198` |
| `param.color.close` | (name) => `关闭 ${name} 颜色面板` | `:201` |
| `param.color.group` | (name) => `${name} 颜色控件` | `:203` |
| `param.color.hex` | (name) => `${name} HEX` | `:211` |
| `param.empty` | 此 Shader 没有可调参数 | `shader-params-panel.tsx:234`、`shader-editor-window.tsx:323` |
| `param.group.label` | Shader 参数 | `shader-params-panel.tsx:236` |
| `param.invalid` | 参数值不可用 | `:244` |
| `param.unavailable` | 当前图层的参数不可用 | `shader-params-panel.tsx` 消费者处 `shader-editor-window.tsx:119`、`shader-editor-parameters.tsx:102` |

- 页脚的「模板库」按钮（`shader-editor-window.tsx:349`）不新建键，复用已有的 `template.library.label`：同一个动作、同一个概念。
- 英文取值沿用既有体例：`Shader` / `Layer` / `WGSL` / `HEX` 保持原样；帮助链接按 en 表已有的 `(opens in a new tab)` 形态写 `Shader API help (opens in a new tab)`；`${name} help` 与 `setting.helpLabel` / `layer.helpLabel` 的英文一致。

Gate:

- 中英两表键集合相同、同键同参；`typecheck` 干净；临时删掉英文表一条键时报 TS2741 并点名。
- 中文值与本表逐字一致。
- `shader-editor-session.ts` 里没有中文字面量，`requestClose` 的脏草稿行为不变。

Notes:

- 同一句「X 说明」现在会有三条键（`setting.helpLabel`、`layer.helpLabel`、`param.helpLabel`）。本阶段不收敛：收敛会动两个已验收的面。是否合并成 `common.helpLabel` 留给阶段 5 一并决定。

### Phase 2：编辑窗、不透明度控件与两条确认弹窗接线

Status: done

Result:
- `shader-editor-window.tsx`、`shader-editor-opacity-control.tsx`、`shader-editor-parameters.tsx` 零中文；`current-paper-editor.tsx` 的 `shaderConfirmation` 四条文案取词，两个按钮改用 `common.cancel` / `common.confirm`。
- 同文件其余中文仍在，与 Current State 列的阶段 5 清单一致（行号因新增 import 各下移 1）。

Evidence: 四个目标文件 `rg '[\x{4e00}-\x{9fff}]'` 无命中；中文用例零改动全过。

Purpose:

- 编辑器可见与可访问文案全部来自字典，中文界面逐字不变。

Changes:

- `shader-editor-window.tsx`：状态行五态与失败句改取词；关闭按钮、两个 region 名、草稿标签、四条警告/诊断文案与诊断位置函数；页脚三按钮、`另存为模板` 的禁用 title；参数区 stale 提示与空态。
- `shader-editor-opacity-control.tsx`：五处提示改取词，百分比仍用 `Math.round(...)` 传入，保留字面 `%`。
- `shader-editor-parameters.tsx`：空态与失败行改取词。
- `current-paper-editor.tsx` 的 `shaderConfirmation`：标题与描述按 `kind` 取两条键，两个按钮换成 `common.cancel` / `common.confirm`。同文件其余中文不动。

Gate:

- 上述文件的非测试代码 `rg '[\x{4e00}-\x{9fff}]'` 清零（注释一并为英文）。
- 既有中文用例零改动通过：`shader-editor-window.test.tsx`、`shader-editor-parameters.test.tsx`、`app-ui.test.tsx`、`app-boundaries.test.tsx`。
- `current-paper-editor.tsx` 只剩阶段 5 清单里的中文。

### Phase 3：参数面板接线（含侧栏复用）

Status: done

Result:
- `shader-params-panel.tsx` 零中文，12 条 `param.*` 接上；参数名与描述仍原样传入。
- 侧栏侧的英文覆盖落在 `layer-dock.test.tsx` 的英文用例里（面板分组名、颜色控件的可访问名与当前颜色），编辑器侧在 `shader-editor-window.test.tsx` 的英文用例里。

Evidence: `shader-params-panel.test.tsx` 36 处中文断言零改动通过；`layer-dock.test.tsx` 90 条通过。

Purpose:

- `shared/shader-parameters/shader-params-panel.tsx` 零中文；侧栏参数区在英文界面下同屏正确。

Changes:

- 帮助浮层名、数字控件 `editTitle` / `readTitle`、颜色控件的七处名字与数值、空态、分组名、无效值全部改取词；参数名与描述仍原样传入。

Gate:

- 文件内无界面中文；`shader-params-panel.test.tsx` 零改动通过（含 `[aria-label$="说明"]` 这类后缀选择器）。
- 侧栏参数区在中文下逐字不变；新增一条英文用例，同时覆盖侧栏与编辑器两处渲染。

### Phase 4：帮助链接跟随语言，构建检查与文档同步

Status: done

Result:
- 新增 `shader-editor/shader-api-help-url.ts`：两份文档 URL 都静态 import，`shaderApiHelpUrl()` 按 `currentLocale()` 返回，渲染期调用。
- `verify-dist.mjs` 改成「每种语言恰好一份」：按文件名把 `shader-api.zh-<hash>.md` 与 `shader-api-<hash>.md` 分类，各自与 SDK 同名文件逐字比对，并各自被 JS 引用。
- `docs/dev/guide.md` 那句改成「跟随界面语言」。
- 新增英文链接用例；中文链接用例零改动（仍比对中文文档全文）。

Evidence: `npm run build --workspace=n1paper-app` 通过，产物里两份文档都在（`shader-api.zh-DgCZ5JG5.md` 35.3 kB、`shader-api-BLQpaNGV.md` 40.4 kB）；`verify-dist` 通过。

Purpose:

- 英文界面点帮助打开英文文档，不再出现「英文标签点开中文文档」。

Changes:

- 新增帮助链接取值模块：两份文档 URL 都静态 `import`，`shaderApiHelpUrl()` 按 `currentLocale()` 返回；`shader-editor-window.tsx` 渲染期取值。
- `packages/app/scripts/verify-dist.mjs`：断言改为「每种语言恰好一份」，两份各自与 SDK 同名文件逐字相同，两份都被 JS 引用。
- `docs/dev/guide.md:59` 那句「应用内的帮助链接指向中文译文」改为跟随界面语言。
- 新增英文用例：英文界面下链接指向英文那份（只断言文件名，不 `fetch` 整篇）。

Gate:

- 两种语言下链接各自指向对应文档；`verify-dist` 通过且新断言能反向证明（临时只留一份时报错）。
- 中文界面的帮助链接仍是中文那份，现有 fetch 用例零改动通过。

### Phase 5：溢出核查与英文界面回归

Status: done

Result:
- **没有改 CSS**。360×800 下量的结果（英文、`dirty + fallback` 最长状态、三个页脚按钮都在）：

| 项 | 中文 | 英文 |
| --- | --- | --- |
| 页脚 scrollWidth / clientWidth | 358 / 358 | 358 / 358 |
| 页脚动作区 | 329 / 329 | 329 / 329 |
| 页头 | 358 / 358 | 358 / 358 |
| 状态行 | 329 / 329，1 行（17px） | 329 / 329，2 行（28px） |
| 三个按钮 | 一行，均在 top 755 | `Template Library`、`Save as Template` 在 top 715，`Apply` 换到第二行 755 |
| 弹窗正文高度 | 670 px | 619 px |

- 结论：无裁切，无需改布局。唯一的行为差异是页脚因 `flex-wrap` 折成两行、`Apply` 单独一行右对齐，正文少 51 px。这是既有规则的正常表现，未做任何处置；若人工验收认为不该折行，可另议（例如把 `Template Library` 换成更短的可见文字、完整词留在可访问名）。
- 新增两条英文用例：360 宽不裁切、各区域取词。

人工验收：2026-12-13 用户在英文界面走查 Shader 编辑器，结论「可以了」，本阶段 done。

Evidence: `typecheck` 干净（新用例里的参数警告对象补了 SDK 要求的 `kind` 字段）；`shader-editor` 目录 73 条通过；`app-ui`、`app-boundaries`、`paper-editor`、`i18n`、`shared/shader-parameters` 合计通过。本机既有红基线：`template-library.test.tsx` 的 5 条真实 WebGPU 预览/读回用例（`WebGPU device lost` 类），与本阶段无关。

Purpose:

- 量到再改；改了就报告。

Changes:

- 新增一条 360×800 下的量测用例：页脚状态行与三个按钮、页头标题与动作区的 `scrollWidth` / `clientWidth`，以及按钮文字是否被裁。
- 只有在量到裁切时才动 CSS，并按 Gate 的要求在 Progress 记录：选择器、改前可容纳量与实际需要量、改后值、用了哪种手段（换行 / 压缩占比 / 短标签）。
- 新增一条英文界面整体用例（`initLocale(null, ['en-US'])`，finally 恢复 `zh-CN`）：状态行、警告、页脚、参数面板各断言一句。

Gate:

- 英文界面无中文残留（按不译清单核对）；无文字被裁切。
- CSS 若有改动已按口径报告；没有改动就写明「量到无需改」。

## Cross-cutting Changes

- **中文值逐字照抄**横跨全部五个 Phase：它是四个既有测试文件（合计约 280 行中文断言）零改动的前提，也是「文案没变」的机器证据。任何一个 Phase 改到中文措辞，都会打在这条前提上。
- **取词时机**：本阶段所有键都在渲染期或调用期取词，模块顶层只允许存键（同 4c 的键表教训）；帮助链接的 URL 同理，只能由函数返回。
- **键族边界**：`shader.*`（编辑窗、不透明度、编辑器侧参数接线、确认弹窗）与 `param.*`（参数面板本体）。`param.empty` 与 `param.unavailable` 被编辑窗引用是登记过的跨界，因为两者描述的是同一件事。
- **构建检查与文档同步**：帮助链接、`verify-dist.mjs` 的断言、`docs/dev/guide.md:59` 那句必须同一阶段改完，否则会出现「代码已跟随语言、文档还写着指向中文译文」或「产物两份而断言要求一份」的中间态。

## Deferred / Out of Scope

- 「应用失败：应用失败，发生未知错误」的重复措辞：本阶段照抄，措辞统一留给之后单独决定。
- 三条 `X 说明` / `X help` 同句键是否合并为 `common.helpLabel`，留给阶段 5。
- 阶段 5 仍要做的收尾：工具栏、应用菜单、操作说明、更新说明、通知与状态的其余文案；参数恢复提示的两个计数各自选择词形；两处顿号拼接改走列表格式化；更新说明里记录模板默认名格式统一。

## Execution Notes

执行 Agent 必须在完成任何阶段性任务后主动调用 `progress`，将实际结果与下一步原地登记到本 Implementation Plan；进入人工验收前登记 `awaiting-human`，人工验收结束后依据用户反馈再次调用 `progress` 更新状态。每次返回用户前，若有尚未登记的阶段性进展，必须先调用 `progress` 同步。用户也可以手动调用 `/progress`。无实质状态变化时不重复写入。不要求为进度登记中断连续执行或另开 Agent。目标文件就是本 Plan。

- Phase 1 的键表是 Gate「中文值逐字照抄」的可核形式，不是执行顺序约束：执行时可以调整键名与分组，中文值不得改一个字。
- 本机跑 App 用例用 `npx vitest run --project app-browser <路径>`，不要用根 `npm test`。
- 渲染类与 `webgpu-capability` 的红是本机既有基线，不当作回归。
- 每个 Phase 收尾时确认 `npm run typecheck --workspace=n1paper-app` 干净。
- 动了 CSS 必须按 Gate 的口径在 Progress 里报告：选择器、改前可容纳量与实际需要量、改后值、用了哪种手段。

