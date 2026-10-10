[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# ADR：Shader Configurable Parameter Naming Convention

## API v11 更新

以下原决定描述 API v9 阶段；声明语法、未知参数行为已由本节取代，原 CPU/GPU 动画调度、Pipeline 原子提交与 Fallback 配置语义继续沿用。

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

## 原因

独立的 `animation on/off` 名称使配置声明与 Shader API 缺少对应关系；同名规范使声明和读取更容易理解，并可按显式注册规则扩展。布尔 `0/1` 保持数值声明形式统一。

未知参数宽松解析支持尽力向前兼容：当前 SDK 可忽略尚未注册的配置，同时继续使用已知参数。这不保证新 Shader 在旧 SDK 上具有相同视觉效果，也不能让不存在的 Shader API 成为有效函数；WGSL 主体调用未知函数仍会编译失败。已知参数的非法值不能借此被静默吞掉。

CPU 与 GPU 共享规范化配置避免重复定义动画时长；使用实际 Pipeline 的配置避免 Fallback 渲染行为与调度元数据不一致。

## ABI 与后果

Shader API 从 v8 升为 v9，Pipeline key 的 runtime revision 从 7 升为 8。`N1InternalStageUniforms` 在既有 index、状态时间戳之后追加 u32 布尔值与 f32 秒数，仍使用 group(3) binding(2)。CPU Buffer 扩为 32 字节，编码偏移依次为 index=0、timestamp=8/12、continuous=16、duration=20，不新增 Buffer 或 Binding。Material v3、PAPER/LAYER、PNTS 和 STRK 格式不变，重新导出采用当前 Shader API 版本。

阶段二默认 Stroke Shader 只声明 switch time=0.3，通过同名 API 读取时长，默认和 Fallback Pipeline 使用同一配置。SDK 扫描所有 enabled Layer，持续声明、未到期切层和待输出稳定状态共同决定有限/持续调度。切层使用现有真实时间戳；暂停、FPS 为 0 或时长为 0 时使用稳定透明度，恢复不重新计时。

每 Layer 的缓存仅记录成功提交的采样依据；完整合成且 endFrame 的 queue.submit 同步成功返回，才确认稳定输出并释放相应需求。不引入 GPU 完成回传或持久化 Transition 状态，失败不会提前确认完成。暂停后的显式 ordinary 请求仍可重绘持续声明 Shader。该阶段不改变 API v9、Uniform 布局或文件格式。
