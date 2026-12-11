[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Implementation Plan：App 界面多语言 阶段 2（特殊面）

## Goal

让「bundle 没跑起来」这一面也按读者语言显示，具体三件事：

1. 静态启动页的两句文案（加载行、加载失败兜底句）双语并存，由页面自带的判定脚本选一套并写 `<html lang>`；
2. 启动失败解释从代码里的常量表搬进字典，英文界面下不再露中文；
3. 兜底语言从中文改为英文——浏览器一个语言都不报、或存储值不可用时取英文。

决定与阶段划分见 [ADR：App 界面多语言](../adr/0025-app-localization.md) 与 [handoff：App 界面多语言](../handoff/app-i18n.md)。本文只把阶段 2 具体到改动面。

## Progress

- Current: 阶段 2 已完成（含人工验收，2026-12-10 手机实测）
- Next: 阶段 3——设置面板全文案、帮助长句、唯一那句复数、数字格式随 locale

## Relevant Intent / Gate / Constraints

Gate（违反即方案不可用）：

- 语言仍是**启动参数**：不新增 provider、context、订阅，不新增「当前语言」以外的状态。
- `<html lang>` 是语言的**唯一信号**。静态页两套文案靠它切换，不引入第二份运行时状态（节点上的语言标记属于内容标注，不参与判定）。
- 兜底必须是英文，且 `FALLBACK_LOCALE`、`index.html` 的静态默认、CSS 默认规则三者同向。脚本没跑、脚本抛错、语言值为未知值时，看到的都是英文。
- 内联判定脚本里**不含任何界面文案**，只做判定与写属性。
- 每个面整块迁移：本阶段结束时，启动页与启动失败页不残留内联中文（版本行与品牌名除外）。
- 不新增或改变任何数据持久化；存储键仍是 `n1paper.app.locale`。
- 字典不进 `packages/app/src/components`（本阶段无 React 界面面，仍按此约束行事）。

Constraints（仓库既有约定）：

- 测试前读 `.agents/rules/testing.md`；本阶段没有 React 组件改动，`ui-components.md` 只在真的碰公共组件时才适用。
- 新增源文件带 SPDX 头。
- 代码改动只留工作区，不暂存、不提交。

## Current State

只列会改变本阶段动作的事实（均已现场核对）。

- `index.html` 构建产物 8 KB，样式、遮罩结构、内联脚本、版本号全在这一个文件里，无外链 CSS、无网络字体：启动页本身是自包含文档，没有「单独的启动页文件」。
- 中文静态文案只有两处：加载行 `Loading application`（现为英文，中文界面下也是英文）与内联脚本里的 `Failed to load application`。
- 启动失败页的外壳中文（`启动失败`、`有 WebGPU 的浏览器`、`可以试这些`、`重试`、`看 README`、`报告问题`）也写在 `index.html`，但整块只在 `showBootFailure()` 里 `hidden = false`，而失败分类要先跑 WebGPU 探测。**bundle 不求值时失败页永不可见**，所以它是 bundle 内的面，不需要在 HTML 里并存两套。
- `boot-failure.ts` 的 `BOOT_FAILURE_COPY` 是中文常量表，形态为 `{ title, lead, steps[], versions? }`，只有 `no-navigator-gpu` 带 `versions`。
- `boot.ts` 按 id 取节点并 `textContent =` 覆盖；`report.href` 会把失败标题塞进 issue 标题。
- `setBootStatus` 的三句（`Opening workspace`、`Starting drawing engine`、`Opening current Paper`）现在是英文，中文界面下也显示英文，位置就在加载行那一格。
- `initLocale()` 在 `main.tsx` 里、`render` 之前调用；`showBootFailure`、`setBootStatus` 都在其后。模块**导入期**抛错时 `main.tsx` 整段不执行，页面停在静态加载行。
- 字典值目前只支持「无参字符串」或「带参函数」；`Messages` 是源表的 `typeof`，英文表以它为类型，漏键即编译错误。
- 测试面：`src/boot.test.mjs` 断言 `#boot-status-text` 的 `textContent` 等于 `Loading application`；`src/app-ui.test.tsx` 三处断言那三句英文；`src/i18n/locale.test.ts` 有一条「falls back to Chinese when nothing usable is offered」；`src/i18n/messages.test.ts` 有键集合对等与取词断言。
- 构建侧：`scripts/app-version.mjs` 在占位符缺失时抛错，`scripts/verify-dist.mjs` 按字符串匹配 `<div class="boot-version">-1paper app@… sdk@…</div>`，`scripts/verify-subpath.mjs` 校验 HTML 里所有根相对 URL 落在 base 下。
- App 测试跑在真实 Chromium（`vitest.config.mjs` 的 browser project），因此对两套文案做 `getComputedStyle` 可见性断言是可行的，不需要另起页面。
- 本机 GPU 失败基线：全量 App browser 用例约 1519 passed / 46 failed，失败集中在 GPU 渲染与 `webgpu-capability`，报 `WebGPU device has lost`。这批红与本次改动无关。

## Technical Direction

- **兜底改英文，三处同向。** `FALLBACK_LOCALE` 改 `en`；`index.html` 的 `<html lang>` 写 `en`；CSS 的默认规则是「英文那套可见」，`html[lang^="zh"]` 时反过来。这样「HTML 静态默认」「脚本抛错」「将来被写入未知 lang 值」三种情形自动落到同一个答案，不需要第三处配置。
  理由不是偏好：认不出的读者在全球人口里更可能不懂中文，而不懂英文的中国读者几乎不存在（中文读者的浏览器一定会报中文，落不到这一格）。
- **两份文案并存，切换靠 CSS 属性选择器。** 节点粒度的两份（不整块复制，否则失败页 id 重复）。每个复制节点带 `data-locale="zh-CN"|"en"` 标注自己是什么语言；**这是内容标注不是运行时状态**，状态始终只有 `<html lang>`。判定脚本不碰文本节点，只改属性。
- **判定脚本放 `head`，且不含文案。** 浏览器可能在解析途中就开始绘制，脚本放 body 末尾有闪一下默认语言的可能；判定只写 `documentElement.lang`，不依赖任何节点，放 `head` 无约束。加载失败那句从对应语言的节点取 `textContent`，脚本里不内嵌句子。
- **判定规则两份代码 + 对拍测试。** 内联脚本无法 import，规则必然重复。防漂移的手段是从 `index.html` 抽出脚本、用 `new Function` 注入 stub 执行，与 `resolveLocale` 喂同一批输入逐个对拍。输入表必须覆盖：存储合法值 / 非法值 / 读取抛错、`zh`、`zh-TW`、`zh_CN`、`en-GB`、`de-DE`、空字符串与空白项、空数组、`navigator.languages` 缺失。其中「第一个可用语言决定，即使后面有中文」和「跳过空白项」两条最容易只在一侧写对。
- **字典值类型扩展为三种形态。** `string | readonly string[] | ((…args) => string)`；`t()` 只接受非数组键，新增 `tList()` 只接受数组键，两者用映射类型互相排斥，走进错的取词函数是编译错误。选这个而不是「另开一张失败页表」，是为了保住「所有界面文案在一个源表、漏一条编译不过」这条阶段 1 立下的契约。
- **失败页组装留在 `boot-failure.ts`。** `BootFailureKind`、`classifyBootFailure`、`BootFailureCopy` 不变，`BOOT_FAILURE_COPY` 由常量表改为按 `currentLocale()` 现算的函数。`versions` 只有一种失败有，按空数组取，不让取词点分叉。
- **启动状态三句并入本阶段。** 它们与加载行是同一格字，留在英文会让这个面变成「一半字典一半硬编码」。代价是中文读者从此看到中文加载行——这是修正，属于使用者可观察的变化，要记进更新说明。
- **issue 标题跟随界面语言。** 失败页「报告问题」会把失败标题写进 issue 标题，进字典后会随语言变。保持如此：那是读者看得见的文案，技术原文在正文与诊断里；诊断导出固定英文的约定不适用于它。（已定。）

## Phases

### Phase 1：兜底改为英文

Status: done

Result: `FALLBACK_LOCALE` 改 `en` 并重写注释；`locale.test.ts` 的兜底用例反转为英文并补「存储值不可识别 + 无浏览器语言」；ADR 0025 补「一个语言都报不出来时取英文」与三处同向的约定。
Evidence: `npx vitest run --project app-browser packages/app/src/i18n` 通过；`typecheck` 干净。

Purpose:
- 把已定的决定落到代码与文档，让后续脚本有唯一的参照答案。

Changes:
- `src/i18n/locale.ts`：`FALLBACK_LOCALE` 改 `en`，注释改为「认不出的读者取英文」。
- `src/i18n/locale.test.ts`：`falls back to Chinese…` 改为英文期望，用例名同步改；补一条「存储值不可识别 + 无浏览器语言 → en」。
- `docs/adr/0025-app-localization.md`：解析顺序那句补「完全没有语言信号时取英文」，并说明为什么。

Gate:
- 中文读者（浏览器报 `zh*`）与选过中文的读者行为完全不变。

Notes:
- 只改这一个常量不会立刻改变用户看到的东西——`index.html` 仍写死中文，Phase 4 才同向。这是有意的中间态，但不得长期停留：Phase 4 必须在本阶段之后立即做。

### Phase 2：失败页文案进字典

Status: done

Result: 字典值形态扩为三种（句子 / 句子数组 / 带参函数），`TextMessageKey` 与 `ListMessageKey` 两个映射类型把「用错取词函数」变成编译错误；`i18n.ts` 新增 `tList`。五类失败的标题、正文、步骤、浏览器版本清单与外壳六条全部进字典；`BOOT_FAILURE_COPY` 换成按键组装的 `bootFailureCopy(kind)`，类型与分类不动。`boot.ts` 填充外壳，链接文案走新加的 `setLinkLabel`。`messages.test.ts` 补 `tList` 用例，`boot.test.mjs` 在两种语言下各断言一遍失败页。
Evidence: `typecheck` 干净；`boot.test.mjs` 23 passed；`app-node` 19 passed。

Purpose:
- 让启动失败解释成为可翻译的界面文案，而不是代码里的中文常量。

Changes:
- `src/i18n/messages.ts` / `messages.en.ts`：新增 `boot.failure.<kind>.{title,lead,steps}`、`boot.failure.noNavigatorGpu.versions`，以及外壳六条 `boot.failure.{tag,versionsLabel,stepsLabel,retry,readme,report}`；`boot.error.*` 承接 `Failed to start application` 与加载失败那句的 bundle 侧版本。
- `src/i18n/messages.ts` 的 `MessageKey` 派生：值联合加入 `readonly string[]`，并导出「非数组键」「数组键」两个映射类型。
- `src/i18n/i18n.ts`：`t()` 收窄到非数组键，新增 `tList()`。
- `src/boot-failure.ts`：`BOOT_FAILURE_COPY` 改为 `bootFailureCopy(kind)`，从字典取；`classifyBootFailure` 与类型不动。
- `src/boot.ts`：外壳标签、按钮文案、`showBootError` 的兜底句改走 `currentLocale()` + `t()`；不新增解析，语言已在 `initLocale()` 里定过一次。
- `src/i18n/messages.test.ts`：补一条「数组键只能走 `tList`，字符串键只能走 `t`」的运行时对照（类型已挡，运行时不重复断言行为）。
- `src/boot.test.mjs`：失败页断言改为在 `initLocale(null, ['en-US'])` 与中文两种语言下各跑一遍，`finally` 里复原。

Gate:
- 失败页整块取自字典，`boot-failure.ts` 里不再有中文字面量。
- 英文表以中文源派生类型定形，漏一条或参数不一致必须是 `npm run typecheck --workspace=n1paper-app` 失败。

Notes:
- 外壳那六条是共享的，不按失败类型重复；`steps` 恒有、`versions` 仅一种有。
- 英文长句按 `docs/terminology/app.md` 的既有术语取词；浏览器版本清单里的产品名保留原文。

### Phase 3：启动状态三句进字典

Status: done

Result: `app-runtime.ts` 三处改为 `t('boot.status.*')`；`app-ui.test.tsx` 四处期望值改为从字典取。
Evidence: `app-ui.test.tsx` 81 passed。

Deviation: `CHANGELOG.md` 本期没写。`scripts/check-changelog.mjs` 不接受「未发布」节，且最新节必须精确等于 manifest 版本，所以条目只能在发版 bump 时写。阶段 1 的语言设置同样还没记，发布时一并补两条。

Purpose:
- 消除「加载行大半在字典、三句状态还硬编码」的中间态。

Changes:
- `src/app-runtime.ts`：三处 `setBootStatus('…')` 改 `t(...)`。
- `src/app-ui.test.tsx`：三处期望值改从字典取（`Opening workspace` 等不再写字面量）。
- `CHANGELOG.md`：记一条「启动提示跟随界面语言」。

Gate:
- 中文读者看到中文启动提示；英文读者看到英文。
- 不改变任何启动时序与状态机，只换取词来源。

Notes:
- 这是使用者可观察的变化，已确认并入本阶段（不退回阶段 5）。理由：三句与加载行是同一格字，拆开会让这个面留一半英文。handoff 阶段 5 的「通知与状态」措辞在 Phase 4 对齐时要去掉这三句。

### Phase 4：静态启动页双语与内联判定

Status: done

Result: `<html lang="en">`；加载行与加载失败兜底两句各两份，节点带 `data-locale`；CSS 默认英文可见、`html[lang^="zh"]` 反转；新增 `head` 内判定脚本（存储 → 首个浏览器语言 → 英文）；`body` 脚本的失败句从与其语言匹配的节点取，脚本里不再有文案；失败页外壳改为空槽，由字典填。`boot.test.mjs` 重写断言方式（`textContent` 会把隐藏那份拼进来，改用 `checkVisibility`），新增可见性、脚本位置、脚本无中文、判定与 `resolveLocale` 对拍共四类用例。handoff 阶段表与 ADR 0025 的静态页描述同步。
Evidence:
- `typecheck` 干净；`boot.test.mjs` 23 passed；`packages/app/src/i18n` 16 passed；`app-node` 19 passed。
- 全量 app-browser：1532 passed / 46 failed，失败集中在 10 个 GPU 渲染类文件（`paper-hud-render` 15、`paper-background-render` 9、`cornell-ball-render` 7、`template-library` 5、`rainbow-render` 3、`falling-leaves-shader` 2、`cornell-camera-render` 2、`webgpu-capability` 1、`workspace-canvas` 1、`pointer-integration` 1），与已知基线同批；boot、i18n、app-ui 无失败。
- `npm run build --workspace=n1paper-app` 通过（含 `verify-dist`）；`dist/index.html` 从 8.03 kB 到 11.28 kB（gzip 4.02 kB），版本行结构未变。
- 用 `playwright-core` 对构建产物起静态服务并拦掉 `assets/index-*.js`，五种输入全部正确：英文浏览器→`en`+英文失败行；中文浏览器→`zh-CN`+中文；存过中文优先于英文浏览器；存过英文优先于中文浏览器；德语浏览器回落英文。脚本见 `tmp/boot-page-check.mjs`（不入版本控制）。

Remaining: 无。人工验收已做：用户在手机上实测切换语言后启动页跟随正确（2026-12-10）。未单独验的是「入口脚本被拦时的失败行」，但它与启动页共用同一个判定与同一份 CSS。

Deviation: `scripts/external-links.test.mjs` 原本按「静态 HTML 里有没有可见文字」判外链标记，而失败页的两个外链文字现在由字典在运行期填，静态只剩一个 `data-link-label` 空槽。改法是让检查器把这个槽认作文字链接（`readsAsText`），其余规则不变；没有把文案写回静态页。

Fix（现场反馈）：兜底监听原本对**任何** `<script>` 的 error 都画「界面加载失败」，于是被注入的第三方或扩展脚本一失败就误报；用户看到的是「加载成功也闪一下失败」。现改为只认入口模块：`target.type === 'module'` 且同源。新增用例：classic 脚本报错不应改状态，module 报错应当。构建产物上已复验（移除入口后用注入脚本模拟）。 (2026-12-10)

Purpose:
- 让「bundle 未求值」这一面按读者语言显示，且脚本失败时的落点是英文。

Changes:
- `index.html`：`<html lang="en">`；加载行与失败兜底句各写两份（中文按现有术语新写「正在加载应用」一类，验收时可改），节点带 `data-locale`；`style` 里加默认规则（英文可见）与 `html[lang^="zh"]` 的例外；新增 `head` 内的判定脚本（读存储 → 首个浏览器语言 → 英文，写 `lang`）。
- 现有 body 末尾的错误兜底监听保留（`__n1paperStaticBootError` 改为从对应语言节点取句子）。
- `src/boot.test.mjs`：`textContent` 断言改为按语言取可见那套（`textContent` 会把隐藏节点拼进来，这是必改项）；补可见性断言（真实 Chromium 下 `getComputedStyle`）；补内联脚本与 `resolveLocale` 的对拍用例；补「判定脚本位于入口脚本之前」的结构断言。
- `docs/handoff/app-i18n.md`：阶段 2 范围改写为「静态两句 + 失败页（在 bundle 内）+ 内联判定」；阶段 5 的「通知与状态」措辞与 Phase 3 的选择对齐。
- `docs/dev/guide.md`：若阶段表或 help 链接描述被这次改动带到，同步；否则不动。

Gate:
- 拦掉 `assets/` 下的入口脚本请求时：英文读者看到英文失败行且 `<html lang="en">`；浏览器语言为中文的读者看到中文那套。
- 版本行结构一字不动（`scripts/verify-dist.mjs` 按字符串匹配它，`scripts/app-version.mjs` 在占位符缺失时会直接抛错）。
- 判定脚本不含界面文案。

Notes:
- 从 `dist` 起静态服务、用请求拦截即可复现「脚本没到」的现场，不必断网。
- 人工验收仍按 handoff：断开脚本加载，确认失败行与 `<html lang>` 同存储选择、浏览器语言一致。`initLocale(null, ['en-US'])` 对静态页无效，这一条只能真机走。

## Cross-cutting Changes

- ADR 0025：兜底语言改为英文，补一句「无语言信号取英文」的理由。
- handoff：阶段 2 范围按现场事实改写（静态面只有两句；失败页属 bundle 内），阶段 5 措辞与 Phase 3 的决定对齐。
- 测试：`boot.test.mjs` 的断言方式整体改造（按语言取可见文案）；`locale.test.ts` 兜底期望反转；`app-ui.test.tsx` 三处期望改从字典取。
- 更新说明：启动提示与加载行改为跟随界面语言，属可观察变化，记一条。

## Deferred / Out of Scope

- `src/app-error-boundary.tsx` 的「请刷新页面后重试」：那是 overlay 已移除之后的运行期渲染失败，属阶段 5 的面。
- 设置面板、侧栏、编辑器、模板库、工具栏、应用菜单、操作说明的其余文案。
- 列表分隔与数字格式（阶段 3 起）。
- Shader API 文档链接跟随语言、`verify-dist` 文档断言放宽（阶段 5）。
- SDK 的中文 ABI 诊断、PWA manifest、`meta description`、`og:*` 等静态 SEO 文本。
- 不写「英文界面无残留中文」的自动检查脚本。
- 不动布局与断点：本阶段没有 React 界面，英文变长的溢出问题留给后面的面。

## Execution Notes

- 本 Plan 的目标文件就是本文件。执行 Agent 必须在完成任何阶段性任务后主动调用 `progress`，将实际结果与下一步原地登记到本 Implementation Plan；进入人工验收前登记 `awaiting-human`，人工验收结束后依据用户反馈再次调用 `progress` 更新状态。每次返回用户前，若有尚未登记的阶段性进展，必须先调用 `progress` 同步。用户也可以手动调用 `/progress`。无实质状态变化时不重复写入。不要求为进度登记中断连续执行或另开 Agent。
- 运行测试前读 `.agents/rules/testing.md`：常规入口是仓库根目录 `npm test`；不得与其他项目并行跑；本机 GPU 类失败是既有基线，不要当回归。改动只涉及 HTML 与 i18n 时，最小可信范围是 `packages/app` 的 `boot`、`i18n`、`app-ui` 三个文件族。
- `typecheck` 分别跑 `npm run typecheck --workspace=n1paper-app`。仓库没有 lint 脚本。
- 注释、提交语言沿用仓库中文风格；新增或编辑的源文件带 SPDX 头。
- Phase 1 与 Phase 4 之间不构成完整的面，中间不要对外发布或让人验收。
