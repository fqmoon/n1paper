[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Implementation Plan：两个包的 changelog

## Goal

让 App 与 SDK 各有一份人手可写、机器可校验的更新说明，并保证这份内容将来能被 App 的“更新内容”面板直接复用，不产生第二份面向用户的文案。

## Relevant Intent / Gate / Constraints

- **单一真相**：每份 changelog 是它那个包变更说明的唯一来源；不写第三份面向面板的文案，也不与 GitHub Releases 各写一套。
- **格式最小**：只允许文件抬头固定段、`## 版本 (YYYY-MM-DD)`、四个固定分组、每项一行的列表项。任何需要渲染库或多层嵌套的写法一律不引入。
- **写作口径**：只记使用者可观察的变化（重构、文档、测试不入）；写后果而非改动；链接只能是绝对地址或不放；SDK 的用户可感知影响由 App 侧用人话交代一句。
- **版本号仍是各包 manifest 单源**：changelog 只读 manifest，不新增任何版本常量（依据 `docs/adr/version-numbering.md`）。
- **语言方向跟随各侧既有约定，不新增例外**：`AGENTS.md` 规定 SDK 包内对外文档英文为默认、App 侧中文为默认。据此 SDK 的 changelog 用英文、App 的用中文，与根目录 `README.md`（中文 + `README.en.md`）和 `packages/sdk/README.md`（英文 + `README.zh.md`）同构。
- **门禁尽量机械**：bump 与写 changelog 必须落在同一个提交，由检查脚本强制，不靠发布清单打勾。
- **SBOM 头**：新建 `.md` 用 `[//]: # (...)`，新建 `.mjs` 用 `// ...`，各两行。

## Current State

已核实（只列与本方案直接相关的部分）：

- 两个包的版本都来自各自 manifest：`packages/app/package.json` 与 `packages/sdk/package.json` 目前都是 `0.50.0`；根 `package.json` 没有 `version`（这一条是 `22f9861` 定下的）。
- npm 上 `n1paper@0.50.0` 于 2026-12-03 发布，是当前 `latest`；站点页面的部署记录同为 2026-12-03。回溯小节就用这一天。
- `packages/sdk/package.json` 的 `files` 是 `dist`、`src` 与若干排除项。npm 只会自动包含 README、LICENSE、package.json，**不会**自动包含 `CHANGELOG.md`，要显式加。
- 仓库没有任何 CHANGELOG，也没有 GitHub Release；唯一的 tag 是 `v0.50.0`，与 `docs/dev/guide.md` 里已经写下的 `n1paper@<x>` / `n1paper-app@<x>` 约定不符（本方案范围外，见 Deferred）。
- `.github/workflows/ci.yml` 是单 job，步骤顺序为：构建 SDK → typecheck（三个包）→ 构建 App → 子路径校验 → Node-only 测试 → `upload-artifact`。发布校验的插入点在 Node-only 测试之后、上传产物之前。
- 根 `package.json` 的脚本只有 `dev`、`build`、`pretest`、`test`。
- 现成的机械校验先例有两个：`packages/app/scripts/generate-logo-strokes.mjs --check`（挂在 `prebuild` 上）与两个包各自的 `scripts/verify-dist.mjs`。检查脚本的语言风格与失败方式照它们写。
- App 侧没有任何 markdown 渲染依赖；Shader API 帮助是用 `?url` 把原文交给浏览器打开（`packages/app/src/shader-editor/shader-editor-window.tsx:16`），不是应用内渲染。这决定了面板将来只能按极简规则解析，不能指望现成的渲染器。
- `packages/svg-stroke` 是 private workspace，不发包，因此不建 changelog。
- 根 vitest 配置只收三个包的配置；根 `scripts/` 下的文件不在任何测试项目里。

## Technical Direction

- **两份独立 markdown，markdown 即真相。** 不做“结构化数据 + 生成 markdown”，因为那会引入生成物入库与过期校验两套机制，而面板需要的信息只有版本号、分组、一句话，按 `##` 与 `-` 切足够。
- **检查脚本放仓库根** `scripts/check-changelog.mjs`，因为它要同时读两个包的 manifest 与文件；内置一张“包 → 目录 + 词表语言”的小表，不加配置文件。
- **规则以“最高版本等于 manifest 版本”为核心**：落后报“忘记写”，超前报“写了未发的版本”。这条比“存在即可”严格，但正是它把 bump 与写作压进同一个提交。
- **译文文件可选**：主文件（App 中文、SDK 英文）必须有当前版本；将来出现 `CHANGELOG.en.md` 一类译文时，只在存在时校验结构合法，不要求版本集合与主文件对齐。
- **不新增测试项目**：根 `scripts/` 不在任何 vitest 项目里，为这个脚本新建项目属于范围外；改用一次性手验覆盖失败路径。若规则以后变复杂再补测试（记入 Deferred）。

## Phases

### Phase 1 两份 changelog 文件

Purpose: 先把内容定下来，格式检查是围绕它设计的。

Changes:
- 新增 `packages/sdk/CHANGELOG.md`（英文），抬头固定段写：本文件只记使用者可观察的变化、重构与文档不入；Shader API 兼容下限与文稿容器版本的当前值；版本按倒序排列。其后一节 `## 0.50.0 (2026-12-03)`。
- 新增 `packages/app/CHANGELOG.md`（中文），抬头固定段写同样的写作边界，外加“文稿格式兼容起点 0.50.0”；其后一节 `## 0.50.0 (2026-12-03)`。
- 分组词表固定：中文 `新增 / 改进 / 修复 / 破坏性变化`，英文 `Added / Changed / Fixed / Breaking`。空分组不出现，不写“无”。
- 0.50.0 的内容只取已发生且可核对的事实：
  - SDK：首次发布到 npm；`wasmUrl` 的引入方式；shader 源码与 WASM 必须同批构建才放行（这正是一致性校验存在的理由）。
  - App：站点上线；文稿格式兼容起点 0.50.0；App 与 SDK 的版本从此独立，界面同时显示两个号。
- 两份文件都带 SPDX 头。

Gate:
- 写作口径（见 Relevant Intent）逐条满足；不出现内部术语与相对链接。

Result:
- `packages/app/CHANGELOG.md`：中文；抬头固定段写“本文件里的号属于 App 自己、与 SDK 独立”、容器 0.1 与兼容起点、存储只在本机；0.50.0 一节 6 条，全在“新增”下。
- `packages/sdk/CHANGELOG.md`：英文；抬头固定段写 JS/WASM 同版本、Shader API 20 与兼容下限、容器 0.1 的可读承诺；0.50.0 一节 4 条，全在 Added 下（首次发布没有 Changed 可谈）。
- 日期 2026-12-03 的出处：`npm view n1paper time` 里 `0.50.0` 的时间戳。仓库内不可见（`v0.50.0` 指向的提交是 12-04），所以记在这里。
- 首版内容只写 v0.50.0 那个提交上已经成立的事实：SDK 的 shader 说明在那一版是**中文单份**（`git show v0.50.0:packages/sdk/src/shader-api.md`），英文规范版与 `.zh.md` 译文是 f40a8a6（12-07）才有、尚未发布，所以不能写进 0.50.0。同理 App 那节不写双号显示。
- 两份都带 SPDX 头。

Notes:
- 语言方向与两个 README 一致，因此不需要改 `AGENTS.md`，也不新开 ADR——这不是架构决定。
- 版本号只从 manifest 来，文件里不重复写“当前版本”这类会漂移的陈述。

### Phase 2 检查脚本与根脚本

Purpose: 把格式与版本对齐变成机械门禁。

Changes:
- 新增 `scripts/check-changelog.mjs`，无参数，内置表：`packages/app`（中文词表）、`packages/sdk`（英文词表）。
- 检查项：
  1. 主文件存在，且其最高版本精确等于该包 manifest 的 `version`；
  2. 版本号严格降序、同一版本不重复；
  3. `##` 标题里的日期可解析为 `YYYY-MM-DD`；
  4. `###` 只允许该文件语言的四个词，同一版本内不重复、不出现空分组；
  5. 不允许标题含“未发布 / Unreleased”的小节，也不允许空小节。
- 失败输出按 `文件:行 原因` 逐条打印，退出码 1；通过时打印一行摘要，退出码 0。
- manifest 用 `readFile` + `JSON.parse` 读，不 `import` JSON（避免 `resolveJsonModule` 之类的连带约束）。
- 可选译文文件（如 `CHANGELOG.en.md`）若存在，只跑结构类检查（3、4、5），不比对版本集合。
- 根 `package.json` 增加脚本 `"verify:changelog": "node scripts/check-changelog.mjs"`。

Gate:
- 脚本本身不写任何文件；对当前仓库应一次跑通。

Notes:
- 预发布版本按 semver 规则比较：数字段比大小，预发布标识逐段比（数字型低于字母型，`rc.10` 高于 `rc.2`），build metadata 不参与比较。
- 不做“条目文案质量”的判断，那是写作口径的事，脚本只管路不了的样子。

Result:
- `scripts/check-changelog.mjs` 已落地，内置“包 → 目录 + 词表”的两项表，无参数运行，报错消息用英文（与 `packages/*/scripts/verify-dist.mjs` 一致）。
- 比计划多管两条：分组内出现非 `- ` 行（续行会把一条改动拆成两行，面板无法重新拼回）、以及相对链接（同一份文本要在 GitHub 与站点子路径下同时成立）。
- 译文分支在评审后删除：它只查形状、不查词表与版本对齐，等于开了一条绕过门禁的后门，而仓库里目前没有译文文件。多语言落地时再加，那时词表与版本对齐一起查。
- 根 `package.json` 新增 `verify:changelog`。

### Phase 3 接上 CI 与发布文档

Purpose: 让漏写、写超前在合并前就被拦住，并把它写进发布流程。

Changes:
- `.github/workflows/ci.yml`：在 Node-only 测试步骤之后、`upload-artifact` 之前插入一步 `npm run verify:changelog`（不需要构建产物，顺序上放在构建之后只是沿用现有步骤排布）。
- `packages/sdk/package.json` 的 `files` 增加 `"CHANGELOG.md"`。
- `docs/dev/guide.md` 的发布节补一段：`npm version` 之后必须在同一提交里补上对应版本的 changelog 小节，否则 `verify:changelog` 会红；并指出两份文件各自的路径与语言方向。

Gate:
- 不改动任何既有校验的行为；`files` 的改动不引入重复内容（`shader-api.md` 那次重复的教训是不收会被重复复制的目录）。

Notes:
- App 的 changelog 不进 `files`（App 不发包），将来面板用构建期导入读取。
- 不把检查挂成 git hook：仓库的钩子体系不在本方案范围内，CI 已足够。

Result:
- `ci.yml` 在 Node-only 测试与 `upload-artifact` 之间插入 `Verify changelogs` 一步，带一段注释说明为何放在这里。
- `packages/sdk/package.json` 的 `files` 加了 `CHANGELOG.md`（放在 `src` 之后）。
- `docs/dev/guide.md` 的发布节补了一段：两份文件在哪、语言方向、唯一规则是“最新版本 == manifest 版本”、脚本守在哪。

### Phase 4 验证

Purpose: 确认门禁真的会红、包真的带上文件。

Changes:
- 无代码改动，只执行验证。

Gate:
- 下列各项全部满足：
  1. `npm run verify:changelog` 对当前仓库通过；
  2. 临时把某个 manifest 的版本改成文件里没有的号，脚本报“最高版本不匹配”，改动立刻还原；
  3. 临时在某个版本下插入一个非法分组词，脚本报词表错误，改动立刻还原；
  4. `npm pack --dry-run --workspace=n1paper` 的输出里出现 `CHANGELOG.md`，tarball 体积无异常增长；
  5. `npm run typecheck --workspace=n1paper` 与 `--workspace=n1paper-app` 通过（不受本次改动影响，按习惯确认）。

Notes:
- 失败路径只做一次性手验，不把临时改动留在工作区。

Result:
- `npm run verify:changelog` 通过，输出 `changelog ok: n1paper-app@0.50.0, n1paper@0.50.0`。
- 失败路径实测：把 SDK manifest 改成 `0.51.0` → 报“版本号改了却没写更新说明”；把 App 的分组改成“新东西” → 报“不允许的分组”。两处改动已还原，还原后再跑一次通过。
- `npm pack --dry-run --workspace=n1paper` 列出 `1.9kB CHANGELOG.md`，包内共 71 个文件。
- 两个包的 `typecheck` 均通过。

## Cross-cutting Changes

- 根 `package.json` 多一个脚本；CI 多一步。除此之外没有构建链、依赖或产物的变化。
- 两个包的 manifest 只有 SDK 的 `files` 变化，版本号本身不动。

## Review 与修订（第一轮独立评审）

由独立 subagent 只读评审本轮改动（含用 /tmp 副本跑脚本边界），共 16 条。处理结果：

已修：
- SDK 的 0.50.0 把 f40a8a6 之后的英文规范版与 `.zh.md` 译文写成已发布内容——改为“这一版是中文单份”。
- App 的 0.50.0 声称 `.n1workspace` 也能导入回来——全仓没有工作区导入入口，改为“导出的 paper 可以导入”。
- App 抬头把 `app@X sdk@Y` 当成既有界面——改成“本文件里的号属于 App 自己、与 SDK 独立”这个不依赖上线状态的说法。
- SDK 的 `Changed` 组里那条 `?url` 属于发布后的文档口径，首次发布没有 Changed 可谈——并入 Added，并同时给出 `new URL(...)` 与 `?url` 两种解析方式。
- 预发布排序把后缀按字符串比（`rc.10 < rc.2`）会挡合法提交——改为 semver 逐段比较。
- manifest 带 build metadata 时报“两个号看起来一样却不相等”——改为剥离 metadata 并校验 semver 格式。
- 包目录缺失时抛 node 栈——译文分支整体删除后不再有裸 `readdir`。
- 抬头不受检导致“链接只绝对地址”无落点——改为全文扫描链接目标。
- `guide.md` 的“CI 只跑……”列举与新步骤矛盾——已补上 changelog 校验。
- CI 注释说“拦在发布前”不成立（发布仍手动）——改为“拦在 push / PR”。
- `guide.md` “失败时输出文件与行号”过度承诺——补上“缺文件这类只指到文件”。
- 兼容边界表述绑在应用版本上，与 ADR“按文件版本算”不一致——两份都改成“容器 0.1 + 兼容起点 0.50.0”的写法。
- 模板数量漏了试验目录里的 Cornell Box——写成“七款 + 一个试验中示例”。
- “第几行第几列”里的列号不一定存在——改为“第几行、错在哪”。

保留不改：
- 文件日期 2026-12-03 → 已在本文件补出处（npm 时间戳），审阅者的建议本来就是“留出处”而非改日期。
- 日期的另一层不确定性（`v0.50.0` tag 指向 12-04 的提交）：tag 是发布**之后**打的，两者不矛盾。

## Deferred / Out of Scope

- GitHub Releases、tag 触发发布、`pages.yml` 的触发方式，以及与之配套的分支保护——属于发版自动化那条线。
- 那个不符合 `n1paper@<x>` 约定的 `v0.50.0` tag：删不删、何时删，待你决定。
- App 的“更新内容”面板本身，以及它需要的空态文案、是否显示跨版本差异（后者涉及新增持久化状态）。
- 译文文件（`CHANGELOG.en.md` 等）：等站点多语言真正落地再加；届时脚本要同时查词表与版本对齐，不能再是“只查形状”。
- 检查脚本的自动化测试：根 `scripts/` 不在任何 vitest 项目里，为它新建项目不在本轮范围。

## Execution Notes

- 所有改动留在 Git 工作区，不暂存、不提交。
- 仓库没有 lint 脚本；两个包各有 `typecheck`。
- Phase 1 的两个小节内容要现查现写，不照抄本文件的措辞当作成品文案。
- 若执行中发现“最高版本必须精确等于 manifest 版本”这条在发布节奏上不可行（例如需要先发预发布版），先停下来暴露冲突，不要放宽规则自行改脚本。
