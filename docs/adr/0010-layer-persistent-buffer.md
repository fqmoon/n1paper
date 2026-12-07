[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# ADR：Layer 持久缓冲（storage buffer）

## 状态

已采纳，已实施；真 GPU 行为验收、性能验证与人工验收均已完成（2026-10-27）。前置条件 [ADR：Layer 纹理与累积缓冲改用 16 位浮点](0009-float16-layer-textures.md) 已实施。

本版取代此前的「状态作为层第二个颜色附件（MRT）」版本。更换原因：目标效果里，渐进式路径追踪需要超过 16 位的逐像素累积精度，数据表类效果需要尺寸独立于画布、可随机访问其他单元的存储；第二颜色附件把状态绑死在画布尺寸与 `rgba16float` 上，两者都做不到。旧版保留在"考虑过的替代方案"。

## 背景与决定

当前每层输出是截至该层的完整累计图像，输入只有前序层的本次结果。前序图像不是本层上一帧的输出，不能用于保存跨帧持久数据，因此每层是纯函数，逐层缓存与有效前缀复用建立在这个前提上。

决定：层可以**额外**声明一个持久缓冲（storage buffer）。现有管线不变——每层仍是一次全屏 fragment 绘制，输入是上一层累计图像，输出是本层累计图像。不引入第二颜色附件，不引入第二套管线变体。未声明的层不分配任何资源、输出不变。

SDK 不解释 buffer 内容：它负责分配、清零、ping-pong 交换与帧计数，不管里面装的是累积值、数据表还是任意编码。

声明有两项：

1. **长度与元素类型**：元素个数（或“画布宽 × 高”）及元素类型；未声明长度就不分配持久缓冲。
2. **是否读取上一帧的其他单元**：缺省否。

## 两种访问模式

**原地（默认）**：单 buffer，本调用只读写自己的元素。适合逐像素独立的累积。

**ping-pong**：声明读取其他单元时分配两个 buffer，`prev` 只读、`current` 只写；仅在该帧提交成功后由 CPU 交换。

```mermaid
graph TD
    subgraph IP["原地：单 buffer"]
        I1[("buffer")] -->|"读本元素"| IR["层 fragment"] -->|"写本元素"| I1
    end
    subgraph PP["ping-pong：两 buffer"]
        P0[("prev 只读")] -->|"可读任意单元"| PR["层 fragment"] -->|"只写本元素"| P1[("current 只写")]
    end
    P1 -.->|"提交成功后交换"| P2["下一帧：current 成为 prev"]
```

## Shader 契约

声明名与形态如下，最终以 `packages/sdk/docs/shader-api.md` 为准：

```text
n1_persist_elements vec4f canvas      // 元素类型 + 元素个数 = 画布宽 × 高
n1_persist_elements f32 262144        // 元素类型 + 与画布无关的固定元素数
n1_persist_random_access bool false   // 缺省 false（原地）；true（ping-pong）
```

- 出现 `n1_persist_elements` 即声明持久缓冲；形态沿用现有内建声明 `<name> <type> <value>`：`type` 是元素类型（`f32` / `u32` / `i32` / `vec2f` / `vec2u` / `vec4f` / `vec4u`），`value` 是元素个数或 `canvas`（= 画布宽 × 高）。
- 与现有内建声明一致：不生成参数控件，不占自定义参数名额，缺省值生效。

**元素布局**：元素步长由声明的元素类型决定，buffer 大小 = 元素数 × 步长。`vec4f canvas` 在 1080p 下为 `1920 × 1080 × 16 B ≈ 33.2 MB`（路径追踪每像素一个 `vec4f`）。分量是 32 位，因此没有 16 位限制。

**入口**：`n1_persist_read(index)` / `n1_persist_write(index, value)`，返回值与参数类型即声明的元素类型；`n1_persist_frame()` 返回持久帧计数；`canvas` 长度时提供 `n1_persist_index(pixel_position)` 得到 `y * width + x`。

命名说明：此前的 `n1_layer_state_*` 提案因与现有 `n1_layer_state_changed_at()` 前缀冲突而放弃，最终采用 `n1_persist_*`。

## 原地模式是软约定

WebGPU 不检查一个 fragment 访问了哪个元素。原地模式下，读取本调用不负责写入的元素结果是**未定义**（竞态）。越界读返回 0，越界写被静默丢弃——这是 robust buffer access 的语义。SDK 提供索引辅助函数，并把这条规则写进 `shader-api.md`。

ping-pong 模式由 API 强制：`prev` 只读、`current` 只写，跨单元读取安全。

## 失败语义

- **ping-pong**：失败帧不交换，从同一持久缓冲重跑。
- **原地**：无法回滚；失败帧清空整个 buffer 并重置帧计数，累积从头开始。

## 初始化、计数与重置

**初始化**：buffer 首次使用前清零；ping-pong 的两个 buffer 都要清。

**持久帧计数与持久缓冲是同一份持久数据的两半。** 帧计数放在每层 uniform 中；清 buffer 的同时必须把帧号归零，二者由同一个重置入口驱动，不可分别维护。

**资源形态与重置条件**将由 [ADR：层持久像素缓冲与层持久内存缓冲](0014-layer-persistent-pixel-and-memory.md) 修订。该决定未实施前，代码仍按下面的原文执行。

原文：本层参数变化、源码变化、前序层内容变化、导入或切换文稿、启用状态切换、层序调整。判据复用现有重建起点逻辑——重建起点落在该层之前，即视为该层历史作废，固定长度与画布长度的缓冲都从零开始。其中"前序层内容变化"最容易漏，后果也最重：历史一旦失真，会被当作有效累计继续加权，且越早的样本权重越大、越难被冲掉。指针变化不算无条件重置。现有指针脏只标记最早声明指针依赖的层；只有该层自己声明了指针依赖时才重置。上游指针层变化导致的输出变化已由内容脏覆盖。

**画布尺寸变化只重置画布长度的缓冲。** 固定长度缓冲与画布尺寸无关，resize 时保留其内容与帧计数，既不重分配也不清零；`canvas` 长度的缓冲随画布尺寸变化重新分配并重置。**长度声明变化**（元素类型或元素个数）对两种长度都重新分配并重置。

## 精度与容量边界

元素分量是 32 位，`f32` 有 24 位尾数，足以支撑远超两千帧的稳定累积；整型、索引、计数可直接存放，无需位域打包。

WebGPU 默认限制（来源 <https://www.w3.org/TR/webgpu/#limits>）：

| 限制 | 默认值 |
| --- | --- |
| `maxStorageBuffersPerShaderStage` | 8 |
| `maxStorageBuffersInFragmentStage` | 8（compatibility mode 为 4） |
| `maxStorageBufferBindingSize` | 128 MiB |
| `maxBufferSize` | 256 MiB |

1080p × 16 B ≈ 33.2 MB / 个 buffer，ping-pong 翻倍。超限必须是**被报告的错误**，不能静默截断。可写 storage buffer 不能在 vertex 阶段访问（WGSL：<https://www.w3.org/TR/WGSL/#address-spaces>）；层 Shader 是全屏 fragment（[ADR：保留全屏 Layer Shader](0004-fullscreen-layer-shader.md)），不受影响。

**storage buffer 槽位**：fragment 阶段现有 8 个（group(0) 3 个：points、strokes、erase flags；group(2) 5 个：segments 与 spatial BVH 数组），正好用满默认上限 `maxStorageBuffersPerShaderStage` = 8。因此创建 GPUDevice 时**总是**请求 `min(adapter.limits.maxStorageBuffersPerShaderStage, 10)`；若适配器暴露 `maxStorageBuffersInFragmentStage`，同样请求 `min(adapter, 10)`。请求在加载任何文档之前完成，不依赖文档内容；现有 buffer 一律不动、不合并。依据 Web3D Survey，约 99% 的上报适配器 ≥ 10（<https://web3dsurvey.com/webgpu/limits/maxStorageBuffersPerShaderStage>）。请求更好的 limits 可能带来少量性能代价，这是本方案接受的权衡。

槽位需求：原地 = 8 + 1 = 9，ping-pong = 8 + 2 = 10。声明了持久缓冲但设备槽位不足的层得到**可读的、只影响该层**的错误：该层回退到默认渲染，诊断中报告所需的槽位数与设备上限；未声明的层不受影响。

## 注意事项

- **只对全屏单 quad 绘制有效**：每像素恰好一个 fragment；过绘（overdraw）会让同一元素被多个调用写入而竞态。
- **`discard` 之后不要写。** `discard` 会把调用降级为 helper invocation，之后的 storage 写入被抑制（<https://github.com/gpuweb/gpuweb/pull/3176>）；但 Metal 在采样率下 `discard` 之后的写入仍可能发生（<https://github.com/rconde01/webgpu-msaa-discard>）。作者应在写入前显式 `return`。
- **没有硬件过滤**：buffer 不能过采样器，需要插值时手动计算。
- **布局是线性行主序**：索引 `y * width + x`。

## 性能

没有找到硬基准表明在逐像素本地访问上 buffer 比纹理慢。NVIDIA 称纹理硬件针对 2D 邻域访问优化（只与邻域读取/过滤相关，见 CUDA 编程指南的 texture memory 一节）；Apple / tile-based GPU 更偏好 render-attachment 纹理做逐像素操作（tile memory 与无损压缩，buffer 无法使用，见 <https://developer.apple.com/documentation/metal/tailor-your-apps-for-apple-gpus-and-tile-based-deferred-rendering>）。两者都没有可引用的实测数字。

因此**最小性能验证放在实现阶段的最后一步**（见实现计划）：在本机 GPU 上对比 storage buffer 累积 pass 与纹理 ping-pong pass，Apple / 移动端标注为未验证。性能标为"已确认的风险"。若验证在目标设备上失败，回退方案是旧的 MRT 纹理设计，这意味着前面的阶段需要返工。

**验证工具与现状**：最小基准位于 `packages/sdk/benchmarks/persist-benchmark.test.mjs`（运行步骤与读数说明见同目录 `README.md`），覆盖 buffer 原地（9 槽位）、buffer 原地同数据量（`vec2f`，9 槽位）、buffer ping-pong（10 槽位）与 texture ping-pong（8 槽位）四种变体。计划与本文都没有规定数值阈值，go / no-go 由运行者对数字判断。**已在真实 WebGPU adapter 上取得计时**，并区分字节量与访问路径：1080p 下 `vec4f canvas`（每像素 16 字节）比 16 位纹理 ping-pong（每像素 8 字节）慢约 1.65 倍；把 buffer 降到同数据量（`vec2f`，8 字节）后**仍慢约 1.24 倍**，说明字节量解释了大部分差额，剩下约 1.24 倍来自访问路径。绝对代价约每个声明层每帧 0.55 ms。判定为保留 buffer 路线、不回退 MRT。完整环境、方法、原始数字与局限见 [层持久缓冲性能测量记录](../investigations/layer-persist-buffer-performance.md)。

## 与"允许破坏性更新"的关系

评审中提出可以放弃两条兼容性约束：未声明持久缓冲的文稿渲染结果不必与改造前一致，现有 Shader 源码允许修改。

本方案在放弃这两条约束之后仍然选择不违反它们，原因是它们在这里不构成代价：未声明的层不分配 buffer、不改变绑定布局、管线不变；现有源码不声明持久缓冲，因此保持原样。破坏性只发生在声明之后，而不是全局。记录这一点是为了避免后续读者误以为存在未兑现的兼容承诺。

## 后果与代价

- **显存**：每个声明层 = 元素数 × 元素步长；ping-pong 翻倍。`vec4f canvas` 在 1080p 下每层约 33 MB。
- **带宽**：fragment 直接读写 buffer，没有额外附件写出或拷贝；ping-pong 只是换绑定，不是拷贝。
- **pipeline**：渲染目标仍只有一套（不引入第二颜色附件）。声明持久缓冲的层使用额外的 group(3) 绑定布局（原地 1 条 `storage`，ping-pong 再加 1 条 `read-only-storage`），因此这些源码使用独立的 pipeline layout；未声明层的布局与管线保持原样，不产生新分配。
- **绑定组**：声明层需要额外 storage buffer 绑定；ping-pong 需要两个绑定组（`prev` 各一张），预建后交替复用。
- **渲染器接口**：绑定布局增加条目，需要按声明层创建对应绑定组。
- **测试**：现有逐字节断言只在未声明层上继续成立；需要新增守卫用例"未声明持久缓冲的文稿渲染结果与改造前一致"。
- **术语**：`docs/terminology/sdk.md` 已把该条目改为“层持久缓冲”，“持久帧计数”定义同步修订。
- **Shader API 版本**：递增。新增能力不破坏既有源码，兼容下限保持当前版本。

## 考虑过的替代方案

| 方案 | 取舍 |
| --- | --- |
| 第二颜色附件 MRT（旧决定） | 无需 buffer、无跨单元竞态；但状态被绑死在画布尺寸与 `rgba16float`，精度与尺寸都不自由。作为本方案的回退候选保留 |
| 回写拷贝（读状态 → 渲染到颜色 → 拷回状态） | 单 buffer、引用稳定；但要一次全尺寸拷贝，幂等性靠延迟编码，状态被颜色的预乘表示绑死 |
| read-write storage texture | 单张就地更新；但核心仅 `r32float` / `r32uint` / `r32sint`，不能过滤，同 pass 跨像素写入有竞态 |
| 状态回读 CPU 再上传 | 引入同步点，代价远高于一次拷贝 |
| 全局共享一组状态 | 省显存，但层之间互相覆盖，破坏层的独立性与重置语义 |
| 每层多组状态 | 表达力更强，但生命周期、重置与绑定一起膨胀，先限一组 |
| 复用前序图像兼作状态 | 语义错误，前序图像是前序层的累计结果 |

## 明确不做

- 键盘输入（单独的未来事项）。
- 收敛后自动停止（需要 Shader 向 SDK 回传状态，当前 ABI 是单向的）。
- 每层多 buffer、fan-out（一组持久缓冲被多层消费）。
- 光线追踪的场景 / 网格数据上传（单独设计；简单场景硬编码在 Shader 里）。
- 独立 GPGPU compute pass（排序、直方图、稀疏结构、原子操作）。

覆盖范围：**线性流水线加单回路**。

## 调度边界（2026-10-27 修订）

持久缓冲是数据能力，不是调度声明。声明它不改变动画调度：本层是否每帧持续重绘仍只由持续动画声明决定。

两项正交：

- 跨帧状态：该层拥有一份跨帧可读写的数据，推进频率等于该层被重绘的频率。
- 持续重绘：该层每帧都重绘，因此每帧推进一次。

实施过程中曾选择「声明持久缓冲即自动成为持续动画源」，理由是省掉作者一行声明。该决定已推翻，代价与理由：

- 任何声明持久缓冲的文稿都会转入永续重绘，即使效果早已收敛；且没有「我已收敛，停止请求帧」的表达手段。核显上每个 `vec4f canvas` 层每帧约 0.55 ms。
- 全局动画时钟随之启动，动画时间在一个从未声明需要时间的层里也在走，`frame` 事件的动画时间也随之变化。
- 作者想表达「每次编辑更新一次数据表」无法表达。
- 反向也不对等：暂停只掐连续路径，由编辑触发的一次性重绘仍会推进缓冲。

因此「需要每帧推进」的例子（渐进式路径追踪、逐帧累积）必须显式声明持续动画；只把数据留在 GPU 上的例子（数据表）什么都不用额外声明，并在编辑时前进。

本次修订不改变 WGSL 契约（函数、绑定、uniform 布局均不变），只改变宿主调度策略，因此不递增 Shader API 版本：递增会让既有 v17 素材在加载时被判为版本不匹配并回落默认 Shader，代价与收益不成比例。

## 验收方向

逐条结论均来自真实 WebGPU adapter（Windows 主机 headless Chrome，`intel / xe-2lpg`，非 fallback）；同一 browser session 内的 WebGPU 能力测试已确认真实渲染与像素读回可用、`validationError` 为空。SDK 浏览器套件整轮通过（104 个文件 / 2025 个用例）。此前记录的 `未验证（需真 GPU）` 是因为那一轮本机 Chrome 落到 fallback adapter，与本记录结论不再冲突。

- **未声明持久缓冲的文稿，渲染结果与改造前一致。**
  **已验证**：结构层面 `shader-abi.test.mjs`（未声明组合不含任何 persist 绑定或函数，stage uniform 仅新增 `persist_frame`）、`webgpu-renderer.test.mjs`（未声明源码仍用基础 pipeline layout）；渲染逐字节一致由 `render-pipeline.test.mjs` 等既有 GPU 逐字节用例在真实 adapter 上通过。
- **未声明持续动画时，持久缓冲只在该层被重绘时前进一步；声明持续动画时每帧推进，画面随帧数收敛。**
  **已验证**：调度口径见 `n1paper-full-rebuild.test.mjs`（只有持久缓冲声明的层不进入 `animatedLayerCount`、不标记 `animationDirtyFrom`、不创建连续 source；再加持续动画声明后仍计入，并受暂停与零帧率门槛约束）。画面随帧数收敛由 `persist-gpu.test.mjs` 的原地累积用例（逐帧 `read + 1` 写回、帧号递增、累积值正确）在真实 adapter 上通过。
- **任一重置条件触发后，持久缓冲与帧号从零开始，不复用旧数据。**
  **已验证**：重置入口与触发路径见 `layer.test.mjs`（`_resetPersist` 同时清零与归零、固定长度声明变化重分配并重置、画布长度 resize 重置）、`n1paper-full-rebuild.test.mjs`（content-dirty 起点重置）；真实 buffer 内容归零由 `persist-gpu.test.mjs` 的重置用例（累积若干帧后重置，下一帧从零开始）在真实 adapter 上通过。
- **渲染失败时：ping-pong 不交换、不推进帧号，重跑结果与首次一致；原地清空 buffer 并重置帧号。**
  **已验证**：CPU 语义见 `n1paper-full-rebuild.test.mjs`（失败帧不推进、重试不视为历史重置、失败调用 `_handlePersistFailure`）、`layer.test.mjs`（ping-pong 不动 / 原地清零）；真实 buffer 行为由 `persist-gpu.test.mjs` 的失败语义用例（ping-pong 保留内容与帧号、原地经 `clearBuffer` 清零）在真实 adapter 上通过。
- **缩放、切层、撤销重做后不出现状态残留。**
  **已验证**：重置后的真实行为由 `persist-gpu.test.mjs` 的「重置后持久缓冲从零开始，不复用旧累积」用例覆盖；缩放见 `n1paper.test.mjs`（resize 走独立 `resizeDirtyFrom`，不再清空固定长度缓冲）、`layer.test.mjs`（固定长度保留 / 画布长度重置）；切层与撤销重做经 content-dirty 重置路径，见 `n1paper-full-rebuild.test.mjs`，并被整轮浏览器套件覆盖。
- **越界读返回 0、越界写被静默丢弃；原地模式下跨单元读取不保证结果。**
  **已验证**：文档与 API 语义见 `shader-api.md`；真实 GPU 行为由 `persist-gpu.test.mjs` 的越界用例在真实 adapter 上通过。
- **超过 buffer 限制时得到可报告的错误，而不是静默失败。**
  **已验证**：`layer.test.mjs`（`maxStorageBufferBindingSize`、`maxBufferSize`、fragment storage 槽位 9/10）。
- **重建起点落在声明持久缓冲的层之后时，该层颜色输出与前缀复用的结果不发生跳变。**
  **已验证**：调度层面见 `n1paper-full-rebuild.test.mjs` 的前缀复用与 persist 重置用例；像素一致由 `render-pipeline.test.mjs` 的“suffix rebuild 与全链重建像素相同”用例在真实 adapter 上通过。
- **性能：buffer 路线不明显慢于纹理 ping-pong。**
  **已验证，结论为「同数据量慢约 1.24 倍、`vec4f canvas` 慢约 1.65 倍，仍保留」**：1080p 实测（4 轮中位数，ms/帧）`buffer-inplace` 1.36、`buffer-inplace-f16-parity`（`vec2f`，与纹理同字节量）1.02、`buffer-pingpong` 1.35、`texture-pingpong` 0.82。绝对代价约每个声明层每帧 0.55 ms。ADR 无阈值，判定依据、字节量对比与跨 session 漂移说明见 [层持久缓冲性能测量记录](../investigations/layer-persist-buffer-performance.md)。

### 验收执行记录（真 GPU）

- `packages/sdk/src/persist-gpu.test.mjs` 的 6 个用例：**已执行并通过**（未声明 vs 声明可见输出一致、原地累积 + 帧号、ping-pong 跨单元 + 交换往返、越界读 0 / 写丢弃、失败帧语义、重置无残留）。定向执行时为 6 个用例 + 同 session 的 WebGPU 能力测试共 7 个通过。
- 性能基准：**已完成**，见 [层持久缓冲性能测量记录](../investigations/layer-persist-buffer-performance.md)。
- 回退判定规则：本记录“重新评估条件”写的是“本机性能验证显示 buffer 明显慢于纹理：回退到第二颜色附件 MRT 方案”。**没有数值阈值**；go / no-go 由运行者对上述数字判断，结论为不回退。

## 重新评估条件

- 本机性能验证显示 buffer 明显慢于纹理：回退到第二颜色附件 MRT 方案。
- 需要硬件过滤或邻域采样：buffer 做不到，考虑同时保留纹理路线。
- 需要超过 `maxStorageBuffersPerShaderStage` / `maxBufferSize`：先缩减 buffer 数量或尺寸，再考虑多 pass 或 compute。
- 需要独立分辨率：buffer 天然与画布解耦，`canvas` 之外的固定长度即可覆盖。
- 需要 Shader 向 SDK 回传状态：先设计反向通道，再把收敛自停纳入。

## 相关记录

- [ADR：Layer 纹理与累积缓冲改用 16 位浮点](0009-float16-layer-textures.md)：格式前置条件。
- [ADR：完整 Layer 输入与 Layer 级 full-rebuild](full-layer-rebuild.md)：逐层缓存、有效前缀复用与重建起点语义。
- [ADR：保留全屏 Layer Shader，不开放用户自定义 VS](0004-fullscreen-layer-shader.md)：层 Shader 是全屏 fragment，可写 storage buffer。
- [颜色合成在编码空间进行，未做线性化](../hardening/encoded-space-color-compositing.md)：只约束颜色输出，不约束持久缓冲。
- [跨帧累积与层内自环的设想](../idea/layer-accumulation-feedback.md)：本决策的来源记录。
- `packages/sdk/docs/shader-api.md`：Shader 侧的类型、函数与声明语义；本决策新增的声明与读取入口需在此扩展。
