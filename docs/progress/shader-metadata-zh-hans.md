[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Implementation Plan：Shader 元数据收窄为默认文本与简体中文

## Goal

把 Shader 元数据的语言语义从「通用 BCP 47 语言变体」收窄为「无标签默认文本 + 明确的简体中文变体 `[zh-Hans]`」：

- 无标签值是默认/通用文本，不带任何语言身份，SDK 不引入「英文」概念；
- 唯一被接受的语言标签是 `zh-Hans`，其余标签（包括 `zh`、`zh-CN`、`en`）一律报诊断；
- 匹配只做精确标签匹配，不做主语言子标签、地区或文字推断；
- 修正 ADR、文档、术语、注释、变量名、代码行为、模板与测试中所有按旧语义写下的内容，覆盖 App 与 SDK。

上一轮的实现与文档已在提交 `4df1ed9` 落盘；本轮在其上修正，不改写历史提交。

## Progress

- Current: Phase 1–4 已完成，typecheck 与受影响用例已跑
- Next: 如需，在有 WebGPU 的机器复核能力测试与 GPU 渲染用例
- Blocker: 无（本机 WebGPU 不可用属既有环境边界）

## Relevant Intent / Gate / Constraints

Intent：

- SDK 侧没有「英文」概念；无标签值是默认/通用文本。
- 特殊语言只有简体中文，语义上必须明确表示简体中文，标签用 `zh-Hans`，不能用含义宽泛的 `zh`。
- 不扩大支持范围：不做通用多语言匹配，不做任何语种/文字推断。
- 宿主在显示点按自己解析出的界面语言请求变体；SDK 不读环境、不持有语言状态。
- 版本保持 Shader API 21、兼容下限 20（v21 尚未发布，`packages/sdk` 版本仍是 0.50.1，CHANGELOG 没有新版本条目，不需要再升版本）。

Gate：

- 源码里只有 `[zh-Hans]` 被接受（大小写不敏感，`[ZH-HANS]` 等同）；其它标签（含 `[zh]`、`[zh-CN]`、`[zh-Hans-CN]`、`[en]`、`[en-GB]`）按非法或不支持的语言标签诊断。标签仍只能挂在 `name`、`label`、`description` 上。
- 同一属性同一标签写两次仍是重复属性诊断；大小写不同也算同一个标签，`[zh-Hans]` 与 `[zh-hans]` 仍算重复。
- 返回形状：无标签值仍在 `name` / `label` / `description`；简体中文变体在 `name_zh_hans` / `label_zh_hans` / `description_zh_hans`；不再产生任何其他后缀字段。公开类型不再用 `name_${string}` 这类泛化模板索引签名，而是精确的可选字段 `name_zh_hans?` / `description_zh_hans?` / `label_zh_hans?`，从类型上就排除 `zh` 等模糊后缀。
- 选择规则只有两级回落，且不扫描对象键：选择函数直接读取两个固定字段 `record[field]` 与 `record[`${field}_zh_hans`]`；请求的语言标签在忽略大小写后精确等于 `zh-Hans` 且固定变体字段为非空字符串时取变体；否则取无标签默认值；默认值不存在时再取固定变体字段；两者都没有返回空。不做前缀匹配、通配符遍历或主语言子标签匹配；`zh_hans` 只是字段后缀，不是可接受的请求标签（请求必须传语言标签 `zh-Hans`）。
- 宿主传 `zh-CN`、`zh-TW`、`zh`、`en` 都不能命中 `[zh-Hans]`；App 在显示点显式把 `zh-CN` 映射成 `zh-Hans`，其它界面语言不请求变体、落到默认文本。
- 八份内置模板的标签全部是 `[zh-Hans]`，中文文本逐字不变，WGSL 代码不动。
- 元数据仍是展示元数据：不生成 WGSL 读取函数、不影响渲染/管线/参数值/持久化；元数据块任何诊断仍整体回落。
- 「只写带标签的值、没有默认值」仍合法，所有读者取该变体。
- 仓库内当前生效的 ADR、SDK 指南（英文与中文）、术语、开发指南、代码注释、注释性命名与用例全部与新语义一致；App 侧保留自己的界面语言概念（`zh-CN` / `en` 与英文兜底），不把这套概念带进 SDK。

Constraints：

- 新建或编辑的源文件（含 `.md`）带 SPDX 协议头。
- 改动只留工作区，不暂存、不提交（除非用户另行要求）。
- 改 App 界面前读 `.agents/rules/ui-components.md` 与 `packages/app/src/components/README.md`；跑测试前读 `.agents/rules/testing.md`。本方案只改显示点取值与注释，不改 UI 组件。
- 不新增状态变量：语言仍是启动参数，只在页面加载时解析一次。
- SDK 文档英文为准、中文是同目录 `.zh.md`；文档只写 Shader 作者可观察的语义。

## Current State

提交 `4df1ed9` 之后的现状（本轮要修正的对象）：

- SDK 能力：
  - `packages/sdk/src/shader-abi.ts`：`SHADER_API_VERSION` 21、`COMPATIBLE_SHADER_API_VERSION` 20；`LocalizedTextField`、`selectLocalizedText`、`LANGUAGE_TAG`（通用 BCP 47 子集正则）；`title` 行与参数行的属性名解析支持任意合法标签；`declaredDisplayText` 把标签转成 `_${tag}` 后缀；选择函数按「精确 → 主语言子标签（裸主标签优先）→ 默认 → 第一个语言字段」取值。注释与示例写的是 `name_zh`、`label_en_gb`、`zh-CN finds zh or zh_hans`。
  - `packages/sdk/src/index.ts`：导出 `selectLocalizedText`、`LocalizedTextField` 及版本判据。
  - `packages/sdk/src/shader-abi.test.mjs`：包含 `[zh]`、`[en-GB]` 合法用例、`zh-CN` 命中 `[zh]`、`zh-CN` 优先裸 `zh` 的断言。
  - `packages/sdk/src/rollerball-pen.wgsl` 与 `brush-material.test.mjs`、`layer.test.mjs` 里的 `name_zh` / `label_zh` 等断言。
- App 消费点：
  - 三个显示点把 `currentLocale()`（`'zh-CN' | 'en'`）直接传给选择函数：`packages/app/src/paper-editor/layer-sidebar.tsx`、`packages/app/src/shared/shader-parameters/shader-params-panel.tsx`、`packages/app/src/template-library/template-library.tsx`。
  - 相关用例：`layer-sidebar-parameters.test.tsx`、`shader-params-panel.test.tsx`、`template-library.test.tsx`（`name[zh]` 源码夹具）、`paper-background.test.ts`（`label_zh` / `description_zh`）、`rainbow-render.test.mjs`（`name_zh` 等）、`system-shader-templates.test.ts`（模板守卫按 `[zh]` 与 `${field}_zh` 检查）、`paper-hud.test.ts`、`app-ui.test.tsx` 等受影响断言。
  - `packages/app/src/toolbar/contracts.ts` 直接复用 SDK 的 `ShaderMetadata`，类型随后缀字段自动跟着走。
- 模板：8 份 `.wgsl`（1 份在 SDK、7 份在 App）全部写英文默认 + `[zh]` 覆盖；HUD 与 Cornell 的效果名是专名、不写中文变体。
- 文档现状：
  - `docs/adr/0026-shader-metadata-localization.md`（当前有效 ADR，已实现状态）写的是通用 BCP 47 子集、`[zh]` 示例、主语言子标签回落、不引入语言列表、英文默认/英文读者。
  - `docs/adr/0008-shader-name.md`、`docs/adr/0025-app-localization.md` 指向 0026，描述语言标签/元数据随源码走，未固定标签字面。
  - `docs/dev/guide.md`：模板投稿要求写「英文默认值、中文用 `[zh]` 覆盖」。
  - `docs/terminology/sdk.md`：「语言变体」示例写 `label[zh]="颜色"`，定义偏通用多语言。
  - `packages/sdk/docs/shader-api.md` 与 `.zh.md`：有「Declaring display text in more than one language」一节，写通用 BCP 47 形状、`[zh]` 示例、`zh-CN` 命中 `[zh]`、语言标签属于 v21；`shader-abi.test.mjs` 会读取这两份文档做标题与示例可组合性检查。
  - `packages/sdk/CHANGELOG.md`、`README.md` 只有版本 21/20 数字，不描述语言规则；`docs/adr/version-numbering.md` 只写版本数字；`docs/progress/shader-metadata-localization.md` 是上一轮执行记录，含旧语义描述。
- 旧语义在仓库内的位置可通过 `rg -n "\[zh\]|_zh\b|zh-CN|zh-Hans|en_gb|英文默认|主语言"` 扫到（排除 `docs/progress/shader-metadata-localization.md` 时即当前生效面）。

## Technical Direction

- **语法只支持一个标签 `zh-Hans`。** 源码里接受的大小写不敏感（`zh-Hans` / `zh-hans`），但拒绝一切其他标签，诊断文案明确说只支持 `zh-Hans`，不再描述 BCP 47 通用形状。标签仍只允许挂在 `name` / `label` / `description` 上，挂到其它属性仍按未知/非法属性报错。这样既不引入语言列表，也不假装支持任意语言。
- **输出字段固定为 `_zh_hans` 后缀。** 沿用「旧字符串字段不动、加后缀字段」的对外形状，后缀由标签小写、`-` 换 `_` 得到；因为只允许一个标签，每个字段最多一个变体字段。
- **选择函数去掉通用匹配。** 保留导出的选择函数与字段类型名称（它们不表达英文/中文假设，且并非本轮新增），但语义收窄为直接读固定字段：请求标签忽略大小写后精确等于 `zh-Hans` 且有非空固定变体 → 取变体；否则取无标签默认；默认缺失时取该固定变体；都没有返回空。不做 `Object.keys` 扫描、前缀匹配或任何通配符式查找；请求标签必须传语言标签 `zh-Hans`（大小写可变），不把字段后缀 `zh_hans` 当地址。对畸形输入、空串仍按未声明处理。函数参数与注释里的「locale / each language / variants」改成「language tag / default + Simplified Chinese variant」口径；内部不再需要遍历多个变体、主语言比较等逻辑。
- **App 显式做一次语言映射。** 不改 `AppLocale`（仍是 `zh-CN` / `en`），也不把 `zh-CN` 交给 SDK 猜。在 App 的 i18n 层（或显示点共用的本地辅助）增加一个纯映射：`zh-CN` → `zh-Hans`，其他界面语言不请求变体（可传空串或保持不匹配的字符串，走默认）。三个显示点统一使用它，避免三处重复写条件。
- **变量名与注释的修正范围**：
  - 源码标签、字段后缀、测试夹具与断言：`[zh-Hans]`、`name_zh_hans`、`label_zh_hans`、`description_zh_hans`。
  - SDK 内部标识：`LANGUAGE_TAG` 及通用语言措辞改为只表达简体中文的约束（如 `SIMPLIFIED_CHINESE_TAG` 或等价命名）；`language` / `locale` 类局部变量改为明确表示语言标签的名称；去掉 `variants` 这类暗示多语言的集合命名（以单一变体字段处理）；注释不再出现 `name_zh`、`label_en_gb`、`primary subtag`、`English default` 等旧语义。
  - App 与测试里的辅助变量、用例标题（例如 `localized('zh-CN')`、`chineseField`）同步改成简体中文/`zh-Hans` 口径；App 自己的 `currentLocale` / `en` 界面语言命名保留，因为它属于 App 界面语言，不是 SDK 元数据语义。
  - 公开函数名与类型名 `selectLocalizedText` / `LocalizedTextField` 保留；若执行中发现某个标识仍表达旧语义（英文/通用语言），在同一轮改名并同步导出、调用点与文档。
- **版本不升。** v21 仍未发布（SDK 0.50.1，无 v21 条目）；修正的是同一版 v21 的语法与语义。兼容下限仍 20；v20 源码行为不变。
- **不做迁移。** 未发布版本之间没有历史持久化数据；已有 v20 文稿与模板源码不含语言标签，不受影响。用户若手写旧 `[zh]`，本轮按诊断处理并整块回落（符合「不支持标签即诊断」的规则）。

## Phases

### Phase 1: SDK 语法、返回字段与选择规则收窄

Status: done

Result:
- `shader-abi.ts` 只接受大小写不敏感的 `zh-Hans`；输出精确字段 `name_zh_hans` / `label_zh_hans` / `description_zh_hans`，公开类型改为精确可选字段；选择函数直接读两个固定字段，删除了键扫描、主语言回落与多语言遍历。
- `shader-abi.test.mjs` 覆盖新标签、大小写等价、旧标签/其他标签诊断、重复、固定字段读取、`zh-CN`/`zh-TW`/`zh`/`zh_hans` 不命中、旧字段不参与匹配。
- 证据：`npm run typecheck --workspace=n1paper` 通过；SDK 浏览器 `shader-abi` / `brush-material` / `layer` / `layer-file` 296 passed（含审查后新增的空白标签与诊断文案断言）。

Purpose: 让 SDK 只表达「默认文本 + 简体中文 `zh-Hans`」，并给出精确匹配行为。

Changes:
- `packages/sdk/src/shader-abi.ts`
  - 标签校验只接受 `zh-Hans`（大小写不敏感），其它标签报诊断；错误文案说明只支持 `zh-Hans`。保留标签只能挂在 `name` / `label` / `description` 的约束、重复标签诊断、空值视为未声明。
  - 字段后缀按 `zh-Hans` 归一成 `_zh_hans`（`name_zh_hans`、`label_zh_hans`、`description_zh_hans`）。
  - 选择函数改为直接读取固定字段：请求标签忽略大小写后精确等于 `zh-Hans` → `record[field + '_zh_hans']`（非空）；否则 `record[field]`；默认缺失时再取固定变体字段；删除键扫描、前缀匹配、主语言子标签匹配、裸主语言优先与遍历多字段逻辑；不把 `zh_hans` 接受为请求标签。参数名、注释同步改为语言标签与简体中文语义。
  - `LocalizedTextField`、`ShaderParamText`、`ShaderMetadata` 的注释同步更新；删除 `name_${string}` / `description_${string}` / `label_${string}` 这类泛化模板索引签名，改成精确可选字段 `name_zh_hans?`、`description_zh_hans?`、`label_zh_hans?`；不再示例 `name_zh` / `label_en_gb`。
- `packages/sdk/src/index.ts`：导出名单不变（已导出选择函数、字段类型与版本判据），检查注释/注释性内容无需改动。
- `packages/sdk/src/shader-abi.test.mjs`
  - 语法用例改为 `[zh-Hans]` 合法与大小写不敏感；`[zh]`、`[zh-CN]`、`[zh-Hans-CN]`、`[en]`、`[en-GB]`、`[ja]` 等一律报诊断；重复标签（同大小写与不同大小写）仍报诊断；挂到数值/控制/内建属性仍报错。
  - 字段形状断言改为 `name_zh_hans` / `label_zh_hans` / `description_zh_hans`；确认不出现 `_zh` 等旧后缀。
  - 选择函数用例：请求 `zh-Hans`（以及 `zh-hans`、`ZH-HANS` 等大小写变体）取固定变体字段；请求 `zh_hans`（下划线字段后缀，不是语言标签）、`zh-CN`、`zh-TW`、`zh`、`en` 都不命中，取默认；默认缺失时取固定变体；空/畸形输入返回空；同时存在异常遗留字段（如 `name_zh`、`name_en_gb`）不被选中。
  - 元数据块整体回落、label 字符集按语言分别校验等既有用例同步到新标签。
- 不改 `packages/sdk/src/brush-material.ts`、`layer.ts` 的生产逻辑（仅随扫描结果变化）；不改任何渲染/合成路径。

Gate:
- 无标签源码解析结果、合成结果、参数表、版本兼容（v20/v21 接受、v19/v22 拒绝）不变。
- `[zh-Hans]` 源码产出固定后缀字段；任何其他标签导致整块元数据回落；选择函数不把 `zh-CN`、`zh-TW`、`zh` 当简体中文。

Notes:
- 不引入公共语言枚举或新导出类型；只收窄现有行为与命名。
- 文档与模板测试会在后续 Phase 完成后一起验证 `shader-abi.test.mjs` 的文档用例。

### Phase 2: 八份内置模板改用 `[zh-Hans]`

Status: done

Result:
- 8 份 `.wgsl` 全部改为 `[zh-Hans]`，只改元数据标签；模板守卫与 SDK/App 夹具改为 `_zh_hans`，新增不出现旧 `[zh]` 标签的断言。
- 证据：`system-shader-templates`、`paper-background`、`paper-hud` 通过；`rainbow-render` 3 条渲染用例因本机 WebGPU device lost 失败（属环境边界）。

Purpose: 让随项目发布的内容明确标成简体中文变体，默认文本仍是默认文本。

Changes:
- 8 份 `.wgsl`（`packages/sdk/src/rollerball-pen.wgsl`，`packages/app/src/shaders/{grid-paper,hud,falling-leaves,rainbow,ghost-pen,outline-pen,persist-cornell-box}.wgsl`）把全部 `[zh]` 标签替换为 `[zh-Hans]`；中文文本逐字不变，英文默认文本不变，WGSL 代码一字不动；HUD 与 Cornell 的效果名仍不写变体。
- 同步模板守卫与元数据断言：
  - `packages/app/src/templates/system-shader-templates.test.ts`：注释、字段名（`_zh_hans`）、选择函数请求 `zh-Hans`、守卫检查每个字段的英文默认与非空 `zh-Hans` 变体、模板目录名与 `[zh-Hans]` 声明名比对；补一条旧 `[zh]` 不再出现的守卫。
  - `packages/app/src/templates/rainbow-render.test.mjs`、`packages/app/src/paper-background.test.ts`、`packages/app/src/paper-hud.test.ts`、`packages/app/src/templates/*` 中所有 `*_zh` 夹具/断言改 `*_zh_hans`。
  - `packages/sdk/src/brush-material.test.mjs`、`packages/sdk/src/layer.test.mjs` 中默认笔刷元数据断言改 `name_zh_hans` / `description_zh_hans` 等；`packages/sdk/scripts/stroke-point-abi.test.mjs`、`packages/sdk/src/paper-file/layer-file.test.mjs` 只在涉及版本/元数据时核对。

Gate:
- 8 份模板只用 `[zh-Hans]`；中文变体文本与旧文逐字一致；任意源码只改元数据标签、渲染行为不变。
- 模板解析无诊断，模板目录名仍与 `zh-Hans` 效果名一致。

Notes:
- 不修改模板目录那条中文 `name`（属已记录的待定项）。
- 不修改模板库菜单标题逻辑以外的模板目录数据。

### Phase 3: App 显示点显式映射简体中文

Status: done

Result:
- `i18n/i18n.ts` 新增纯映射 `shaderTextLanguageTag()`（`zh-CN` → `zh-Hans`，其他界面语言返回空串走默认）；侧栏、参数面板、模板库菜单头统一使用。
- 更新 App 夹具/断言与 i18n 映射用例（含模板库「只有变体、没有默认值」的界面级用例，审查后补充）；证据：`shader-params-panel`、`layer-sidebar-parameters`、`shader-editor-parameters`、`template-library`（非 GPU 用例）、`app-ui`、`messages`（新增映射用例）通过。
- 测试前重新执行了 `npm run build:debug --workspace=n1paper` 以更新 App 消费的 SDK 产物。

Purpose: 让 App 在 `zh-CN` 界面明确请求 `zh-Hans` 变体，在其它界面落到默认文本，同时不让 SDK 猜 App 的 locale。

Changes:
- 在 `packages/app/src/i18n` 增加单一映射（纯函数，不引入状态）：`zh-CN` → `zh-Hans`，`en` 不请求变体（返回空字符串或等价的不匹配值，使选择函数取默认）；命名与注释按简体中文语义写。
- 三个显示点统一使用该映射：
  - `packages/app/src/paper-editor/layer-sidebar.tsx`
  - `packages/app/src/shared/shader-parameters/shader-params-panel.tsx`
  - `packages/app/src/template-library/template-library.tsx`
- 更新 App 用例：
  - `layer-sidebar-parameters.test.tsx`：元数据夹具 `name_zh` / `description_zh` 改 `name_zh_hans` / `description_zh_hans`；`zh-CN` 界面显示中文、`en-US` 界面显示默认；只写 `zh-Hans` 变体时英文界面也取该变体；确认 `zh-CN` 映射确实生效。
  - `shader-params-panel.test.tsx`、`shader-editor-parameters.test.tsx`：夹具与断言同步；补/改参数面板在简体中文与英文下的显示断言。
  - `template-library.test.tsx`：源码夹具 `name[zh]` / `description[zh]` 改 `[zh-Hans]`，菜单标题断言按语言区分。
  - `app-ui.test.tsx` 与其它受影响用例只改被元数据字段/标签影响的部分。
- 不改 `AppLocale` 类型、`currentLocale()` 行为、语言切换与重载机制；不改公共 UI 组件。

Gate:
- App 中文界面下元数据仍显示中文，英文界面显示默认文本；所有三个显示点走同一映射，不把 `zh-CN` 直接交给 SDK。
- 不新增状态、不引入订阅；类型检查通过。

Notes:
- 映射函数是 App 侧的界面语言到 Shader 文本标签的转换，不是通用语言解析；不处理 `zh-TW`、`zh-HK` 等其它中文（App 本身只支持 `zh-CN` / `en`）。

### Phase 4: ADR、文档、术语与全仓注释/标识清扫

Status: done

Result:
- 原地改写 ADR 0026，核对 0008 / 0025、开发指南、术语表、SDK 英文与中文指南；SDK 源码注释与局部变量改名为 `languageTag` / `SIMPLIFIED_CHINESE_TAG` 等，测试变量同步。
- 全仓 grep 确认当前生效面不再有旧 `[zh]`、`_zh` 字段、`英文默认` 或主语言回落表述（仅保留测试反例、文档明确拒绝的标签与历史执行计划）。
- 证据：`npm run typecheck --workspace=n1paper-app` 通过（先重建 SDK 类型）；SDK docs 用例随 `shader-abi.test.mjs` 通过。

Purpose: 让当前生效的文字资产与代码完全一致，并清掉旧语义残留。

Changes:
- `docs/adr/0026-shader-metadata-localization.md`（当前 ADR，直接改写，不留墓碑）：
  - 决定改为「无标签默认/通用文本 + 唯一特殊变体简体中文 `[zh-Hans]`」；
  - 删除通用 BCP 47 子集、不引入语言列表、`[zh]` 示例、主语言子标签回落、`zh-CN` 命中 `[zh]`、「英文默认/英文读者」等旧表述；
  - 明确只接受 `zh-Hans`、其它标签诊断；选择函数只做精确匹配；App 负责把界面语言映射成 `zh-Hans`；
  - 版本仍为 21，旧源 v20 照常合成，说明未发布版本内的修正不升版；
  - 同步「后果」里涉及文档、模板、测试、诊断文案的条目。
- `docs/adr/0008-shader-name.md`、`docs/adr/0025-app-localization.md`：核对指向 0026 的表述，凡把元数据语言说成通用多语言、英文默认或旧标签的字面改成当前语义；保留它们原本的职责边界。
- `packages/sdk/docs/shader-api.md` 与 `shader-api.zh.md`：
  - 标题保持 API v21；
  - 改写「展示文本多语言」一节为默认文本与简体中文变体：语法固定 `[zh-Hans]`（大小写不敏感），其它标签报诊断；示例改 `name[zh-Hans]`、`label[zh-Hans]`、`description[zh-Hans]`；
  - 选择规则写：宿主若要简体中文传 `zh-Hans`，精确匹配；否则默认；默认缺失取变体；说明 `zh-CN`/`zh-TW`/`zh` 不等于 `zh-Hans`，由宿主自己决定界面语言对应关系；
  - 更新 `label` / `description` 段与元数据块版本说明里的「language-tagged」措辞；中文与英文语义一一对应，只写作者可观察语义，不写内部结构。
- `docs/terminology/sdk.md`：
  - 「语言变体」条目改为简体中文变体语义，示例 `label[zh-Hans]="颜色"`，强调默认文本无语言身份、SDK 不接收也不保存界面语言；
  - 核对 Shader 名称、参数定义、元数据块条目里相关措辞。
- `docs/dev/guide.md`：模板投稿声明约定改成默认文本 + 中文用 `[zh-Hans]`；版本段核对仍写 21/20。
- 全仓注释与命名检查：
  - SDK 源码、类型、测试、App 显示点/测试夹具与注释中所有 `name_zh`、`label_zh`、`description_zh`、`[zh]`、`en_gb`、「英文默认」「主语言」「language variant 多个」等旧语义残留全部清除；
  - 非 Shader 元数据语义的 App 多语言代码（`AppLocale`、`zh-CN`、英文兜底、i18n 字典等）保留，不误改；
  - `docs/progress/shader-metadata-localization.md` 视为上一轮历史执行记录，不改写其记录内容；本轮新计划成为当前语义依据。
- `packages/sdk/CHANGELOG.md`、`README.md`、`docs/adr/version-numbering.md`：核对只出现版本 21/20，无语言规则描述则不改；如发现旧语义措辞一并修正。

Gate:
- 英文指南与中文指南语义一致；文档示例可被扫描器通过（`shader-abi.test.mjs` 的文档标题与可组合性用例通过）。
- 仓库当前生效面（代码、注释、模板、测试、ADR、指南、术语、开发指南）不再出现把默认文本叫英文、把 `zh` 当简体、主语言回落或通用 BCP 47 支持的表述。
- 历史进度文件不改写；不修改与 Shader 元数据无关的 App 多语言内容。

Notes:
- 按项目文档约定：SDK 对外文档英文为准、中文同目录 `.zh.md`；文档不加入完整可粘贴 Shader 示例；ADR 过期内容直接改或删。
- 所有新建或编辑的 `.md` 带 SPDX 头（本轮新增文件已带）。

## Cross-cutting Changes

- 公共契约变化（相对提交 `4df1ed9`）：标签从任意 BCP 47 子集收窄为仅 `zh-Hans`（大小写不敏感，规范字段后缀固定 `_zh_hans`）；公开类型由泛化索引签名收窄为精确可选字段 `name_zh_hans?` / `description_zh_hans?` / `label_zh_hans?`；选择函数改为直接读固定字段，删除键扫描/通配符式匹配/主语言子标签/裸主标签/首字段回落，仅精确标签（忽略大小写）→ 默认 → 固定变体。导出的函数名与类型名、版本常量、扫描调用链、`N1PaperOptions` 不变。
- App 侧新增一个界面语言到 `zh-Hans` 的纯映射辅助；三个显示点共用；不改状态、持久化与语言切换流程。
- 模板文本与测试夹具统一为 `[zh-Hans]` / `_zh_hans`。
- 文档资产：ADR 0026 原地改写，ADR 0008/0025 核对，SDK 双语文档、术语与开发指南同步。
- 版本保持 21/20；无二进制/容器格式变化，无迁移。

## Deferred / Out of Scope

- 将来若需要支持第三种语言或繁体中文，另立方案；本轮不设计通用语言注册表或推断规则。
- 模板目录 `name` 是否从源码取，仍按原待定项不处理。
- SDK 中文 ABI 卫生诊断的改写、诊断导出英文改写不在本轮。
- 发版流程（包版本号、CHANGELOG 新版本条目）不在本轮。
- 不改写 `docs/progress/shader-metadata-localization.md` 的历史记录内容。

## Execution Notes

执行 Agent 必须在完成任何阶段性任务后主动调用 `progress`，将实际结果与下一步原地登记到本 Implementation Plan；进入人工验收前登记 `awaiting-human`，人工验收结束后依据用户反馈再次调用 `progress` 更新状态。每次返回用户前，若有尚未登记的阶段性进展，必须先调用 `progress` 同步。用户也可以手动调用 `/progress`。无实质状态变化时不重复写入。不要求为进度登记中断连续执行或另开 Agent。

- 动手前先读：`.agents/rules/testing.md`（跑测试前）、`.agents/rules/ui-components.md` 与 `packages/app/src/components/README.md`（碰 App 界面前）、`AGENTS.md` 的文档约定。
- 所有新建或编辑的源文件加 SPDX 头；改动只留工作区，不暂存、不提交。
- 验证：`npm run typecheck --workspace=n1paper` 与 `npm run typecheck --workspace=n1paper-app`；按测试规则跑受影响用例：
  - SDK：`shader-abi`、`brush-material`、`layer`、`layer-file`、`stroke-point-abi` 节点脚本；
  - App：`system-shader-templates`、`paper-background`、`paper-hud`、`rainbow-render`、`shader-params-panel`、`layer-sidebar-parameters`、`shader-editor-parameters`、`template-library`、`app-ui` 及被夹具改动触及的用例。
  - 真实 WebGPU 渲染类用例按本机测试边界汇总；`template-library` 的 5 条 GPU 预览用例若因无 WebGPU 失败按环境边界报告，不绕过、不跳过。
- 收尾检查：用 `rg -n "\[zh\]|_zh\b|name_zh\b|label_zh\b|description_zh\b|en_gb|英文默认|主语言"` 扫当前生效面（排除历史 `docs/progress/shader-metadata-localization.md`），确认无旧语义残留；确认 8 份模板只改元数据标签。
- 审查返工（2026-12-15）：按独立 review 补英文指南的 `description[zh-Hans]` 说明、去掉选择函数对请求标签的 `trim()` 并补空白标签断言、补不支持标签的诊断文案断言与 `[zh_hans]` 反例、模板库补只有变体的双语言用例、测试命名改为简体中文/默认文本口径。
- 本轮验证记录（2026-12-15）：
  - `npm run typecheck --workspace=n1paper`、`npm run build:debug --workspace=n1paper`、`npm run typecheck --workspace=n1paper-app` 通过。
  - SDK 节点：2 files / 4 tests passed。
  - SDK 浏览器：能力测试 `webgpu-capability.test.mjs` 1 failed（`Instance dropped in popErrorScope`，本机 WebGPU 环境边界）；其余 4 个受影响文件 295 tests passed。
  - App 浏览器：11 个文件 248 tests passed / 10 failed；失败为能力测试 1、`template-library` 真实 WebGPU 预览 5、`rainbow-render` WebGPU device lost 3，以及既有无关失败 `messages.test.ts` 的 `no English value is left in the source language`（`settings.language.zh: 中文`，未在本轮范围内修改）。
- 上一轮文档与代码在 `4df1ed9`；本轮不要 amend 或篡改该提交。
