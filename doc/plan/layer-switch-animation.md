[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 阶段二：有限切层动画播放改造

- Repository：`fqmoon/n1paper`（项目正式名称：-1paper）
- 目标分支：`dev`，实施以分支实际代码为准。
- 状态：阶段二已实施；根目录测试与 SDK/App 类型检查通过。
- 范围：SDK / Layer 动画需求 / Render Scheduling / 默认 Stroke Shader。
- 前置阶段：[Shader 参数与 API 改造](./shader-parameter-api.md)。

## 目标与前置条件

默认 Stroke Shader 的切层透明度动画只有 0.3 秒，本阶段让它按有限需求播放，在最终稳定帧成功输出后停止无意义的连续调度。

阶段一已提供 Material 的解析配置、同名 Shader API、CPU/GPU 一致的 Runtime Uniform、Warning/Error 分类及命名 ADR。旧 `animation on/off` 参数不兼容，按未知参数 Warning 忽略。本阶段直接使用新参数能力，复用现有 `PaperAnimation` 帧率与播放控制。

## 动画需求的数据来源

使用现有 `LayerManager.stateChangedAtUs`（Layer 激活状态变化的 Unix 微秒时间戳）和 Material 配置：

- `n1_animation_continuous`：持续动画声明。
- `n1_animation_layer_switch_time`：切层动画时长，单位秒。

CPU 将时长转换为微秒，计算：

```text
endTimeUs = stateChangedAtUs + durationUs

activeLayerSwitchDemand =
    stateChangedAtUs > 0 AND durationUs > 0 AND nowUs < endTimeUs
```

计时与 Shader 的 `n1_real_time()` 一致。不要新增时间源，也不要持久化运行时 Transition 状态。

## 全 Layer 需求聚合

每次需要做出动画调度决策时，统一扫描所有 enabled Layer，读取持续动画配置、切层时长、状态变化时间戳和当前真实时间，聚合：

| 结果 | 含义 |
|---|---|
| `continuousDemand` | 至少一个 enabled Layer 声明持续动画 |
| `activeLayerSwitchDemand` | 至少一个 enabled Layer 存在未到期切层动画 |
| `animationDirtyFrom` | 当前具有动态重绘需求的最早 Layer |

正常播放需求是 `continuousDemand OR activeLayerSwitchDemand`。已到期但尚未成功输出稳定状态的 Layer 仍需纳入有效重绘范围，具体衔接见最终帧要求。

扫描不意味着空闲时轮询，不维护独立的未完成 Transition 列表。主要重新计算时机：

- Layer 激活状态变化。
- 实际动画渲染帧。
- Shader 参数或 Material 变化。
- Layer 添加、删除、启用、禁用。
- FPS、Pause、Resume 状态变化。
- 页面可见性变化及必要的渲染生命周期更新。

无动画需求且没有其他变化时，不应继续运行 RAF。谨慎增加状态变量，复用现有 dirty、缓存与提交生命周期，只保留证明最终输出所必需的信息。

## Layer 切换与最终帧

切换 active Layer 时：

1. LayerManager 更新切换前后 Layer 的状态时间戳。
2. 扫描 enabled Layer，重新计算动画需求和重绘范围。
3. 有效 FPS 大于 0 且存在动态需求时启动或维持连续调度。
4. Shader 依据真实时间与声明时长计算过渡进度。
5. 到期后输出最终稳定帧；成功后重新计算需求与范围。
6. 没有剩余动画或最终帧需求时释放连续调度。

重复激活当前 Layer 不重新触发动画。快速切层以最新时间戳为准，不能让旧事件的完成判断清除新事件需求。

时间到期不代表稳定画面已输出。例如 15 FPS 下，最后一次正常采样可能发生在 300ms 之前。因此：

- 对应 Layer 的稳定状态成功输出前，不能使其退出有效动态重绘范围。
- 渲染未完成或失败不能被视为最终帧已成功输出。
- 其他 Layer 的持续动画、有限动画和待输出稳定状态不能被提前停止。
- 多 Layer 的最终帧可以合并，无需逐 Layer 独立提交。
- 允许在现有 FPS 机制的下一次调度机会输出最终帧，无需高精度到期计时器。
- 最终状态输出后不保留无意义的 RAF，并保持稳定前缀缓存正确。

实施时明确现有渲染链路中“成功输出”的判据，以及失败重试、异步完成期间的新切层/Material 更新如何保留需求。

## FPS、暂停与页面可见性

保留现有 API：

```ts
paper.animation.setFrameRate(fps);
paper.animation.pause();
paper.animation.resume();
```

| 状态 | 持续动画 | 切层动画 |
|---|---|---|
| FPS > 0 | 正常播放 | 正常播放 |
| FPS = Infinity | 按显示刷新率调度 | 按显示刷新率调度 |
| FPS = 0 | 不持续播放 | 立即显示稳定状态 |
| Paused | 停止播放 | 立即显示稳定状态 |
| Resumed | 恢复播放 | 不重放已过期事件 |

FPS 为 0 或暂停时，仍需通过必要的渲染请求输出稳定画面，不能仅停止 Source 而遗留中间透明度。默认 Shader 在 `n1_animation_rate() == 0.0` 或 duration 为 0 时直接输出稳定透明度。

有限动画使用真实时间，页面隐藏、恢复和暂停期间经过的时间不能被重新计时。恢复时重新扫描需求；已过期事件直接输出稳定状态，仍未到期事件按已有真实时间进度处理。

## 默认 Stroke Shader 的最终声明

移除第一阶段暂时保留的持续动画声明，最终只保留：

```wgsl
// @n1paper param begin
// n1_animation_layer_switch_time 0.3
// @n1paper param end
```

时长继续通过 `n1_animation_layer_switch_time()` 获取，使用现有 `n1_layer_index()`、`n1_active_layer_index()`、`n1_layer_state_changed_at()`、`n1_real_time()`、`n1_animation_rate()`，保持现有 `smoothstep` 视觉行为。

## 实施顺序与 Change Surface

1. 确认阶段一参数链路，调查当前需求聚合、dirty 范围、稳定前缀缓存及渲染成功判据。
2. 实现全 enabled Layer 的需求扫描，接入切层与相关生命周期变化。
3. 实现到期最终帧保障及成功后的需求释放，处理快速切换与失败场景。
4. 协调 FPS、Pause/Resume、可见性及 Source 生命周期。
5. 移除默认 Shader 的持续动画声明，验证有限播放与静止调度停止。
6. 同步播放语义文档；若实际 ABI 或兼容性决策变化，更新阶段一 ADR。

| 重点检查文件 | 职责 |
|---|---|
| `layer-manager.ts` | 激活状态变化时间戳与重复激活行为 |
| `layer-compositor.ts` | 全 Layer 需求、重绘范围、缓存、最终帧 |
| `n1paper.ts` | 播放状态与渲染需求协调 |
| `render-scheduler.ts` | 现有 FPS 调度和 Source 生命周期 |
| `brush-material.ts`、`layer.ts` | 配置变化及实际 Pipeline 元数据 |
| `stroke.wgsl` | 最终默认声明与稳定状态输出 |

以真实模块职责为准，不要求机械修改全部文件。Layer/Shader 业务语义保留在 SDK 对应模块，不下沉到通用 RenderScheduler。

## 验收条件

- [x] 每次调度决策正确扫描所有 enabled Layer，无需求时不持续轮询。
- [x] 持续动画仍正常播放，默认 Stroke Shader 静止时不持续渲染。
- [x] 切层启动有限动画，重复激活不重触发，快速切层使用最新时间戳。
- [x] 到期后成功输出稳定帧，再退出动态重绘范围并释放调度。
- [x] 低 FPS 下不遗留过渡画面；未完成或失败渲染不误判最终帧成功。
- [x] 不同 Layer 时长、持续动画与有限动画正确共存，最终帧可合并。
- [x] FPS > 0、Infinity、0 及 Pause/Resume 行为正确。
- [x] 暂停或 FPS 为 0 时输出稳定状态，恢复不重放已过期事件。
- [x] 页面隐藏与恢复按真实时间处理，并正确输出稳定状态。
- [x] Material 更新、Layer 添加/删除/启用/禁用后无遗留调度需求。
- [x] 稳定前缀缓存与 Shader Fallback 无回归；文件加载遵循阶段一约定，旧参数不恢复持续动画语义。
- [x] 默认 Shader 只声明切层时长 0.3，CPU/GPU 使用阶段一同一份配置。
- [x] 播放语义文档与 ADR 和最终实现一致。
- [x] 在根目录运行 `npm test` 通过；运行 `npm run typecheck --workspace=n1paper-app` 通过。

常规测试由根目录统一调度，不与独立 App/SDK 测试进程并行运行。覆盖实际调度生命周期、最终帧和失败条件，而非仅验证时间比较公式。

## 非目标与完成定义

不实现 Pointer/Hover/Click 等事件动画、通用事件注册系统、关键帧或时间轴；不进行 GPU 稳定性检测或 GPU→CPU 完成反馈；不向 WASM 传递动画配置，不修改 Stroke 数据或 BVH，不增加独立切层 FPS、逐 Layer RAF、额外时间源或持久化 Transition 状态。

完成后，默认 Shader 切层时播放 0.3 秒有限动画，成功输出最终稳定画面，在无其他需求时真正停止连续调度；持续动画仍可通过 `n1_animation_continuous 1` 声明，并与有限动画及现有播放控制共同工作。

## Implementation Plan（基于当前 dev 的具体化）

以下方案保留上述目标与 Gate，确定当前 repository 的实施路线。本次只调查并补充计划，不修改实现、不运行测试。

### Current State 与 Change Map

当前实际链路：

```text
LayerManager：enabled / activeId / stateChangedAtUs
Material：已提交 Pipeline 对应的 ShaderParameters
  → LayerCompositor.syncAnimation：目前只扫描 continuous 声明
  → N1Paper：播放 eligibility、动画时钟、单一 ContinuousRenderSource
  → RenderScheduler：ordinary 请求与限 FPS continuous 请求合并
  → LayerCompositor：dirty 起点 → 全链重建 → endFrame → PaperFrameOutput
```

- 阶段一已提供 `Layer._getShaderParameters()`、不可变有效配置、32 字节 stage Uniform 与 Shader API v9。Fallback 配置来自实际默认 Shader，无需重新解析源码或新增配置缓存。
- `LayerManager.setActiveId()` 已在真实切换时更新前后 Layer 的 Unix 微秒时间戳，重复激活直接返回；新建、导入和 adopted entries 的初始时间戳为 0。这里继续作为事件的唯一来源。
- `LayerCompositor` 持有 `contentDirtyFrom`、`animationDirtyFrom`、持续动画 Layer 数量与最后输出。当前扫描只调用 `_isAnimationEnabled()`；渲染从两个 dirty 起点的最小值开始，前缀通过 `persistTex` 复用。
- `N1Paper._activateLayer()` 当前只全量 invalidate 和请求一次渲染，没有刷新动画需求。Material 提交、添加、删除、复制、重排、enabled 变化已有 `_syncDynamicLayerState()` 接入点。
- `_syncContinuousRenderSource()` 当前读取先前扫描的数量；`_visibilityChanged` 只同步 Source。`_renderOnce()` 在渲染前同步 Source，但渲染成功后没有重新扫描或释放需求。
- `_getEffectiveAnimationRate()` 仅由 FPS 和 pause 派生：0 静止、Infinity 编码为 -1；页面隐藏只影响 Source eligibility。动画时钟使用 `performance.now()` / RAF timestamp，Shader real time 和 Layer 状态时间戳使用 `Date.now() * 1000`，两者不能混用。
- 合成与 `WebGPURenderer.endFrame()` 都是同步调用。`endFrame()` 完成编码、canvas copy 与 `queue.submit()` 后返回；完整合成且它成功返回后，compositor 才清 content dirty 并设置 output。`incomplete` 或异常均不产生有效 output。
- Shader candidate 编译与 Material 更新是异步的，但提交和 `onMaterialChange` 是同步的；私有候选不进入 Layer 需求扫描。不要为不存在的异步 frame completion 增加 Promise 或 GPU fence。
- 当前失败保留 dirty，但 ordinary 请求已经消费，暂停或 FPS=0 时没有自动重试。仅改变需求公式无法满足最终帧失败保障。

影响等级为 **Cross-module，包含缓存提交证明和 Source lifecycle 的内部 contract 调整**。主要修改 `layer-compositor.ts` 与 `n1paper.ts`；默认 Shader、测试和播放文档跟随变化。LayerManager、Material 与 Layer 的现有 ownership 可继续使用，通用 RenderScheduler 不承载 Layer 业务语义。Public API、Uniform/ABI、文件格式、App 状态与 WASM 均无需改变。

### Technical Direction

#### 1. 每次决策统一扫描，区分播放需求与待稳定输出

扩展 compositor 的扫描入口，读取当前 committed enabled entries 的有效参数、状态时间戳、同一次采样的 `realTimeUs` 与有效播放 rate。扫描结果供 Paper 决定 Source，供 compositor 决定重绘起点；不另存一份可独立修改的需求状态。

明确区分：

- `continuousDemand`：enabled Layer 的持续声明，独立于播放控制。
- `activeLayerSwitchDemand`：按上述公式得到的未到期事件，独立于 pause/FPS；是否实际播放再由有效 rate 和 Paper eligibility 决定。
- `pendingStableDemand`：当前切层状态还没有可信的稳定缓存采样。它不能因为到期或 rate=0 被清除。
- `animationDirtyFrom`：当前真正需要动态重建的最早 Layer。rate 非 0 时纳入 continuous、未到期事件及待稳定 Layer；rate=0 时纳入尚待稳定输出的 Layer，并保留 continuous 声明 Layer 对显式 ordinary 请求的重绘响应，沿用模板预览与 capture 相关既有行为；这些范围不会自行维持连续 Source。

播放开启时，单一 continuous Source 覆盖 `continuousDemand OR activeLayerSwitchDemand OR pendingStableDemand`；到期但 pending 的 Layer 继续保有下一次限 FPS 调度机会。静止模式不创建 continuous Source，用 ordinary 请求完成必要稳定输出。

扫描覆盖全部 enabled entries，不能在找到第一个动态 Layer 后提前终止。删除/禁用后自然退出聚合，重排后重新计算索引。内部旧 count/getter 若保留，必须从扫描结果派生并明确其含义；不再把旧“持续声明数量”直接当作完整播放 eligibility。

#### 2. 在 compositor 中记录缓存的成功采样证明

仅依赖 `contentDirtyFrom` 不足以识别已经提交过中间帧、随后到期的 Layer；整张 Paper 的最后输出时间也不足以证明复用的旧前缀已稳定。采用 compositor 私有、以 Layer 对象身份为 key 的缓存采样记录（可用 WeakMap），记录每个实际重建 Layer 最近一次成功提交所使用的：

- 状态变化时间戳与有效配置身份；
- Layer index / active Layer index；
- real time 与是否使用 rate=0 静止采样。

记录描述现有 `persistTex` 的输出依据，不是 Transition 状态，也不是未完成事件列表；不保存 deadline、remaining time、完成 flag 或另一份参数对象。对象身份避免删除后重用索引造成误确认，WeakMap 不阻止旧 Layer 回收；整张 Paper replacement 时重置记录。

对当前非零时间戳、非零 duration 的切层事件，只有采样记录匹配当前状态、配置和索引语义，且采样时已到期或使用 rate=0，才证明切层稳定状态已经输出。当前仍未到期且 rate 非 0 时，即使曾暂停输出稳定帧，仍按既有真实时间进度播放。duration=0 或初始时间戳=0 不产生有限播放需求；必要内容重绘继续由 content dirty 保障。

Material 提交仍走原有 content invalidation。配置身份变化使旧稳定证明失效，但不写新的状态时间戳、不从配置提交时重新计时。索引变化仍保留现有保守 invalidation，因为自定义 Shader 可依赖 index/active index；本阶段不缩窄切层的全量 content invalidation。

只在完整合成且 `endFrame()` 成功返回后，批量写入本帧实际重建 Layer 的记录。缓存前缀保持原有记录，不能被整张 Paper 的新采样时间覆盖。`skipped`、`incomplete`、begin/rebuild/end/submit 异常均不能写入新的成功记录或消费待稳定需求。实际重建前失效该 Layer 的旧记录，因为失败帧也可能改写缓存；保留内容重绘范围直到成功提交。

#### 3. 成功输出判据与失败重试

沿用 SDK 现有输出契约：完整 enabled 链重建，canvas presentation 命令已编码，`queue.submit()` 同步成功返回，compositor 返回 `rendered` 并提供 output。全部禁用时透明清屏也是成功输出。此判据代表成功提交，不新增 GPU 执行完成、readback 或驱动验证反馈。

渲染前扫描使用本帧 Shader real time；渲染成功后写缓存证明，再用该采样重新扫描并同步 Source，且在对外发送 `frame` 事件前完成内部提交。这样到期帧可以在同一个 RAF callback 内释放 Source，scheduler 的 finally 不再延续空闲 RAF。`frame` listener 若发起新切层或 Material 操作，应沿既有入口重新扫描/请求，不能被本帧事后清理覆盖。

失败时保留原重绘范围与缓存证明：

- 正常播放且有限/持续/待稳定需求仍存在，保留 continuous Source，由下一次限 FPS 机会重试，不反复用 ordinary 请求绕过 FPS。
- FPS=0 或 pause 下若稳定输出仍待完成，重新请求 ordinary frame，直到成功或 Paper 进入隐藏、replacement、device lost、destroyed 等不可重试状态。失败时沿用 `rendererror`；异常传播保持现有行为，安排重试后不得吞掉异常。
- 隐藏期间保留待输出依据而释放 Source；恢复可见时重新扫描并请求必要输出。replacement 期间停止重试，结束后对当前 committed manager 重算；device lost/destroyed 沿用 scheduler stop，不安排后续帧。

不要扩大为所有静态 content 渲染失败的通用无限重试机制；这里保障的是待输出切层稳定状态。持续失败期间不得误发 `frame` 或清除需求。

#### 4. 时间与播放控制

在需要做调度决策时才采样现有 Unix 微秒时间；实际帧内扫描与 GPU uniform 使用同一数值。事件入口、播放配置、visibility 与提交生命周期触发重算，无需求时没有定时器或轮询。

duration 直接读取规范化 f32 配置。转换微秒时不使用位运算、不将合法极大时长截断为安全整数上限，也不要求 `endTimeUs` 总是 safe integer。优先用非负 elapsed 与 `duration * 1e6` 比较，等价表达 deadline；极大时长自然保持未到期。对时钟回退使用与默认 Shader 相同的 elapsed 下限 0，显式保证 future timestamp 不会被当作稳定输出。记录的采样时间不取整到毫秒以外的新时间精度，也不引入新时间源。

保持动画时钟与真实时间的职责：Source 因无需求而释放时沿既有方式冻结 animation time；新增需求恢复时从已有动画位置继续。`setTime()` 只改变 animation time，不改切层时间戳，也不重放真实时间事件。

FPS/pause/resume 每次重新扫描。进入 rate=0 保留当前全量 invalidate 与 ordinary 请求，默认 Shader 稳定采样成功后释放 pending；恢复时只播放仍未到期事件。页面隐藏不改 rate、状态时间戳或 deadline，恢复后请求过期待稳定帧，未过期事件继续已有进度。FPS=Infinity 继续映射 scheduler display-rate 的 0 和 Shader rate 的 -1，不能与 Paper FPS=0 混淆。

#### 5. 默认与 Fallback Shader

仅删除 `packages/sdk/src/stroke.wgsl` 的 continuous 声明，保留时长 0.3、API 读取、rate=0/duration=0/初始时间戳分支与现有 `smoothstep` 视觉效果。默认配置解析与 Fallback 复用会自然变为 continuous=false、duration=Math.fround(0.3)。不额外加入 Fallback 调度特例。

公共 Shader API、32 字节 Uniform、Pipeline ABI revision 和文件版本无需改变；若执行时发现确有 ABI 变动，必须说明原因并同步阶段一 ADR，而不是仅因播放行为变化升级版本。

### Phase 1：需求扫描与缓存提交证明

**Purpose**：先建立有限播放和稳定帧判定的数据基础。

**Changes**：在 `layer-compositor.ts` 扩展扫描 contract、动态范围与私有缓存采样记录；成功提交才记录，前缀保留原证明，失败不推进。使用 Layer 已有 `_getShaderParameters()`，不解析源码；补充 compositor 范围与提交条件测试，可在 `n1paper-full-rebuild.test.mjs` 中沿现有 harness 验证。

**Gate**：全 enabled 扫描、continuous 与不同 duration 共存、最新时间戳/配置优先、极大时长和时间回退不错误完成、成功前到期 Layer 不退出范围；缓存前缀不因上层新输出得到虚假稳定证明。

**Notes**：默认 Shader 此时保留 continuous，依赖 Phase 2 接通 Source 后才切换默认声明；无需新公共 getter、持久化字段或 Layer 自有 Transition 状态。

### Phase 2：接入 Paper 调度与最终帧生命周期

**Purpose**：让有限需求驱动现有单一 Source，并保证稳定提交后停播。

**Changes**：`n1paper.ts` 统一扫描与 Source 协调；切层入口新增需求同步；覆盖 Material、集合变化、FPS/pause/resume、visibility、replacement 结束等入口；帧前采样、成功后确认和释放、失败重试、终止状态处理。保持 `paper-animation.ts` API 与 RenderScheduler ownership，按需更新内部注释。

**Gate**：低 FPS 下至少一次到期采样成功后释放；pause/FPS=0 经 ordinary 输出稳定帧；失败不中止 pending；快速切换与 listener 中的新操作不被旧提交清除；隐藏恢复按真实时间，不复活已销毁 Source；稳定无需求时真实 RAF 队列为空。

**Notes**：使用 scheduler 已有 release/requestFrame/finally 行为，不加入 Layer 参数知识、不新增逐 Layer Source。Source 释放与 animation clock 冻结的顺序须保留最后成功动画位置，有限动画自然结束后 `getTime()` 不继续增长。

### Phase 3：默认声明、文档与完整回归

**Purpose**：交付默认切层 0.3 秒有限动画和一致的对外播放语义。

**Changes**：移除默认 continuous 声明；同步 `packages/sdk/src/shader-api.md`、`docs/adr/shader-configurable-parameter-naming.md` 的阶段说明和默认/Fallback 行为；更新默认配置相关测试预期与必要 mock。验证 App 既有 setFrameRate 调用和 Shader preview 生命周期，无需新增 App 动画状态。

**Gate**：默认初态和静止无 RAF、切层有限播放、continuous 自定义 Shader 仍持续播放、Fallback 与真实配置一致、旧参数仍仅 Warning；CPU/GPU 配置一致，默认 Shader 像素回归保持稳定透明度和 smoothstep 行为。

### Cross-cutting Validation

执行阶段补充或调整以下验证，本次不运行：

- 在 `n1paper-full-rebuild.test.mjs`、`n1paper.test.mjs` 更新 mock 为有效参数读取，移除仅设置 `animationEnabled` 的隐含依赖；覆盖 15 FPS 跨过 deadline、混合 duration、continuous 与 pending 共存、最早动态索引前移/后移、全禁用透明输出、稳定前缀复用。
- 使用真实 RenderScheduler 配合可控 RAF 队列和 mock Unix time 验证从激活到释放的完整链路。已有 full-rebuild harness 把 `requestRender` 替换为 spy，单独调用 `_renderOnce()` 只能验证合成，不能证明无遗留 RAF 或自动重试。
- 覆盖首次中间帧后最终 rebuild=false、begin/rebuild/end/submit 抛错、失败后恢复成功；FPS=0/pause 的 ordinary 重试、隐藏/恢复、replacement 失败恢复和成功 adoption、device loss/destroy 清理。
- 覆盖未输出前快速切换、失败后新切换、同一 Layer 新参数提交、在途 candidate 保持旧参数、Fallback、帧 listener 内新切层；旧采样不能确认新状态。
- 覆盖 pause 后过期/未过期 resume、0↔正 FPS、Infinity、animation.setTime 不改真实事件、有限动画自然停播后的 animation clock 与 captureImage 最后有效输出。
- `layer-manager.test.mjs` 复用已有时间戳和重复激活测试，缺失时补充真实切换前后同时间戳与初态=0；`layer.test.mjs` 更新默认/Fallback continuous=false 预期，保留用户 continuous=true 用例。
- 沿现有真实 GPU 测试 harness 验证初态、rate=0、duration=0、过期、非默认时长及混合 Layer 的像素结果；时间范围断言与 CPU demand 测试配合，不能只测试公式或共享编码 helper。
- 根目录依次执行 `npm test`、`npm run typecheck --workspace=n1paper`、`npm run typecheck --workspace=n1paper-app`。两个 workspace 当前均有 typecheck 脚本，以实际 package.json 为准；测试进程不与独立 SDK/App 测试并行。

### Execution Notes 与 Deferred

- 实施前重新确认 `dev` 和工作区；阶段一已完成，不重做 parser、ABI 或 Material candidate 架构。
- 保留源码协议头，新增 TypeScript 文件沿现有 MIT 头约定。
- 不对任意自定义 Shader 做 GPU 画面稳定检测。有限时长是作者声明的调度需求，未声明 continuous 的其他时间依赖不会自动获得持续刷新。
- 不新增 timer、Transition 列表、持久化运行时状态、GPU→CPU 完成回传或独立切层 FPS；不优化当前切层全链 content invalidation、不扩展材质 raster bounds，不修改 App/文件格式/WASM/Stroke/BVH。
- 本次仅补充实施计划；ADR 的最终行为说明随阶段二实际实现更新。

## 阶段二实施结果

已实现全 enabled Layer 的需求扫描、基于实际成功提交采样的缓存证明、到期最终帧保障和失败重试；`N1Paper` 统一协调单一 continuous Source，在稳定帧成功提交后释放无剩余需求的调度。暂停、零 FPS、可见性恢复、Material 更新、快速切换与 replacement/销毁/device loss 均沿既有生命周期处理。默认与 Fallback Shader 仅声明 0.3 秒切层时长，不新增 Public API、ABI 或文件格式。

执行中保留持续声明 Shader 在暂停状态响应显式 ordinary 请求的既有行为，避免影响模板预览与 capture；这不会启动持续 Source。失败帧可能已经改写 Layer 缓存，因此实际重建前失效旧采样证明，失败后重扫需求并保留重绘范围，成功提交才写入新的证明。

新增 22 个完整调度链测试及一个真实 WebGPU 默认笔画像素/停播测试；根目录 `npm test` 通过 67 个测试文件、1120 个测试，SDK/App `typecheck` 与 `git diff --check` 均通过。验证使用 Node 24 和 headless Chromium 的 SwiftShader WebGPU 后端。播放语义文档与阶段一 ADR 已同步。

### 生产诊断补充

沿用 SDK 的 `console.info/warn`，以 `[n1paper] animation.` 固定事件名记录真实切层、Source 启停/帧率变化和待稳定帧提交。日志携带运行时 Paper 标识和基本类型的调度/dirty 状态快照，不在常规动画帧逐帧输出。连续渲染失败仅在第 1、2、4、8…次警告，成功后汇总失败次数并重置；Error 消息限长 256 字符，日志收集器异常不影响渲染或原有事件。

追加 4 个日志回归测试后，根目录 `npm test` 通过 67 个文件、1124 个测试，SDK/App 类型检查与根目录 release `npm run build` 通过；release SDK bundle 的实际 Source 生命周期 smoke 检查确认启停和稳定提交日志保留。日志字段与事件说明已补入 Shader API 文档。
