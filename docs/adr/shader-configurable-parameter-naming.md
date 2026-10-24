[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# ADR：Shader Configurable Parameter Naming Convention

## 当前 App 入口

Layer Sidebar 的每个 Section 根据各自 Layer Material 的定义和值生成参数控件，支持非激活 Layer；模板库和 Shader Editor 入口绑定发起操作的显式 Layer。Shader Editor 也可编辑会话目标的已应用参数，仍不维护另一份参数值草稿。旧 Brush / Layer Params Popover 已删除，切换 Active Layer 不会将其他 Section 或已有 Editor 会话重定向到新目标。

Shader Editor 支持调整界面不透明度和按住查看画布，目的是在编译 Shader、修改参数时直接对照当前 Paper 的实际渲染结果，同时保留编辑会话。源码草稿在应用后影响画布；参数控件直接修改会话目标已应用的 Material，有未应用草稿时仍对应已应用版本。临时查看画布时保留源码草稿、选区与滚动位置，结束后可继续编辑。

下文按 API 版本保留历史决策；其中 v12 的画笔面板与 Editor 入口描述不再代表当前 App 布局。

## 参数读取边界更新：不可恢复的保存值不再拒绝导入

文件读取时，保存的参数值不再单独决定导入成败。读取方仍严格校验 Material 固定字段、Material 版本、容器、笔画数据与资源准备；只有参数集合的内容改为按源码声明逐项恢复，具体规则如下。

- 源码声明合法且 Shader 可用时，保存值合法则恢复；已声明但未保存的参数采用声明默认值；保存了未声明名称或不符合参数命名规则的名称时忽略该项；已声明但类型、格式或范围不合法的值采用该声明的默认值，不做类型猜测、颜色补全、字符串转数值或范围夹取，也不改写 Schema 默认值。
- `parameterValues` 缺省视为空集合，不产生诊断；显式 `null`、数组或其他非普通对象视为整组保存值不可用，整组采用声明默认值，并产生一次集合级诊断。
- 源码元数据解析失败、WGSL 编译失败或 Shader API 不兼容时，保存值完全不参与恢复。保留源码与原有声明/编译/版本诊断，使用既有默认 Shader 渲染，公开参数定义与值保持为空，不产生与保存值有关的诊断，避免由不可用源码派生次生“未知参数”错误。
- 恢复结果通过导入结果报告：`LayerImportResult.shaderParameterWarnings` 与 `PaperImportResult.shaderParameterWarnings` 列出本次加载被忽略或替换为默认值的项，后者为每项附加图层身份；它与描述源码声明的 `getShaderParameterWarnings()` 及 Shader API 版本 warning 分开，不属于 Material 长期状态，也不阻止加载。
- 容错只发生在读取与恢复。`setParameter()`、Shader 声明解析和文件编码仍严格校验非法值、非法名称与非普通对象；Material 固定字段、Material 版本、容器、PNTS/STRK、Brush、视图、时间线、资源创建与 Uniform 上传等错误继续拒绝导入并保留导入前状态。
- 正常导出写入实际生效的公开值：被忽略的项不再写出，无效值写出其声明的默认值；Shader 不可用时仍保留原源码并写出空参数集合。这是有损恢复，不保留原始无效值，也不承诺还原导入前的视觉效果。App 导入时只保存原始文件字节的路径不属于此处的重新导出。

本节取代下文 v12“Material v4 与导入、导出”一节的参数严格恢复规则，并相应取代[文稿文件的数据协议](paper-file-format.md#material-v4-读取边界更新)中引用该严格规则的表述。参数定义与默认值仍只来自源码，Uniform 槽位、Material v4 格式、Shader API 版本兼容范围及 fallback 语义不变。

## API v16 更新：统一元数据块与版本兼容策略

声明统一位于单个 `/* @n1paper meta` 元数据块中，以 `*/` 结束，承载效果名称与说明、内建声明和自定义参数。块内的名称行由 `meta` 改为 `title`。旧的 `/* @n1paper params` 块标记不再接受，报告标记错误，其中的声明不生效；新块中的旧 `meta` 行按普通参数校验报错。参数声明格式、类型、读取方式和参数值语义保持不变。

当前兼容范围仅包含 Shader API v16，原先对 v13 至 v15 源码的兼容编译行为结束；版本兼容判断、导入结果与 App 版本诊断链路继续保留，供以后扩展兼容范围。Material v4 中声明不兼容 Shader API 的 Layer 仍允许导入，保留源码与笔画，报告版本差异并使用默认 Shader，不编译旧源码，也不按当前协议恢复其参数值。Paper 不因某个 Layer 的 Shader API 不兼容而拒绝加载。当前版本声明或 WGSL 的可恢复错误仍沿用诊断和默认渲染语义。本节取代下文历史版本的块标记与 Shader API 兼容政策，Material、容器及笔画数据的格式校验边界保持不变。

上述版本诊断取决于输入文件声明的版本。沿用下文的正常导出规则，重新导出会保留源码与笔画、写入当前 API 版本和空参数值；再次加载时不再产生原来的版本警告，而是按当前协议检查源码。旧 `params` 块会收到声明诊断并继续默认渲染，先前保存的参数值不会由此次往返恢复。App 导入时仅保存原始文件字节的路径不属于重新导出。真实 WASM 往返验证见 `packages/sdk/src/n1paper-capture.test.mjs` 中 API v13–v15 的用例。

## API v12 更新：参数运行时与持久化

v12 将 v11 预留的自定义声明接入实际渲染和 App 参数面板，Material 升为 v4。为避免固定 Layer Color 与通用参数形成两套状态，颜色与数值、开关统一由 Shader 声明；源码是参数定义和默认值的唯一来源，Layer 拥有的 Material 保存当前值。本节取代 v11 中“不实现 Panel、GPU 访问器或 Uniform、参数值持久化、Toolbar 接入”及“Material v3”的阶段性范围；v11 声明语法、严格校验和内建动画配置继续沿用。旧 Layer Color 不迁移，Editor 不引入独立参数草稿模型。

### 参数读取与状态边界

每个 `n1_param_*` 声明生成同名 WGSL 无参访问函数，f32/i32/bool/color 分别返回 f32/i32/bool/vec4f；颜色值为大写 `#RRGGBBAA`，Shader 读取非预乘 RGBA。`control/min/max` 用于面板生成和值校验，不另建一份 App 参数定义；两个内建动画配置仍由源码确定，不进入可编辑的自定义参数值集合。未知名称、非法声明或名称冲突仍是错误，不恢复 v9 的忽略未知参数策略。

每 Layer 使用 4KB Uniform，最多承载 256 个自定义参数，按声明顺序分配 16 字节槽位，绑定于 group(1) binding(2)。每槽首个 u32 保存数值位模式、0/1 布尔值或打包 RGBA，其余空间保留；同名访问器按类型解码。槽位是运行时派生布局，不写入文件。Shader API 与 Pipeline key runtime revision 均为 12，内建动画 Stage Uniform 和既有调度语义不变。

Material 公开只读定义和值；修改参数由 SDK 按声明类型与范围校验、规范化，f32 拒绝溢出和非零下溢到 0，i32 要求有符号 32-bit 整数。有效值变化更新 Uniform 并触发内容失效，无须重新编译；规范化后值相同则不更新。

应用不同源码时，所有参数重新采用新声明的默认值，不按同名保留旧值；重复应用完全相同源码不重置当前值。异步准备期间继续使用已提交状态，候选 Pipeline、动画配置、参数布局与初始值一起提交；Uniform 上传或不可恢复准备失败不提交候选。可恢复的声明或编译错误保留用户源码和诊断，使用默认 Shader 的 Pipeline、动画配置与默认 Uniform，但公开定义和值为空，不显示不能影响渲染的参数控件。

### App 与默认颜色

App 的画笔面板直接依据 active Layer Material 的定义和值生成控件，合法输入经 SDK 提交；输入文本草稿仅用于控件编辑，不作为另一份持久化参数状态。切层或定义变化后重建参数控件，并拒绝旧控件向已失效的目标写入。Shader Editor 继续只编辑源码与展示应用后的诊断，不维护参数值草稿。

默认笔画颜色、背景颜色分别由各自 Shader 的颜色声明提供；颜色参数可以有多个，也可以没有，SDK 不再提供独立 Layer 固定颜色。模板和不同 Shader 的默认值随源码生效，不由 App 额外覆盖。

### Material v4 与导入、导出

Material v4 保存类型、Material 版本、Shader API 版本、源码及按名称索引的 `parameterValues`；参数定义、默认值和槽位由源码重建，不持久化 GPU 布局、诊断或 Fallback 状态。Layer 正常导出保存当前公开值和当前 API 版本；Material 版本与 Shader API 版本互相独立。

文件解码先校验参数值对象、名称及基本值形态，即使 Shader API 不匹配也不绕过格式校验。API 一致时，再按源码声明严格恢复：缺省值采用声明默认值，未知参数、类型错误或范围错误拒绝导入，不静默丢弃或夹取。参数声明非法时没有可恢复定义，因此非空保存值也会因未知参数而拒绝；声明合法但 WGSL 编译失败时，保存值仍须通过声明校验，随后以默认渲染提交，公开定义和值为空。格式、数据或资源准备失败保留导入前状态。

本段原有的参数格式校验与严格恢复规则已由上文“参数读取边界更新”取代：参数集合内容不再在文件解码或导入预检阶段判为格式错误，而由可用源码的声明逐项恢复为忽略或声明默认值，并以导入结果中的参数恢复诊断报告。Material v4 格式、非参数字段的严格校验、Shader API 版本策略与 fallback 语义继续有效。

只接受 Material v4，不读取 v3，不迁移旧 Material 或旧顶层颜色，也不自动删除或迁移 Workspace 原始字节。对格式被接受的 v4 文件，Shader API 不匹配时保留源码和版本诊断，直接 Fallback，不尝试按当前 ABI 编译，也不恢复保存值。此政策取代下文 v9/v11 及 [Layer 切换 ADR](0002-layer-switch-full-rebuild.md#兼容性)中的旧源码编译路径；读取边界的完整决定见 [文稿文件的数据协议](paper-file-format.md#material-v4-读取边界更新)。

Fallback 后正常导出仍保留源码，但写当前 API 版本和空参数值；再次加载会按当前 API 尝试编译，成功时采用声明默认值，失败则继续 Fallback。这不是源码迁移，不保证恢复旧视觉效果；App 仅保存导入原始字节不属于重新导出。

## API v11 更新（历史范围）

以下原决定描述 API v9 阶段；声明语法、未知参数行为在 v11 由本节取代，原 CPU/GPU 动画调度、Pipeline 原子提交与 Fallback 配置语义继续沿用。本节未实现项、Material 版本与旧文件编译路径的现行取代关系见上文 v12 更新。

API v11 使用单个 `/* @n1paper params` 块，以 `*/` 结束。声明为 `name type default [key=value ...]`；支持缩进、多空白和 `//` 注释，嵌套块注释明确报错。两个内建动画配置分别要求 `bool true/false` 和非负有限 `f32`，不接受属性；缺省仍为 false/0。旧 begin/end 块及旧数值布尔声明报错，不兼容或迁移。

自定义声明仅允许 `n1_param_*`，类型为 f32/i32/bool/color，名称预留为未来同名 WGSL 函数。SDK 扫描器输出只读 Schema，检查默认值、数值范围、可选 control、名称冲突及原始行号；未知名称和非法属性作为错误。color 统一保存为大写 #RRGGBBAA 字符串。control 仅是未来 UI 元数据。

本期不实现 Panel、Editor 参数草稿、GPU 访问器或 Uniform、Material 参数值持久化、Layer Color 迁移或 Toolbar 接入。Material 继续只保存源码、现有内建动画配置及诊断。声明合法不代表对应自定义访问器已经存在。Editor 复用应用后的诊断展示。

Pipeline key runtime revision 升为 10；Material v3、Layer/Paper 格式和动画 Uniform 布局保持现状。旧文件按现有版本提示及源码恢复机制加载，旧声明导致 Fallback；导出记录当前 API v11。

## 决定

可配置 Shader 参数统一使用 `n1_*` 命名，声明名称与 Shader API 函数名称相同，仅省略 `()`。SDK 显式注册可配置参数，每个参数具有类型、默认值和单位；不把全部 `n1_*` API 自动视为可配置，也不为未知名称生成 API 或 Uniform。

首批参数为 `n1_animation_continuous`（bool，默认 false，声明仅接受 `0/1`）与 `n1_animation_layer_switch_time`（f32 秒，默认 0，0 禁用切层过渡）。时长支持非负十进制及科学记数法，解析时规范化为 f32；非有限、负值、溢出及正数下溢到 0 作为参数错误处理。未声明参数使用默认值，声明顺序不影响行为，已知参数不得重复。

参数仍在单个 `// @n1paper param begin/end` 区块中声明，区块边界及已知参数行保持精确格式，支持 LF/CRLF。区块结构错误、已知参数非法值和重复声明沿用可恢复错误机制，保留用户源码并使用默认 Pipeline。

未知参数只产生包含名称和源码行号的 Warning，忽略声明后继续解析，不阻断正常 WGSL 编译或触发 Fallback。Material 通过 `getShaderParameterWarnings()` 公开这些 Warning，编译错误继续由 `getShaderCompilationDiagnostics()` 提供；Editor 分别展示两类诊断。

旧 `animation on/off` 参数不兼容，不映射或自动迁移；`animation` 按未知参数 Warning 忽略。旧文件与模板保留源码，未使用新参数声明持续动画时不会继续请求持续刷新。文件 API 版本元数据的既有提示与当前 ABI 编译路径保留。

Material 持有实际生效 Pipeline 的不可变解析配置。异步编译期间不改变当前配置；候选提交后配置与 Pipeline 一起切换。可恢复失败时保留用户源码、错误和 Warning，但有效配置来自默认 Shader。CPU 调度直接读取配置，GPU 通过每 Layer 现有 stage Uniform 读取相同值。

元数据块内的 `title` 行（API v16 前称为 `meta`）不属于可配置参数，它承载的 Shader 名称与说明是展示元数据，其声明语义、诊断与展示边界见 [Shader 名称是源码自带的展示元数据](./0008-shader-name.md)。

## 原因

独立的 `animation on/off` 名称使配置声明与 Shader API 缺少对应关系；同名规范使声明和读取更容易理解，并可按显式注册规则扩展。布尔 `0/1` 保持数值声明形式统一。

未知参数宽松解析支持尽力向前兼容：当前 SDK 可忽略尚未注册的配置，同时继续使用已知参数。这不保证新 Shader 在旧 SDK 上具有相同视觉效果，也不能让不存在的 Shader API 成为有效函数；WGSL 主体调用未知函数仍会编译失败。已知参数的非法值不能借此被静默吞掉。

CPU 与 GPU 共享规范化配置避免重复定义动画时长；使用实际 Pipeline 的配置避免 Fallback 渲染行为与调度元数据不一致。

## ABI 与后果

Shader API 从 v8 升为 v9，Pipeline key 的 runtime revision 从 7 升为 8。`N1InternalStageUniforms` 在既有 index、状态时间戳之后追加 u32 布尔值与 f32 秒数，仍使用 group(3) binding(2)。CPU Buffer 扩为 32 字节，编码偏移依次为 index=0、timestamp=8/12、continuous=16、duration=20，不新增 Buffer 或 Binding。Material v3、PAPER/LAYER、PNTS 和 STRK 格式不变，重新导出采用当前 Shader API 版本。

阶段二默认 Stroke Shader 只声明 switch time=0.3，通过同名 API 读取时长，默认和 Fallback Pipeline 使用同一配置。SDK 扫描所有 enabled Layer，持续声明、未到期切层和待输出稳定状态共同决定有限/持续调度。切层使用现有真实时间戳；暂停、FPS 为 0 或时长为 0 时使用稳定透明度，恢复不重新计时。

每 Layer 的缓存仅记录成功提交的采样依据；完整合成且 endFrame 的 queue.submit 同步成功返回，才确认稳定输出并释放相应需求。不引入 GPU 完成回传或持久化 Transition 状态，失败不会提前确认完成。暂停后的显式 ordinary 请求仍可重绘持续声明 Shader。该阶段不改变 API v9、Uniform 布局或文件格式。
