[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 层持久缓冲性能测量记录

## 状态

测量已完成，结论为**保留 storage buffer 路线，不回退第二颜色附件 MRT**。本文保留测量环境、方法与原始数字，作为 [ADR：Layer 持久缓冲](../adr/0010-layer-persistent-buffer.md) 性能节的实测依据，不作为现行实现说明。

## 目的

[ADR：Layer 持久缓冲](../adr/0010-layer-persistent-buffer.md) 把「buffer 路线是否明显慢于纹理 ping-pong」列为实现阶段最后一步的验证门，并规定若明显慢则回退旧的 MRT 纹理设计。ADR 与实现计划都没有给出数值阈值，go / no-go 由运行者对数字判断。本文提供该判断所需的实测数字。

对比双方不是等价物：纹理 ping-pong 把累积放在 `rgba16float` 图层输出里，buffer 路线把累积放在 32 位分量的 storage buffer 里。纹理路线之所以看起来轻，一部分原因是它无法表达超过 16 位的累积，而这正是本次改判要解决的问题。因此本文同时记录耗时与字节量，避免只读耗时得出错误结论。

## 测量方式

基准位于 `packages/sdk/benchmarks/persist-benchmark.test.mjs`（运行步骤与读数说明见同目录 `README.md`），不属于正式测试套件，不并入 CI。同一逐像素累积负载，三种承载方式：

| 变体 | 承载 | 每像素字节 | fragment storage buffer 数 |
| --- | --- | --- | --- |
| `buffer-inplace` | 单 storage buffer，读本元素、加 1、写回 | 16（`vec4f`） | 9 |
| `buffer-inplace-f16-parity` | 同上，元素类型降为 `vec2f`，与 16 位纹理同数据量 | 8 | 9 |
| `buffer-pingpong` | 双 storage buffer，读 prev 写 current，每帧换绑定组 | 16（`vec4f`） | 10 |
| `texture-pingpong` | 图层颜色输出 ping-pong，shader 用 `n1_previous_color` 读上一帧 | 8（`rgba16float`） | 8 |

`buffer-inplace-f16-parity` 只对齐每像素字节数，不对齐元素构成：前者是 2 个 32 位浮点，后者是 4 个 16 位浮点。当前 Shader ABI 没有 16 位元素类型，设备也未请求 `shader-f16`，真正的 4×f16 buffer 变体需要先扩 ABI。

每帧都经过真实的 `beginFrame` / `beginRenderPass` / `endFrame`。计时方式为：warmup 8 帧后等一次 `queue.onSubmittedWorkDone()` 排空，再连续编码并提交 64 帧，最后等一次排空，用总墙钟除以 64。

`msPerFrame` 是**每帧墙钟时间，含 CPU 编码与 GPU 执行**，不是 GPU-only 计时。三种变体的 CPU 编码路径长度相近，因此比较仍然可用，但不能把差值整体归因于显存带宽。

## 环境

- WSL2 Ubuntu 24.04 上运行 Vitest，浏览器为 Windows 主机上的 headless Chrome（Playwright browser server，`HeadlessChrome/155.0.0.0`）。
- 适配器：`vendor=intel`、`architecture=xe-2lpg`，核显，非 fallback。
- 设备限制：`maxStorageBuffersPerShaderStage` = 10、`maxStorageBufferBindingSize` = 134217728、`maxBufferSize` = 268435456。
- 仅覆盖这一台机器。Apple / 移动端 / tile-based GPU 未验证。

## 结果

### 128×128（基准默认分辨率）

单轮：`buffer-inplace` 0.214 ms/帧、`buffer-pingpong` 0.186、`texture-pingpong` 0.188（重跑时纹理变体为 0.203，同一量级）。三者相差在十几个百分点以内，看不出稳定差异。

原因可以从下面 1080p 的对比反推：像素数涨 71 倍，纹理变体耗时只涨约 6.8 倍（0.188 → 1.28）。说明 128×128 下每帧耗时几乎全是固定开销（提交、编码、pass 切换），GPU 侧基本空转。**该分辨率不构成对显存带宽的结论，不能用来判断性能门。**

### 1920×1080（第一轮，3 变体）

> 本表是加入同数据量变体之前的测量。绝对值受 session 间漂移影响，见下节的说明；跨 session 只比较比值。

单位 ms/帧：

| 轮次 | buffer-inplace | buffer-pingpong | texture-pingpong |
| --- | --- | --- | --- |
| 1 | 2.086 | 2.162 | 1.284 |
| 2 | 1.944 | 2.080 | 1.242 |
| 3 | 1.953 | 1.836 | 1.336 |
| 4 | 1.945 | 1.773 | 1.275 |
| 中位数 | 1.95 | 1.96 | 1.28 |

- buffer 原地对纹理：约 **1.52 倍**
- buffer ping-pong 对纹理：约 **1.53 倍**
- 绝对差值：约 **每帧每层 0.67 ms**

ping-pong 变体前两轮偏慢（2.16 → 1.77），存在热起来的过程；原地与纹理两列各轮稳定，因此这个约 1.5 倍是稳定差距，不是噪声。

### 1920×1080 同数据量对齐复测（4 变体，4 轮）
上表两组对比的每像素字节数差 2 倍，差额不能单独归因于访问方式。因此基准新增 `buffer-inplace-f16-parity`：元素类型降为 `vec2f`，每像素 8 字节，与 `rgba16float` 纹理同数据量。

单位 ms/帧：

| 轮次 | buffer-inplace (16B) | f16-parity (8B) | buffer-pingpong (16B) | texture-pingpong (8B) |
| --- | --- | --- | --- | --- |
| 1 | 1.106 | 0.727 | 1.122 | 0.481 |
| 2 | 1.367 | 1.027 | 1.344 | 0.834 |
| 3 | 1.347 | 1.017 | 1.347 | 0.825 |
| 4 | 1.363 | 1.019 | 1.375 | 0.809 |
| 中位数 | 1.36 | 1.02 | 1.35 | 0.82 |

同一次运行内部的比值（以 `texture-pingpong` 为基准）：

- `buffer-inplace`（16 字节）：约 **1.65 倍**
- `buffer-inplace-f16-parity`（8 字节，同数据量）：约 **1.24 倍**
- `buffer-pingpong`（16 字节）：约 **1.64 倍**

结论分两层：

1. **字节量解释了一部分差距。** 元素从 16 字节降到 8 字节，耗时从 1.36 降到 1.02（同一次运行内的比值为 0.75），说明带宽确实是 1.65 倍差额中的主要组成部分。
2. **同数据量下 buffer 仍慢约 1.24 倍。** 剩下的差额不可能来自字节量，只能来自访问方式本身：storage buffer 的读写与 render attachment + texture 采样路径不同，tile-based GPU 对后者有额外优化，而 buffer 无法使用。所以“buffer 与纹理在逐像素本地访问上等价”不成立，正确的表述是“同数据量下 buffer 慢约 1.2 倍”。

这个复测同时暴露了另一个问题：**绝对毫秒数在不同浏览器 session 之间漂移得很厉害。** 上一节（3 变体）同一台机器同一分辨率下纹理变体是 1.28，本节是 0.82，缩水约 36%；比对值也因此从 1.52 移到 1.65。可用的信号是**同一次运行内部的比值**（波动在 1.5–1.65 之间），跨 session 的绝对数字不应直接相比。

## 字节量对比

1080p 一个像素：buffer `vec4f` 为 16 字节，纹理 `rgba16float` 为 8 字节。

| 变体 | 每帧读写量 |
| --- | --- |
| `buffer-inplace` | 读 + 写各 33.2 MB，合计约 66 MB |
| `buffer-inplace-f16-parity` | 读 + 写各 16.6 MB，合计约 33 MB（与纹理同量） |
| `buffer-pingpong` | 同 `buffer-inplace`，约 66 MB |
| `texture-pingpong` | 读 + 写各 16.6 MB，合计约 33 MB |

即 16 字节的 buffer 变体每帧搬运约 2 倍字节、耗时约 1.65 倍；降到同数据量的 8 字节后耗时差收缩到约 1.24 倍，剩余差额来自访问路径而非字节量。

## 结论

- 1080p 下按字节量对齐（`vec4f` 对 `rgba16float`）：buffer 路线**慢约 1.65 倍**。
- 1080p 下同数据量对比（`vec2f` 8 字节对 `rgba16float` 8 字节）：buffer **仍慢约 1.24 倍**。因字节量已经对齐，这部分差额来自访问路径（storage buffer 读写对 render attachment + 纹理采样），不是带宽。
- 128×128 下观察到的「持平」是小分辨率被每帧固定开销掩盖的结果，不构成结论。
- 绝对代价（`vec4f canvas` 路线）：**每个声明持久缓冲的层每帧约 0.55 ms**（1.36 减 0.82），在 60 帧预算（16.7 ms）下约占 3%；未声明的层不受影响。若改用 `vec2f` 等更窄的元素，代价降到约 0.2 ms。
- 判定：**不回退 MRT 纹理方案**。回退换取的是每层每帧零点几毫秒，代价是丢掉本次改造的全部理由（超过 16 位的累积精度、尺寸与画布解耦）。
- 对外表述不要写成「不明显慢于纹理」。准确说法：同数据量下 buffer 慢约 1.2 倍；`vec4f canvas` 因为数据量是 `rgba16float` 的 2 倍，端到端慢约 1.65 倍。

## 局限

- 单机、单适配器、核显共享内存。dGPU 与移动端可能给出不同比例，需在目标设备上复测。
- 跨浏览器 session 的绝对毫秒数漂移明显（同一机同一分辨率实测差约 36%）。只有**同一次运行内部的比值**可用；本文的比值为 1.5–1.65（同数据量下 1.24）。
- 每轮每变体只采样一次（64 帧），无置信区间；结论依赖多轮之间的稳定性。
- 基准硬编码 128×128，没有分辨率参数。1080p 数字是通过临时改宽高常量取得的，随后已还原；若要常态化复测，应改为从环境变量读取宽高。
- `buffer-inplace-f16-parity` 只对齐字节数，不对齐元素构成（2×f32 对 4×f16）。真正的 4×f16 buffer 需要给 Shader ABI 增元素类型并请求 `shader-f16`，本次未做。
- 计时含 CPU 编码，不是 GPU-only 计时。
- 只覆盖逐像素本地累积，不覆盖随机访问、跨单元读取、收敛与失败语义。

## 复现

```bash
cd packages/sdk
N1PAPER_PW_ENDPOINT='ws://127.0.0.1:9223/<token>' npx vitest run --config vitest.benchmark.config.mjs --reporter=verbose
```

控制台会打印一行 `[persist-benchmark] {...}` JSON，含 `adapter`、`limits`、`width`、`height`、`frames`、`warmup` 与各变体的 `msPerFrame`。无可用 GPU 或真实渲染失败时改为打印「未取得计时」，不产生数字。
