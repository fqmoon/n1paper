[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Implementation Plan：Shader 元数据多语言

## Goal

让 Shader 源码自带的展示文本支持多语言：`title` 行的 `name` / `description` 与每个参数声明的 `label` / `description` 可以在同一份源码里写多种语言，由宿主传入的语言选出变体。Shader API 从 20 升到 21，兼容下限保持 20；八份内置模板改为英文默认 + `[zh]` 覆盖。

决定见 [ADR：Shader 元数据在源码里声明多语言](../adr/0026-shader-metadata-localization.md)。

## Progress

- Current: Phase 1–5 已完成，实现与用例迁移落地；待用户确认或进一步人工验收
- Next: 如需，复核 GPU 相关用例（本机 WebGPU 不可用，未跑）
- Blocker: 无（本机 GPU 渲染类用例属既有环境边界）

## Relevant Intent / Gate / Constraints

Intent：

- 多语言做进 Shader 源码的元数据语法，不做宿主侧翻译表、不按语言发多份源码。只覆盖四个文本字段：`title` 的 `name` / `description`、参数的 `label` / `description`；其余字段不带语言。
- SDK 解析出全部语言变体并原样交给宿主，自己不知道当前语言；匹配规则由 SDK 导出的一个函数实现一次，宿主在显示时调用它。
- 版本：20 → 21，兼容下限保持 20。元数据是展示性的，既有源码行为不受影响；升版是为了让旧运行时把新源码当作版本不兼容处理，而不是把语言标签判成未知属性、整块丢掉元数据。

Gate：

- 语法是属性名后的方括号标签：`label="Color" label[zh]="颜色"`；标签取 BCP 47 子集、比较不区分大小写；只允许挂在 `name`、`label`、`description` 上，挂在数值属性上按未知或非法属性诊断。
- 回落只有两级：命中当前语言的变体 → 否则用无标签的默认值；没有默认值时，已声明的那个变体就是所有读者的值。不得引入第三级。
- 匹配按主语言子标签：宿主传 `zh-CN` 时源码写 `[zh]` 必须命中；实现放在 SDK 导出的选择函数里，不摊到各自定义。
- 有变体不要求有默认值，不据此报错。
- 标签非法、同属性同语言重复仍然是诊断；元数据块「出一个诊断就整体回落」的规则不变。
- 公共返回形状是「旧字符串字段不动、只加语言后缀字段」：无标签值仍在 `name` / `label` / `description` 上，其他语言是同前缀的下划线后缀字段（标签小写、`-` 换 `_`，如 `name_zh`、`label_en_gb`）；选择由导出的 `selectLocalizedText(记录, 字段, locale)` 完成。旧字段仍是字符串，既有宿主不破。
- 元数据不进入渲染、不改变 Pipeline key；旧源（v20）在新运行时照常合成，v19 与 v22 仍然拒绝。
- 八份内置模板（1 份在 SDK、7 份在 App）四个字段都有英文默认值与 `[zh]` 覆盖，且只改元数据文本、不动任何 WGSL 代码。
- 用户写什么就是什么：不翻译用户源码，不从外部套译文。

Constraints：

- 新建或编辑的源文件（含 `.md`）带 SPDX 协议头。
- 只改工作区，不暂存、不提交。
- 改 App 界面前读 `.agents/rules/ui-components.md` 与 `packages/app/src/components/README.md`；跑测试前读 `.agents/rules/testing.md`。本方案预期不改 App 界面组件（除非 Phase 3 的模板库提示判断触到文案）。
- 不新增可变状态：语言仍是启动参数，只在页面加载时解析一次，切换语言仍靠重载。
- SDK 文档英文为准、中文是同目录 `.zh.md`；文档只写 Shader 作者可观察的语义，不写内部数据结构。

## Current State

变化传播范围不只局部（公共类型 + 版本常量 + 持久化层 + 内置模板 + 文档），已做过一轮现场调查，结论如下。

- 解析入口：`packages/sdk/src/shader-abi.ts`。属性名正则在第 305 行（`^([A-Za-z][A-Za-z0-9_]*)="([^"]*)"$`），`title` 行属性解析在 `tokenizeTitleDeclaration`（第 213 行），`QUOTED_ATTRIBUTES`／`LABEL_TEXT`／`TITLE_ATTRIBUTES` 在第 156–166 行附近。`scanShaderParameters(source)`（第 245 行）当前不接语言；`composeShaderModule` 内部调用一次（第 604 行），只用到参数名、类型与默认值，标签不参与生成 WGSL。
- 扫描调用点：`packages/sdk/src/brush-material.ts` 第 35、114、118–119 行（默认状态）与第 155、217–223 行（应用新源码）；`packages/sdk/src/layer.ts` 第 1149 行（默认管线）与第 1161 行（`_prepareStrokePipeline`）。
- 语言入口：`N1PaperOptions` 在 `packages/sdk/src/n1paper.ts:43`，`_createLayer()` 在第 324 行构造 `Layer`；`Layer` 构造函数在 `packages/sdk/src/layer.ts:130`，以闭包把 `prepareShaderSource` 等交给 `createBrushMaterial`。App 侧创建 `N1Paper` 只有两处：`packages/app/src/app-runtime.ts:220`（真实运行）与 `packages/app/src/template-library/preview-controller.ts:350`（模板预览）。App 的解析语言是 `AppLocale = 'zh-CN' | 'en'`（`packages/app/src/i18n/locale.ts:13`）。
- 版本：`SHADER_API_VERSION` 与 `COMPATIBLE_SHADER_API_VERSION` 都是 20（`shader-abi.ts:6-8`）。`isCompatibleShaderApiVersion` 未从 `packages/sdk/src/index.ts` 导出（只导了 `SHADER_API_VERSION` 与 `scanShaderParameters`）。App 模板库的提示是相等比较：`packages/app/src/paper-editor/current-paper-editor.tsx:367`，升版后会让旧版本存下的用户模板全部亮提示。
- 文稿文件：解码放行任意版本（`packages/sdk/src/paper-file/layer-file.ts:190`），编码要求等于当前版本（同文件 127 行）；层的 material 版本永远取当前常量（`brush-material.ts:112`），因此旧文稿重新导出会被写当前版本，语义无害。
- App 对参数定义与元数据的消费：图层侧栏（`layer-sidebar.tsx:69-101`）读 `metadata.name` / `description`，参数面板（`shader-params-panel.tsx:90-99`）读 `definition.label` / `description`，都当字符串用；这是 Phase 2 要改成「先选择变体」的两个点。其余读元数据的地方（`input/interaction-machine.ts`、`toolbar/use-layer-actions.ts`）只读 `acceptStrokes`，不受影响。
- 内置模板共 8 份源：`packages/sdk/src/rollerball-pen.wgsl`，`packages/app/src/shaders/{grid-paper,hud,falling-leaves,rainbow,ghost-pen,outline-pen,persist-cornell-box}.wgsl`。现有文本量：8 条 title、8 条 description、38 条参数 `label`、35 条参数 `description`（Cornell 的 exposure / light / bounces 无 description），全是中文（Cornell 的 `title name` 是英文、HUD 是缩写）。当前 `title name` 默认值就是中文，目录 `name`（`system-shader-templates.ts:25` 起）与之一致。
- 已有测试被默认文本与版本锁着：`packages/app/src/templates/system-shader-templates.test.ts:53`（默认元数据为中文）与第 73 行起（目录名等于源码声明名）、`packages/app/src/templates/rainbow-render.test.mjs:114`、`packages/sdk/src/brush-material.test.mjs:359`、`packages/sdk/src/layer.test.mjs:1279`、`packages/sdk/src/shader-abi.test.mjs:263` 起（兼容范围只接受 v20）。
- 文档现状：`packages/sdk/docs/shader-api.md:328`、`330` 写明 `label` 是固定文本、不参与语言选择和翻译；`packages/sdk/CHANGELOG.md:11` 写死「版本 20、下限 20」；`packages/sdk/README.zh.md:105` 只写「当前值见 `SHADER_API_VERSION`」，不用动；`docs/terminology/sdk.md` 有 Shader 名称、参数定义等条目。
- 工作区里已有上一轮落下的未提交改动：新增 `docs/adr/0026-shader-metadata-localization.md`，改写 `docs/adr/0008-shader-name.md`、`docs/adr/0025-app-localization.md`，并补了 `docs/dev/guide.md` 的 ADR 索引。执行时不要重做。

## Technical Direction

- **SDK 只解析，不选语言。** 扫描结果把无标签值放在原字符串字段上，其他语言作为同前缀的后缀字段并列（`name_zh`、`label_en_gb`：标签小写、`-` 写成 `_`）；内部解析结构不外露，输出时转换。选哪个由宿主在显示时用 SDK 导出的选择函数决定（精确匹配 → 主语言子标签 → 无标签值 → 无默认值时取源码里第一个语言字段）。这样不往 SDK 里塞语言：`N1Paper`、`Layer`、`BrushMaterial` 的构造与扫描调用全部不动，App 的两处创建点也不动。
- **选语言发生在 App 的三个显示点上**：图层侧栏拿 `metadata` 选 `name` / `description`（`layer-sidebar.tsx:79-83`），参数面板把 `definition` 选成可见文本（`shader-params-panel.tsx:90-97`），模板库菜单头把模板源的 `metadata` 选成菜单标题（`template-library.tsx:274-280`）。App 已有解析好的语言（`currentLocale()`），语言在页面生命周期内不变，所以不需要订阅或额外状态。
- **不走「语言从创建参数进 SDK」**：那要把 `locale` 从 `N1PaperOptions` 一路穿到 `Layer`、`BrushMaterial` 和四处扫描调用，让 SDK 的解析结果依赖一个外部输入；返回变体的做法把这份数据原样交出去，第三方的宿主也能自己选。
- **匹配规则实现一次**：SDK 导出一个纯选择函数，按精确匹配（不区分大小写）→ 主语言子标签（`zh-CN` ↔ `zh`）→ 默认值 → 已声明变体的顺序取值；标签语法在解析时按 BCP 47 子集校验，形状不合法的标签报诊断。
- **不做按版本的语法分支**：`scanShaderParameters` 一直不接收版本，版本只在 `composeShaderModule` 校验；新语法无条件接受，版本号只承担互操作含义（旧运行时读到 v21 走版本不兼容回落）。
- **标签不进渲染**：`label` / `description` / `name` 不参与 WGSL 生成与 Pipeline key，升版不改变同一份源码的合成结果。
- **App 模板库的兼容提示改为区间判断**：SDK 导出 `isCompatibleShaderApiVersion`（必要时一并导出下限常量），App 用它替换相等比较。
- **改 App 界面组件不是本方案的对象**：只改判断逻辑；若提示文案的触发条件变化，按 UI 规则读公共组件约定后再动。

## Phases

### Phase 1: SDK 解析语言标签与两级回落

Status: done

Result:
- `packages/sdk/src/shader-abi.ts` 的属性名支持 `attr[tag]`，标签按 BCP 47 子集校验、重复按语言（大小写不敏感）诊断，标签只允许挂在 `label` / `description` / `name`；无默认值合法。
- 返回形状（用户反馈后改为「旧字段不动、只加字段」）：无标签值仍在 `name` / `label` / `description` 字符串字段上，其他语言写成同前缀后缀字段（小写标签、`-` 换 `_`，如 `name_zh`、`label_en_gb`）；`selectLocalizedText(记录, 字段, locale)` 做选择（精确 → 主语言子标签 → 无标签值 → 首个语言字段），对畸形输入按未声明处理。
- `packages/sdk/src/index.ts` 导出 `selectLocalizedText`。
- 证据：`src/shader-abi.test.mjs` 48 passed（含新增语法/选择函数/诊断用例）。

Purpose: 让扫描器接受 `attr[tag]="..."`，按宿主语言选出字符串；诊断与整块回落规则保持原样。

Changes:

- `packages/sdk/src/shader-abi.ts`
  - 导出 `selectLocalizedText(texts, field, locale)`（`field` 为 `name` / `label` / `description`），并给 `ShaderMetadata` 与参数展示文本加上语言后缀字段的索引签名；
  - 无标签值留在原字符串字段，其他语言产成 `${field}_${tag}` 后缀字段（标签小写、`-` 换 `_`）；
  - 扩展参数行与 `title` 行的属性名解析，接受可选方括号标签；标签只允许出现在 `name`、`label`、`description` 上；
  - 标签合法性校验（BCP 47 子集、不区分大小写）；同属性同语言重复报诊断；值去空白为空仍视为未声明，多种语言分别判断；
  - 诊断文案沿用英文与现有口径，带行号。
- `packages/sdk/src/index.ts`：导出选择函数与字段类型。
- `packages/sdk/src/shader-abi.test.mjs`
  - 语法正反例：`label[zh]`、`name[zh]`、`description[zh]` 合法；挂到 `control=` / `min=` 等属性上、标签形状非法、同属性同语言重复都报诊断；
  - 字段形状：`name[zh]` 产出 `name_zh`，`label[zh-Hans]` 产出 `label_zh_hans`，缺省字段不出现；
  - 选择函数：`zh-CN` 命中 `name_zh`；`en` 落到默认值；只写 `[zh]` 而读者是 `en` 时仍取该变体；无可用值时返回空；
  - 元数据块整块回落：一个坏标签让 `name`/`description` 与全部参数一起回落；
  - 既有 `label` 字符集限制对每种语言分别生效。

Gate:

- 不含语言标签的旧源码解析结果在「选择函数 + 默认值」下逐字不变。
- 变体原样保留，不在解析阶段丢失顺序或语言；选择函数本身不读环境。
- 旧字符串字段保持原样（不构成破坏性变化），语言字段按同一命名规则并列；选择函数对畸形输入与空串按未声明处理。

Notes:

- `composeShaderModule` 内部的扫描不需要传语言（只取参数名、类型与默认值）。
- 标签形状的具体正则与解析器内部存放结构留给执行阶段。

### Phase 2: App 在两个显示点上选择变体

Status: done

Result:
- 实际多出第三处显示点：`packages/app/src/template-library/template-library.tsx` 的 `TemplateMenuHeader` 也用 `scanShaderParameters(...).metadata` 渲染效果名与说明，已一并改为按 `currentLocale()` 调用选择函数；侧栏 `layer-sidebar.tsx`、参数面板 `shader-params-panel.tsx` 同样；`toolbar/contracts.ts` 的本地类型保持字符串字段。
- 证据（改形状后重跑）：`shader-params-panel.test.tsx` 56 passed、`layer-sidebar-parameters.test.tsx` 31 passed、`shader-editor-parameters.test.tsx` 10 passed；`template-library.test.tsx` 44 passed / 5 条真实 GPU 预览用例因本机无 WebGPU 失败（见下）。

Purpose: 把「多语言字段已经拿到」接到界面上：侧栏的效果名与说明、参数面板的标签与说明或当前语言。

Changes:

- `packages/app/src/paper-editor/layer-sidebar.tsx`（69–101 行的快照）：`metadata.name` / `description` 改为用 SDK 的选择函数按 `currentLocale()` 取值，取不到时保持现状（空串 → 界面固定文案）；快照仍比较字符串，不把整个结构放进比较。
- `packages/app/src/shared/shader-parameters/shader-params-panel.tsx`（90–99 行）：`parameterDisplayName` / `parameterDescription` 先选择变体再走现有逻辑（包括 label 字符集校验，退回标识符的行为不变）。面板已经引用 App 字典（第 18 行 `t`），属业务共享组件，不是 `src/components` 那层，不破坏「字典不进公共组件层」。
- `packages/app/src/toolbar/contracts.ts:10-17`：本地重新声明的 `LayerShaderMetadata` 的两个文本字段跟着改成新结构（其余读 `acceptStrokes` 的调用点不动）。
- 用例：侧栏与参数面板的元数据断言改为「给定语言下的可见文本」；模拟数据里的 `name` / `description` / `label` 改成新结构；补充一条「两种语言下显示不同、缺变体时回落默认值」的界面级断言。

Gate:

- 界面上不再出现「把结构当字符串」的路径：任何显示点要么已经选了变体，要么显式走回退。
- 侧栏与参数面板在中文／英文两种语言下都显示对应文本，缺变体时与今天的行为一致。
- 不新增状态变量、不引入订阅：语言仍只在页面启动时解析一次。

Notes:

- 两处选择都在渲染取快照时发生，不需要缓存或记忆；语言不变，`currentLocale()` 多次调用结果一致。
- `packages/app/src/toolbar/use-layer-actions.ts` 与 `input/interaction-machine.ts` 只读 `acceptStrokes`，不受影响。

### Phase 3: Shader API 版本 20 → 21 与兼容面

Status: done

Result:
- `SHADER_API_VERSION` 21、`COMPATIBLE_SHADER_API_VERSION` 20 保持；导出 `isCompatibleShaderApiVersion` 与 `COMPATIBLE_SHADER_API_VERSION`；App 模板库提示改为兼容区间判断。
- 用例同步：`shader-abi.test.mjs` 兼容范围用例改为 v20/v21 接受、19/22 拒绝；`scripts/stroke-point-abi.test.mjs` 的版本字面量；`app-ui.test.tsx` 的模板版本警告用例改为以 21/20 为兼容、3 为不兼容。
- 证据：上述用例在各自项目下通过。

Purpose: 把版本常量与两处依赖推进到新版本，保持旧源可用。

Changes:

- `packages/sdk/src/shader-abi.ts`：`SHADER_API_VERSION` 改 21，`COMPATIBLE_SHADER_API_VERSION` 保持 20。
- `packages/sdk/src/index.ts`：导出 `isCompatibleShaderApiVersion`（以及需要时的兼容下限常量）。
- `packages/app/src/paper-editor/current-paper-editor.tsx:367`：相等比较改为兼容区间判断（读 UI 规则后再动）。
- 用例同步：`shader-abi.test.mjs` 的兼容范围用例（接受 20 与 21，拒绝 19、22、非整数等，更新标题里的「only v20」）；排查全部写死版本号的用例（`shaderApiVersion: 20` 的文稿往返与捕获用例），把「旧 v20 层可解码、可合成、导出写当前版本」固化成一条断言。

Gate:

- v20 源在新运行时照常合成，参数表不变；v19 与 v22 被拒绝并走既有的不兼容路径。
- 升版不改变任何源码的渲染结果与 Pipeline key 语义。
- App 里旧版本存下的用户模板不再亮不兼容提示；真正不兼容的版本仍提示。

Notes:

- 文稿编码仍要求当前版本、material 版本仍恒为当前常量（现状不改），旧文稿重导出写 21 是预期。
- 诊断文本里的版本号跟随常量自动变化。

### Phase 4: 八份内置模板改写为英文默认 + `[zh]`

Status: done

Result:
- 8 份 `.wgsl` 只改元数据文本；新增守卫用例断言每份模板的展示文本都有英文默认与非空中文变体（已在 App 与 SDK 页面测试中断言）。
- 偏差：HUD 与 Cornell 的效果名是专名/缩写，不写 `[zh]` 变体；守卫对效果名的中文变体不作强制，其余字段都必须有且中英文不同。
- 证据：`system-shader-templates.test.ts`、`paper-hud.test.ts`、`paper-background.test.ts`（16 passed）、`brush-material.test.mjs`、`layer.test.mjs` 通过。

Purpose: 让英文界面下效果名、效果说明、参数名与说明都显示英文，中文界面保持原文。

Changes:

- 8 份 `.wgsl` 源只改元数据文本：`title` 的 `name` / `description` 与每个 `n1_param_*` 的 `label` / `description` 写英文默认值，现有中文放进 `[zh]`；WGSL 代码一字不动。
- 用例更新：`packages/app/src/templates/system-shader-templates.test.ts`（默认元数据断言改为英文、补一组 `[zh]` 断言，文本比对走选择函数；目录名与源码声明名那条守卫改为与 `[zh]` 名比对）、`packages/app/src/templates/rainbow-render.test.mjs:114`、`packages/sdk/src/brush-material.test.mjs:359`、`packages/sdk/src/layer.test.mjs:1279`，并搜索其它断言中文元数据的用例。
- 新增项目内守卫（放 App 模板测试或 SDK 模板相关测试）：每份内置模板的四个字段都有非空英文默认值与 `[zh]`；中文与英文不逐字相同（防止只写一边）。

Gate:

- 只改元数据注释，任何渲染行为不变；共享笔画距离场块的用例仍通过。
- 四类字段在两种语言下都有值，且 `[zh]` 与现有中文原文逐字一致。
- `label` 的新英文值满足既有字符集限制（字母、空格、连字符、下划线，不能带数字或标点）；`description` 不含引号与 `/*`、`*/`。

Notes:

- 模板目录 `name` 本轮不动，因此英文界面下模板库卡片仍是中文名；这属已记录的待定项，不视为漏改。
- Cornell 的 `title name` 已是英文，补 `[zh]` 即可；HUD 同理。

### Phase 5: 文档、术语与更新记录

Status: done

Result:
- `packages/sdk/docs/shader-api.md` / `.zh.md` 升至 v21，改写 `label` 固定文本段，新增「声明多语言展示文本」一节；`packages/sdk/CHANGELOG.md` 固定句改 21/20；`docs/terminology/sdk.md` 增「语言变体」并更新相关定义；`docs/adr/0026-shader-metadata-localization.md` 状态改为已实现、记下 SDK 返回变体与选择函数的决定。
- 证据：`shader-abi.test.mjs` 中两份文档结构与示例可组合性用例通过。

Purpose: 把面向 Shader 作者的语义写清楚，并把写死的版本号说明改对。

Changes:

- `packages/sdk/docs/shader-api.md` 与 `shader-api.zh.md`：改写 `label`「固定文本、不参与语言选择和翻译」的两段；补一节说明语言标签的写法、默认值与两级回落、主语言匹配、诊断与整块回落；英文为准、中文同义。
- `packages/sdk/CHANGELOG.md`：把开头的版本说明从「版本 20、下限 20」改成 21／20。是否同时加一条版本条目不属本轮（发版时写）。
- `docs/terminology/sdk.md`：Shader 名称、参数定义等条目补上语言变体（若引入新术语就一并加）。
- 检查 `packages/sdk/README.md` / `README.zh.md` 是否提到版本数字或元数据为固定文本（目前只指向常量，预期不改）。

Gate:

- 中英文档语义一一对应，只写作者可观察语义，不写内部解析结构。
- 文档里不再有「`label` 不参与语言选择」的旧说法。

Notes:

- 不写完整可粘贴的 Shader 示例，只放短片段（文档约定）。

## Cross-cutting Changes

- 公共类型：`ShaderMetadata`、`ShaderParamDefinition` 的原字符串字段不变，新增语言后缀索引字段；新增导出的 `selectLocalizedText` 与字段类型。`N1PaperOptions` 不变，创建入口与扫描调用链不变。
- 无破坏性变化：既有的字符串读取仍成立；需要其他语言时调选择函数。
- App 侧本地元数据类型（`toolbar/contracts.ts`）改为直接复用 SDK 的 `ShaderMetadata`。
- 被同一批准备的文档：`docs/adr/0026-shader-metadata-localization.md`（已写）、`docs/adr/0008-shader-name.md`、`docs/adr/0025-app-localization.md`、`docs/dev/guide.md` 索引（已写，未提交）。

## Deferred / Out of Scope

- 模板目录 `name` 是否改成从源码取（模板库卡片名是否跟随语言）。
- SDK 那两条中文 ABI 卫生诊断（`packages/sdk/src/shader-abi.ts:503-504`）与 SDK 文案策略。
- 诊断导出的英文改写（已由 `docs/progress/diagnostics-english.md` 完成，原 hardening 记录已删除）。
- 发版流程：包版本号、CHANGELOG 新版本条目。
- 繁体中文与第三种语言；富文本或多行说明。
- App 布局与样式调整（英文标签变长后的溢出核对另做）。

## Execution Notes

执行 Agent 必须在完成任何阶段性任务后主动调用 `progress`，将实际结果与下一步原地登记到本 Implementation Plan；进入人工验收前登记 `awaiting-human`，人工验收结束后依据用户反馈再次调用 `progress` 更新状态。每次返回用户前，若有尚未登记的阶段性进展，必须先调用 `progress` 同步。用户也可以手动调用 `/progress`。无实质状态变化时不重复写入。不要求为进度登记中断连续执行或另开 Agent。

- 动手前先读：`.agents/rules/testing.md`（跑测试前）、`.agents/rules/ui-components.md` 与 `packages/app/src/components/README.md`（碰 App 界面前）、`AGENTS.md` 的文档约定。
- 所有新建或编辑的源文件加 SPDX 头；改动只留工作区，不暂存、不提交。
- 验证按根目录 `npm test` 与两个工作区的 `typecheck` 跑；浏览器测试按测试规则先确认本机 provider 与 WebGPU 能力，失败按规则汇总报告，不跳过、不绕参数。
- 工作区已有未提交的 ADR 改动（见 Current State 末尾），不要重做或覆盖。
- 顺序上 Phase 3 要先于 Phase 4：模板改用语言标签即代表声明 v21，先升常量再由模板使用新语法。


## Execution Log

- 2026-12-15：Phase 1–5 实现完成。`npm run typecheck --workspace=n1paper` 与 `--workspace=n1paper-app` 通过；`npm run verify:changelog` 通过。
- 已跑用例：SDK 浏览器项目 `shader-abi` / `brush-material` / `layer`（160 passed）；SDK 节点脚本测试（4 passed）；App 浏览器项目受影响文件逐个跑：`system-shader-templates` / `paper-hud` / `paper-background`（16 passed）、`shader-params-panel`（56 passed）、`layer-sidebar-parameters`（31 passed）、`shader-editor-parameters`（10 passed）、`app-ui`（82 passed）、`app-boundaries`（23）、`layer-dock`（90）、`layer-rail`（36）、`toolbar`（35）、`interaction-machine`（42）、`shader-parameter-recovery-notice`（3）均通过。
- 未通过（环境）：`template-library.test.tsx` 44 passed / 5 failed，失败均为真实 WebGPU 预览渲染读回（本机 device lost 边界，非本次改动）。
- 未跑：其余 GPU 渲染类 App/SDK 用例与全量 root `npm test`（本机 WebGPU 不可用，按 `docs/progress` 与 memo 的本机测试边界）；`template-library` 的 5 条 GPU 用例需在有 WebGPU 的机器复核。

- 2026-12-15 返工：按用户反馈把外部返回形状从 `{ default, variants: [...] }` 改为「旧字符串字段不动 + `name_zh` 这类语言后缀字段」，内部解析保留语言标签、输出时转换；选择函数签名变为 `selectLocalizedText(记录, 字段, locale)`；App 三个显示点、文档与用例同步改完，两边 typecheck 通过，SDK 三份用例 160 passed，App 受影响用例全部重跑通过。

- 2026-12-15 审查后修复：模板预览（`preview-controller.ts`）与应用模板（`apply-shader-template.ts`）的版本判断改为兼容区间；`toolbar/contracts.ts` 直接复用 `ShaderMetadata`；`selectLocalizedText` 收紧字段类型并对非字符串语言、空串容错，主语言优先裸主标签；文档版本号（SDK README、`docs/dev/guide.md`、`docs/adr/version-numbering.md`、ADR 0026）与模板投稿说明更新；补 App 三处显示点的多语言渲染用例、预览 v20 兼容用例、v20 层导入导出用例与 v20 解码用例；模板守卫改为直接检查无标签英文默认字段。
- 修复后验证：两边 typecheck 通过；SDK `shader-abi`/`brush-material`/`layer`/`layer-file` 295 passed、节点测试 4 passed；App `system-shader-templates`+`paper-hud`+`paper-background` 16、`shader-params-panel` 57、`layer-sidebar-parameters` 32、`preview-controller` 19、`template-library` 45 passed（5 条真实 GPU 用例仍因本机无 WebGPU 失败）、`app-ui` 82 通过。
