[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Implementation Plan：更新记录译文

## Goal

让 App 内「版本说明」面板按界面语言显示对应语言的更新记录：新增英文译文文件 `packages/app/CHANGELOG.en.md`，面板在中文界面显示中文条目、英文界面显示英文条目；读取不到当前语言副本时以英文兜底，最后才是空状态。门禁同时校验两份文件的结构与版本对齐。

## Progress

- Current: Phase 1–3 已完成，功能已随 0.52.0 合入（0.52.0 尚未发版）
- Next: 无（随 0.52.0 发版）

## Relevant Intent / Gate / Constraints

已确认的方向：

- 译文用独立文件，与中文源文同目录。
- 分组标题直接取各自文件里的写法（中文文件写 `新增` 等，英文字文件写对应英文词），不经过界面文案表。
- 版本集合全量翻译，两份文件双向对齐；发版追加新节时两边都写。
- 运行时语言回退顺序：当前语言副本 → 英文副本 → 空状态；与现有 `FALLBACK_LOCALE = 'en'` 口径一致。

Gate：

- 中文源文仍是结构基准：版本号、日期、分组、条目数、条目顺序由它定义，译文是它的镜像。
- 门禁校验译文必须同时查词表语言与版本集合对齐，不能回到只查形状的宽松分支（见 `docs/hardening/release-and-changelog-followups.md` 记下的约束）。
- 面板条目仍按纯文本显示，译文条目同样不得出现行内 Markdown；链接必须是绝对地址（与现有 App 专属规则一致）。
- 英文界面下，面板正文里出现的是英文分组标题与英文条目；外壳文案行为不变。
- 两份文件都要在构建时打进 bundle，不引入按需加载或新依赖。

Constraints：

- 新增 `.md` 文件加 SPDX 协议头。
- 源码改动只留工作区，不暂存、不提交。
- 改 App 界面前读 `.agents/rules/ui-components.md` 与 `packages/app/src/components/README.md`；跑测试前读 `.agents/rules/testing.md`。
- 不新增状态变量；界面语言在页面加载时确定，切换语言会重载页面。

## Current State

变化传播范围：**局部，不走 impact**。

- 面板正文来源：`packages/app/src/release-notes/app-changelog.ts` 用 `?raw` 导入 `packages/app/CHANGELOG.md`，在模块顶层解析成常量；`release-notes-host.tsx` 把它传给面板。
- 解析器：`changelog.ts` 的切分逻辑语言无关，只读 `## 版本 (日期)`、`### 分组`、`- 条目` 三种行；直接复用于译文文件，不需要改语法。
- 中文文件现有 4 个版本（0.50.0 / 0.50.1 / 0.51.0 / 0.52.0），共 59 行。
- 门禁：`scripts/check-changelog.mjs`（`npm run verify:changelog`，CI 与发布流程都调用）目前只读单一文件，词表里 App 中文分组为 `新增 / 改进 / 修复 / 破坏性变化`，并对 App 条目启用「不得有行内 Markdown」与「链接必须绝对地址」。文档 `docs/dev/guide.md` 中说明了两份更新记录的语言与规则。
- 现有约束措辞：`packages/app/src/i18n/messages.ts` 里版本说明外壳的注释写着正文只有一份、从不按界面语言翻译；`release-notes-panel.test.tsx` 有一条同名断言（「英文界面下只迁外壳，更新记录正文仍是同一份原文」），`changelog.test.ts` 导入的是模块顶层的常量 `latestRelease`。
- 遗留项文档 `docs/hardening/release-and-changelog-followups.md` 的「changelog 译文文件」一节记录着当前没有译文这一状态与对齐要求。

## Technical Direction

- **文件**：`packages/app/CHANGELOG.md` 保持中文与现有文件地位（App 侧默认中文，与 GitHub 发版正文、外链一致）；新增 `packages/app/CHANGELOG.en.md`，格式同构，含 SPDX 头与前置说明段（解析器会跳过第一个版本标题之前的内容）。
- **分组词表映射**：在检查脚本里把 App 的中文分组与英文分组显式成对固定下来：`新增 ↔ Added`、`改进 ↔ Improved`、`修复 ↔ Fixed`、`破坏性变化 ↔ Breaking`。不直接借用 SDK 的词表，避免把两个包的约定偶然绑在一起。
- **门禁**：在 `scripts/check-changelog.mjs` 中把 App 条目扩成「主文件 + 译文文件」的配对检查。译文文件走一遍与主文件相同的形状检查（词表换成英文字词表、同样禁行内 Markdown、同样查绝对链接与版本号日期合法性）；再做对齐检查：
  - 两份文件的版本集合与顺序完全一致（双向，缺一版或多一版都报错）；
  - 同一版本的日期相同；
  - 每个版本的分组按映射一一对应（数量与顺序相同，组名必须落在词表内）；
  - 每组条目数相同（顺序对齐，漏译一条能定位到版本与分组）。
  - manifest 版本对齐仍由主文件判定；由于版本集合双向相等，最新版本在译文里必须存在。
  - 报错信息仍带文件与行号，对齐类错误落在译文文件上并指明对应的主文件版本/分组。
- **运行时选语言**：`app-changelog.ts` 改为同时导入两份文件并各自解析，导出「按传入语言返回该版说明」的函数：先取该语言副本，取不到（解析为 null）再取英文副本，仍取不到返回 null 交给面板现有空状态。**不使用模块顶层的语言判断**——语言在首次渲染前才解析，顶层求值可能早于它。由 `release-notes-host.tsx` 在渲染时读当前语言并传入。
- **解析器**：`changelog.ts` 保持不变（仍然只取最新一版），门禁脚本自己那份全量解析器不动。

## Phases

### Phase 1: 英文译文文件与门禁对齐

Status: done
Result:
- 新增 `packages/app/CHANGELOG.en.md`（4 个版本，分组 Added / Improved / Fixed / Breaking）。
- `scripts/check-changelog.mjs` 支持主文件 + 译文配对，校验版本集合、日期、分组映射与每组条目数；`npm run verify:changelog` 通过，漏条目 / 缺版本 / 日期不符 / 错分组名四种手验均报错且带文件与行号。


Purpose:
- 让译文成为受门禁约束的资产，先把结构与对齐规则立起来。

Changes:
- 新增 `packages/app/CHANGELOG.en.md`：补齐现有 4 个版本的英文条目（分组标题按映射写 `Added / Improved / Fixed / Breaking`），保留 SPDX 头与说明段，条目单行、纯文本、无行内 Markdown。
- 扩展 `scripts/check-changelog.mjs`：App 条目承载译文文件与英文字词表、分组映射，增加上述对齐检查；SDK 条目的检查行为不变。

Gate:
- `npm run verify:changelog` 通过，输出继续包含两个包的版本摘要。
- 人为改动可触发失败：删译文一条目、删一个版本节、改一个日期、换一个不在词表的分组名，各报错并带文件与行号（一次性手验）。

Notes:
- 脚本当前没有自动化测试（根 `scripts/` 不被 vitest 项目收集），这一项仍按遗留项文档的方式处理，不在本 Phase 新增测试工程。
- 本 Phase 不改 App 运行时，面板行为不变。

### Phase 2: 面板按语言取译文，英文兜底

Status: done
Result:
- `app-changelog.ts` 导入两份文件并导出按语言取用函数，回退顺序为当前语言副本 → 英文 → null；`release-notes-host.tsx` 在渲染时读当前语言取用。
- 测试已改为覆盖两种语言正文、英文回退与空状态；`messages.ts` 注释更新。
- 验证：`npm run typecheck --workspace=n1paper-app` 通过；经 Windows Playwright browser server 跑 `src/release-notes` 相关用例加 `src/webgpu-capability.test.mjs`，5 个文件 42 个用例全部通过。

Purpose:
- 让英文界面显示英文正文，并落实英文兜底顺序。

Changes:
- `packages/app/src/release-notes/app-changelog.ts`：同时导入两份文件并解析，导出按语言取最新版的函数（当前语言副本 → 英文副本 → null）。
- `packages/app/src/release-notes/release-notes-host.tsx`：渲染时读当前语言并取对应说明，替换对常量 `latestRelease` 的直接使用。
- 测试更新：
  - `release-notes-panel.test.tsx`：英文界面用例改写成正文也为英文；补充兜底用例（当前语言副本缺失时显示英文；英文也缺失时显示空状态文案）。
  - `changelog.test.ts`：改为通过取用函数断言，并覆盖「引入的译文解析为当前构建版本」「译文条目数与文件里的 `- ` 行数一致」。
  - `i18n/messages.ts` 中版本说明外壳的注释改成新语义。

Gate:
- 中文界面：正文分组标题与条目逐字不变。
- 英文界面：分组标题为英文词，条目为英文，外壳文案不变。
- `npm run typecheck --workspace=n1paper-app` 通过；相关 App 测试通过（按测试规则执行并报告能力探查结果）。

Notes:
- 不新增持久化状态，不改变「已读版本」的写入点与判定。
- 面板底栏外链仍指向中文文件在 GitHub 上的页面，不改。

### Phase 3: 文档与遗留项收口

Status: done
Result:
- `docs/hardening/release-and-changelog-followups.md` 删除「changelog 译文文件」一节，面板段改写为两份文件与英文兜底，待办计数改为两件事。
- `docs/dev/guide.md` 写明 App 更新记录需同时写中文与 `CHANGELOG.en.md` 及分组配对；`changelog.ts` 顶部注释同步。
- `npm run verify:changelog` 通过，全仓检索无残留「从不翻译」类描述（`docs/progress` 除外）。

Purpose:
- 让文档描述与实现一致，清掉已落地的待定项。

Changes:
- `docs/hardening/release-and-changelog-followups.md`：删除「changelog 译文文件」一节并调整「范围与状态」里对剩余待办数量的描述。
- `docs/dev/guide.md`：更新说明文字，写明 App 更新记录发版时中文与英文译文都要写、门禁会校验两份对齐。
- 检查 `docs/progress/app-i18n-*.md` 之外是否还有文档宣称「更新记录正文从不翻译」（以全仓检索为准）。

Gate:
- 仓内不再有与实现矛盾的描述。

Notes:
- 不新增 ADR：这是既有发布流程内的一次落地，不涉及被废弃的决定。

## Cross-cutting Changes

- 门禁输出新增译文文件相关报错，CI 与发布流程的步骤名与命令不变（仍是 `npm run verify:changelog`）。
- 面板渲染数据的来源从单个常量变为按语言的取用函数；面板组件自身接口（接收一份 `Release`）不变。

## Deferred / Out of Scope

- 第三种语言及其副本：机制自然支持，但本次不加文件、不改语言枚举。
- 面板展示历史版本、旧版本折叠或「有新版本可用」检测（仍在遗留项文档里，不受本次影响）。
- `check-changelog.mjs` 的自动化测试工程。
- 面板外链改指向译文或双语页面。

## Execution Notes

- 执行 Agent 必须在完成任何阶段性任务后主动调用 `progress`，将实际结果与下一步原地登记到本 Implementation Plan；进入人工验收前登记 `awaiting-human`，人工验收结束后依据用户反馈再次调用 `progress` 更新状态。每次返回用户前，若有尚未登记的阶段性进展，必须先调用 `progress` 同步。用户也可以手动调用 `/progress`。无实质状态变化时不重复写入。不要求为进度登记中断连续执行或另开 Agent。
- 门禁命令是 `npm run verify:changelog`；类型检查用 `npm run typecheck --workspace=n1paper-app`；测试按 `.agents/rules/testing.md`。
- 译文条目的措辞在 Phase 1 由执行者据中文条目撰写，保持与中文同义、单行、纯文本；分组标题严格用映射中的英文词。
