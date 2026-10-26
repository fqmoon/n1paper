[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Implementation Plan：Layer 持久缓冲（storage buffer）

## Goal

声明了持久缓冲需求的图层获得一个跨帧可读写的 storage buffer：缺省单 buffer 原地读写本调用自己的元素，声明读取其他单元时用两个 buffer ping-pong。管线保持每层一次全屏 fragment 绘制，不引入第二颜色附件与第二套管线变体；未声明的图层不分配资源、输出不变。

依据：[ADR-0010](../adr/0010-layer-persistent-buffer.md)、[设想来源](../idea/layer-accumulation-feedback.md)。

## Progress

- Current: 真 GPU 验收与性能验证已完成，ADR 与本文已同步；待人工验收
- Next: 人工验收

## Real-GPU 验收记录

本机日常测试入口连接的是 Windows 主机上的 headless Chrome（`intel / xe-2lpg`，非 fallback），不再是 fallback adapter。本轮结果：

- SDK 浏览器套件整轮通过：104 个测试文件 / 2025 个用例，退出码 0；app-browser、sdk-browser、sdk-node 三个 project 均在内（`pretest` 先重建 SDK debug 构建与 dist，App 侧用的就是新构建）。
- `persist-gpu.test.mjs` 定向执行：6 个用例全部通过，同 session 的 WebGPU 能力测试也通过（真实渲染 + 像素读回，`validationError` 为空）。即前序 Phase 列为 Remaining 的「绑定、清零、ping-pong 读写、越界、失败语义、重置」均已验证。
- 性能：已取得计时，同数据量下 buffer 比 16 位纹理 ping-pong 慢约 1.24 倍，`vec4f canvas` 端到端慢约 1.65 倍；判定不回退 MRT。为此基准新增了同数据量变体 `buffer-inplace-f16-parity`（`vec2f`，每像素 8 字节），与 `rgba16float` 纹理字节数一致。详见 [层持久缓冲性能测量记录](../investigations/layer-persist-buffer-performance.md)。
- 此前 Phase 1/2/3/5 记录的「44 failed / 651 passed」等基线是被本机 fallback adapter 拖下来的，与本轮结论不再冲突；ADR 验收方向已按本轮结果改为全部已验证。

## Relevant Intent / Gate / Constraints

Intent：让渐进式路径追踪（>16 位逐像素累积）与数据表类效果（尺寸独立于画布、可随机访问其他单元）可以在层内表达，同时不破坏逐层缓存与有效前缀复用。

必须保持的 Gate：

- 未声明持久缓冲的文稿渲染结果与改造前一致。
- 现有 Shader 源码不需要修改。
- 重建起点落在该层之前即视为历史作废。
- ping-pong 失败帧不交换、不推进帧号；原地失败帧清空 buffer 并重置帧号。
- 持久缓冲不参与合成、不参与呈现、不进入文稿文件、不参与前缀复用判断。
- 超过 WebGPU buffer 限制时得到可报告的错误，不能静默。

约束：

- 每层最多一组持久缓冲（原地 1 个 buffer，ping-pong 2 个）。
- 元素类型由声明指定（`f32` / `u32` / `vec2f` / `vec4f` 等），步长随之确定；分量 32 位，无 16 位限制。
- 只对全屏单 quad 绘制有效；过绘与 `discard` 后的写入是作者责任。

## Current State

已核对的实现事实：

- 每层持有一张 `persistTex` 作为颜色输出，以 clear 开始的渲染通道整屏重写，usage 为 `RENDER_ATTACHMENT | COPY_SRC | TEXTURE_BINDING`。
- previous image、采样器与单层 uniform 绑定在 group(3)；fragment 阶段 storage buffer 共 8 个（group(0) 3 个 + group(2) 5 个），已用满默认上限。
- 单层 uniform 为 32 字节，当前只写入 6 个字（24 字节）。
- `SHADER_API_VERSION` 原为 16；Phase 1 已递增到 17，兼容下限保持 16。
- 内建声明在元数据解析中以硬编码名字分支识别（如 `n1_animation_pointer`、`n1_layer_accept_strokes`），不产生参数与控件。
- 合成器把内容脏、动画脏、指针脏合并为单一 `renderFrom`，原因信息在合并时丢失。
- 渲染通道开始时只接受一个颜色附件。
- `endFrame` 无条件 finish 与 submit；不完整帧不会阻止已编码指令执行。
- 层已有守卫：一层不能同时读写同一张纹理。

## Technical Direction

**持久缓冲是 storage buffer，不是附件。** 管线不变，仍是一套 pipeline；声明层只改变绑定布局与绑定组。

**两种访问模式由声明选择。** 缺省原地：单 buffer、本调用只读写自己的元素。声明 `n1_persist_random_access true` 时：两个 buffer，`prev` 只读、`current` 只写，提交成功后由 CPU 交换。交换是 CPU 侧动作，失败帧不交换。

**元素类型写在声明里。** `n1_persist_elements <type> <count|canvas>`：`type` 决定元素步长，`count` 是元素个数，`canvas` 表示 `宽 × 高`。`vec4f canvas` 在 1080p 下 ≈ 33.2 MB。

**声明形态沿用内建声明。** `n1_persist_elements <type> <count|canvas>` 触发分配；`n1_persist_random_access bool false` 选择 ping-pong。不生成参数控件。

**帧号占用单层 uniform 的空余字。** 缓冲尺寸不变，WGSL 结构体追加一个 `u32`。

**指针脏是否重置按层自身声明判断。** 上游指针层变化已由内容脏覆盖。

**声明持久缓冲的层纳入动态层计数。** 复用既有持续调度；用户可见语义是全局暂停或帧率为 0 时持久缓冲不推进。

**画布 resize 只重置画布长度的缓冲。** 固定长度缓冲与画布尺寸无关，resize 保留内容与帧计数；compositor 用独立的 resize 脏与普通 content-dirty 区分，避免清空固定长度表。

**版本递增，兼容下限保持当前版本。**

## Phases

### Phase 0: 文档结论收敛

Status: completed

Purpose:
- 让后续实现依据的边界正确。

Changes:
- ADR-0010 重写为"Layer 持久缓冲（storage buffer）"：两种访问模式、声明提案、软约定、失败语义、限制与来源、性能风险、替代方案。
- 术语表条目改为"层持久缓冲"，同步修订"持久帧计数"与相关条目。
- 设想记录标注已被 ADR 收敛、保留作来源。
- 旧实现计划替换为本文件。

Gate:
- 三份文档之间不残留相互矛盾的表述。

Notes:
- 只改文档。旧版 MRT 方案保留在 ADR 的"考虑过的替代方案"。

### Phase 1: SDK 分配、重置、ping-pong 与帧计数

Status: done

Result:
- `n1_persist_elements <type> <count|canvas>` 与 `n1_persist_random_access bool false` 已接入元数据解析，`ShaderParameters` 新增字段与默认值，非法形态带行号诊断；`SHADER_API_VERSION` 递增到 17，兼容下限保持 16。
- Layer 按声明分配 1 或 2 个 storage buffer（`STORAGE | COPY_DST`）；元素类型/长度变化、或 `canvas` 长度的画布尺寸变化，重分配并重置；固定长度缓冲不随画布 resize 重建。`_resetPersist` 同时清零 buffer 与帧计数，`_advancePersist` 推进帧号并交换 ping-pong 读源，`_handlePersistFailure` 区分 ping-pong（不动）与原地（清零重置）。
- 单层 uniform word 6 写入持久帧号，缓冲仍为 32 字节；`WebGPURenderer.clearBuffer` 提供清零入口。
- 合成器区分历史重置与动画推进，并用 `failedFrom` 区分失败重试；未声明层零分配、渲染路径不变。
- 设备创建总是请求 `min(adapter.limits.maxStorageBuffersPerShaderStage, 10)`（若适配器暴露 `maxStorageBuffersInFragmentStage` 同样请求），现有 8 个 storage buffer 不动。
- group(3) 绑定：原地 1 条 `storage`，ping-pong 再加 1 条 `read-only-storage`；声明层使用独立的 group(3) 布局与 pipeline layout，未声明层的布局/管线保持原样。ping-pong 为两个读源槽位各缓存一个 stage 绑定组，交替复用；槽位不足时该层回退到默认渲染并报告可读错误（原地 9 / ping-pong 10）。
- 证据：`npm run typecheck --workspace=n1paper` 与 `--workspace=n1paper-app` 通过；全量 SDK 浏览器套件 639 通过 / 38 失败，失败集与改动前基线逐条一致；App 套件 34 失败 / 1276 通过，失败集与基线一致；新增测试覆盖声明解析、uniform 帧号、Layer 生命周期、合成器重置/推进/失败语义、limit 请求、persist 绑定布局与槽位不足错误。

Remaining:
- 真 GPU 上验证声明层的绑定、清零与 ping-pong 读写：本机 WebGPU 渲染不可用，buffer 分配/尺寸/重置与绑定组结构已在 `layer.test.mjs` / `webgpu-renderer.test.mjs` 中验证，真实清零与 ping-pong 往返未在真 GPU 验证。

Purpose:
- 让声明的图层真正获得 buffer，并具备清零、交换、重置与帧号推进能力；此时 Shader 还不能读写它。

Changes:
- 元数据解析：新增 `n1_persist_elements <type> <count|canvas>` 与 `n1_persist_random_access bool false` 两个内建声明，不生成参数与控件；`ShaderParameters` 增加字段与默认值；非法元素类型、非法计数与非法形态给出带行号的诊断。
- 层：按声明分配 buffer（原地 1 个、ping-pong 2 个，`usage` 含 `STORAGE | COPY_DST`），随层销毁、长度变化或 `canvas` 尺寸变化重建；持有 CPU 侧帧号与 `prev` / `current` 索引。
- 绑定布局与绑定组：group(3) 增加 storage buffer 条目；ping-pong 预建两个绑定组（`prev` 各一张），随声明与尺寸变化失效。
- 渲染器：新增 buffer 清零与清空方法（重置路径使用），新增按声明创建绑定组的入口。
- 合成器：整帧成功后 ping-pong 交换 `prev` / `current` 并推进帧号；失败帧原地不动，且原地模式清空 buffer、帧号归零。
- 单层 uniform：写入持久帧号，缓冲尺寸不变。
- 诊断：buffer 大小超过 `maxStorageBufferBindingSize` / `maxBufferSize`、或 storage buffer 数量超过 `maxStorageBuffersPerShaderStage` 时报可读错误，不静默。
- 版本常量与兼容下限按 Technical Direction 调整。

Gate:
- 未声明持久缓冲的全部现有 GPU 测试通过，不需要修改任何现有 Shader 源码。
- 声明层能拿到正确尺寸的 buffer，清零与交换可被验证（内容固定为零即可）。
- 超限场景得到可报告错误。

Notes:
- **已核实并解决**：fragment 阶段现有 storage buffer 共 8 个（group(0) 3 个 + group(2) 5 个），已用满默认上限。设备创建改为总是请求 `min(adapter, 10)`，现有 buffer 不动；计划原先“group(2) 5 + ping-pong 2 = 7”的估算漏算了 group(0)，已在 ADR 更正。
- `canvas` 长度用画布宽 × 高；固定元素个数时与画布尺寸无关，画布 resize 不重建。
- Phase 1 与 Phase 2 的边界是刻意的：先在"Shader 不读写"的前提下打通资源生命周期与绑定，再接入 WGSL 入口。
- 声明层使用独立的 group(3) 布局与 pipeline layout（原地 1 条、ping-pong 2 条），未声明层的布局与管线不变；这是对 ADR“一套 pipeline”的细化，已同步到 ADR。

### Phase 2: Shader API 与 shader-api.md

Status: done

Result:
- 基础 prelude 的 `N1InternalStageUniforms` 追加 `persist_frame: u32`（偏移 24，struct 32 字节，与既有 32 字节单层 uniform 缓冲一致；既有成员偏移不变）。
- `composeShaderModule` 按声明条件追加 persist 段：原地 `group(3) binding 3` 单 buffer；ping-pong `binding 3` current（read_write）+ `binding 4` previous（read）；提供 `n1_persist_read` / `n1_persist_write` / `n1_persist_frame`，`canvas` 长度额外提供 `n1_persist_index`（先 clamp 到画布再行主序 `y*width+x`）。未声明层不生成任何 persist 绑定或函数。
- `shader-api.md` 升到 v17，新增“持久缓冲（跨帧状态）”章节与两个完整示例（原地逐像素累积、ping-pong 二维数据表扩散），API 速查表补齐，明确越界 robust access、原地软契约、`discard` 后显式 `return`、行主序、暂停与重置。
- 测试：`shader-abi.test.mjs` 新增 6 个用例（原地/ping-pong 绑定、索引辅助仅 canvas、未声明无 persist 符号、逐类型行映射、文档一致性）；修正 `scripts/stroke-point-abi.test.mjs` 自 Phase 1 起写死的 v16 断言为 v17。
- 证据：SDK `typecheck` 通过；SDK node 套件 4/4 通过；SDK 浏览器套件 38 failed / 645 passed（失败数与 Phase 1 基线一致、全为 GPU-only，通过数 +6 即新增用例）；App `typecheck` 通过。用 `naga-cli` v26 对真实 `composeShaderSource` 生成的 7 个 persist/组合样本与文档 9 个完整示例做离线 WGSL 校验，全部 Validation successful。

Remaining:
- 真 GPU 上验证声明层的绑定组、storage buffer 实际读写与越界行为（属 Phase 3 GPU 测试范围）。

Purpose:
- 让 Shader 能读写持久缓冲、读取帧号，并把作者必须知道的规则写进指南。

Changes:
- `shader-abi-prelude.wgsl`：`N1InternalStageUniforms` 末尾追加 `persist_frame: u32`。该成员落在偏移 24，struct 由 24 字节变为 32 字节，正好等于既有 32 字节单层 uniform 缓冲；既有成员偏移与绑定布局不变。
- `shader-abi.ts`：新增 `generatePersistPrelude(parameters)`，仅在 `n1_persist_elements !== null` 时生成并追加到 `RUNTIME_PRELUDE` 之后；未声明时返回空串，persist 段不出现（未声明层除基础 prelude 追加的 `persist_frame` 字段外与改造前逐字节相同）。`composeShaderModule` 把该段行数计入 `runtimeLines`，保证 `userLineForComposedLine` 仍准确。
- 生成内容：
  - 原地：`@group(3) @binding(3) var<storage, read_write> n1_internal_persist: array<T>;`；`n1_persist_read(index) -> T` 读它，`n1_persist_write(index, value: T)` 写它。
  - ping-pong：`binding 3` 为 `n1_internal_persist_current`（`read_write`，本帧写），`binding 4` 为 `n1_internal_persist_previous`（`read`，本帧读）；`n1_persist_read` 读 previous，`n1_persist_write` 写 current。
  - `n1_persist_frame() -> u32` 返回 `n1_internal_stage.persist_frame`。
  - `n1_persist_index(pixel_position: vec2f) -> u32` 仅在 `length === 'canvas'` 时生成：先按 `n1_previous_color` 的方式把坐标限制到画布内，再按行主序返回 `y * width + x`。
- `packages/sdk/src/shader-api.md`：标题与正文版本升到 v17；新增“持久缓冲”章节（声明语法、元素类型与布局、读写入口、帧号、越界 robust access、原地软契约、`discard` 后显式 `return`、线性行主序、暂停、重置、32 位无硬件过滤）；API 速查表新增条目；给出两个完整示例（原地逐像素累积；ping-pong 二维数据表扩散）。
- 测试：`shader-abi.test.mjs` 新增组合断言（原地/ping-pong 绑定与函数、未声明层不含 persist 符号、canvas 与固定长度的 `n1_persist_index` 差异、行映射），并新增文档一致性用例（标题 v17、文档内完整 Shader 示例可组合且无诊断）。修正 `packages/sdk/scripts/stroke-point-abi.test.mjs` 中仍写死的 v16 版本断言为 v17。

Gate:
- 未声明持久缓冲的组合结果与改造前一致（结构/逐字节断言）。
- 每个新增入口都有可直接运行的完整示例。
- 指南只描述 Shader 作者可观察与可使用的语义，不写内部资源布局。
- 软约定（原地跨单元读未定义、越界读 0 / 写丢弃、`discard` 后显式 `return`）在指南中有明确表述。
- 新增 WGSL 通过 naga 离线校验（语法与类型）。

Notes:
- **方案：条件生成 persist 段，而非桩函数。** 未声明层的 pipeline layout 里没有 group(3) 的 storage 条目，任何引用该 binding 的桩函数都会让 pipeline 创建失败；ADR 也明确未声明层的布局与管线保持原样。因此 persist 段只在声明时出现：未声明层既没有 binding 也没有 `n1_persist_*` 函数，调用它们会得到明确的 WGSL 未知函数错误。这满足“未声明层不得获得引用不存在绑定的持久缓冲函数”。
- **`persist_frame` 字段放在基础 prelude 而非条件段。** uniform 缓冲恒为 32 字节、word 6 恒被写入，追加字段不改变既有成员偏移；条件化 struct 会产生两份定义。这是对“未声明层布局不变”的最小偏离，且对未声明层无可观察影响（绑定布局、既有字段偏移与渲染结果均不变）。
- **离线校验工具**：本机已装 `naga-cli`（`~/.cargo/bin/naga`，v26）。用 vite 的 `ssrLoadModule` 跑真实 `composeShaderSource` 生成 WGSL，再交给 naga 校验，避免复制生成逻辑。
- **真 GPU 才能验证**：新 WGSL 在真实 pipeline layout 中能否创建 pipeline、绑定组、storage buffer 的实际读写与越界行为。
- 遵守 `packages/sdk/src/shader-api.md` 的编写约定（见 `AGENTS.md` 的文档约定）。
- 指南不承诺通用 GPGPU，明确线性流水线加单回路的边界。
- 已知基线偏差：`packages/sdk/scripts/stroke-point-abi.test.mjs` 的 v16 断言自 Phase 1 起失败（Phase 1 未同步更新该文件），本阶段一并修正。

### Phase 3: 测试与守卫

Status: done

Result:
- 非 GPU 守卫：`n1paper-full-rebuild.test.mjs` 新增 persist 层动态层计数/动画脏/播放门槛用例；`layer.test.mjs` 新增固定长度声明变化（元素类型/个数/模式）重分配并重置、`maxBufferSize` 超限报错、精确槽位需求（原地 9 / ping-pong 10，上限 8 拒绝原地、10 允许两者）。既有 persist 重置/推进/失败语义、未声明零分配、canvas resize 重置、槽位不足、绑定组缓存用例保留。
- **Bug 修复**：`LayerCompositor.syncAnimation` 未把 `n1_persist_elements` 层计入动态层计数，与计划 Technical Direction「声明持久缓冲的层纳入动态层计数」及 ADR 验收「声明持久缓冲的层在输入不变时持续推进」不符。先加用例暴露（`animatedLayerCount` 为 0），再让 persist 层与 `n1_animation_continuous` 同等参与 `dynamicLayerCount` 与 `animationDirtyFrom`。
- 真 GPU 用例：新增 `persist-gpu.test.mjs`（未声明 vs 声明可见输出一致、原地累积+帧号、ping-pong 跨单元+交换往返、越界读 0/写丢弃、失败帧语义、重置无残留）；`render-harness.mjs` 新增 `readBuffer`。
- 证据：SDK/App `typecheck` 通过；SDK node 4/4；SDK 浏览器 44 failed / 649 passed（Phase 3 前 38/645）；逐条比对确认既有 38 个失败完全一致，新增 6 个失败全部来自新 GPU 文件；naga 校验 GPU 用例中的 5 份 WGSL 全部 Validation successful。
- 可选康奈尔盒子探针跳过：本机无可用 GPU 渲染，收敛类验证由原地累积 GPU 用例覆盖。

Remaining:
- 无。真 GPU 执行结果见「Real-GPU 验收记录」。

Purpose:
- 用测试固定 Gate，重点是"未声明路径不变""失败语义正确""重置无残留""超限报错"。

Concrete Decisions:
- **真 GPU 用例**集中在新增 `packages/sdk/src/persist-gpu.test.mjs`，沿用 `test-support/render-harness.mjs` 的 `createHarness()` 风格，用真实 `renderer`/`device` 直接建 buffer、绑定组、渲染并读回；本机 adapter 是 fallback 且真实渲染以 `Instance dropped in popErrorScope` 失败，这些用例只写出、不在本机通过。`render-harness.mjs` 新增 `readBuffer()`。
- **非 GPU 守卫**复用现有 mock：`layer.test.mjs`（Layer 生命周期/绑定/限制）、`n1paper-full-rebuild.test.mjs`（compositor 重置/推进/失败）、`shader-abi.test.mjs`（解析/版本/条件 prelude/文档，Phase 2 已覆盖）。
- **发现并修复 bug**：`LayerCompositor.syncAnimation` 未把 `n1_persist_elements` 层计入动态层计数，与计划 Technical Direction「声明持久缓冲的层纳入动态层计数」及 ADR 验收「声明持久缓冲的层在输入不变时持续推进」不符（idea 记录也要求复用既有持续调度）。先加能暴露它的非 GPU 用例，再让 persist 层与 `n1_animation_continuous` 同等参与 `dynamicLayerCount` 与 `animationDirtyFrom`。

Changes:
- 非 GPU（`n1paper-full-rebuild.test.mjs`）：新增 persist 层动态计数/动画脏/播放门槛用例；保留既有重置、推进、失败帧用例。
- 非 GPU（`layer.test.mjs`）：新增固定长度声明变化（元素类型/个数/模式）重分配并重置；`maxBufferSize` 超限报错；精确槽位需求（原地 9、ping-pong 10；上限 8 拒绝原地、10 同时允许两者）。
- GPU（`persist-gpu.test.mjs`）：
  - 未声明与声明持久缓冲的同一可见输出一致。
  - 原地累积往返：逐帧 `read + 1` 写回，帧号从 0 递增，buffer 最终值正确。
  - ping-pong 跨单元读取与交换往返：seed `prev`，验证 `current[i] = prev[(i+1)%N] + 1`，下一帧读回交换后的结果。
  - 越界读 0、越界写丢弃。
  - 失败帧语义对真实 buffer 的影响：ping-pong 保留内容与帧号；原地经 `clearBuffer` 清零。
  - 重置无残留：累积若干帧后重置，下一帧从头开始。
- 可选康奈尔盒子探针：本机无可用 GPU 渲染，跳过并说明；收敛类验证由原地累积 GPU 用例覆盖。

Gate:
- 非 GPU 守卫在本机可运行且通过；真 GPU 用例已写出，按测试规则记录未执行。
- 未声明持久缓冲路径的现有逐字节断言全部保留。
- 完整 SDK 浏览器套件不新增非 GPU 失败；失败集与 Phase 3 前一致（新增 GPU 用例另计）。

Notes:
- GPU 用例需要真实 WebGPU 环境；本机 adapter 为 fallback 且渲染失败，能力未确认时按规则记录，不跳过、不降低断言。
- 不新增依赖或构建配置改动。
- 已知基线：`packages/sdk/scripts/stroke-point-abi.test.mjs` 的 v16 断言已在 Phase 2 修正；根 `npm test` 的 sdk-node project 因根目录配置找不到 `scripts/**`，node 套件需在 `packages/sdk` 下单独跑。

### Phase 4: 最小性能验证

Status: done

Result:
- **resize 决策修复**：`LayerCompositor` 新增独立的 `resizeDirtyFrom` / `invalidateResizeFrom()`，`n1paper.resize()` 改走它；persist 重置只由普通 content-dirty（及指针依赖）驱动，画布 resize 不再清空固定长度缓冲；`canvas` 长度缓冲仍由 `Layer.resize()` 重分配并清零。先加会失败的非 GPU 用例（compositor：固定长度层 resize 不被 `_resetPersist`；layer：固定长度保留、canvas 长度重置），修复后转绿。ADR 与计划措辞同步消除“尺寸变化 vs 固定个数与画布尺寸无关”的歧义。
- 删除 `shader-api.md` 两个 persist 示例中冗余的 `n1_animation_continuous bool true`，并明确“声明持久缓冲的层本身即为动态层”；文档一致性用例仍通过。
- 新增 `packages/sdk/benchmarks/persist-benchmark.test.mjs`、`packages/sdk/vitest.benchmark.config.mjs`、`packages/sdk/benchmarks/README.md`：buffer 原地（9 槽位）/ buffer ping-pong（10）/ texture ping-pong（8）三变体，128×128、warmup 8、64 帧，输出 adapter/limits/每变体 ms/帧。
- 本机 dry-run：`[persist-benchmark] 未取得计时：WebGPU rendering failed: A valid external Instance reference no longer exists.`（优雅报告，测试通过）；naga 校验 3 份基准 WGSL 全部 Validation successful。
- ADR 性能节加入基准位置与“尚未取得真实数字、风险未关闭”。

Remaining:
- 无。基准已在真实 adapter 上取得计时，结果与 go / no-go 见 [层持久缓冲性能测量记录](../investigations/layer-persist-buffer-performance.md)；ADR 性能节已同步。
- 阈值未规定：计划与 ADR 都无数值阈值；`benchmarks/README.md` 中的 1.5× 仅为建议，不是 ADR 要求。

Purpose:
- 在实现完成后，于真 GPU 上确认持久缓冲路线不会明显慢于纹理 ping-pong，作为整个实现阶段的门。

Concrete Decisions:
- 本机 WebGPU 不可用（fallback adapter，真实渲染失败），无法取得真实数字；本阶段交付可复现的基准 harness + 运行说明，真实数字留待用户在真 GPU 机器上运行。
- 基准放在 `packages/sdk/benchmarks/persist-benchmark.test.mjs` + `packages/sdk/vitest.benchmark.config.mjs`，不并入 `npm test` / CI。
- 变体（同一逐像素累积计算）：buffer 原地（9 个 fragment storage buffers）、buffer ping-pong（10 个）、texture ping-pong（8 个）；分辨率 128×128、warmup 8 帧、测量 64 帧（与计划建议一致）。
- 指标：每帧 wall time（CPU 编码 + GPU 执行），明确标注不是 GPU-only 计时；记录 adapter info、device limits、分辨率、帧数、每变体 ms/帧。
- 无 GPU 或渲染失败时 `runPersistBenchmark()` 返回 `{ available: false, reason }`；测试优雅报告“无可用 GPU / 未取得计时”，不崩溃、不输出假数字。
- 阈值：计划与 ADR 都未给出数值阈值；go / no-go 是用户对数字的判断（“明显慢于纹理 ping-pong” 即回退旧 MRT 纹理设计）。不自行编造阈值当作 ADR 要求。
- ADR 性能节：加入基准 harness 位置与“尚未取得真实数字、风险未关闭”的现状。
- 离线验证：naga 校验基准用到的 WGSL；本机跑基准 dry-run 得到优雅报告。

Changes:
- 新增 `packages/sdk/benchmarks/persist-benchmark.test.mjs`、`packages/sdk/benchmarks/README.md`、`packages/sdk/vitest.benchmark.config.mjs`。
- 更新 `docs/adr/0010-layer-persistent-buffer.md` 的“性能”一节。
- 更新本计划的 Progress 与 Phase 4 Status。

Gate:
- 基准 harness 可在真 GPU 机器上复现；本机 dry-run 优雅报告无计时。
- 不编造数字；真实 GPU 数字待用户执行。
- ADR 性能节有对应说明。

Notes:
- 基准不属于正式测试套件，可以不并入 CI。
- 验证放在实现之后，是因为需要真实实现才能测准；代价是若在目标设备上失败，回退到旧版 MRT 纹理设计意味着前面的阶段需要返工。
- 若判定失败，先重写 ADR，再决定返工范围。

### Phase 5: 文档收尾与验收

Status: done（待人工验收）

Result:
- ADR：状态改为“已采纳，已实施；性能验证与真 GPU 验收待完成”；“Shader 契约（提案）”改为已实现措辞；“验收方向”逐条标注 `已验证` / `未验证（需真 GPU）` 并附证据；新增“待办验收（需真 GPU）”列出 6 个 `persist-gpu.test.mjs` 用例、性能基准与回退判定规则（**无数值阈值**，如实引用）。
- `packages/sdk/src/shader-api.md`：修正重置段落——画布尺寸变化只重置 `canvas` 长度缓冲，固定长度缓冲保留内容与帧计数（与 ADR/实现一致）。
- `docs/terminology/sdk.md`：`层持久缓冲` 补充“声明层即为持续动画源”“固定长度与画布尺寸无关，resize 保留内容与帧计数”。
- `docs/idea/layer-accumulation-feedback.md`：确认已被 ADR 收敛的横幅与全部链接；“尚未确定”补注收敛结果，“验收方向”注明以 ADR 为准。
- 一致性：ADR、术语、shader-api.md、idea 与实现互不矛盾；`shader-abi.test.mjs` 文档一致性用例通过。
- 证据：SDK / App `typecheck` 通过；SDK 浏览器 44 failed / 651 passed（与基线逐条一致）；未重建 SDK dist，因此未重跑 App 套件。

Remaining:
- 人工验收。真 GPU 验收与性能回填均已完成，见「Real-GPU 验收记录」。

Purpose:
- 确认长期资产与实现一致，并汇总验收结果；性能与真 GPU 验收当时仍开放。

> 本节的 Purpose、Concrete Decisions 与证据是 Phase 5 当时的记录。后续真 GPU 验收与性能验证已完成，当前状态见开头的「Real-GPU 验收记录」与上方 Remaining。

Concrete Decisions:
- 验收清单直接标注在 ADR 的“验收方向”一节：每条 `已验证`（附测试名/文件）或 `未验证（需真 GPU）`；另加“待办验收”小节列出 6 个 `persist-gpu.test.mjs` 用例与性能基准，以及回退判定规则（ADR 无数值阈值，如实引用）。
- 修正 `shader-api.md` 重置段落：画布尺寸变化只重置 `canvas` 长度缓冲，固定长度缓冲保留内容与帧计数（与 ADR/实现一致）。
- 术语表 `层持久缓冲` 补充“声明层是持续动画源”“固定长度与画布尺寸无关，resize 保留”；`持久帧计数` 保持。
- idea 记录 `layer-accumulation-feedback.md`：确认已被 ADR 收敛的横幅与链接，补注最终验收标准以 ADR 为准。
- 不重建 SDK dist、不重跑 App 套件（Phase 5 未要求；App `typecheck` 覆盖类型面）。
- Phase 5 Status 记 `awaiting-gpu`（文档与非 GPU 验收完成，待真 GPU 数据）；**不声称性能风险已关闭**。

Changes:
- `docs/adr/0010-layer-persistent-buffer.md`：验收方向逐条标注 + 待办验收/回退规则。
- `packages/sdk/src/shader-api.md`：修正重置段落。
- `docs/terminology/sdk.md`：更新层持久缓冲条目。
- `docs/idea/layer-accumulation-feedback.md`：核对/补注。
- `docs/progress/layer-persistent-buffer.md`：Progress / Status。

Gate:
- ADR、术语、shader-api.md 与实现互不矛盾。
- 验收方向逐条有结论（已验证 / 需真 GPU）。
- 性能风险仍开放，待办验收与回退规则已记录。
- 完整 `typecheck` 与 SDK 浏览器套件对比基线一致（44 failed / 651 passed）。

## Cross-cutting Changes

- 元数据解析新增两个内建声明，影响 `ShaderParameters` 与解析测试期望值。
- group(3) 绑定布局与绑定组创建接口变化，影响声明层的绑定组缓存。
- 单层 uniform 追加帧号字段，影响编码函数、prelude 与元数据测试期望值。
- 诊断输出新增 buffer 数量与最近一次重置原因，注意可序列化性与体积。
- 新增测试夹具与测试规模常量（分辨率、帧预算、收敛阈值），集中定义便于统一调整。

## Deferred / Out of Scope

- 键盘输入（单独的未来事项）。
- 收敛后自动停止（需要 Shader 向 SDK 回传状态）。
- 每层多 buffer、fan-out、独立 GPGPU compute pass。
- 光线追踪的场景 / 网格数据上传（简单场景硬编码在 Shader 里）。
- 把持久缓冲引入呈现、截图或文稿文件。
- 元素类型扩展到矩阵、结构体或打包位域（第一版仅标量 / 向量）。

## Execution Notes

执行 Agent 必须在完成任何阶段性任务后主动调用 `progress`，将实际结果与下一步原地登记到本 Implementation Plan（`docs/progress/layer-persistent-buffer.md`）；进入人工验收前登记 `awaiting-human`，人工验收结束后依据用户反馈再次调用 `progress` 更新状态。每次返回用户前，若有尚未登记的阶段性进展，必须先调用 `progress` 同步。用户也可以手动调用 `/progress`。无实质状态变化时不重复写入。不要求为进度登记中断连续执行或另开 Agent。

执行时的额外约束：

- 所有改动只保留在 Git working tree，不暂存、不提交。
- 不修改依赖、锁文件或构建配置。
- 每个 Phase 结束前先运行该 Phase 对应的最小测试范围。
- Phase 4 是性能验证，放在实现之后；若判定失败，回退旧版 MRT 设计并返工前面的阶段。
- **storage buffer 上限**：已在 Phase 1 解决——设备创建总是请求 `min(adapter, 10)`，现有 8 个 buffer 不动；槽位不足的声明层回退并报可读错误。
- **版本**：Phase 1 已把 `SHADER_API_VERSION` 递增到 17，`COMPATIBLE_SHADER_API_VERSION` 保持 16。`packages/sdk/src/shader-api.md` 仍是 v16，留待 Phase 2 更新（本轮按约定未改该文件）。
- 若 prelude 追加 `u32` 触发 uniform 对齐问题，暂停并登记，不要就地放大缓冲尺寸。
