[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 阶段一：Shader 参数与 API 改造

- Repository：`fqmoon/n1paper`（项目正式名称：-1paper）
- 目标分支：`dev`，实施以分支实际代码为准。
- 状态：阶段一已实施，根目录测试与 SDK/App 类型检查通过。
- 范围：SDK / Shader 参数解析 / Shader ABI / Material / Diagnostic / 文档。
- 后续阶段：[有限切层动画播放改造](./layer-switch-animation.md)。

## 目标与阶段边界

统一可配置 Shader 参数声明和 Shader API 的名称，让 Material 持有一份解析结果，同时供 CPU 与 GPU 使用。第一阶段完成参数链路，维持现有动画调度方式；第二阶段才引入有限动画需求判断、最终帧保障和自动停止调度。

默认 Stroke Shader 在本阶段改用参数获取切层时长，但仍声明持续动画，避免有限动画调度尚未实现时失去切层播放能力。本阶段结束后静止 Paper 仍可能持续渲染，这是阶段间的明确过渡行为。

## 参数声明与解析契约

```wgsl
// @n1paper param begin
// n1_animation_continuous 1
// n1_animation_layer_switch_time 0.3
// @n1paper param end
```

| 参数 | 类型 | 默认值 | 含义 |
|---|---|---|---|
| `n1_animation_continuous` | bool | `0` | 声明持续动画能力 |
| `n1_animation_layer_switch_time` | f32 | `0.0` | 切层动画时长，单位秒；0 表示禁用 |

规则：

- SDK 明确注册可配置参数；并非所有 `n1_*` API 都具有参数解析和绑定语义。
- 声明名称与对应 Shader API 函数名称一致，仅省略 `()`。
- 布尔参数仅接受 `0/1`。时间参数使用不带单位的数值，默认单位为秒。
- 未声明参数使用 SDK 默认值，声明顺序不影响行为。
- 已知参数不得重复声明；负数、NaN、Infinity、非法类型及无法安全转换的数值按参数错误处理，沿用现有可恢复 Diagnostic 机制。
- 未知参数产生 Warning，保留源码位置与参数名称，忽略该声明并继续解析其他参数。
- 未知参数本身不阻断编译、提交与渲染，不触发 Fallback，也不进入 Uniform。
- 未知参数不会自动创建 Shader API；WGSL 主体调用不存在的函数时仍正常编译报错。

例如 `n1_future_effect 42` 是未知参数 Warning；`n1_animation_continuous 2` 是已知参数的非法值，不能被宽松规则吞掉。

## 旧参数处理

不兼容旧声明：

```wgsl
// animation on
// animation off
```

不注册 `animation` 别名，不做映射或源码迁移。旧声明按未知参数产生 Warning 并忽略；未声明新的 `n1_animation_continuous` 时使用默认值 false，因此不保证旧 Shader 或 Paper 的持续动画行为。旧声明与新参数同时出现时，旧声明不占用新参数的重复声明位置。

此决定仅取消旧参数语法兼容，不扩大为删除现有文件版本提示或其他 Shader API 函数。

未知参数 Warning 是尽力向前兼容机制，并不保证新 Shader 在旧 SDK 上具有完全相同的视觉效果。依赖尚未提供的 Shader API 时，WGSL 编译仍可能失败。

## Shader API 与数据链路

新增：

```wgsl
fn n1_animation_continuous() -> bool;
fn n1_animation_layer_switch_time() -> f32;
```

`n1_animation_continuous()` 返回当前 Layer Shader 声明的配置，不表示当前是否播放。播放状态仍通过 `n1_animation_rate()` 判断。`n1_animation_layer_switch_time()` 返回当前 Layer 的切层时长，未声明时为 `0.0` 秒。

实现要求：

- Material 持有已提交 Shader 的解析配置，CPU 直接读取该配置。
- GPU 通过现有 Shader Runtime Uniform 机制读取同一份配置。
- bool 可编码为 `u32` 的 `0/1`，由 Shader API 转换为 bool。
- 不为每个参数单独创建 Buffer 或 Binding；遵守 WGSL Uniform 布局和对齐要求。
- 检查 CPU/GPU 编码、Shader API 版本及 Pipeline 缓存键，按实际 ABI 变更规则更新。
- 编译候选配置、提交配置与实际启用 Pipeline 保持一致；Fallback 使用其实际 Pipeline 对应的动画元数据。
- Warning 与 Error 的分类沿 Diagnostic 链路传递，供 Shader Editor 消费或展示。

## 默认 Stroke Shader

本阶段使用：

```wgsl
// @n1paper param begin
// n1_animation_continuous 1
// n1_animation_layer_switch_time 0.3
// @n1paper param end
```

删除硬编码的 `LAYER_FADE_SECONDS`，通过 `n1_animation_layer_switch_time()` 获取时长，尽量保持现有 `smoothstep` 淡入淡出行为。

当 `n1_animation_rate() == 0.0` 或 duration 为 0 时直接返回切层后的稳定透明度，避免除零，并使参数与播放控制语义明确。第二阶段再移除默认 Shader 的持续动画声明。

## 实施顺序与 Change Surface

1. 检查现有参数解析、Diagnostic、Shader API 版本、Uniform 和缓存规则。
2. 实现新参数注册、解析及 Warning/Error 分类，不注册旧参数别名。
3. 将解析配置接入 Material、编译候选、提交与 Fallback 链路。
4. 扩展 Runtime Uniform、CPU 编码及 WGSL API；持续动画调度读取新的持续动画配置，维持原有行为。
5. 迁移默认 Stroke Shader 的声明和时长读取，更新文档及 ADR。
6. 完成验证，向第二阶段交付可用的参数链路。

| 重点检查文件 | 职责 |
|---|---|
| `shader-abi.ts` | 参数注册、解析、Diagnostic、ABI 规则 |
| `brush-material.ts` | 已提交 Shader 的配置 |
| `layer.ts` | 编译候选、配置提交、Uniform、Fallback |
| `shader-abi-prelude.wgsl` | 新 Shader API |
| `stroke.wgsl` | 参数声明与时长读取 |
| `layer-compositor.ts`、`n1paper.ts` | 接入新的持续动画配置，保持既有调度语义 |
| Shader Editor 相关模块 | Warning 的消费或展示 |

路径与职责以真实代码为准，不要求机械修改全部文件。

## ADR 与文档

实施过程中按仓库现有 `docs/adr` 格式创建 `Shader Configurable Parameter Naming Convention` ADR，不在计划阶段提前创建。阶段一实施提交必须包含 ADR。

记录：统一 `n1_*` 命名、声明名与 API 名一致、显式注册、类型/默认值/单位、布尔 `0/1`、未知参数 Warning、已知非法值 Error、CPU/GPU 共享解析结果，以及两个首批参数。

解释旧命名替换原因、不兼容旧参数及不自动迁移的决定、宽松解析及向前兼容的限制、Uniform 和 ABI 变化。同步 Shader API 文档，明确有限动画自动停止调度属于第二阶段，ADR 内容应与阶段一实际行为一致。

## 验收条件

- [x] 两个参数、默认值、秒单位和同名 Shader API 正确。
- [x] 布尔仅接受 `0/1`，已知参数非法值及重复声明得到正确诊断。
- [x] 旧 `animation on/off` 仅产生未知参数 Warning，不映射、不迁移、不启用持续动画。
- [x] 未知参数 Warning 保留源码位置，不阻断其他参数解析或触发 Fallback。
- [x] Warning 可由 Shader Editor 消费或展示，WGSL 编译错误仍沿用既定 Fallback。
- [x] CPU/GPU 使用同一份解析配置，Uniform 布局、编码、版本和缓存正确。
- [x] 实际 Pipeline 与动画元数据一致，包括候选失败及 Fallback 场景。
- [x] 默认 Stroke Shader 通过 API 获取 0.3 秒时长，仍声明持续动画。
- [x] FPS 为 0、暂停或 duration 为 0 时默认 Shader 输出稳定透明度。
- [x] 现有动画播放与渲染调度无回归。
- [x] API 文档与 ADR 完成并与代码一致。
- [x] 在根目录运行 `npm test` 通过；运行 `npm run typecheck --workspace=n1paper-app` 通过。

常规测试由根目录统一调度，不与独立 App/SDK 测试进程并行运行。不存在的脚本不得作为验收依据，实施时再次确认 npm 脚本。

## 非目标与阶段交付

不实现有限动画调度、到期最终帧保障或静止时自动停止 RAF；不修改 WASM、Stroke 数据结构或 BVH；不实现动态 Uniform 生成或 Shader 参数 UI 系统重构。

交付结果是可供第二阶段直接使用的 Material 参数配置和 Shader API，默认 Shader 时长不再重复定义，现有持续调度方式保持可用。

## Implementation Plan（基于当前 dev 的具体化）

以下实施路线补充前述目标和验收条件；本次只调查和编写计划，不执行代码修改、测试或创建 ADR。

### Current State 与 Change Map

当前数据链路：

```text
Shader source（编辑 / 导入 / 新建 / 复制）
  → Layer._prepareStrokePipeline：解析 animation，再异步编译
  → candidate 提交：Layer 切换 Pipeline，Material 保存源码、错误诊断和 animationEnabled
  → Layer._isAnimationEnabled → LayerCompositor.syncAnimation → Paper 的持续 Source

Layer._renderFullRebuild
  → 每 Layer 的 16 字节 stage Uniform
  → group(3) binding(2) → Shader API
```

已确认的现状与传播影响：

- `shader-abi.ts` 的 `scanShaderAnimationDirective()` 只识别精确的旧 `animation on/off`；区块或参数错误全部进入 `ShaderCompilationDiagnostic[]`。
- `brush-material.ts` 持有提交态，异步修改串行处理，编译期间继续使用旧 Pipeline 和旧动画标记。`isUsingFallbackPipeline()` 直接依赖错误诊断数量。
- `layer.ts` 在解析错误或 `ShaderCompilationError` 时使用 `renderer.sdfPipeline`，但固定返回 `animationEnabled: false`；实际默认 Pipeline 的 Shader 声明了持续动画。
- `webgpu-renderer.ts` 缓存成功 Pipeline 和在途 candidate；ABI hygiene Warning 目前只写 console，GPU 编译只收集 Error。参数 Warning 本次不能仅依赖 console，也不能混入错误诊断。
- `N1InternalStageUniforms` 当前包含 Layer index 和状态时间戳；Layer、Renderer 默认 stage、render harness 与部分真实 GPU 测试都自行创建 16 字节 Buffer。
- Shader API 当前为 v8，Pipeline key 另含 `runtime:7`。`layer-file.ts` 编码要求当前 API 版本，解码允许旧版本；Layer 导入使用当前 ABI 编译，旧版本作为 Warning 元数据返回。
- App Editor 当前只在 Fallback 区域显示编译诊断；`app.tsx` 从 Material 读取它们，Template Preview 也依据 `isUsingFallbackPipeline()` 判断失败。

影响等级是 **Cross-module，包含 ABI 和内部 contract 变化**。主要成本来自 CPU/GPU 布局同步、candidate/提交/Fallback 一致性和 SDK→App 的 Warning 传递；现有 ownership 与资源生命周期可以自然承载，不需要重构。持久化继续保存 Shader source，不新增配置字段，WASM、Stroke/BVH 和通用 RenderScheduler 不受本阶段影响。

### Technical Direction

#### 1. 参数注册与规范化

在 `shader-abi.ts` 中以小型显式注册表描述这两个参数的名称、类型、默认值、单位及校验，不建设动态 Uniform 或通用配置框架。解析返回不可变的参数对象、参数 Error 和参数 Warning。

保留现有精确区块边界、LF/CRLF 支持和结构错误处理。已知参数行继续使用无缩进、无额外空格、无尾随注释的明确语法。数值接受十进制及科学记数法，禁止依赖 JavaScript `Number()` 对十六进制、空字符串等格式的宽松转换。`animation` 不注册为已知参数；其声明按未知参数 Warning 忽略，不校验旧 on/off 值。

按规范名称记录已出现参数，再校验值；仅对已注册的新参数检查重复声明。未知参数声明不做类型推断，也不占用已知参数的重复记录；区块中的非声明结构错误仍为 Error。

f32 参数在解析时用 `Math.fround()` 规范化，CPU 保留 GPU 将读取的同一数值。允许正常舍入，例如 `0.3` 的 f32 表示；拒绝非有限、负值、溢出，以及正值转换为 0 的下溢，不静默夹值。布尔仅接受字面值 `0/1`。第二阶段的微秒运算需处理极大合法 f32 时长的整数范围，不能以本阶段尚未引入微秒调度为由假定其乘积总是安全整数。

#### 2. Material 是有效配置的唯一持有者

将 Material 中独立的 `animationEnabled` 状态替换为已提交的有效参数对象。保留 `_isAnimationEnabled()` 内部入口，但改成从该对象派生；新增内部配置读取入口供 Layer 的 Uniform 写入与第二阶段使用，不新增公共配置 setter 或可变副本。

candidate 准备期间携带解析配置，提交前不写 GPU、不改变 Material 或当前 Pipeline。正常提交后源码、错误诊断、Warning 和有效配置一起更新，再触发现有 `onMaterialChange`。导入使用同一准备结果和 `_commitShaderSource` 链路，保持当前事务边界。兼容 owner 只有 `updateShaderSource` 的路径也应正确解析并提交配置，不能默认为关闭动画。

编译成功时有效配置来自用户源码；可恢复失败时保留用户源码及其 Diagnostic，但有效配置来自实际默认 Shader。默认参数配置只解析一次并冻结，所有默认/Fallback 初始化共用，不复制硬编码的 0.3。非 `ShaderCompilationError` 的失败仍拒绝操作并保留全部旧提交态。

这会修正当前“Fallback 一律关闭动画”的行为：阶段一默认 Shader 声明持续动画，因此 Fallback 也请求持续动画；第二阶段默认 Shader 移除持续声明后，Fallback 自然使用有限动画配置。不要继续保留与 Pipeline 不一致的特殊关闭标记。

#### 3. Warning 使用独立公开读取契约

保持 `getShaderCompilationDiagnostics()` 的 Error-only 含义及现有 Fallback 判断，避免重新解释已有调用者。为 Material 增加 `getShaderParameterWarnings()`，返回不可变的 `ShaderDiagnostic[]`（现有 `kind: 'warning'`、`line`、`message` 形状），从 `index.ts` 导出相应类型。

Warning 属于已应用源码的元数据，成功或 Fallback 时都可保留；正常源码提交会替换旧 Warning，拒绝操作不改变它。不要因为 Warning 非空进入 `ShaderCompilationError` 或 Fallback。

App 在 `app.tsx` 将当前 Material 传给 Shader Editor 的 session wrapper。wrapper 在 session 更新时直接读取 Material 的 Warning、编译错误和 Fallback 状态，在独立提示区域展示名称、源码行号和忽略行为；不能依赖 App 重新渲染来刷新这些诊断。Warning 单独存在时仍是“已应用”状态，不展示编译失败或默认渲染提示；编辑草稿时展示的仍是当前已提交源码的 Warning。沿用现有 Material ownership 与 UI 刷新路径，不在 Editor session 中再持有一份解析结果。

本轮不扩大到统一 ABI hygiene/GPU 编译 Warning；已有 `scanShaderAbiUsage()` 的 console 行为可以保留。

#### 4. 扩展现有 stage Uniform，保留 Binding

扩展 `N1InternalStageUniforms`，保持现有字段偏移：

| 字节偏移 | 字段 / 编码 |
|---|---|
| 0 | `layer_index: u32` |
| 4 | 对齐 padding |
| 8 | `state_changed_at: vec2u`，低/高 32 位 |
| 16 | `animation_continuous: u32`，0/1 |
| 20 | `animation_layer_switch_time: f32`，规范化秒数 |
| 24–31 | 结构尾部 padding |

总 Buffer 大小 32 字节，维持 `group(3) binding(2)`，不新增 BindGroup/Buffer。CPU 通过同一 ArrayBuffer 的 u32/f32 view 编码，避免把 bool/index/timestamp 当成 f32 或把 duration 当成 u32。

在一个内部编码模块集中大小和打包规则，由 Layer、Renderer 默认 stage 和 GPU test harness 复用；WGSL 布局通过真实 GPU 测试验证。Renderer 默认 stage 初始化使用默认 Shader 的有效配置，不再把所有字段清零。

`Layer._renderFullRebuild()` 每次从 Material 的有效配置写入。配置更新沿既有 invalidation 触发重绘，无需额外 Uniform ownership 或配置变化 RAF。资源创建、失败清理、销毁和纹理变化时 BindGroup 更新仍沿现有路径。

#### 5. ABI 与持久化

将 `SHADER_API_VERSION` 从 8 升到 9，prelude 及 Shader API 文档同步为 v9；Pipeline key 的 runtime revision 从 7 升到 8，以覆盖 Uniform/运行时变更。新增两个读取 stage 字段的 Shader API。

BrushMaterial 格式保持 v3，Paper/LAYER 容器、PNTS 和 STRK 版本不变。保留旧源码原文和既有导入版本 Warning，新导出记录 API v9。系统 Shader Template 使用的版本已由 `SHADER_API_VERSION` 驱动，用户模板无需批量重写，应用时沿现有兼容流程处理。

更新依赖当前版本的测试预期；明确用来测试 legacy 的 v8/v7 或更旧 fixture 保留其旧值，不能全局机械替换所有数字 8。

### Phase 1：建立参数和 Warning 契约

**Purpose**：让声明语义与诊断分类可验证。

**Changes**：`shader-abi.ts` 注册表、不可变解析结果、规范化、结构 Error、未知参数 Warning；移除旧参数识别，增加或拆出参数测试文件。替换内部原 scanner 及调用点，不保留旧参数兼容包装或第二套解析逻辑。

**Gate**：默认值、0/1、f32、已知参数重复、LF/CRLF、结构错误和未知参数继续解析全部正确；旧参数按未知 Warning 忽略；Warning 不进入拒绝条件；源码行号准确。

### Phase 2：接通候选、Material 与 Fallback

**Purpose**：保证调度和下一步 GPU 编码读取实际 Pipeline 的配置。

**Changes**：`brush-material.ts`、`layer.ts` 的 prepared/candidate/commit contract；不可变配置与 Warning；默认/Fallback 配置；内部持续动画 getter 派生；SDK 导出 Warning 类型。覆盖初始化、编辑、导入、新建、复制及 owner 兼容 hook。

**Gate**：在途 candidate 不影响已提交态；拒绝保持旧态；可恢复错误保留源码并提交默认 Pipeline 及其配置；Warning-only 源码使用用户 Pipeline；持续动画继续沿 compositor/Paper 的现有扫描与 Source 管理工作。

**Notes**：无需改 `render-scheduler.ts`；`layer-compositor.ts` 的扫描算法与 `n1paper.ts` 的播放 eligibility 保持不变，只有内部读取入口确有需要时做局部适配。

### Phase 3：打通 ABI 与默认 Shader

**Purpose**：CPU/GPU 共享配置，阶段一播放方式保持可用。

**Changes**：内部 stage 编码模块、`shader-abi-prelude.wgsl`、`layer.ts`、`webgpu-renderer.ts`；32 字节创建和写入；API v9/runtime revision；`stroke.wgsl` 使用新声明与时长 API，但保留 continuous=1；迁移测试 harness 的 stage Buffer。

**Gate**：真实 GPU 编译和参数读取正确；bool、f32、index 和 timestamp 偏移验证通过；非默认时长也正确；duration=0、rate=0 稳定输出；无新增 Binding；含旧参数且 WGSL 主体合法的源码仍可编译，但旧参数无效；导出版本正确。

**Notes**：尤其检查 `render-pipeline.test.mjs`、`test-support/render-harness.mjs`、`stroke-sdf.test.mjs` 和 `scripts/stroke-point-abi.test.mjs`。默认 stage 的零时间戳应继续表示稳定初态，不能因参数初始化引入启动淡入。

### Phase 4：Editor、文档与回归

**Purpose**：向用户呈现非阻断 Warning，完成阶段一可交付状态。

**Changes**：`app.tsx` 的 Material Pick 类型与传递、`shader-editor-window.tsx` 的 session wrapper 诊断读取与独立 Warning 区域及必要样式；更新相关 mock。同步 `shader-api.md`，在 `docs/adr/shader-configurable-parameter-naming.md` 创建命名 ADR，明确阶段一保留持续调度和阶段二边界。

**Gate**：未知参数成功应用并显示源码位置；不进入 Fallback UI、Paper Fallback 列表或 Template Preview 失败状态；Error 路径保持既有行为；ADR 与实际兼容性、Uniform 和 API 版本一致。

### Cross-cutting Validation

以下是执行阶段应补充或调整的验证，本次 concretize 不运行：

- Parser：正常/default、0 时长、f32 舍入/溢出/下溢、非法值、未知名、混合已知/未知、已知参数重复、旧参数忽略且不与新参数判重、损坏区块与位置。
- Material/Layer：候选等待、串行更新、拒绝保持旧态、可恢复 Fallback、Warning-only 正常 Pipeline、导入/复制与默认配置；替换现有“Fallback 始终关闭动画”预期。
- 真实 GPU：用调用两个新 API 的自定义 Shader 验证不同 Layer 不同配置；用像素结果验证 bool 与 duration，保留 stage index/timestamp 回归。共享编码 helper 本身的断言不能替代 CPU/WGSL 布局验证。
- 调度回归：新 continuous=1 正常请求持续动画，continuous=0 无持续需求，旧 animation on 不启用持续动画，默认/Fallback 使用有效配置；只声明 switch time 的自定义 Shader 在阶段一不会自动获得有限播放调度。现有测试中表达有效持续动画的源码迁移为新声明，专门验证旧声明被忽略的 fixture 保留旧语法。
- 持久化：旧文件源码不改写、当前 ABI 编译、导入版本提示、新导出 v9；未知参数在重新导入时仍报告 Warning 且不 Fallback。
- App：Warning-only 的应用状态与展示、Warning 与 Error 共存、重新应用清除旧 Warning、现有 Fallback UI 与窄屏布局、Template Preview 分类。

从根目录依次运行 `npm test`、`npm run typecheck --workspace=n1paper` 和 `npm run typecheck --workspace=n1paper-app`。根目录 test 的 pretest 构建 SDK，App 使用最新 dist；必要的产品打包验证运行根目录 `npm run build`。测试进程不并行重复启动同一 browser project。

### Execution Notes 与 Deferred

- 执行前确认 `dev` 与工作区状态；已有本阶段和第二阶段计划文档应保留。
- 所有新增/编辑源文件按项目约定保留协议头，TypeScript 文件沿现有源码风格添加同样的 MIT 头。
- 本计划阶段不创建 ADR；ADR 随阶段一实际实现提交。
- 本轮不修复 `docs/hardening/shader-material-render-influence.md` 中已有的材质 raster bounds 限制，不将参数 API 改造扩成材质范围重构。
- 第二阶段接收 Material 的有效配置与内部 getter；有限需求扫描、微秒运算边界、最终帧保障、缓存范围和 RAF 释放仍按第二阶段计划实施。

## 阶段一实施结果

已实现 Shader API v9、两个新参数及同名 WGSL API、32 字节 stage Uniform、Material 的有效参数配置、独立参数 Warning 与 Editor 展示。Fallback 采用默认 Shader 配置，旧 animation 参数仅 Warning 并忽略。默认 Stroke Shader 保留 continuous=1，通过 API 获取 0.3 秒时长；有限调度仍由第二阶段实施。

ADR：[Shader Configurable Parameter Naming Convention](../../docs/adr/shader-configurable-parameter-naming.md)。根目录 `npm test` 通过 66 个测试文件、1097 个测试，SDK/App `typecheck` 和根目录 release `npm run build` 均通过。验证使用本机 Node 24，以及 headless Chromium 的 SwiftShader WebGPU 后端；真实 WebGPU API/像素测试已执行，但本轮没有针对硬件驱动做独立验证。

应用链路回归补充：Editor session wrapper 在应用或模板重置后直接读取 Material 的最新诊断，避免 App 未重新渲染时保留旧 props；覆盖 `// ggg 11` 的 Warning 显示、修正后清除，以及编译失败与恢复后的 Fallback 状态更新。
