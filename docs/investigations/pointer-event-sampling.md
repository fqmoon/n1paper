[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Pointer Events 采样与速度异常调查记录

## 状态

调查已完成。本文保留修复前的实验数据与结论，作为处理异常时间值、保留 MOVE/coalesced 原始样本及不改用 `pointerrawupdate` 的依据，不作为现行实现说明。`2189101` 引入短窗口速度估计，`141d55b` 加入本地持久化的粗细平滑强度设置；当前规则见 [轨迹输入平滑](../adr/stroke-input-smoothing.md)，速度单位与半径公式见 [动态笔触粗细设计](../adr/stroke-thick.md)。

## 目的

调查鼠标/触摸板绘制中偶发的极细短线段，验证它是否由 `pointermove` 的 coalescing 引起，以及切换业务输入到 `pointerrawupdate` 是否能够消除问题。

调查时，每个 Point 的输入速度为相对前一点的 viewport 位移除以经过时间，单位为 `viewport-width / second`。当时默认宽度随该逐段速度直接减小，速度达到 `7` 后收敛到最细宽度因子 `0.3`。因此，非零位移配合异常短的 timestamp 间隔，会直接生成一小段最细线。

## 实验方式

实验期间业务路径保持不变：监听 `pointermove`，并按原始顺序展开 `getCoalescedEvents()` 的全部 Point。

额外监听 `pointerrawupdate`，但只记录诊断数据；它不修改业务 Pointer 状态，也不向 Stroke 写入 Point。两条诊断流都以独立的前一点计算速度，并共享 `pointerdown` 与 `pointerup` 边界点，便于比较。

对每条 Stroke 记录：

- `pointermove` 外层回调数、持续时间和回调频率；
- `pointerrawupdate` 回调数、持续时间和回调频率；
- `getCoalescedEvents()` 返回的 Point 总数、非空 batch 数和每个 batch 的平均 Point 数；
- 两条流中速度、宽度跳变最大的 Point 及其相邻 Point。

频率只计 move/raw 回调，排除 `pointerdown` 与 `pointerup`。

另有仅使用普通 `pointermove` 的观测：不调用 `getCoalescedEvents()`，也不使用 `pointerrawupdate`，直接以外层事件的位置和 timestamp 计算逐段速度。

## 观测结果

### 普通 `pointermove` 也出现异常时间值

仅使用普通 `pointermove` 时，也观察到异常时间值导致的速度异常。这说明异常并不以展开 coalesced sample 或使用 raw 事件为前提；关闭 coalesced 或不使用 raw，仍需处理输入时间异常。本项观测未记录可补充到下表的具体间隔数值，不与 raw/coalesced 对比实验的数值混用。

### 原始与 coalesced 序列通常相同

多次 Stroke 中，展开后的 `pointermove` Point 数量与 `pointerrawupdate` Point 数量相同，例如 14 对 14、17 对 17、60 对 60。已记录的最大速度 Point、坐标和 timestamp 也可以完全一致。

一次约 472ms 的 Stroke 中：

```text
pointermove callbacks:       60
pointerrawupdate callbacks:  60
callback frequency:          124.90Hz
coalesced Point count:       60
coalesced batches:           60
average Points per batch:    1
```

`getCoalescedEvents()` 非空但每个 batch 只有一个 Point，不代表它提供了额外采样密度；该 Stroke 中两种接口的实际输入密度相同。

### 回调频率在已测样本中相同，但不是平台承诺

两次包含频率统计的 Stroke 分别得到：

| Stroke | `pointermove` callbacks | `pointerrawupdate` callbacks | 频率 |
| --- | ---: | ---: | ---: |
| A（105.145ms） | 13 | 13 | 114.13Hz |
| B（472.390ms） | 60 | 60 | 124.90Hz |

因此，在当前浏览器、设备和运行状态中，raw 与外层 move 以同一节奏派发。Web 平台并不保证始终如此：浏览器可以合并 `pointermove`，使 raw 的回调更频繁。

### 偶发的 Point 集合差异

有一次约 105ms 的 Stroke 中，外层 `pointermove` 与 raw 都有 13 次回调，但展开后的 coalesced 流有 14 个 Point，raw 流有 13 个 Point。即一个 move batch 贡献了两个 Point。

这说明 raw 不是 coalesced 流的稳定等价替代：切换到 raw 有时会改变路径 Point 集合并丢失该额外 Point。

### 极短 timestamp 间隔并不只存在于 coalesced 流

多次异常 Point 同时出现在两条流。例如：

| `deltaTimeMs` | `deltaViewport` | 逐段速度 | 现象 |
| ---: | ---: | ---: | --- |
| 0.195ms | 0.02281 | 116.97 | raw 与 coalesced 均出现 |
| 0.345ms | 0.01513 | 43.85 | raw 与 coalesced 均出现 |

这些 Point 有非零位移，因而会生成实际的短线段；它们不是收笔时的零长度 endpoint。以约 7.5ms 的常见采样周期重估，`0.02281 / 0.0075 ≈ 3.04`，与相邻正常速度一致，支持“时间分母异常而非真实瞬间加速”的判断。

同时也观察到约 14–15ms 的间隔，其位移通常没有同步翻倍，导致逐段速度偏低、笔画偏粗。

### `pointerup` 的零位移 endpoint

调查时的实现在 `pointerup` 无条件补入最终位置，避免最后一次 move 未抵达实际抬笔位置时缺少尾段。若最后 move 已与抬笔坐标相同，则该 Point 的位移为零、速度为零，日志会显示很大的宽度跳变。

后续已批准并实现 [pointerup 只结束 Stroke，不补绘制点](../adr/0001-pointerup-stroke-end.md)。该决定改变释放边界，不改变本调查关于 MOVE/coalesced 原始样本的观测和保留约束。

这种零长度 endpoint 不是中段极细线的根因；分析输入速度异常时必须与有位移的 Point 区分。频率统计已排除该 endpoint。

## 结论

1. 异常时间值的处理是输入速度计算的必要要求。普通 `pointermove`、展开后的 coalesced 流与 `pointerrawupdate` 均已观察到时间异常；不能依赖关闭 coalesced 或切换事件接口来消除问题，也不能将原始逐段时间差直接视为可靠的瞬时速度依据。
2. `pointerrawupdate` 不保证比展开后的 `pointermove` 更高频；在多数已测 Stroke 中两者 Point 集合及回调频率相同。
3. raw 与 coalesced 偶尔会有不同的 Point 集合。改用 raw 会非确定性地改变路径采样，不能作为宽度稳定化方案。
4. 当前观测不能支持“`pointermove` coalescing 是速度异常根因”的判断。异常的具体来源仍无法仅凭页面事件区分为硬件、OS 输入链路或浏览器输入后端。
5. 应保留原始位置、顺序与 timestamp，在用于宽度的速度估计中处理异常时间，而不是通过丢弃 Point 或替换事件接口解决。现行处理方式及其限制见 [轨迹输入平滑](../adr/stroke-input-smoothing.md)。
