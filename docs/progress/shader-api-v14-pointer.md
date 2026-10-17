[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Implementation Plan: Shader API v14 Pointer 交互

## Goal

将 Pointer 作为独立于 Drawing 的实时输入快照，由 APP 解释 DOM Pointer Events，经 SDK 送入共享 GPU Uniform。Shader 通过 `n1_pointer()` 读取渲染像素位置、设备类型、原始按钮和 HOVER；声明 `n1_animation_pointer bool true` 的图层在状态变化时参与后缀重建。

本文件用于实施与结果登记。用户已授权执行；自动验证与人工设备验收分别记录，不把设计预期当成已完成结果。

## Progress

- Current: Phase 1–3 done；完整根测试 80 文件 / 1497 项通过，补充真实 fallback 与两端详细 WebGPU 能力验证 3 文件 / 3 项通过；用户已进行鼠标真机测试，其他设备未测试；Phase 4 awaiting-human。
- Next: 人工验收 Windows / Android 手写笔、支持 Apple Pencil Hover 的 iPad 及触摸；记录设备 / 浏览器及实际结果，不将自动模拟视为硬件验收。

## Relevant Intent / Gate / Constraints

- Shader API 升级为 v14；公开结构为 `N1Pointer { position: vec2f, pointer_type: u32, buttons: u32, flags: u32 }`，通过 `n1_pointer() -> N1Pointer` 读取。
- 设备常量为 UNKNOWN=0、MOUSE=1、PEN=2、TOUCH=3；未知浏览器设备类型映射 UNKNOWN。唯一自定义状态位为 `N1_POINTER_HOVER = 1u << 0u`。
- `buttons` 原样传递浏览器标准位域，不压缩、不屏蔽高位、不等同于 Drawing 工具状态。
- 坐标使用实际 Canvas 渲染目标像素，左上为原点，允许捕获期间越界；可直接与 fragment 的 `position.xy` 比较。
- HOVER 表示仍可跟踪的非接触悬停。鼠标无按钮、笔尖未接触且仍在画布上的笔可悬停；笔侧键可与 HOVER 共存。Touch、接触、离开或跟踪丢失不产生 HOVER。
- 只暴露一个当前 Pointer；APP 内部可以维护多个候选，以稳定选择设备。该候选集不属于 Shader 历史。
- Pointer 不进入 Stroke、WASM、Undo/Redo 或持久化，不触发文稿修改和 Autosave。
- `n1_animation_pointer` 默认 false，是内建渲染依赖声明，不生成材质控件或自定义参数槽。
- Pointer 更新合并到普通 RAF，每帧使用最新快照；状态停止变化后不维持 RAF。没有已启用且已提交的依赖图层时，不因 Pointer 请求帧或进行 GPU 工作。
- `animation.pause()` 和零播放帧率不阻止 Pointer 普通重绘；Pointer 不增加持续动画源，不计入持续动画图层数量。
- 从首个依赖 Pointer 的可见图层开始重建后缀，保留此前缓存；失败不得丢失重建需求。
- 保留现有公开 v13 Shader 的渲染行为，不要求它们手写 Uniform / Bind Group。下文明确 v13 的窄兼容路径，更早版本维持已有不兼容处理。
- 不提供 INSIDE、VALID、TIP_DOWN、Pressure、Tilt、Twist、时间、轨迹、淡入淡出、跨帧累积或新的动画运行时。

## Current State

### 核实基线

- 调查基线为 `dev` 的 `b13ac4e`，初始 Git Working Tree 干净。用户方案基线 `5b5d593` 之后的提交涉及文档、测试 provider 和测试隔离，当前 Shader API 仍为 v13。
- `packages/sdk/src/shader-abi.ts` 只接受当前版本，pipeline key 另有 `runtime:13`；`shader-abi-prelude.wgsl` 和 `shader-api.md` 也标记 v13。
- 已有计划目录为 `docs/progress/`。本任务使用当前文件，不改动其他任务的计划。

### 输入、调度与缓存

- `packages/app/src/input/canvas-input.ts` 只监听 down/move/up/cancel。Drawing 的 `_pointers` 最多保留两个按下指针，move 对不在 Map 中的指针直接返回，因此鼠标和笔的普通 Hover 被忽略。
- Drawing 已经申请和释放 Pointer Capture，包含合并事件采样、异常 reset、blur 和 destroy 清理；尚无 enter/leave/lostpointercapture 的完整状态处理。
- `InteractionMachine` 负责 Drawing、擦除和视图操作。它的 `InputPaper` 只描述这些能力，不应为了 Shader Pointer 扩充其职责。
- `packages/app/src/components/paper-canvas.tsx` 根据 CSS 尺寸乘 `resolutionScale` 调用 `paper.resize()`。这个倍率并非 devicePixelRatio；实际像素坐标必须使用 `canvas.width/height` 与当前 DOMRect 换算。
- `N1Paper.requestRender()` 已调用普通 `RenderScheduler.requestFrame()`；调度器合并待处理 RAF，并独立管理 Continuous Source。普通请求不受动画暂停和连续帧率限制。
- `LayerCompositor` 只有 content / animation 两类 dirty 起点；只有实际进入 `render()` 的重建分支才调用 renderer 的 `beginFrame()`。仅请求 RAF 不会使静态缓存自动重建。
- `LayerCompositor.render()` 在开始重建前保守地保留受影响后缀，只有完整渲染和 `endFrame()` 成功后才提交缓存证据和输出。这条失败恢复机制应继续复用。
- 材质的 `_getShaderParameters()` 反映已提交 pipeline 的有效配置；编译失败时使用默认 pipeline 和默认配置。尚未提交的候选不能成为 Pointer 依赖。

### GPU 与版本边界

- Renderer 已使用四个 bind group。group 1 当前包含共享 scene（binding 0）、每层 viewer（binding 1）及材质参数（binding 2）。
- Renderer 拥有共享 scene buffer，Layer 调用 `createLayerUniformBindGroup()` 引用共享和私有资源。`beginFrame()` 已按帧写入时间与播放状态，适合接收同帧 Pointer 快照。
- Layer 文件解码能保留旧 Shader API 版本，但 `Layer.importLayerFile()` 目前仅在版本相等时编译并恢复自定义参数；其他版本保留源码并进入 fallback。因此仅把常量改为 14 会破坏现有 v13 文稿的表现。
- 新导出使用运行时材质的当前版本；容器、Material v4 和参数保存结构均不需要因 Pointer 新增字段。
- 模板应用和模板预览按源码调用当前材质，版本不同会提示。模板预览使用独立 Paper，未绑定主画布的 `CanvasInput`。

## Impact / Change Map

| 边界 | 直接变化 | 传播影响 |
|---|---|---|
| DOM → APP | 独立候选跟踪、设备选择、坐标换算、失踪清理 | CanvasInput 事件顺序、Capture 生命周期、PaperCanvas resize 和销毁 |
| APP → SDK | 设置 / 清理规范化快照 | 公共类型导出、测试注入、Drawing 期间允许更新 |
| SDK → Compositor | 快照变化触发 Pointer dirty | 提交配置筛选、图层后缀缓存、失败恢复、替换中的待处理请求 |
| CPU → GPU | 每帧一次共享 Pointer Uniform 上传 | group 1 布局、所有 Layer bind group、默认 pipeline、资源清理 |
| ABI / 版本 → 导入 | v14 扩展与 v13 窄兼容 | 旧文稿参数恢复、pipeline key、已有版本拒绝测试 |
| 用户文档 / 测试 | WGSL API、依赖声明和设备语义 | Shader 示例、真实 GPU 读回、人工硬件验收 |

影响等级：Structural。新增 APP 候选状态和 Paper 运行时快照的 ownership，跨越 APP / SDK、CPU / GPU 与调度缓存边界，但现有分层能够承载，不需要重排主要架构。WASM、文件格式、存储 schema 和持续动画模型不受影响。

## Technical Direction

### 1. ownership 与公共 SDK contract

- `CanvasInput` 拥有 DOM 候选和选择规则。可抽出局部输入适配模块承载候选逻辑，但不把 Pointer 状态放进 React state、Gesture 或 InteractionMachine。
- `N1Paper` 是规范化快照的唯一运行时数据来源。Renderer 只拥有 GPU buffer，不另建一套可独立变化的 CPU Pointer 状态。
- 公共接口为 `N1PointerState { x: number; y: number; pointerType: number; buttons: number; flags: number }`、`setPointerState(state): void`、`clearPointerState(): void`，从 SDK 入口导出类型。字段注释说明枚举和 HOVER 含义；无需新增一套宿主可调参数。
- 初始化快照为 `(0, 0, UNKNOWN, 0, 0)`。clear 保留最后位置和设备类型，将 buttons / flags 归零；在已清理状态重复 clear 不产生工作。Shader 无法由此获得独立有效性或 inside 判断。
- setter 复制并规范化输入，不持有调用方可变对象。坐标必须是有限数且编码为 f32 后仍有限；u32 字段必须是 `[0, 4294967295]` 的整数，不做按位强转来掩盖非法值，不将 pointerType 的合法值额外限制为 0–3。
- 坐标以实际 f32 编码值比较，整数完整比较；相同可观察快照不再次失效或调度。SDK 不根据 buttons 推断 flags，也不重新解释设备事件。
- 两个入口属于运行时输入：允许在 Drawing 和异步文稿替换期间更新，不调用面向文稿修改的 idle / replacement 拒绝入口；销毁后的调用按 SDK 已有存活检查拒绝，输入适配器解绑时避免对已销毁 Paper 再发更新。
- 文稿新建 / 导入不重置 Canvas 所属的当前快照。替换期间更新若已有普通 RAF 被 `_renderOnce()` 拒绝，应在 replacement 释放后补回仍待消费且有依赖的普通请求，包含替换失败后回到原文稿的情形。不得因 Pointer 更新干扰文稿替换事务。

### 2. APP 候选、Hover 与 Capture

- 保留 Drawing `_pointers` 的现有含义和最多两个输入的规则；新增候选记录仅保存解释当前事件所需的设备、最新 client 坐标、按钮、是否可跟踪及选择资格。不要保存事件历史、合并样本或所有已失效 pointerId。
- Pointer 采集必须能在 Drawing 的 move / down 早退前看到事件；向 Drawing 转发的点、采样、工具判定及手势规则保持现有语义。
- 同一条 pointermove 对 Pointer 链路只使用最新快照；Drawing 继续消费现有 coalesced samples，不为每个样本调 SDK。
- 选择顺序：已有 Drawing 交互并确认 Capture 的候选优先；其次是仍可跟踪的 Pen / Mouse Hover；再是仍接触的 Touch / UNKNOWN 等候选。相同优先级优先保留当前 pointerId，当前不可选后才按候选进入顺序选择。由此保证旁边新增的触摸不抢走已有捕获笔的 Shader 状态。
- Capture 资格以现有 Drawing 集合与实际捕获情况共同判断，不能只看所有 DOM pointerdown；不为 Hover 申请 Capture。记录与校验 Capture 时要考虑申请后的事件时序，覆盖实际 got/lost capture 行为。
- APP 内部可以记录是否在画布上，这不增加 Shader 字段。捕获期间按当前 client 坐标和 DOMRect 判断位置，不能仅依赖可能受 Capture 影响的 enter/leave 序列。
- Mouse 只有仍在画布、可跟踪且 buttons=0 时 HOVER=1。Pen 仍在画布、可跟踪且笔尖 / 橡皮擦未接触时 HOVER=1；按标准主按钮位 `1` 与橡皮擦位 `32` 判断接触，侧键位 `2` 不单独表示接触。不要用所有按钮非零或单个 pointerdown 直接判定笔尖落下。Touch 与 UNKNOWN 不推断 Hover。
- 事件处理如下；清理后只恢复尚有有效跟踪证据的候选，不能凭陈旧的最后坐标复活 Pointer。

| 事件 / 生命周期 | 处理 |
|---|---|
| pointerenter | 建立候选，更新位置、类型、按钮与当前可选状态；Touch 的预进入不生成 Hover |
| pointermove | 更新候选，包括没有 Drawing 指针的 Hover，以及鼠标组合按键变化 |
| pointerdown | 更新候选；在原 Drawing Capture 决策后同步捕获资格和选择结果 |
| pointerup | 先清除接触状态，再按画布位置恢复 Mouse / Pen Hover；Touch 退出候选；与 release capture 后续事件保持一致 |
| pointerleave | 非捕获候选退出；捕获中的交互可继续暴露越界位置和按钮，HOVER=0 |
| pointercancel | 删除对应候选；不能在同一事件上恢复它的 Hover |
| lostpointercapture | 正常 release 后不重复终止 Drawing，也不清除已确认的画布内 Hover；意外丢失时清理对应交互及候选，无法确认可跟踪则清理，不保留按下状态 |
| blur / reset / destroy | 清空候选、释放现有捕获并清理 SDK；解除所有新增监听，确保 release 引发的事件不会重新激活状态 |
| endActiveStroke | 结束 Drawing 并释放 Capture；重新核实当前候选，只保留仍可跟踪的 Hover，接触 Touch / 不能确认的候选清理 |

- 正常释放和意外丢失 Capture 的处理须最小化地补齐现有输入生命周期；不借机改动 InteractionMachine 的 Drawing 选择或解决手掌抑制问题。

### 3. 坐标和尺寸变化

- 使用 `(clientX - rect.left) * canvas.width / rect.width` 与对应 Y 公式，不复用 Drawing 的归一化 / world 坐标，也不使用 offsetX 或直接乘 DPR。
- 只在 DOMRect 宽高及 backing 宽高为正且坐标有限时发布。尺寸为零时清理 SDK 的活动状态，避免 NaN / Infinity；恢复尺寸后只能根据仍有效的候选重新计算。
- `PaperCanvas` 在每次完成现有 `paper.resize()` 后通知输入适配器刷新快照，以已保存的最新 client 坐标重算。这样静止 Pointer 在 CSS 尺寸、resolutionScale 或实际渲染尺寸改变后仍与 fragment 对齐。
- DPR 与浏览器缩放变化不自行改变现有分辨率策略；使用事件或 resize 时读取到的实际尺寸。测试分别覆盖 CSS 和 backing 尺寸变化，禁止把 DPR 当成该项目的固定渲染倍率。
- 没有有效候选时不为刷新尺寸制造 Pointer 位置或 Hover；不新增尺寸轮询和持续 RAF。

### 4. Shader ABI 和共享 GPU Uniform

- 新增公开结构、四个设备常量、HOVER 常量和 `n1_pointer()`；只增加方案明确的公开接口，不自动增加 buttons 常量或 `n1_animation_pointer()` accessor。
- 选择独立共享 Pointer buffer，接入现有 group 1 的 binding 3；不增加第五个 bind group，不扩充每层参数槽，不向 Layer 复制 Pointer buffer。
- 按 32 bytes 分配 buffer。前 20 bytes 分别为 f32 x/y、u32 pointer_type/buttons/flags（offset 0/4/8/12/16），剩余清零。WGSL 结构自然大小为 24 bytes，32 bytes 是本实现分配选择。
- `N1Paper` 将同一帧快照经 Compositor 交给 `beginFrame()`；在真正开始 GPU 帧时统一编码和上传一次。保留默认零快照以支持直接使用 renderer 的内部调用；setter 不访问 queue。跳过的合成帧不得上传 Pointer。
- 所有 Layer bind group 引用 Renderer 的同一 buffer，默认 pipeline、fallback pipeline 和自定义 pipeline 使用一致布局；初始化失败、正常 destroy 都释放该资源。
- `ShaderParameters` 增加 `n1_animation_pointer`，默认 false。解析语法与现有 bool 内建参数一致，只接受 true / false，拒绝重复、错误类型和属性，不加入自定义 definitions / parameterValues。
- 生效条件始终读取已提交 pipeline 的有效配置，不能因草稿或编译失败源码中含有声明就触发 Pointer 渲染。

### 5. v13 窄兼容

- 将“旧 Shader 保持行为”具体解释为：使用公开 v13 API、Material v4 和现有文件结构的 Shader，在 v14 中无需改写即可继续编译、恢复参数和渲染；并不扩展到所有历史 API。
- 当前 runtime 版本及新建 / 导出材质的 Shader API 版本为 14，pipeline runtime key 更新为 14；Material schema 仍为 v4。对声明 v13 的源码允许使用兼容的 v14 runtime 组合；当前公开 v13 API、参数布局和函数语义保留。
- 在 Shader 组合与 Layer 导入中使用同一版本兼容判定，接受当前 v14 与 v13。v13 文件按兼容参数 schema 恢复已有参数值，不因 13≠14 自动 fallback 或返回不兼容警告；正常保存沿用已有导出行为写为当前 v14。
- 更早版本、未来未知版本及不支持的 Material schema 继续走既有拒绝 / 诊断 / fallback，不做全历史版本放行。新增 Pointer 名称属于公开保留接口；依赖自定义 GPU bindings 或私有 runtime 名称的旧源码不纳入兼容承诺。
- 模板存储不批量重写；现有模板按源码应用及预览路径继续使用当前 runtime，原有版本差异提示保持现有机制。系统模板自动跟随 `SHADER_API_VERSION`，不新建预览迁移机制。
- 现有使用 `SHADER_API_VERSION - 1` 表示不兼容的测试将变成 v13，必须改成明确不支持的历史版本，并独立新增 v13 兼容用例，避免削弱历史隔离断言。

### 6. Pointer dirty 与普通请求

- Compositor 增加独立 `pointerDirtyFrom: number | null`。快照变化时查找当前已提交且 enabled、有效配置依赖 Pointer 的首个图层；找到才合并 dirty 并调用普通 `requestRender()`。
- 无依赖时仍保存最新 SDK 快照，便于之后提交依赖 Shader 或启用图层时使用；不请求帧、不写 Uniform。材质提交、启用、重排、删除和整份文稿替换继续复用已有 content invalidation，同时保证旧 Pointer 起点不错误复用已变化的前缀。
- 合成起点为 content、animation、pointer 三个非空起点的最小值。Pointer 不加入 `syncAnimation()` 的动态计数、时间采样或 Continuous Source。
- 成功提交后消费本帧的 Pointer dirty。beginFrame、图层 rebuild、incomplete 和 endFrame / submit 抛错时都保留足够的后缀重建需求；现有通过 content dirty 保护被覆盖缓存的内部机制可以继续使用，它本身不表示文稿内容已修改。
- 失败后等待下一次合法普通请求或既有动画请求重试，不因为一次 Pointer 失败创建无限 RAF 重试链；相同快照不会为了重试而变成“新变化”，显式 requestRender 可重试尚存 dirty。
- 不派发 contentchange / viewchange，不调用材质修改或 Stroke API；继续只用成功提交后的 frame 通知标识输出成功。captureImage 保持“最后成功提交画面”的既有语义，画面可以包含实时 Pointer 效果，不新增只输出文稿内容的截图模式。

## Phases

### Phase 1: 建立输入快照 contract 与 APP 采集

Status: done

Result:
- APP 独立候选、事件清理与 resize 刷新已交付，SDK 规范化输入及公共类型已接通；原始 buttons 保持、Capture 丢失不伪造 Hover。
- SDK / APP 类型检查和完整根测试通过，输入、候选选择、清理和完整 GPU 输入链路均已自动验证。

Purpose:
- 打通 DOM → 规范化 SDK 快照，锁定事件、选择、清理和坐标语义，为 GPU 接线提供稳定输入。

Changes:
- SDK：在 `packages/sdk/src/n1paper.ts` 或同目录局部模块实现快照校验、复制、相同状态去重及 set / clear；更新 `packages/sdk/src/index.ts` 公共类型导出和必要的声明验证。
- APP：修改 `packages/app/src/input/canvas-input.ts`，必要时增加同目录候选适配模块；组合 `InputPaper` 与 Pointer 接口作为 CanvasInput 需要的能力，不向 InteractionMachine 的 `InputPaper` 塞入 Pointer 方法。
- 补齐 enter/leave/capture 丢失及清理顺序，维持原 Drawing 数据和采样通道。
- 修改 `packages/app/src/components/paper-canvas.tsx`，在实际 resize 后刷新 Pointer；更新其测试替身和 CanvasInput 所用 Paper 替身。
- 添加行为验证：SDK 非法输入原子拒绝、u32 高位保持、调用方对象后续修改不影响快照；APP 无按键 Hover、pen 侧键、Touch、稳定选择、Capture 外坐标、正常及意外释放、零尺寸、尺寸恢复、blur / destroy。

Gate:
- Pointer 采集覆盖 Drawing 早退路径，同时已有 Drawing / 手势测试行为不变。
- Touch 和未知类型不凭空生成 Hover；笔侧键可与 Hover 共存；已失去跟踪的候选不保留 buttons。
- 无效输入不污染上一个合法快照；set / clear 可在笔画期间调用，重复状态无额外工作。

Notes:
- 此阶段只完成状态链路。Pointer 引起的 GPU 重绘在 Phase 3 接通，不将中间状态描述为已完成用户交互效果。

### Phase 2: 实现 v14 ABI、Uniform 与 v13 兼容

Status: done

Result:
- v14 公开 API、声明解析、共享 Pointer buffer、按帧编码上传、资源清理和 Shader 文档已实现；真实 GPU 验证坐标 / 类型 / flags / buttons 高低位及多层共享快照通过。
- v13 Material v4 按原源码编译并恢复非默认参数、无版本警告，重导出为 v14；更早 API 仍 fallback。公开设备常量采用方案原名 N1_POINTER_UNKNOWN / MOUSE / PEN / TOUCH。

Purpose:
- 让 Shader 在真实 GPU 中读到同帧快照，并在版本升级后保留现有 v13 文稿表现。

Changes:
- 修改 `packages/sdk/src/shader-abi.ts`、`shader-abi-prelude.wgsl`：版本、runtime key、公开 Pointer API、依赖声明解析和窄兼容规则。
- 修改 `packages/sdk/src/webgpu-renderer.ts`：共享 buffer、group 1 binding 3、按帧上传、初始化失败和销毁清理。
- 修改 `packages/sdk/src/n1paper.ts`、`layer-compositor.ts` 的帧快照传递；Layer 的 bind group 创建继续由 Renderer 封装。
- 修改 `packages/sdk/src/layer.ts` 的兼容导入判断和参数恢复；复用现有文件编码，不新增 Pointer 持久化字段或版本号。
- 更新 `shader-abi.test.mjs`、Layer / renderer 对应测试及受新增配置字段影响的测试数据。新增真实 GPU 验证：读取 position、type、完整 buttons 和 flags，实际 shader 输出与像素读回一致。
- v13 回归覆盖参数非默认值、原有 Shader 编译和导入后再导出；明确不支持版本仍 fallback。

Gate:
- WGSL 和 CPU offset 一致，位域按整数编码，高位不因 float 转换丢失。
- 同帧所有图层读到同一个快照；上传发生在实际帧开始，事件入口不写 GPU。
- 不声明 Pointer 的 Shader 无需修改源码或 bindings；v13 文件不因版本升级退回默认效果。
- 编译失败继续保留有效 fallback 配置和渲染能力，资源错误不泄漏新增 buffer。

Notes:
- 暂时通过已有内容重绘请求验证 Uniform；事件驱动缓存失效在 Phase 3 完成。

### Phase 3: 接入 Pointer 后缀失效与普通 RAF

Status: done

Result:
- SDK 快照输入、Pointer dirty、普通 RAF、替换结束补回待处理请求及失败保留已实现；确定性调度、暂停 / 零帧率、后缀复用、失败重试和无依赖无请求测试通过。
- 真实 CanvasInput → SDK → GPU 验证 Hover / 笔侧键 / 接触 / resize / 离开；补充编译失败后有效 fallback 不响应源码中的 Pointer 声明，验证通过。

Purpose:
- 使快照更新真正触发依赖图层重绘，同时保持空闲、暂停及失败行为。

Changes:
- 修改 `packages/sdk/src/layer-compositor.ts`：Pointer 依赖查询、独立 dirty 起点、三类起点合并、成功消费和失败保留；诊断快照加入必要的 Pointer dirty 信息。
- 修改 `packages/sdk/src/n1paper.ts`：快照更新时只为有效依赖请求帧；补齐 replacement 释放时仍待消费的请求，不经过内容修改通知。
- 复用 `RenderScheduler.requestFrame()`，通常不需要改动 `render-scheduler.ts` 的调度算法。
- 在 SDK 新增 Pointer 调度测试，复用 `layer-switch-animation.test.mjs` 等现有确定性 RAF / renderer 替身模式，不为本特性搭建另一套调度基础设施。
- 验证一次 RAF 前多次输入只渲染最新快照；没有依赖时零请求、零新增 GPU 写入 / submit；重复快照、重复 clear 和空闲时无后续 RAF。
- 覆盖暂停、零帧率、已有 continuous / 切层需求共存、多图层前缀复用、依赖图层启用 / 删除 / 重排 / 材质切换，以及 replacement 成功与失败后的待处理更新。
- 分别注入 begin、rebuild、incomplete、submit 失败，验证 dirty 保留且后续显式合法请求能恢复，不增加 Pointer 自循环重试。

Gate:
- Pointer 依赖不会创建 Continuous Source 或推进暂停的动画时钟。
- 重绘从最早有效 dirty 起点开始，前缀缓存不被 Pointer 单独更新破坏。
- 没有 contentchange / viewchange、Undo/Redo、笔画或保存状态副作用。
- Shader 候选和 fallback 不产生虚假 Pointer 渲染依赖。

### Phase 4: 文档、集成回归与硬件验收

Status: awaiting-human

Result:
- Shader v14 文档及完整 GPU 集成用例已交付；按用户要求从 Shader 指南移除完整 Hover 光晕示例，保留 API 说明和简短用法，完整示例单独提供。另已按用户要求生成 `tmp/pointer-acceptance.wgsl`，用于直接应用后的真机验收：含跟随光环、Hover / 按钮反馈、设备与原始 32 位按钮指示；参数声明解析通过，该手工示例尚未单独做 GPU 编译验证。
- 用户确认已进行鼠标真机测试，其他设备尚未测试；未提供鼠标测试的设备 / 系统 / 浏览器、具体覆盖场景及逐项结果。
- 已补充 [Shader Pointer 的多指选择与捕获生命周期 ADR](../adr/0003-shader-pointer-selection-and-capture.md)，记录单快照选择、逐指捕获、释放与异常清理、双指手势及第三指边界。
- 完整根测试 80 个文件 / 1497 项通过，日志 `/tmp/n1paper-pointer-tests.log`。之后补充真实 fallback 断言，并定向执行该集成用例与 App / SDK 能力测试：3 个文件 / 3 项通过，日志 `/tmp/n1paper-pointer-capability-integration.log`。
- 两个 browser session 均确认 Windows Headless Chrome 155、Intel xe-2lpg 非 fallback adapter、安全上下文、bgra8unorm，实际 renderer 渲染 / submit / readback 得到 [255,0,0,255] 且 validationError=null。
- SDK debug 构建、SDK / APP 类型检查、App 生产构建及 git diff --check 通过。App 构建保留既有 bundle 大小提示，未扩大优化范围。首轮构建曾因新增 pointer-state.d.ts 未在产物白名单停止，已同步新增声明产物。
- 独立 SDK 评审未发现阻塞缺陷；建议的真实 fallback 依赖保护已补入并验证。独立 blind reconstruction 恢复出单快照、Drawing 解耦、非持久化、按需后缀重绘和 v13 窄兼容，主线程比对未发现重要语义漂移。

Remaining:
- 支持 Hover 的 Windows / Android 手写笔、支持 Apple Pencil Hover 的 iPad 及触摸尚未进行真机验收，不将浏览器模拟事件当作设备通过。
- 人工检查侧键 Hover、笔尖 / 橡皮擦接触、Touch 结束、越界捕获 / 释放、blur、暂停和停止输入后空闲；记录设备、系统和浏览器后按用户反馈更新状态。

Purpose:
- 验证完整交互链路，交付 Shader 作者可直接使用的 API 说明和示例。

Changes:
- 更新 `packages/sdk/src/shader-api.md` 至 v14，说明结构、常量、buttons 位、HOVER 精确定义、像素坐标、默认状态、清理后的可观察行为、Pointer 依赖声明及暂停行为。
- 保留按钮判断等简短用法；完整 Hover 光晕示例按用户要求从指南移除，单独提供。
- Shader 指南只写 Shader 作者可用语义；SDK JavaScript 入口和输入职责写在类型 / 方法注释，不向该指南加入 DOM 初始化、内部 Uniform 布局、持久化或迁移说明。
- 集成回归覆盖实际 CanvasInput → Paper → GPU 效果，尤其是笔接触光晕消失、画布外捕获、设备切换、静止指针 resize、多层前缀和暂停。
- 使用项目已有测试入口和构建 / 类型检查，记录真实结果；进入硬件验收前按 Execution Notes 更新本计划。

Gate:
- 自动验证遵守下节策略；测试未完成、能力未确认或错误不能记为通过。
- 人工至少覆盖鼠标、支持 Hover 的 Windows / Android 手写笔，以及支持 Apple Pencil Hover 的 iPad 设备 / 浏览器组合。记录实际设备、系统、浏览器、Hover 能力及观察结果；无对应设备时保持相关项未验收。
- 真机逐项检查无按钮移动、主 / 中 / 次按钮原样传递、笔 Hover、笔侧键 Hover、笔尖 / 橡皮擦接触、Touch 结束、Capture 越界与释放、blur、暂停和停止输入后不持续刷新。

Notes:
- Pointer-only Shader 的模板预览没有输入采集时保持默认无活动状态；本轮不扩展模板卡片 Hover 为主画布 Pointer 的语义。完整示例单独提供，不要求新增系统模板。

## Validation Strategy

| 层级 | 验证目标 | 主要位置 |
|---|---|---|
| SDK 状态 | 校验、复制、f32 去重、clear、生命周期 | 新增 SDK Pointer 测试，必要时更新公开类型验证 |
| APP 输入 | 事件序列、稳定选择、Capture、坐标、清理 | `input/canvas-input.test.ts`；可选独立候选模块测试 |
| 宿主尺寸 | resize / resolutionScale 后重算静止位置 | `components/paper-canvas.test.tsx` |
| ABI | 声明默认值 / 拒绝错误 / 无参数控件、版本组合和诊断 | `shader-abi.test.mjs`、材质相关测试 |
| GPU | 真实 buffer 布局、所有字段读回、共享快照和资源生命周期 | SDK 真实 renderer 测试，不仅检查源码字符串 |
| 调度 / 缓存 | RAF 合并、无依赖无工作、暂停、多层后缀、异常恢复 | 新增 SDK Pointer 调度测试及已有动画回归 |
| 文件兼容 | v13 编译、参数恢复、保存为当前版本、旧版隔离 | `layer.test.mjs`、必要的 Paper 导入回归 |
| 产品行为 | 真实输入链路和硬件 Hover | 集成测试及逐设备人工记录 |

执行时先阅读 `.agents/rules/testing.md` 和当时存在的 `tmp/testing-local.md`；通用环境说明见 `docs/dev/browser-test-environment.md`。本次调查发现当前默认 provider 已为 Playwright，本机使用 Windows Chrome browser server，不能沿用历史计划中的 preview provider 假设。

- 在根目录运行常规 `npm test`，统一执行 App browser、SDK browser 和 SDK node。仅调试特定问题时做定向运行；不得与根测试或同项目测试并行。
- 每个 browser session 必须运行仓库强制的 WebGPU 能力测试，验证真实 renderer / bindings / WGSL / submit / readback，不因逻辑测试用了 mock 就绕过。能力失败或未确认即停并报告。
- 运行现有 `npm run typecheck --workspace=n1paper` 和 `npm run typecheck --workspace=n1paper-app`。当前 package 脚本确实存在，不能依据旧说明假定没有类型检查入口。
- 根 `npm test` 的 pretest 已构建 SDK debug。复用该产物完成 App 类型检查与 `npm run build --workspace=n1paper-app`；执行 `git diff --check`。不为本变更安装依赖或改测试基础设施。
- 自动化无法证明硬件 Hover；模拟事件通过和真机验收分别登记。仅在新修改、失败或尚未解决的问题有必要时补充验证，避免反复跑全套替代分析。

## Cross-cutting Changes

- 新增状态只保留：APP 当前候选及选择、N1Paper 最新规范化快照、Compositor Pointer dirty、Renderer GPU buffer。避免额外维护依赖计数缓存、独立 Pointer 动画时钟或另一套 renderer CPU 快照。
- 从已提交材质配置判断依赖；已有 `ShaderParameters` 对象字面量和默认值断言需同步新增 false，但不机械替换与 Shader 版本无关的数字。
- 所有新增 / 修改源文件按项目要求保留或补充 SPDX 头，包括 `.ts` / `.tsx` 延续现有风格，以及 `.mjs`、`.wgsl` 和本 Markdown 文件。
- 文件格式版本、Material schema 版本和 npm 包版本不因本计划自动升级；只升级 Shader API / runtime 版本。Pointer 快照从不进入导出结构。
- 资源清理及输入异常处理以现有 ownership 为基础；不把 Pointer 接口接到 BrushMaterial 的内容修改回调。

## Deferred / Out of Scope

- 多 Pointer Shader API、Pointer 历史、轨迹、淡入淡出、压力 / 倾角 / 旋转、额外 flags、跨帧积累和新的持续动画源。
- 手掌抑制和 Drawing 对多个设备的选择策略重写；当前方案稳定的是 Shader Pointer 选择，不能承诺现有手势链路完全忽略手掌。
- 更早 Shader API / Material schema 的迁移、私有 bindings 兼容、模板存储批量升级和 Pointer 模板实时预览扩展。
- 不受 resize 或新输入事件触发的任意页面几何变化的连续跟踪；不新增轮询。若实际产品布局可在无 resize 时移动 Canvas 并要求立即跟随，应单独明确触发入口后处理。
- Pointer 隐藏图层 / 临时层、截图内容过滤、全局渲染错误恢复架构、已有 noop render 与其他 Hardening 的独立优化。
- 修改 WASM、存储、Autosave、构建工具链、依赖或锁文件；不扩展修复验证中遇到的无关失败。

## Execution Notes

- 当前任务的 Implementation Plan 就是 `docs/progress/shader-api-v14-pointer.md`。用户已明确授权实施，并要求利用 subagent；并行工作按文件 ownership 划分，测试由主线程统一执行。
- 执行 Agent 必须在完成任何阶段性任务后主动调用 `progress`，将实际结果与下一步原地登记到本 Implementation Plan（`docs/progress/shader-api-v14-pointer.md`）；进入人工验收前登记 `awaiting-human`，人工验收结束后依据用户反馈再次调用 `progress` 更新状态。每次返回用户前，若有尚未登记的阶段性进展，必须先调用 `progress` 同步。用户也可以手动调用 `/progress`。无实质状态变化时不重复写入。不要求为进度登记中断连续执行或另开 Agent。
- 开始实施前确认实际 HEAD 和 Working Tree；若核心实现相对 `b13ac4e` 已变化，只补充与本任务相关的局部调查并更新本文件，不覆盖用户或并行任务的修改。
- 各阶段按 Phase 1 → 2 → 3 → 4 依赖推进，中间阶段允许尚未具备完整用户效果；只记录已验证能力，不将设计预期登记为结果。
- helper 命名、候选模块是否拆文件、局部编码函数组织等可逆实现细节由执行者决定。不得借此改变已确定的 HOVER、版本兼容、选择优先级或持久化边界。
- 所有改动只保留在 Git Working Tree，不暂存、不提交，不创建 worktree；不自动安装依赖或改变开发环境。
- 本计划生成阶段不运行测试、不调用 progress 伪造执行结果，不修改业务代码。
