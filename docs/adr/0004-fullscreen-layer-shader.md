[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# ADR：保留全屏 Layer Shader，不开放用户自定义 VS

## 状态

已接受 (Accepted)。本决策补充 [完整 Layer 输入与 Layer 级 full-rebuild](full-layer-rebuild.md)，记录维持全屏 Shader 路径的取舍；累计图像与缓存重建语义继续以该记录为准。

## 背景

HUD、光标、悬停反馈及其他局部绘制场景通常只影响画面的一小部分。开放用户自定义 Vertex Shader（VS），让用户几何限定光栅化范围，可以减少范围外 Fragment Shader（FS）的执行，因此看起来适合降低这些场景的渲染成本。

但当前 Layer 的输出是截至本层的完整累计图像，后续层可以任意采样其中的位置。即使当前效果只覆盖局部，输出仍须包含未覆盖区域的前序图像，不能只生成一张局部贴图。

当前由 SDK 提供全屏 VS，用户 FS 读取前序图像并生成本层完整累计结果。图像继承与效果计算融合在一次绘制中；用户可通过范围判断，在效果之外直接返回前序颜色，限制昂贵计算的执行范围。全屏 FS 的调度、范围判断及底图读写成本仍然存在。

下图展示可按范围跳过计算的用户 FS；范围内仍可采样 A 的任意位置。两条分支属于同一次全屏绘制，没有独立的底图 Copy / Blit。

```mermaid
flowchart TD
    A["A：完整前序累计图像"]
    subgraph Pass["当前层 Render Pass：一次全屏 Draw"]
        VS["SDK 全屏 VS"] --> FS["用户 FS：判断当前像素是否在效果范围内"]
        FS -->|范围外| Keep["读取并返回当前位置的前序颜色"]
        FS -->|范围内| Effect["执行效果计算，生成最终颜色"]
    end
    A -->|当前位置读取| Keep
    A -->|完整图像任意采样| Effect
    Keep --> B["B：本层完整累计输出"]
    Effect --> B
```

本决策讨论通用的 Layer Shader 执行范围与图像继承取舍，局部 HUD 是典型场景，不将决定限定于某一种光标或效果。

## 决定

继续由 SDK 提供全屏 VS，用户提供 FS；不开放用户自定义 VS，也不新增配套的局部光栅化路径。

明确不做脏区渲染：不使用 scissor、局部 Draw、跨层 Dirty Rect 或像素级增量更新跳过范围外的片元。笔迹半径倍率、指针范围或其他效果范围都不能缩小光栅化范围。全屏 FS 内按范围返回前序颜色仍然允许，HUD 光晕截断属于这种判断。`n1_draw_bounds()` 的查询裁剪、层前缀整层复用和 persist buffer 的跨帧状态都不是脏区渲染。

沿用 [完整累计图像与有效前缀复用](full-layer-rebuild.md) 及 [现行 Shader 契约](../../packages/sdk/docs/shader-api.md)，本次不改变逐层缓存、图像采样或颜色合成语义。

## 考虑过的实现方式

若让用户 VS 控制局部光栅化，同时要求未覆盖区域继承前序图像，可以使用以下两种方式：

| 方式 | 完整图像继承与局部绘制 | 成本与取舍 |
| --- | --- | --- |
| WebGPU Texture Copy | 先用 `copyTextureToTexture` 将完整前序图像复制到当前层，再加载该结果进行局部绘制；用户 FS 采样前序图像 | 一次独立的全屏 Copy，加上局部绘制；需要目标纹理支持 `COPY_DST` |
| 全屏 Blit 渲染 | 先用一次全屏绘制将前序图像写入当前层，再执行用户 VS / FS 的局部绘制；两次绘制可以放在同一个 Render Pass 中 | 一次独立的全屏 Blit，加上局部绘制；需要额外 Blit Pipeline |

两条候选路径如下，均未采用。A 在绘制期间保持只读，B 是另一张完整输出纹理；实线表示操作先后或写入结果，虚线表示用户 FS 对完整 A 的采样。

```mermaid
flowchart TD
    subgraph CopyPath["候选一：Texture Copy + 局部 Draw"]
        ACopy["A：完整前序累计图像"] --> Copy["全屏 copyTextureToTexture：A → B"]
        Copy --> Load["Render Pass：B，loadOp = load"]
        Load --> LocalCopy["用户局部 VS + FS<br/>局部替换 B 中的像素"]
        ACopy -.->|采样完整 A| LocalCopy
        LocalCopy --> BCopy["B：完整累计输出"]
    end
    subgraph BlitPath["候选二：全屏 Blit + 局部 Draw"]
        ABlit["A：完整前序累计图像"] --> Blit
        subgraph BlitPass["同一个 Render Pass，目标为 B"]
            Blit["Draw 1：全屏 Blit，将 A 写入 B"] --> LocalBlit["Draw 2：用户局部 VS + FS<br/>局部替换 B 中的像素"]
        end
        ABlit -.->|采样完整 A| LocalBlit
        LocalBlit --> BBlit["B：完整累计输出"]
    end
```

两者都能在局部绘制时使用颜色替换，并让几何未覆盖或 FS `discard` 的位置保留继承结果；有效的透明输出则可以替换原像素。

相对于现有全屏用户 FS，两条路径将原本融合的图像继承拆成独立的全屏操作，再对局部区域进行绘制。它们可以减少范围外的 FS 调度与判断，同时增加局部区域的重复写入及额外命令开销。是否产生额外附件加载、存储，以及 Copy 与 Blit 的实际效率，取决于实现和硬件。

不能据此认定净带宽消耗必然增加一整屏或翻倍，也不能仅凭效果覆盖率推算收益。比较时需要同时计入被替代的全屏 FS 工作、新增的继承与局部绘制，以及缓存、压缩和采样复杂度等因素。

## 取舍与后果

完整累计输出要求全屏图像继承。局部 VS 能减少范围外 FS 调度与判断，却不能直接消除这部分图像处理和带宽成本。对于能够高效按范围跳过计算的 Shader，昂贵效果计算本来就可以限制在局部；新增路径的主要收益来自范围外的 FS 开销，而不是省去原本已经跳过的效果计算。

当前选择保留图像继承与效果计算融合的路径，避免为局部绘制增加独立的全屏 Copy / Blit 操作及相应管线复杂度。代价是所有像素仍执行用户 FS，用户不能通过自定义几何直接限制其光栅化范围。

本决定没有 GPU Benchmark 证明现有路径在所有硬件、覆盖率和 Shader 下更快。拒绝脏区是因为本层输出必须先继承整张前序图，不是因为已经测过全屏更快。

这里的“局部光栅化”包括用几何或 scissor 限制 FS 执行范围。跨层 Dirty Rect 传播和像素级增量更新明确不做。不因此改成纯 Ping-Pong、减少逐层缓存，或引入局部 Patch 有效性掩码。是否在最终呈现阶段单独处理 HUD，仍是独立架构议题。

## 历史与相关记录

提交 `45be9ad` 的 Shader ABI v1 曾要求用户提供 VS 与 FS，并固定使用四顶点 `triangle-strip`。提交 `5549ecf` 在切换到全屏累计图像管线时，将绘制入口改为 SDK 内部全屏 VS。此前的用户 VS 契约与当前累计图像契约不同，恢复旧入口仍需解决完整图像继承。

以上是已确认的历史行为；尚无已确认记录证明当年切换内部 VS 是出于本 ADR 所述性能取舍。本 ADR 记录本次决定，不追认历史动机。

相关设计依据：

- [完整 Layer 输入与 Layer 级 full-rebuild](full-layer-rebuild.md)：完整输入、累计图像和有效前缀复用。
- [Layer-local 激活状态与切层后缀重建](0002-layer-switch-full-rebuild.md)：累计图像依赖与成功提交边界。
- [Paper 帧通知与现存帧取图](paper-frame-capture.md)：完整输出及其资源生命周期。
- [Shader 编写指南](../../packages/sdk/docs/shader-api.md)：用户可见的现行 Shader 契约。

## 重新评估条件

脏区渲染不是开放候选。只有测量表明范围外 FS 调度和判断已成为瓶颈，并且把 Copy 或 Blit 的整张继承成本算进去之后仍有收益，才修订本 ADR、重新评估局部光栅化。比较应在目标硬件和代表性工作负载下覆盖全屏 FS、Copy + 局部 Draw、Blit + 局部 Draw 的完整 GPU 耗时，并保留完整输入、完整累计输出及缓存正确性。
