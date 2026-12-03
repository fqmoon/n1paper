[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# ADR：Pointer 快照由宿主报告语义状态

## 状态

已采用（Accepted），已实现于 Shader API v19；兼容下限同时升到 v19，v18 源码不再接受。SDK 的 ABI 与文档、App 输入层的状态合成、两个内置 Shader（[HUD](../../packages/app/src/shaders/hud.wgsl)、[落叶特效](../../packages/app/src/shaders/falling-leaves.wgsl)）都已迁移；需要真实 GPU 的渲染测试在本机无法运行，留给真机验收。

其中 `state` 五档互斥、`DRAW` / `ERASE` 两档的表述与可观察行为表，已被 [Pointer 输入拆为相位与工具两个通道](0023-pointer-phase-and-tool.md) 取代（拟采用，尚未实现）；本文其余决定继续有效。

## 背景与决定

现在的 Pointer 快照有四个字段：位置、设备类型、`buttons`、`flags`。其中两处要求 Shader 作者理解浏览器：`buttons` 是 `PointerEvent.buttons` 的原始位域，`flags` 的 HOVER 位是按浏览器事件惯例算出来的结论（鼠标要求按钮全零、手写笔要求笔尖位 `1` 与橡皮擦位 `32` 都未按下、触摸永不悬停）。写一个"按下时变个样子"的效果，作者必须知道 32 是橡皮尖、1 是笔尖、鼠标按下时没有悬停。这些知识属于解释 DOM 事件的宿主，却出现在 SDK 的 ABI 文档里。

决定把快照换成**宿主报告**模型：字段收缩为位置、设备类型、状态三项，删掉 `buttons` 与 `flags`，新增 `state`——宿主对"被选中的这一个指针此刻在做什么"的描述。

- SDK 不再解释浏览器事件：悬停、接触、手势、工具的判断全部属于宿主。SDK 只校验、规范化、上传这一份状态。
- 多指仲裁仍然属于宿主，快照仍然只描述一个指针。本文延续 [Shader Pointer 的多指选择与捕获生命周期](0003-shader-pointer-selection-and-capture.md) 的职责划分，改变的是宿主写进快照的东西：从原始位域改写成解释结果。
- 一次替换，不保留旧字段，也不设过渡期的双字段并存。理由是本项目尚无对外发布的 Shader 生态，保留两套模型换来的兼容性没有对应的收益。

## 字段与取值

```wgsl
struct N1Pointer {
    position: vec2f,
    kind: u32,
    state: u32,
}
```

`state` 按以下顺序取值：

| 值 | 常量 | 含义 |
| --- | --- | --- |
| `0` | `N1_POINTER_NONE` | 没有可跟踪的指针，或宿主未报告 |
| `1` | `N1_POINTER_DRAW` | 正在产生画笔笔画 |
| `2` | `N1_POINTER_ERASE` | 正在擦除已有笔画 |
| `3` | `N1_POINTER_VIEW` | 正在平移或缩放视图 |
| `4` | `N1_POINTER_HOVER` | 在画布上、可跟踪、未接触 |

设备类别保留，字段名从 `pointer_type` 缩为 `kind`，取值仍为 `UNKNOWN` / `MOUSE` / `PEN` / `TOUCH`。它是设备类别这一事实，不依赖事件惯例，且效果确实会按设备分流（例如只给触摸显示取景窗）。不用 `type` 是因为它是 WGSL 保留字，不能作字段名（实测报 `'type' is a reserved keyword`）。

## 语义契约

- 同一时刻只有一个状态，五档互斥。`state` 描述的是被选中的那一个指针，不是设备的整体情况。
- `NONE` 同时覆盖"没有指针"和"宿主未报告"。宿主不填时默认 `0`，效果按没有指针处理。这两件事对 Shader 不可区分，因此不设额外取值。
- 宿主未接受这次手势时，即使指针正在按下也不进入 `DRAW` / `ERASE`。绘制被阻止（图层被禁用、图层不接受笔画）落在 `NONE`。
- `DRAW` 与 `ERASE` 都是接触态，区别是写内容还是改内容：书写新增笔画，擦除不产生自己的笔画数据，只改写已有笔画的有效区间（落定后即正式 `erased_at`，手势中是预览位）。因此两者对 Shader 都只意味着“指针正在接触画布做这件事”，不代表一定存在属于本次手势的笔画。
- 停顿转橡皮成功后，同一手势的状态由 `DRAW` 变为 `ERASE`，宿主必须在该时刻主动重发快照，不能等下一次指针移动。
- 位置语义与既有实现一致：渲染目标像素、左上角原点，允许越界，不保证落在画布内。
- 状态变化沿用既有的 Pointer 失效链路：声明 `n1_animation_pointer` 的图层在快照变化时参与重绘。不新增失效源。
- 不承诺位置与状态逐帧严格对应：位置来自指针事件，状态来自宿主的手势状态，两者可能相差一帧。效果不应依赖这一帧的严格同步。
- 不提供指针数量、候选集合、双指中心或间距。多指如何归并成这一份快照由宿主决定。

## 可观察行为

| 场景 | `state` |
| --- | --- |
| 手写笔悬停在画布上 | `HOVER` |
| 手写笔笔尖按下书写 | `DRAW` |
| 手写笔橡皮尖按下、鼠标右键擦除、停顿转橡皮之后 | `ERASE` |
| 鼠标中键拖动、空格或修饰键加左键拖动 | `VIEW` |
| 单指平移画布（手指书写关闭） | `VIEW` |
| 双指缩放，当前笔画已被取消 | `VIEW` |
| 手指按下书写（手指书写开启） | `DRAW` |
| 图层被禁用，或图层不接受笔画时按下 | `NONE` |
| 只有边界事件、从未上报位置的候选 | `NONE` |
| 抬起、离开、取消、丢失捕获 | `NONE`，或另一个候选自己的状态 |
| 启动后没有任何输入 | `NONE` |

## 取舍与边界

删除 `buttons` 而不是把它降级为"原始数据"。它正是"让 Shader 自己按浏览器位域判断按没按"的入口，留着它，解释权就仍然停留在错误的层：作者照样需要知道 `32u` 是橡皮尖。删掉之后，Shader 不需要知道 `PointerEvent` 的任何细节，需要的信息只有状态与设备类别两类。

删除 `flags` 而不是只删其中的 HOVER。它只有一个位，且含义已经被 `HOVER` 这一档完整覆盖，保留一个只剩别名作用的位域只会让两种模型长期并存。

`VIEW` 单列，而不是并进 `NONE`。二者是不同的事实：一个是"有指针，但它此刻在操作视图"，一个是"根本没有可跟踪的指针"。单列也让"接触但没在画"有了表达——手指平移画布就是 `VIEW`，不需要再为它造一个"接触"档。

可移植性代价。SDK 只承诺字段存在，不承诺语义在各宿主之间一致。悬停怎么判定、第二根手指意味着什么、什么时候算"正在产生笔画"，都是宿主约定；语义不同的宿主，同一份 Shader 行为就会不同。`shader-api.md` 必须写明这一点，否则作者会把 App 的行为当成 SDK 的保证。

破坏性代价。旧文稿里引用 `buttons` 或 `flags` 的图层源码按 v19 组合会编译失败，走既有机制：保留源码、给出编译诊断、使用默认 Shader 渲染。恢复方式是替换该层源码或新建文稿，不提供自动迁移、不提供字段别名。

落叶特效的行为变化是有意的。它原先用笔尖位判断"有接触"就生成叶子，手指按着平移也会飘；改为按状态判断后，只有 `DRAW` / `ERASE` 才生成。叶子跟着运笔出现，比跟着手指出现更符合效果本身的意图。

## 相关实现

- [Pointer 状态](../../packages/sdk/src/pointer-state.ts)
- [ABI 前奏](../../packages/sdk/src/shader-abi-prelude.wgsl)
- [渲染器上传](../../packages/sdk/src/webgpu-renderer.ts)
- [Paper 快照入口](../../packages/sdk/src/n1paper.ts)
- [Shader 编写指南](../../packages/sdk/src/shader-api.md)
- [指针候选表](../../packages/app/src/input/pointer-tracker.ts)
- [交互状态](../../packages/app/src/input/interaction-machine.ts)
- [Canvas 输入](../../packages/app/src/input/canvas-input.ts)
- [HUD Shader](../../packages/app/src/shaders/hud.wgsl)
- [落叶特效](../../packages/app/src/shaders/falling-leaves.wgsl)

本文取代 [Shader Pointer 的多指选择与捕获生命周期](0003-shader-pointer-selection-and-capture.md) 中关于 `buttons`、`flags` 与 HOVER 判定属于 SDK ABI 的表述；该文的候选选择、捕获生命周期与"快照只描述一个指针"的决定继续有效。
