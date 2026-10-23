[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Implementation Plan：Shader 自身的名称与说明

## Goal

让 Shader 源码可以用一行元数据声明自己的显示名称和说明文本，由 SDK 解析后随 `ShaderMetadata` 公开；App 在 Layer Sidebar 的图层标题行和“渲染效果”区域显示该名称，说明文本挂在问号帮助里。

名称是纯展示元数据：不生成 WGSL 读取函数、不占参数槽、不进参数值、不新增持久化字段、不改变 Shader API 版本与渲染语义。没有声明名称时，界面完全维持现状。

## Progress

- Current: Phase 1–4 全部完成。Phase 3 的界面展示与缺省表现已于 2026-10-23 经用户人工验收通过（布局按当前实现）。SDK 与 App typecheck 均 0 错误；定向测试与完整测试的失败集合与未改动基线完全一致（仅本机 WebGPU device lost / Instance dropped），`npm run build` 退出码 0。
- Next: 无（本任务收尾）。后续单独变更已在三个系统模板源码的参数块中补上 `meta` 名称与说明；「水性笔」「网格纸」「HUD」图层显示各自名称与问号说明。
- Blocker: 无。

## Relevant Intent / Gate / Constraints

1. 位置：沿用唯一的 `/* @n1paper params` 块，新增一行元数据行，不新开第二个块。
2. 语法：元数据行关键字是 `meta`，写作 `meta name="..." description="..."`，两个属性都可省略、顺序不限；同一参数块内至多一行 `meta` 行。裸 `meta` 行、或取值去首尾空白后为空的 `meta` 行（例如 `meta name="   "`）同样计入这一行数限制，任何第二行 `meta` 行都是重复错误（duplicate meta line）。`name` 只在 `meta` 行上有效，参数行上的 `name=` 仍按未知属性报错；参数行上的 `description` 保持现状有效。除这行外不新增字符串语法。
3. 语义：只描述效果本身。不参与调度、笔画判定、描绘、参数校验或模板识别。
4. 校验：`name` 与 `description` 使用同一套单行文本规则（去首尾空白、不支持转义、不能含双引号、`/*`、`*/`）；空串视为未声明；**不**沿用参数 `label` 的字母/汉字字符集限制。只有 `description`、没有 `name` 合法；既无 `name` 也无 `description` 的裸 `meta` 行是合法空操作，但仍占用一行 `meta` 行限额。同一参数块内出现多于一行 `meta` 行是错误（duplicate meta line），无论其中是否含属性或值是否为空。
5. 回落：块内出现任何诊断时整份 metadata 回落到默认值，名称与说明一起消失（重复 `meta` 行也走这条路径）；可恢复的 WGSL 编译失败保留已声明 metadata（与 `n1_layer_accept_strokes` 一致）。
6. 缺省表现：没有声明名称时，Layer Sidebar 第一行只有「图层 N（已禁用）」，效果区标题仍显示「渲染效果」；无论有无说明都不出现问号或附加行。
7. 展示：两处——图层标题行 `图层 N · 名称`，以及效果区标题行（固定「渲染效果」+「模板」「编辑」，按决定 13 保持原样）正下方的可选附加行。附加行仅在声明名称时出现：只有名称，或名称 + 问号（有说明时）。只有说明、没有名称时不渲染附加行，界面与两者都未声明时一致。都单行、放不下省略号，说明以公共 `HelpPopover` 呈现，可访问名为 `${名称}说明`。两者都未声明时效果区与任务前完全一致，不留空行。
8. 与模板无关：模板名只是模板库内部身份，不做源码匹配、不回填、不派生（对照与边界见 [Shader 名称 ADR](../adr/0008-shader-name.md)）。
9. 版本与格式：Shader API 保持 v15、兼容窗口 13–15 不变；Material 版本、LAYER/PAPER/STRK 格式、模板记录都不变，旧 SDK 读到该行报声明格式错误并回落。
10. 所有改动只留在 Git Working Tree，不暂存、不提交；不安装依赖，不改环境与锁文件；新增/编辑源文件按约定加 SPDX 头。

## Current State

- `packages/sdk/src/shader-abi.ts` 的 `scanShaderParameters()` 用 `tokenizeParameterDeclaration()` 逐行解析参数块，属性分裸属性（`control/min/max`）与引号属性（`QUOTED_ATTRIBUTES = label/description`）。行内名称先做标识符与重复校验，再按内建参数 / `n1_param_*` 分流。tokenizer 在 `parseLine()` 进入任何分支之前运行，且同一个 `QUOTED_ATTRIBUTES` 集合同时被 tokenizer 与参数属性校验复用。
- `ShaderMetadata` 目前只有 `acceptStrokes`，由 `n1_layer_accept_strokes` 设置；`DEFAULT_SHADER_METADATA` 为冻结的 `{ acceptStrokes: true }`。诊断存在时整体回落，`definitions` 为空但 metadata 保留默认值。
- `packages/sdk/src/brush-material.ts` 的 `_commitShaderSource()` 每次提交都重新扫描，metadata 取自 `scanned.metadata`；可恢复编译失败时 metadata 保留声明值，只清空公开定义与参数值。
- `N1Paper` 公共类型已导出 `ShaderMetadata`；App 侧 `toolbar/contracts.ts` 自己声明结构化的 `LayerShaderMetadata { acceptStrokes }`，与 SDK 类型解耦。
- `paper-editor/layer-sidebar.tsx` 的 `useLayerMaterial()` 快照读取 `acceptStrokes`，只在 material / definitions / values / acceptStrokes 变化时换新快照；`LayerSection` 用单个 `label = 图层 N（已禁用）` 变量同时生成可见文本、`role="group"` 的 aria-label、折叠按钮可访问名，并把它传给 `LayerActivationRail`；各操作按钮的 aria-label 与确认对话框标题只拼图层序号。
- 展开区标题是 `style.css` 中的 `.layer-section-shader-header`：`display:flex; flex-wrap:wrap` + `> span { flex:none }`，右侧是「模板」「编辑」两个按钮；该 `> span` 规则目前作用于「渲染效果」这个直接子 `span`。
- 公共 `HelpPopover` 是更早提交引入的既有组件，提供问号触发器 + Popover 说明，参数面板用它呈现 `description`，标签沿用 `${displayName}说明`。

### Change surface 判断

变化是局部的：源码扫描 → Material metadata → App 快照 → 侧栏渲染。不触及持久化、ABI 布局、Uniform、调度、输入拦截与模板目录，因此本轮不调用 `impact`，按最小调查直接具体化。

## Technical Direction

- **SDK 侧只加一个声明者**：在 `scanShaderParameters()` 内新增 `meta` 元数据行分支，输出到 `ShaderMetadata` 的可选字段。字段在未声明时**省略**（不是 `undefined`），保证既有 `toEqual({ acceptStrokes: true })` 断言与 App 侧结构化类型继续成立。
- **不扩展 tokenizer 之外的语法**：`meta name="..." description="..."` 的 token 形状与现有引号属性一致，复用同一套“单个双引号、行内、无转义”的读取逻辑。
- **区分行级与参数级引号属性**：不能简单把 `name` 加进共享的 `QUOTED_ATTRIBUTES`——同一个集合既决定 tokenizer 是否把 `key="..."` 整体读成一个 token，又用于参数行属性校验；加进去会让参数行 `n1_param_x f32 1 min=0 max=1 name="y"` 通过校验后被静默忽略。实现要按上下文分开属性集合（`meta` 行用 `name/description`，参数行继续只用 `label/description`），或先分流 `meta` 行再走 tokenizer，保证参数行 `name="..."` 仍报 unknown attribute。
- **元数据行先于 tokenizer 识别**：tokenizer 在 `parseLine()` 分支之前运行，未闭合引号等问题会先按参数口径报错。`meta` 行的识别与错误文案必须放在 tokenizer 层或更早，使 `meta` 行的诊断统一按元数据行报告并带行号。具体是采用“分开属性集合”还是“先分流 `meta` 行再走 tokenizer”留待 Phase 1 实现选择，两者均可；但无论哪种做法，`meta` 行上的 tokenizer 级错误（例如 `meta description="unclosed` 未闭合引号、闭引号后多余文本）都必须按 `meta` 行错误报告（带行号、指明是 meta 行），不得落回参数格式错误。
- **App 侧只多读两个字符串**：不改数据流，不做模板查找，不加缓存或新状态；仅让 `useLayerMaterial` 快照带上名称与说明，并参与快照身份比较。
- **展示拆两段文本**：首行把「图层 N（已禁用）」与名称分成两个 span，禁用样式（次要色 + 删除线）只作用于图层标识部分，名称不继承删除线。名称保持次要色属实现细节，与 ADR“禁用标记只作用于图层标识”的规则一致。
- **激活轨只用图层序号**：`LayerActivationRail` 的可访问名与 title 只用「图层 N」，不能复用含名称的首行 label；需要把 group aria-label 与激活轨 label 拆成两个变量。
- **效果区标题行原样 + 可选附加行（决定 13/14）**：效果标题行恢复为「渲染效果」+「模板」「编辑」同行（原始标记与 CSS）；其正下方新增可选的 `.layer-section-shader-meta` 行，仅在声明名称时渲染，名称容器 `min-width: 0` + 省略号，只有确实过长的名称才截断，长名称不会撑破行宽或挤走问号；只有说明、没有名称时不渲染该行，界面与两者都未声明时一致。

## Phases

### Phase 1：SDK 声明解析与公开

Status: done（实现与测试已写入；SDK typecheck 通过，新增 6 条测试通过；SDK 浏览器测试的 33 条 GPU 失败与未改动基线一致，属本机 WebGPU device lost 既有失败）

Purpose：让 `meta name="..." description="..."` 可被解析、校验并随 metadata 公开，且不改变任何既有声明语义。

Changes：

- `packages/sdk/src/shader-abi.ts`
  - `ShaderMetadata` 增加可选 `name`、`description`（文档注释说明是展示文本、缺省省略）；`DEFAULT_SHADER_METADATA` 保持 `{ acceptStrokes: true }`。
  - 抽出共用的单行文本校验（去首尾空白、空串视为未声明）与属性 token 读取，供参数 `label/description` 与新元数据行复用。行级引号属性集合与参数级引号属性集合分开：参数行仍只用 `label/description`，不能把 `name` 加进共享的 `QUOTED_ATTRIBUTES`。
  - 在 tokenizer 层或之前识别 `meta` 行：`meta name="..." description="..."`，两个属性都可选、顺序不限；只写 `name`、只写 `description` 均合法；既无 `name` 也无 `description` 的裸 `meta` 行是合法空操作。`meta` 行的错误统一按元数据行报告并带行号；采用“分开属性集合”还是“先分流 `meta` 行”由实现选择，但 `meta` 行上的 tokenizer 级错误（未闭合引号、闭引号后多余文本）同样必须按 `meta` 行错误报告，不落回参数口径。`meta` 关键字后紧跟 `=` 的行（如 `meta=1`、`meta="x"`、`meta = 1`）也视为格式错误的 `meta` 行，按 `meta` 行错误报告，不落回参数口径；只有首个 token 恰好是 `meta` 的行才分流为元数据行，`metadata`、`meta_x`、`n1_param_meta` 等名字不受影响。
  - 拒绝重复属性、非引号 token、多余 token、跨行，以及同一参数块内多于一行 `meta` 行（duplicate meta line，含裸 `meta` 行与去空白后为空的 `meta` 行）。参数行出现 `name="..."` 仍报 unknown attribute，不静默忽略。
  - 解析结果并入返回的 metadata；块内任何诊断（含 duplicate meta line）时继续整体回落默认值。
- `packages/sdk/src/shader-abi.test.mjs`：覆盖合法声明（属性顺序颠倒、只写 name、只写 description、裸 `meta` 行视为 no-op、空串视为未声明）、非法输入（未加引号、未闭合、属性重复、未知属性、多余 token、跨行、参数行写 `name="..."` 报 unknown attribute）、`meta` 行错误按元数据行文案与行号报告、块内其他诊断导致整体回落，以及该行不产生 definitions / parameters / 读取函数。重复 `meta` 行至少覆盖两条：两行裸 `meta` 行 → duplicate meta line 错误；`meta name="   "` 加另一行 `meta` 行 → duplicate meta line 错误。tokenizer 级错误至少覆盖 `meta description="unclosed` 未闭合引号 → 按 `meta` 行错误（带行号）报告。`meta` 后紧跟 `=` 的用例至少覆盖 `meta=1`、`meta="x"`、`meta = 1` → 单条 meta 行诊断（带行号、文案指明 meta 行）；并覆盖 `metadata`、`meta_x`、`metaX`、`n1_param_meta` 等名字不被误分流为 meta 行（合法参数正常解析，非法名字按参数名错误报告）。
- `packages/sdk/src/brush-material.test.mjs`：补一条“可恢复编译失败仍保留声明的名称与说明”，与 `acceptStrokes` 的既有断言同型；确认既有 metadata 断言无需修改。

Gate：Shader API 仍为 15、兼容 13–15；`scanShaderParameters()` 的返回结构除 metadata 可选字段外不变；未声明时 metadata 与现在等价。

Notes：错误文案属于面向 Shader 作者的诊断，需指明是 `meta` 元数据行的问题并带行号，避免与参数属性错误混淆；由于 tokenizer 在分支之前运行，未闭合引号等诊断必须在 `meta` 行识别处生成，不能落回参数口径。`composeShaderModule()` 不需要改动（该行位于块注释内）。

### Phase 2：SDK 作者文档

Status: done（新增「声明效果名称与说明」一节，并在参数属性说明处区分参数行与 `meta` 行；文档仅描述 Shader 作者可观察语义）

Purpose：让 Shader 作者知道这行怎么写、边界在哪里。

Changes：

- `packages/sdk/src/shader-api.md`：在参数块通用语法与 `label/description` 说明之后新增一节“声明效果名称与说明”，给出写法 `meta name="..." description="..."`、两个属性各自的可选性、只有其一的合法情况、裸 `meta` 行视为空操作、单行文本规则、空串等同未声明、同一块内至多一行 `meta` 行、缺省时界面保持原样、与参数 `label/description` 的区别（前者描述整个效果、后者描述单个控件）、诊断时整体回落。
- 同一文档中“除 `label` 和 `description` 的双引号字符串外，不支持其他字符串”一句要区分参数属性与效果元数据行，明确参数行仍不接受 `name=`（会报未知属性）。

Gate：文档只描述 Shader 作者可观察和可使用的语义，不写 SDK 内部实现、App 组件结构或持久化细节。

Notes：`description` 在参数行与效果行语义不同，`name` 只在效果元数据行有效，同一篇文档里要明确两处不要混用。

### Phase 3：App 契约与侧栏展示

Status: done（代码、测试与截图已完成；2026-10-23 用户人工验收通过，布局按当前实现）

Result：
- `contracts.ts` 的 `LayerShaderMetadata` 增加可选 `name`/`description`。
- `useLayerMaterial()` 快照携带规范化名称与说明并纳入身份比较，metadata-only 变化不重挂参数控件。
- 标题行拆成图层标识与名称两个 span；激活轨与操作按钮只用图层序号，group/折叠入口用含名称文本。
- 效果区标题行按决定 13 恢复原样（「渲染效果」+「模板」「编辑」同行）；名称与说明改为其正下方的可选 `.layer-section-shader-meta` 附加行，仅在声明名称时渲染：只有名称，或名称 + 问号（可访问名 `${名称}说明`）；只有说明、没有名称时不渲染该行，界面与两者都未声明时一致。
- `style.css` 恢复 `.layer-section-shader-header` 原始规则，新增附加行规则（`min-width:0` + 名称省略号）；禁用删除线只作用于图层标识。
- 新增 5 条测试：名称+说明两处展示与问号、只有说明时效果区与原始一致、无声明时效果区与原始一致、激活轨/操作控件可访问名不含名称、附加行位于标题行下方且长名称截断。
- 截图：有名称、只有说明、超长名称、无声明四种，均单行省略、按钮不换行；另在未改动的原始 app 代码上截取 `none-original.png`，与 `none.png` 逐像素比较为 0 差异，证明未声明时界面与任务前完全一致。先前“变淡”是截图落在侧栏入场动画中途所致，已通过冻结动画修复。

Remaining：
- 无。2026-10-23 用户人工验收通过，布局按当前实现。

Purpose：把名称与说明显示在 Layer Sidebar 的两个位置，缺省时保持现状。

Changes：

- `packages/app/src/toolbar/contracts.ts`：`LayerShaderMetadata` 增加可选 `name`、`description`；保持该接口为 App 侧独立声明。
- `packages/app/src/paper-editor/layer-sidebar.tsx`
  - `useLayerMaterial()` 快照增加规范化后的名称与说明（`typeof === 'string'` 校验 + 去首尾空白，缺失为空串），并纳入快照身份比较，避免无变化重渲染。
  - 首行：可见文本改为「图层 N（已禁用）」+ 分隔符 `·` + 名称（名称存在时），图层标识与名称分成两个 span；Section 的 group 名与折叠按钮可访问名使用同一份含名称的文本。
  - 激活轨：`LayerActivationRail` 的 label 与 title 只用「图层 N（已禁用）」，不含名称；把 group aria-label 与激活轨 label 拆成两个变量，不能继续共用同一个 `label`。
  - 展开区：效果标题行按决定 13 恢复原样（「渲染效果」+「模板」「编辑」同行）；其正下方新增可选附加行（`.layer-section-shader-meta`），仅当名称非空时渲染，依次放名称与 `HelpPopover`（仅当说明非空）。可访问名沿用 `${显示名}说明`，即有名称时用 `${名称}说明`；只有说明、没有名称时不渲染该行，界面与两者都未声明时一致。
  - 各操作按钮的 aria-label 与清空/删除确认对话框标题继续只用「图层 N」。
- `packages/app/src/style.css`
  - 恢复 `.layer-section-shader-header` 原始规则（`flex-wrap:wrap` + `space-between` + `> span { flex:none }`，入口行仍与标题同行）；新增附加行 `.layer-section-shader-meta`（`display:flex`、`min-width:0`），名称文本（`overflow:hidden; text-overflow:ellipsis; white-space:nowrap`）在确实过长时省略，问号 chip 保持同行。
  - 禁用态规则从整行标签改到图层标识部分，名称不继承删除线（名称保持 `var(--text-secondary)` 是视觉实现细节，与 ADR 的禁用标记规则一致）。
- 测试：`packages/app/src/paper-editor/layer-sidebar-parameters.test.tsx` 增加“声明名称与说明时标题行保持「渲染效果」且附加行显示名称与问号、问号可打开、说明文本可读”、“只有说明没有名称时效果区与原始一致（无附加行、无问号）”与“未声明时无附加行、标题行结构与文本与原始一致”几组；并断言图层激活轨与操作按钮的可访问名不含 Shader 名称，以及附加行位于标题行正下方、长名称截断；`layer-dock.test.tsx` 的窄视口不溢出用例保持原始断言（标题行含「模板/编辑」）；按需更新 `app-ui.test.tsx` 中 material mock 的 metadata 形状（可选字段，通常无需改动）。

Gate：不改变图层编号、排序、激活、参数面板与 Shader Editor 的任何行为；未声明名称时界面与现在一致；长名称不得换行或撑破行宽。

Notes：实现前按项目约定阅读 `.agents/rules/ui-components.md` 与 `packages/app/src/components/README.md`，问号与文本样式必须走公共组件契约，不在业务样式里另造。

### Phase 4：ADR 记录与整体验证

Status: done

Result：
- `docs/adr/shader-configurable-parameter-naming.md` 的「决定」节末补一句指向 [Shader 名称 ADR](./0008-shader-name.md) 的交叉链接（用同目录相对路径 `./0008-shader-name.md`）。
- 一致性核对：对照 [Shader 名称 ADR](../adr/0008-shader-name.md) 与本计划的约束，逐项检查 ADR 0008、本计划、`packages/sdk/src/shader-api.md`、SDK 代码与测试（`shader-abi.ts`、`shader-abi.test.mjs`、`brush-material.test.mjs`）、App 代码与测试（`contracts.ts`、`layer-sidebar.tsx`、`style.css`、`layer-sidebar-parameters.test.tsx`）。实现与这些约束一致，未改动业务代码；`grep` 未发现 `shader name=`、以占位文案拼接的问号可访问名、按钮行拆分、只有说明时显示附加行/问号等残留。修正了 ADR 0008 两处仍按“名称取代通用占位文案”表述的过时措辞（「背景与决定」与「Shader 名称是什么」两节），改为“附加展示、不取代占位文案”。
- typecheck：`n1paper` 与 `n1paper-app` 均 0 错误。
- 定向测试：App `layer-sidebar-parameters.test.tsx`、`layer-dock.test.tsx`、`app-ui.test.tsx`、`style.test.mjs` 4 文件 200 通过；SDK `shader-abi.test.mjs`、`brush-material.test.mjs` 2 文件 48 通过。
- 完整 `npm test`（根目录，Node 22 + emsdk）：当前工作区 12 文件失败 / 64 项失败 / 1820 通过（1884）。在未改动的原始代码上同跑 `npm test` 作为基线：12 文件失败 / 64 项失败 / 1808 通过（1872）。两份失败集合 `diff` 为空；全部为本机 WebGPU device lost / `Instance dropped in popErrorScope`（两个 `webgpu-capability.test.mjs` 未通过，其余 GPU 用例级联失败），与本次改动无关。当前比基线多出的 12 项通过即本轮新增测试。
- `npm run build`：退出码 0（依赖安装 2s，构建 4s）。

Purpose：把声明语义与模板名边界记入长期资产，并完成本轮验证。

Changes：

- `docs/adr/shader-configurable-parameter-naming.md`：只补一句指向 [Shader 名称 ADR](../adr/0008-shader-name.md) 的交叉链接，声明细节与模板对照不再重复写一份。
- 实现完成后核对 [Shader 名称 ADR](../adr/0008-shader-name.md) 与实际行为一致：声明位置、可选性与空值语义、诊断回落、展示位置与缺省表现、版本不变；不一致时改实现或更新 ADR，不让文档停留在计划态。
- 验证：`npm run typecheck --workspace=n1paper`、`npm run typecheck --workspace=n1paper-app`；按 [测试规则](../../.agents/rules/testing.md) 在根目录 `npm test`（先检查 `tmp/testing-local.md`）。App 的类型检查依赖 SDK 已构建的类型产物，必要时先 `npm run build:debug --workspace=n1paper`。

Gate：文档与实现一致；测试覆盖声明解析、回落、两处展示与缺省表现。

Notes：ADR 只记录决定与可观察后果，不写成实现步骤清单。

## Cross-cutting Changes

- `ShaderMetadata` 形状变化会同时影响 SDK 测试断言与 App 的结构化契约与 mock；实现时保持“未声明即省略字段”，避免大面积改断言。
- 侧栏可访问名与可见首行文本必须同源生成（group、折叠按钮），但激活轨与操作控件只用图层序号，避免两处文案分叉或把长名称塞进操作控件。
- 行级与参数级引号属性集合分开，避免参数行 `name=` 被 tokenizer 与属性校验放行后静默忽略。
- 诊断回落路径统一：块内任何错误 → 默认 metadata；编译失败 → 保留声明 metadata 但清空定义与参数值。两条路径都要有测试。

## Deferred / Out of Scope

- 本计划不改动三个系统模板源码，所以当时「水性笔」「网格纸」「HUD」图层仍显示现状文案；后来由单独变更补上 `meta` 名称与说明（不属于本计划）。
- 不做模板名与 Shader 名称的任何匹配、回填、缓存或优先级（见 [Shader 名称 ADR](../adr/0008-shader-name.md)）。
- 不修改 Shader Editor 标题、另存为模板的默认名、模板库卡片标题。
- 不新增参数 caption 翻译、多行说明、富文本或 Markdown 支持。
- 不升 Shader API 版本，不修改 Material / LAYER / PAPER / STRK 格式与模板记录。

## Execution Notes

执行 Agent 必须在完成任何阶段性任务后主动调用 `progress`，将实际结果与下一步原地登记到本 Implementation Plan；进入人工验收前登记 `awaiting-human`，人工验收结束后依据用户反馈再次调用 `progress` 更新状态。每次返回用户前，若有尚未登记的阶段性进展，必须先调用 `progress` 同步。用户也可以手动调用 `/progress`。无实质状态变化时不重复写入。不要求为进度登记中断连续执行或另开 Agent。

- 目标文件：本文件（`docs/progress/shader-name-and-description.md`）。
- Phase 顺序固定：SDK 解析先于 App 展示；文档与 ADR 不阻塞代码阶段，但必须在验收前完成。
- 每阶段结束时跑该阶段相关测试；统一验证放在 Phase 4，不在中途扩大范围。
- 若实现中发现需要改 Shader API 版本、持久化字段或模板机制，先停下确认，不自行扩大方案。
