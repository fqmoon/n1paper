[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Implementation Plan：App 界面多语言 阶段 1（最小验证）

## Goal

在 `packages/app` 里立起多语言的机制骨架，并用「设置项名称被快捷键说明引用」这一条真实文案验证整套假设能成立：

1. 漏译与参数不一致在编译期失败，不靠脚本检查；
2. 取词不需要 provider / context / 订阅，语言是启动参数；
3. 切换语言靠重载，且重载前一定先完成落盘。

本阶段唯一的界面面是设置面板新增的「语言」分组。其余文案一律不动。

决定与排除项见 [ADR：App 界面多语言](../adr/0025-app-localization.md)，阶段划分见 [handoff：App 界面多语言](../handoff/app-i18n.md)。本文只把阶段 1 具体到改动面。

## Progress

- Current: 阶段 1 已完成，含人工验收（2026-12-10，用户在 iOS Chrome 实测）
- Next: 阶段 2——静态启动页两套文案、内联判定与启动失败解释进字典
- Blocker: 无；本机 WebGPU 不可用只影响渲染类用例，与本次改动无关

## Relevant Intent / Gate / Constraints

Gate（违反即方案不可用）：

- 不引入 provider、context、订阅或第三方 i18n 框架；语言在启动时解析一次，切换的唯一动作是「落盘 → 写偏好 → 重载」。
- 英文表必须以中文源表派生的键联合为键；漏键、多键、参数类型不一致必须是 `npm run typecheck --workspace=n1paper-app` 的失败。
- 重载前必须完成落盘；落盘失败时不得重载、不得丢内容。
- 字典不进 `packages/app/src/components`；公共组件仍由业务提供内容。
- 每个被迁移的面必须整块迁移，不留「同一句话一半内联一半字典」的长期中间态。

Constraints（仓库既有约定，执行时必须遵守）：

- `.agents/rules/testing.md`、`.agents/rules/ui-components.md`、`packages/app/src/components/README.md`。
- 新增源文件带 SPDX 头；注释与提交语言沿用仓库中文风格。
- 代码改动只留工作区，不暂存、不提交。

## Current State

只列会改变本阶段动作的事实。

- 文案集中处只有一处：`src/settings/setting-labels.ts` 的 `SETTING_LABELS`，被 `src/settings/settings-dialog.tsx`（帮助浮层的 `aria-label`）与 `src/input-guide/input-guide-panel.tsx`（`需开启“…”` 标记句）引用；`src/input-guide/input-guide-catalog.ts` 只引用其类型 `SettingLabelKey`。
- 设置面板结构：`SettingsDialog` 纯展示，值由 `App` 的 `useState` + `load*/save*`（`src/settings/app-settings.ts`，存储键前缀 `n1paper.app.`，存储写入失败静默吞掉）持有；`SettingsDialogHost` 只管理打开状态与焦点归还。
- 快捷入口与落盘：`src/autosave-scheduler.ts` 提供 `flush(): Promise<void>`，`src/app-runtime.ts` 用 `installAutosavePageLifecycle` 把 `beforeunload` 守卫接在自动保存与 Shader 草稿上；`endActiveStroke` 由 `App` 的 `inputRef` 提供。
- `flush()` 在笔画进行中会因 `saveCurrentPaper` 返回 `deferred` 而不结算等待者，所以**切换前必须先结束当前笔画**，否则 `await` 会挂住。
- Shader 编辑器是模态（`DialogRoot modal`），脏草稿只存在于编辑器打开期间，因此「设置面板开着 + Shader 草稿未保存」这个组合不可达；本阶段不需要为它做阻断界面。
- `<html lang="zh-CN">` 写死在 `index.html`；`src/main.tsx` 是唯一启动入口，`installAppDiagnostics()` 之后才 `createRoot(...).render(...)`。
- `SelectionGroup` / `SelectionGroupItem` 已是被 Toolbar 与图层快速选择条使用过的公共受控互斥选择组，语言分组直接复用它。
- 会影响本阶段的既有测试：
  - `src/settings/settings-dialog.test.tsx` 首个用例断言弹窗内 `button, [data-slot="slider-control"]` 共 12 个、且在 360×800 下正文无需滚动；
  - `src/input-guide/input-guide-panel.test.tsx` 已从 `SETTING_LABELS` 取值构造期望，改成一个函数即可跟随；
  - 设置项名称的两处字面量断言在 `settings-dialog.test.tsx`（`aria-label="手指书写说明"` 等）。
- 术语已存在：`docs/terminology/app.md` 有「手指书写（Finger Drawing）」「停顿擦除（Hold to Erase）」，英文取词沿用，不新建对照表。

## Technical Direction

- **字典是模块与类型，不是运行时服务。** 中文源表 `messages.ts` 用 `satisfies` 定形，导出 `Messages = typeof messages` 与 `MessageKey = keyof Messages`；英文表 `messages.en.ts` 用 `const english: Messages` 声明，漏键与参数不一致因此是编译错误。值形态按 ADR：无参数写字符串，有参数写函数。
- **取词是一个模块函数。** `i18n.ts` 持有模块级 locale 变量（默认 `zh-CN`），`initLocale()` 在 `main.tsx` 里、`render` 之前解析一次并写 `<html lang>`；`t(key, ...args)` 的参数类型由 `Messages[K]` 推断，`currentLocale()` 供 `Intl` 与界面显示。没有 provider，组件直接 import。
- **切换是一支带注入依赖的小函数。** `switchLocale(next, { endActiveStroke, flush, save, reload })` 顺序固定：结束笔画 → 等待落盘 → 写偏好 → 重载；落盘失败则抛错、不写偏好、不重载。把重载做成注入，测试才能在不真正刷新页面的前提下断言这个顺序。
- **语言名不进字典。** 选项文案用各自语言的原生名（「中文」「English」），避免英文界面里出现「Chinese」这种二次转述；只有分组标题进字典。
- **迁移形态**：`setting-labels.ts` 保留为「设置项名称 → 消息键」的单一映射（`SETTING_LABELS` 换成 `SETTING_LABEL_KEYS` 加 `settingLabel(key)`），这样「界面上的名字」与「快捷键说明引用的名字」仍然是同一处取值，互引承诺依旧可检查。

## Phases

### Phase 1：机制骨架与类型约束

Status: done
Result:
- `src/i18n/messages.ts`（中文源表）、`messages.en.ts`（`const english: Messages`）、`locale.ts`、`i18n.ts` 落地；`main.tsx` 在 `render` 前调用 `initLocale()`。
- 实测：删掉 `messages.en.ts` 任一条键 → `tsc --noEmit` 报 TS2741 并点名缺的键；恢复后通过。

Purpose:
- 先让「漏译编译失败」这件事可验证，任何界面都没接。

Changes:
- 新增 `src/i18n/messages.ts`：中文源表，本阶段只放本阶段要用的键：
  - `settings.interface.title`（分区标题「界面」，字符串）与 `settings.language.title`（行标签「语言」，字符串）
  - `setting.fingerDrawing.label`、`setting.holdToErase.label`（字符串）
  - `setting.helpLabel`（函数，参数是设置项名称，两侧都只用到这一个参数）
  - `guide.settingMarker`（函数，参数为设置项名称与需要的位置）
  导出 `Messages`、`MessageKey`、`MessageArgs<K>`。
- 新增 `src/i18n/messages.en.ts`：`const english: Messages`，英文取词沿用 `docs/terminology/app.md` 的术语（Finger Drawing / Hold to Erase），帮助标题用 `${name} help`，标记句用 `Requires ${name} on|off`。
- 新增 `src/i18n/locale.ts`：`AppLocale = 'zh-CN' | 'en'`、`LOCALE_STORAGE_KEY = 'n1paper.app.locale'`、纯函数 `resolveLocale(stored, languages)`（显式选择 > 浏览器语言 > 中文族走中文、其余走英文）、`loadLocale` / `saveLocale`（沿用 `AppSettingsStorage` 与静默失败模式）、`applyDocumentLang(locale, document)`。
- 新增 `src/i18n/i18n.ts`：模块级 locale（默认 `zh-CN`）、`initLocale()`、`currentLocale()`、`t()`。
- `src/main.tsx`：`render` 之前调用 `initLocale()`。

Gate:
- 删掉英文表任一条键、或把某个函数参数的元数改掉，`npm run typecheck --workspace=n1paper-app` 必须失败。
- `src/i18n/` 不 import 任何 React 或 `src/components` 模块。

Notes:
- 源表的键先只写本阶段用到的，不预铺阶段 3/5 的键；`Messages` 类型自动跟着长。
- `resolveLocale` 的浏览器分支只吃 `languages` 数组，不直接读 `navigator`，便于测试与阶段 2 的内联脚本对齐判定。

### Phase 2：切换链路（落盘 → 偏好 → 重载）

Status: done
Result:
- `src/i18n/locale-switch.ts` 的 `switchLocale` 接收注入依赖，顺序固定为结束笔画 → 落盘 → 写偏好 → 重载；`switchAppLocale` 是 App 侧的绑定（会话的 autosave + 画布的 endActiveStroke + `saveLocale` + `location.reload`），`App` 只负责传入 `workspaceSession?.autosave`。绑定独立成函数是因为它能在没有 GPU 的环境里被测。
- `locale-switch.test.ts` 固定了三件事：顺序；落盘拒绝时不写偏好、不重载；App 绑定确实抽的是传入的会话、没有会话时可完成、拒绝原样上抛给对话框。

Purpose:
- 把「切换语言不丢内容」这条 Gate 做成可测的一支函数，并接到 App 上。

Changes:
- 新增 `src/i18n/locale-switch.ts`：`switchLocale(next, deps)`，依赖注入 `endActiveStroke`、`flush`、`save`、`reload`；语义与顺序见 Technical Direction。
- `src/app.tsx`：新增 `switchLocale` 回调，依赖 `inputRef.current.endActiveStroke`、`workspaceSession.autosave.flush`、`saveLocale`、`location.reload`；作为 `onLocaleChange` 与 `locale={currentLocale()}` 一起传给 `SettingsDialogHost`。

Gate:
- 笔画进行中调用切换：先结束笔画，再等待落盘，最后才重载；落盘拒绝时既不写偏好也不重载。
- 不新增 React 状态来记录「正在切换」以外的语义；`App` 里不出现按 locale 分支的逻辑。

Notes:
- 落盘失败要把错误交给对话框展示（见 Phase 3），不要静默吞掉——现有 `save*` 静默的是偏好写入，不是文稿落盘。
- 写偏好失败沿用仓库既有的静默模式，后果是重载后回到浏览器语言；这是已知行为，不在本阶段加提示。

### Phase 3：设置面板的「语言」分组

Status: done
Result:
- 设置面板正文第一行新增语言分组（`SelectionGroup`，选项用各自语言的原生名），`locale` 与 `onLocaleChange` 由业务持有；切换失败用公共 `Status`（inline/error）说明，切换中重复点击被 ref 挡住并在失败后放开。
- 既有断言按真实行为更新：控件数 12→14（关闭、六个帮助、四个滑块、导出、两个语言选项）；360×800 下正文仍无需滚动，未改任何布局。

Purpose:
- 本阶段唯一的界面面，验证公共组件承载得住「两个选项、将来可扩第三种语言」。

Changes:
- `src/settings/settings-dialog.tsx`：新增 props `locale: AppLocale`、`onLocaleChange(next: AppLocale): Promise<void>`；新增一个 `section`（`settings-interface-heading` 标题「界面」+ 一行「语言」标签 + 右侧 `SelectionGroup`，组名由 `aria-labelledby` 指向行标签），放在正文第一行——语言决定下面每一段怎么读（走查后调整；初稿曾排在「诊断」之后）。
- `SelectionGroup` 两个选项值为 `'zh-CN'` / `'en'`，文案为原生名；选中即提交，不做二次确认。
- 切换失败（`onLocaleChange` 拒绝）在分组内用公共 `Status` 报出，不新增遮蔽层。
- `src/settings/settings-dialog.module.css`：不新增规则——这一行复用 `.toggleRow`（标签在左、控件在右），组因此与各开关、导出按钮落在同一右缘，也不覆盖公共组件的托盘与选中外观。

Gate:
- 分组走 `.agents/rules/ui-components.md` 与 `components/README.md`：受控、单选语义、单一 Tab 入口、方向键导航都由 `SelectionGroup` 提供，业务只给值、选项与布局。
- 英文名变长不得靠缩小控件解决；本阶段只做这一行，不预先改布局。

Notes:
- 位置在正文第一行：语言决定其余各段的读法，放在最后要滚到底才找得到。分区标题写「界面」、行标签写「语言」——标题负责分区，行负责这一项，两者不重复同一串。它与「诊断」里的导出确认状态都用公共 inline `Status`，因此在 section 里多一行隐藏态；两者一致，没有为语言另起一套反馈样式。
- 对话框接的是 `locale` 与回调，不直接读 `currentLocale()`，这样浏览器用例可以按需固定语言而不动存储。

### Phase 4：迁移设置项名称及其引用

Status: done
Result:
- `setting-labels.ts` 变成 `SETTING_LABEL_KEYS` + `settingLabel()`；设置面板两个 label、两处帮助浮层 `aria-label`、操作说明的标记句都改走字典，标记句整句迁移（含 `需开启/需关闭` 与引号）。
- 操作说明其余文案未动，`input-guide-panel.tsx` 顶部注释已写明其归属阶段 5。

Purpose:
- 用仓库里唯一的文案互引验证「一个键、两个面、两种语言」，并让带参数消息真的被用上。

Changes:
- `src/settings/setting-labels.ts`：`SETTING_LABELS` 换成 `SETTING_LABEL_KEYS`（值是指向 `MessageKey` 的映射，用 `satisfies` 收口）与 `settingLabel(key)`；`SettingLabelKey` 保持对外形态不变。
- `src/settings/settings-dialog.tsx`：两个开关的 `label` 与帮助浮层 `aria-label`（`setting.helpLabel(settingLabel(...))`）改走字典。
- `src/input-guide/input-guide-panel.tsx`：`需开启“…”` 整句改走 `guide.settingMarker`。**这一句必须整块迁移**——只把名称换成英文、句式留在中文，会得到「需开启“Finger Drawing”」，比不迁移更糟。
- `src/input-guide/input-guide-catalog.ts` 不变（只引用类型）。

Gate:
- 设置项名称只有一处来源；快捷键说明与设置面板两处显示的字符串在任何语言下都相等。
- 操作说明面板其余文案（意图名、按键名）本阶段保持中文，并在该文件顶部注释里写明归属阶段 5，避免被读成遗漏。

Notes:
- 这一处跨阶段迁移是有意的：引用设置项名称的那一行句式属于本阶段的验证样本，操作说明面板的其余部分仍属阶段 5。
- 英文下 `Requires Finger Drawing on` 比中文长，本阶段只确认不撑破面板，不做布局调整。

### Phase 5：测试、断言更新与验收

Status: done
Result:
- 新增 `locale.test.ts`、`locale-switch.test.ts`、`messages.test.ts`（键集合对齐、两种语言取值、跨面互引），操作说明补了英文渲染用例，设置面板补了语言分组用例。
- `npx vitest run src/i18n src/settings src/input-guide`：171 passed / 6 files。
- 全量 App browser 用例：1519 passed / 46 failed，失败全部落在 GPU 渲染与 WebGPU 能力探查文件（`WebGPU device has lost`，本机已知限制），无一条来自本次改动的面。
- `npm run typecheck --workspace=n1paper-app` 通过。
- 人工验收（iOS Chrome，2026-12-10）：切到英文后界面变英文，浏览器弹出「要不要翻译」提示（页面语言与浏览器语言不一致才有的提示，作为 `<html lang>` 与文案都正确的旁证）；切回中文复原；有未保存笔画时切换不弹确认且内容保留。
- 反向验证「手动刷新仍走原有守卫」在 iOS 上做不了：WebKit 不为 `beforeunload` 弹确认框，该平台副作用另记 [hardening：iOS 刷新会静默丢笔画](../hardening/app-ios-unload-unsaved-loss.md)。

Purpose:
- 让既有断言跟上新界面，并留下「机制成立」的可重复证据。

Changes:
- 新增 `src/i18n/locale.test.ts`：`resolveLocale` 的三条分支（显式优先、浏览器语言、兜底），以及 `applyDocumentLang` 写入 `<html lang>`。
- 新增 `src/i18n/locale-switch.test.ts`：调用顺序（先结束笔画、再落盘、最后重载）、落盘拒绝时不写偏好且不重载、选择与当前语言相同时不重载。
- 新增/扩展 `src/i18n/messages.test.ts`：英文表键集合与中文源表一致（类型已保证，这条是运行期兜底）；互引一条：`settingLabel(k)` 与 `guide.settingMarker(settingLabel(k), true)` 里出现同一串。
- `src/settings/settings-dialog.test.tsx`：补语言分组用例（当前语言选中、点击另一项回传 `'en'`、失败时显示状态）；更新首个用例的控件计数与「800px 无需滚动」断言——若新增分组确实让正文产生滚动，就按真实行为改成断言滚动发生在正文，不允许靠缩小控件让它继续成立。
- `src/input-guide/input-guide-panel.test.tsx`：期望值从 `SETTING_LABELS` 改为 `settingLabel()` / `guide.settingMarker()`。

Gate:
- `npm run typecheck --workspace=n1paper-app` 通过；手工验一次「删掉一条英文键 → typecheck 失败 → 恢复」。
- 本阶段用例与既有 App 用例一起通过，测试期望值都来自字典，不再有设置项名称的字面量。

Notes:
- 浏览器用例不要把 `location.reload` 真的执行；重载行为由注入的 `reload` 在 `locale-switch.test.ts` 里断言。
- 不改 `Intl.NumberFormat('zh-CN')`，那是阶段 3 的事。

## Cross-cutting Changes

- 存储：新增键 `n1paper.app.locale`，值为 `'zh-CN' | 'en'`；未写入时按浏览器语言解析，不提供「跟随系统」这一显式选项（未选择即等价于此）。
- 文档：`docs/dev/guide.md` 的 ADR 索引已在 HEAD 补过，本阶段不再动；阶段 1 完成后只把 `docs/handoff/app-i18n.md` 的状态段推进到「阶段 1 完成」，ADR 不动。
- 更新说明：本阶段无使用者可观察的行为变化（除设置面板多一个分组外），不记条目；模板默认名统一不在本阶段。

## Deferred / Out of Scope

- 静态启动页的两套文案与内联判定（阶段 2）。
- 设置面板其余文案、帮助长句、唯一那句复数、`Intl` 数字格式（阶段 3）。
- 图层侧栏、Shader 编辑器、模板库；公共层三处自有文案上提（阶段 4）。
- 工具栏、应用菜单、操作说明其余文案、更新说明、通知与状态；列表分隔、文档链接跟随语言、`verify-dist` 断言放宽（阶段 5）。
- 第三种语言、`zh-Hant`、SDK 文案、Shader 模板元数据翻译（ADR 已排除）。
- 「英文界面无残留中文」的自动检查脚本（ADR 明确不写）。

## Execution Notes

执行 Agent 必须在完成任何阶段性任务后主动调用 `progress`，将实际结果与下一步原地登记到本 Implementation Plan（`docs/progress/app-i18n-phase1.md`）；进入人工验收前登记 `awaiting-human`，人工验收结束后依据用户反馈再次调用 `progress` 更新状态。每次返回用户前，若有尚未登记的阶段性进展，必须先调用 `progress` 同步。用户也可以手动调用 `/progress`。无实质状态变化时不重复写入。不要求为进度登记中断连续执行或另开 Agent。

- 动手之前先读 `.agents/rules/ui-components.md`、`packages/app/src/components/README.md`、`.agents/rules/testing.md`；本机 `tmp/testing-local.md` 存在时按其记录执行浏览器测试。
- 测试入口用根目录 `npm test`；单独调试 App 时不得与根目录测试或另一 App 测试进程并行。
- 已知会挡路的两个点，动手时不要当成新发现：`flush()` 在笔画进行中不结算（先 `endActiveStroke`）；设置面板首个用例的控件计数与「800px 无需滚动」假设会因为新增分组失效。
- `src/i18n/` 里的注释要写清「为什么语言是启动参数而不是状态」，避免后续把它改回 provider。
