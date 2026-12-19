[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Implementation Plan：诊断导出固定英文

## Goal

把诊断导出文本里的中文标签、表头与兜底句改写为英文，使导出的 `diagnostics.txt` 只含英文标签与既有环境值，且在中英文界面下内容完全一致。口径来自 [ADR 0025](../adr/0025-app-localization.md)。原 `docs/hardening/app-diagnostics-english.md` 已随完成删除。

只改导出文本的措辞（标签、字段名、表头、兜底句），不翻译运行时已有内容，不改采样、数值格式、字段顺序、分段结构、归档文件名与 `diagnostics.txt` 条目名，也不让诊断导出感知界面语言。

## Progress

- Current: Phase 1–2 已完成
- Next: 无（已完成）

## Relevant Intent / Gate / Constraints

Intent：

- 诊断导出的读者是写 issue 的人与阅读 issue 的 agent，语言固定英文、不随界面语言变化；两种界面语言下导出件必须逐字一致。
- 这是一次性的措辞改写，不是把中文文案迁进字典：不新增字典键、不传输 locale 参数、不引用 `messages` / `t()`。
- 界面入口（设置里的诊断日志名称、帮助正文、导出按钮、成功提示）已经随界面语言显示，不在本轮范围内。

Gate：

- 三个产出导出文本的源码文件中不再有中文字面量：`packages/app/src/diagnostics/format.ts`、`packages/app/src/diagnostics/console-capture.ts`、`packages/app/src/input/canvas-input.ts` 的诊断行。
- 导出的结构保持不变：头部字段与顺序、环境信息行、四个分段（控制台、指针事件、指针边界、指针发布）及顺序、每段计数字段、表格列顺序与列数、数值精度与补白方式、末尾换行。
- 运行时内容不译：控制台日志原文、未捕获错误的消息与堆栈、用户/浏览器/SDK 提供的字符串、指针事件表里已有的英文枚举值保持原样。本轮只改这些模块自己产出的标签与兜底句。
- 只有 ASCII 输入的完整导出文本不含任何 CJK 字符；该约束由 `format.test.mjs` 的整篇断言固定。
- 中文界面下界面文案逐字不变：不触碰字典与界面组件。

Constraints：

- 新建或编辑的源文件（`.js` / `.mjs` / `.ts` / `.tsx` / `.md` 等）保留或添加 SPDX 协议头。
- 源码改动只留工作区，不暂存、不提交。
- 改 App 界面前读 `.agents/rules/ui-components.md` 与 `packages/app/src/components/README.md`；本轮不改界面组件。跑测试前读 `.agents/rules/testing.md`。
- 不改 `docs/guide.md` 里「导出诊断日志」的描述（它只说明导出含哪些信息，没有承诺导出语言）。

## Current State

变化范围局部且边界清楚：导出文本只在三个模块生成，读者只通过设置面板的导出入口取得 ZIP。没有持久化、渲染、SDK 或 public contract 变化，不需要 impact 调查。

- 文本格式化集中在 `packages/app/src/diagnostics/format.ts`：
  - `formatEnvironment` 产出中文头部字段（应用版本、SDK 版本、用户代理、语言、视口、页面可见性、画布/后备像素）；
  - `formatConsole` / `formatEvents` / `formatBoundaries` / `formatPublishes` 产出中文汇总句、表格表头与事件表里的「是/否」；
  - `formatDiagnostics` 产出文档标题、生成时间、记录覆盖、平均写入耗时与四个分段标题（控制台（最早在前）、指针事件、指针边界、指针发布）。
- 输入热路径在 `packages/app/src/input/canvas-input.ts` 的 `_recordPointerBoundary` 里把边界明细预先拼成字符串写进环形缓冲，其中 `画布内=`、`压力=`、`倾斜=`、`可信=`、`命中=` 是中文标签，其余字段（`btn=`、`@`、`primary=`、`target=`、`related=`）已是英文。明细只在事件到达时生成一次，导出时不再改写，所以英文标签必须在 `canvas-input.ts` 里产生。
- 控制台捕获在 `packages/app/src/diagnostics/console-capture.ts`：兜底描述 `<无法描述的日志参数>` 与未处理 Promise 拒绝前缀 `未处理的 Promise 拒绝:` 是中文。
- 归档与下载在 `packages/app/src/diagnostics/app-diagnostics-archive.ts`：文件名 `n1paper-diagnostics-YYYYMMDD-HHMM.zip` 与条目 `diagnostics.txt` 已是英文，不动。
- 现有用例锁着中文原文，共四个文件：
  - `packages/app/src/diagnostics/format.test.mjs`：标题、环境字段、后备像素、平均耗时、边界分段与一条含中文标签的边界 fixture；
  - `packages/app/src/diagnostics/console-capture.test.mjs`：未处理 Promise 拒绝前缀；
  - `packages/app/src/input/canvas-input-diagnostics.test.ts`：`画布内=是`、`命中=`；
  - `packages/app/src/diagnostics/app-diagnostics-archive.test.mjs`：ZIP 用例里的示例文本含中文标题（与归档逻辑无关，只需同步示例文本）。
- 文档现状（实施前）：`docs/adr/0025-app-localization.md` 的状态段与「相关记录」仍把该改写列为未开工的偏差；`docs/hardening/app-diagnostics-english.md` 当时记录该偏差的现状、锚与验收方向。
- 全仓没有其他地方消费或断言这些中文导出标签；设置面板只把 `formatDiagnostics` 的结果交给归档下载。

## Technical Direction

- **就地改写，不进字典。** 只修改上述三个非测试源文件里的字面量；`format.ts` 保持纯函数、无 locale 参数。导出文本因此天然与界面语言无关，两种语言下逐字一致。
- **字段名采用简短英文键名，与已有行内键风格一致。** 段落标题与汇总句写成英文短句，表格列名保持单词或常见缩写，边界明细沿用已有 `key=value` 风格。推荐用词如下，执行时可对照 `docs/terminology` 微调措辞，但必须全篇统一：
  - 头部：`n1paper diagnostics`、`Generated:`、`Covered:`、`App version:`、`SDK version:`、`User agent:`、`Language:`、`Viewport:`、`Page visibility:`、`Canvas: none`、`Canvas #N:`、`backing pixels`、`Average sample write:`
  - 分段：`— Console (oldest first) —`、`— Pointer events —`、`— Pointer boundaries —`、`— Pointer publishes —`
  - 汇总与表头：`Console: N entries, M dropped, C chars`、`Pointer events:`、`Pointer boundaries:`、`Pointer publishes:`；列名 `t(s)`、`type`、`id`、`device`、`buttons`、`x`、`y`、`inside`、`device`、`action`、`client x`、`client y`、`render x`、`render y`、`tool`、`size`、`candidates`；布尔值 `yes` / `no`
  - 边界明细：`inside=`、`pressure=`、`tilt=`、`trusted=`、`hit=`
  - 控制台兜底：`<undescribable log argument>`、`Unhandled promise rejection:`
- **列宽与补白随英文表头同步调整。** 英文表头比中文单字长，允许调整 `formatEvents` / `formatPublishes` 表头与行内 `padStart` / `padEnd` 的宽度，使列仍能对齐；但列的含义、顺序、数量，以及数值的小数位与范围不变。改动后不要引入对具体空格数的断言，只断言标签与值存在、顺序与结构。
- **用例同步改为英文断言，并补一条整篇守门断言。** 更新上述四个用例；在 `format.test.mjs` 用一个只含 ASCII 输入的完整导出断言不匹配 `/[\u4e00-\u9fff]/`，把「导出标签固定英文」钉住，防止以后再混入中文标签。`canvas-input-diagnostics.test.ts` 逐个断言边界明细里的英文键名，避免只改格式化器却漏掉热路径。
- **文档收尾。** 实现落地后删除 `docs/hardening/app-diagnostics-english.md`（问题已解决，不留墓碑），并更新 `docs/adr/0025-app-localization.md` 的状态段与「相关记录」，不再把它列为未完成的偏差；ADR 里「诊断导出固定英文」的决定本身不变。
- **版本说明不在本轮写入。** `scripts/check-changelog.mjs` 要求更新记录最新版本与 manifest 一致，未 bump 不能加新节；该可观察变化留给下次发版 bump 时补进 App 的中英文更新记录。

## Phases

### Phase 1: 改写导出标签与用例

Status: done

Result:
- 三个源文件的导出标签已全部改写为英文；四个用例同步为英文断言，`format.test.mjs` 增加 ASCII 输入整篇无 CJK 断言，`canvas-input-diagnostics.test.ts` 逐个锁定边界键名且整条明细无中文。
- `npm run typecheck --workspace=n1paper-app` 通过；四个文件共 21 条用例通过（`npx vitest run --project app-browser`）。

Purpose:
- 让诊断导出文本固定为英文，并用测试锁住结构与无中文标签。

Changes:
- `packages/app/src/diagnostics/format.ts`：改写头部字段、分段标题、汇总句、表格表头与事件表布尔值；调整英文表头对应的列宽补白。
- `packages/app/src/diagnostics/console-capture.ts`：改写兜底参数描述与未处理 Promise 拒绝前缀。
- `packages/app/src/input/canvas-input.ts`：改写 `_recordPointerBoundary` 的五个中文键名与 `是/否` 取值。
- 更新 `format.test.mjs`、`console-capture.test.mjs`、`canvas-input-diagnostics.test.ts`、`app-diagnostics-archive.test.mjs` 中的中文断言与 fixture，并在 `format.test.mjs` 增加整篇无 CJK 断言。

Gate:
- 三个源文件的非测试代码中不再有中文标签；导出结构、字段顺序、数值格式与归档行为不变。
- 目标用例与 App 类型检查通过。

Notes:
- 表头列宽与补白只求对齐与可读，不把它当成新契约写死进断言。
- 不改 `describeElement` 的输出、不改 recorder 的枚举名、不改控制台日志原文与错误消息本身。
- 本阶段不碰界面、字典与 `docs/guide.md`。

### Phase 2: 文档收尾与验证

Status: done

Result:
- 已删除 `docs/hardening/app-diagnostics-english.md`；`docs/adr/0025-app-localization.md` 的状态段与相关记录已收口为「措辞改写已完成」。
- 仓内（除 `docs/progress` 外）不再有把诊断导出描述为中文待办或指向已删除 hardening 条的现行文档。

Purpose:
- 把 ADR 与 hardening 记录收敛到「已完成」，并确认整条链路没有残留。

Changes:
- 删除 `docs/hardening/app-diagnostics-english.md`。
- 更新 `docs/adr/0025-app-localization.md` 状态段与「相关记录」：移除「诊断导出仍是中文、待改写」的表述与链接，保留「诊断导出固定英文」的决定。
- 运行 App 类型检查与受影响用例，并按测试规则运行 `app-browser` 中相关测试；确认设置面板导出入口与归档行为未变。

Gate:
- 仓内不再有描述「诊断导出仍为中文 / 待改写」的现行文档（`docs/progress` 除外）。
- 类型检查与相关用例通过；没有基线之外的新增失败。

Notes:
- 若执行时发现还有遗漏的中文标签，先回到 Phase 1 补齐再收尾，不在文档里留待办。
- 不修改 CHANGELOG，版本条目留给下次 bump。

## Cross-cutting Changes

- 无数据格式、状态、持久化或 public contract 变化；只有导出文本的英文措辞与对应断言变化。
- 无新增字典键、无新增 locale 依赖，现有中英文界面文案完全不受影响。

## Deferred / Out of Scope

- 运行时已有内容的翻译：控制台日志、SDK/App 抛出的错误消息与堆栈、用户输入、浏览器提供的环境字符串等保持原样。
- SDK 内置的两条中文 ABI 诊断（`packages/sdk/src/shader-abi.ts`）仍按既有决定暂缓，不在本轮。
- 诊断导出跟随界面语言或双语输出：推翻 ADR 0025 的口径，不在本轮。
- 采样、缓冲容量、归档结构、下载路径与文件名规则不变。
- `docs/guide.md` 使用指南不描述导出文本语言，无需改动。
- App 更新记录条目：受 `check-changelog` 的版本对齐约束，留待下次版本 bump 时补写中英文两份。

## Execution Notes

- 执行 Agent 必须在完成任何阶段性任务后主动调用 `progress`，将实际结果与下一步原地登记到本 Implementation Plan；进入人工验收前登记 `awaiting-human`，人工验收结束后依据用户反馈再次调用 `progress` 更新状态。每次返回用户前，若有尚未登记的阶段性进展，必须先调用 `progress` 同步。用户也可以手动调用 `/progress`。无实质状态变化时不重复写入。不要求为进度登记中断连续执行或另开 Agent。
- 门禁命令：`npm run typecheck --workspace=n1paper-app`；用例走 `npx vitest run --project app-browser` 指定相关文件（不要把定向运行与根 `npm test` 或其他同项目进程并行）。本任务不涉及 GPU 渲染，但跑测试仍需遵守 `.agents/rules/testing.md` 的能力探查与汇总要求。
- 验收口径直接看导出件：中英文界面各导出一次，两份 `diagnostics.txt` 应完全一致且只含英文标签（运行时内容本身除外）。
- 相关锚点：`packages/app/src/diagnostics/format.ts`、`packages/app/src/diagnostics/console-capture.ts`、`packages/app/src/input/canvas-input.ts` 的 `_recordPointerBoundary`、`docs/hardening/app-diagnostics-english.md`、`docs/adr/0025-app-localization.md`。
